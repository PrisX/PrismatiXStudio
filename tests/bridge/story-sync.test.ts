// story.syncIds skips a scene whose Story and save-identity map have not
// changed since it last synced them (bridge/methods-story.ts).
// Run: pnpm test

import {trustProject} from "../support/bridge-settings.ts";
import assert from "node:assert/strict";
import {mkdir, mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {methods} from "../../bridge/methods-story.ts";
import {stopStoryWorkers} from "../../bridge/story-workers.ts";

// The SDK runs in a worker thread: the stub counts its calls in a file.
const sdkStub = `
import {appendFileSync} from "node:fs";
export const storyRequiresIdentityMap = () => true;
export const synchronizeStoryIdentityMap = (_source, map) => {
  appendFileSync(new URL("./calls.log", import.meta.url), "x");
  return {valid: true, map, added: 0, removed: []};
};
export const serializeStoryIdentityMap = (map) => JSON.stringify(map);
`;

test("an unchanged scene is not parsed again", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-sync-"));
  trustProject(root);
  try {
    const sdk = path.join(root, "node_modules", "@prisx", "prismatix-authoring-sdk", "dist", "src");
    const cli = path.join(root, "node_modules", "@prisx", "prismatix-cli", "dist", "src");
    await mkdir(sdk, {recursive: true});
    await mkdir(cli, {recursive: true});
    await mkdir(path.join(root, "Story"));
    await writeFile(path.join(sdk, "index.js"), sdkStub);
    await writeFile(path.join(cli, "cli.js"), "");
    const story = path.join(root, "Story", "a.pxstory");
    await writeFile(story, "Hello.\n");
    await writeFile(`${story}.pxids.json`, JSON.stringify({format: "ids"}));
    const sync = (): Promise<{status: string}> =>
      methods["story.syncIds"]({projectRoot: root, path: story}, {emit: () => {}});
    const calls = async (): Promise<number> => (await readFile(path.join(sdk, "calls.log"), "utf8").catch(() => "")).length;

    assert.equal((await sync()).status, "unchanged");
    const first = await calls();
    assert.equal(first, 1);
    assert.equal((await sync()).status, "unchanged");
    assert.equal(await calls(), first);

    // Edited outside the Studio: synced again.
    await writeFile(story, "Hello again.\n");
    assert.equal((await sync()).status, "unchanged");
    assert.equal(await calls(), first + 1);
  } finally {
    await stopStoryWorkers();
    await rm(root, {recursive: true, force: true});
  }
});

test("story.syncIdsMany syncs every Story in one call, a failing one apart", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-sync-many-"));
  trustProject(root);
  try {
    const sdk = path.join(root, "node_modules", "@prisx", "prismatix-authoring-sdk", "dist", "src");
    const cli = path.join(root, "node_modules", "@prisx", "prismatix-cli", "dist", "src");
    await mkdir(sdk, {recursive: true});
    await mkdir(cli, {recursive: true});
    await mkdir(path.join(root, "Story"));
    await writeFile(path.join(sdk, "index.js"), sdkStub);
    await writeFile(path.join(cli, "cli.js"), "");
    const story = (name: string) => path.join(root, "Story", `${name}.pxstory`);
    await writeFile(story("a"), "A.\n");
    await writeFile(`${story("a")}.pxids.json`, JSON.stringify({format: "ids"}));
    await writeFile(story("b"), "B.\n");
    await writeFile(`${story("b")}.pxids.json`, JSON.stringify({format: "ids"}));
    // No sidecar: nothing to sync.
    await writeFile(story("plain"), "Plain.\n");
    const many = (paths: string[]): Promise<Record<string, {status: string; code?: string}>> =>
      methods["story.syncIdsMany"]({projectRoot: root, paths}, {emit: () => {}});

    const first = await many([story("a"), story("b"), story("plain"), story("missing"), story("a")]);
    assert.deepEqual(Object.keys(first).sort(), [story("a"), story("b"), story("missing"), story("plain")].sort());
    assert.equal(first[story("a")]!.status, "unchanged");
    assert.equal(first[story("b")]!.status, "unchanged");
    assert.equal(first[story("plain")]!.status, "none");
    assert.deepEqual({status: first[story("missing")]!.status, code: first[story("missing")]!.code}, {status: "error", code: "ENOENT"});

    // The one-Story call shares what the batch learned: nothing is parsed again.
    const parsed = (await readFile(path.join(sdk, "calls.log"), "utf8")).length;
    assert.equal(parsed, 2);
    assert.equal((await methods["story.syncIds"]({projectRoot: root, path: story("b")}, {emit: () => {}})).status, "unchanged");
    assert.equal((await readFile(path.join(sdk, "calls.log"), "utf8")).length, parsed);
  } finally {
    await stopStoryWorkers();
    await rm(root, {recursive: true, force: true});
  }
});
