// story.syncIds skips a scene whose Story and save-identity map have not
// changed since it last synced them (bridge/methods-story.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {methods} from "../../bridge/methods-story.ts";

const sdkStub = `
globalThis.storySyncCalls = (globalThis.storySyncCalls ?? 0);
export const storyRequiresIdentityMap = () => true;
export const synchronizeStoryIdentityMap = (_source, map) => {
  globalThis.storySyncCalls += 1;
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
    const calls = (): number => (globalThis as {storySyncCalls?: number}).storySyncCalls ?? 0;

    assert.equal((await sync()).status, "unchanged");
    const first = calls();
    assert.equal(first, 1);
    assert.equal((await sync()).status, "unchanged");
    assert.equal(calls(), first);

    // Edited outside the Studio: synced again.
    await writeFile(story, "Hello again.\n");
    assert.equal((await sync()).status, "unchanged");
    assert.equal(calls(), first + 1);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
