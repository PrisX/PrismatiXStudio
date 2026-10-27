// story.syncIds skips a scene whose Story and save-identity map have not
// changed since it last synced them (bridge/methods-story.ts).
// Run: pnpm test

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
  try {
    const sdk = path.join(root, "node_modules", "@prismatix", "authoring-sdk", "dist", "src");
    const cli = path.join(root, "node_modules", "@prismatix", "cli", "dist", "src");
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
