// A Story worker (bridge/story-workers.ts) ends after sitting idle, taking
// its caches with it, and the next job starts another.
// Run: pnpm test

import assert from "node:assert/strict";
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {afterEach, test} from "node:test";
import {stopStoryWorkers, storyLimits, storyWorkerCount, storyWorkerStarts, syncIdsInWorker} from "../../bridge/story-workers.ts";

// A stub SDK whose module-level counter shows which worker (which import of it) ran a job.
const sdkStub = `
let calls = 0;
export const storyRequiresIdentityMap = () => true;
export const synchronizeStoryIdentityMap = (source) => {
  calls += 1;
  if (source.startsWith("slow")) { const until = Date.now() + 300; while (Date.now() < until); }
  return {valid: true, map: {calls}, added: calls, removed: []};
};
export const serializeStoryIdentityMap = (map) => JSON.stringify(map);
`;

const defaults = {...storyLimits};
afterEach(async () => {
  Object.assign(storyLimits, defaults);
  await stopStoryWorkers();
});

async function withStory(body: (sync: (text?: string) => Promise<number>) => Promise<void>) {
  const root = await mkdtemp(path.join(tmpdir(), "studio-story-workers-"));
  try {
    const sdk = path.join(root, "sdk", "index.js");
    await mkdir(path.dirname(sdk));
    await writeFile(sdk, sdkStub);
    await mkdir(path.join(root, "Story"));
    const story = path.join(root, "Story", "a.pxstory");
    await writeFile(`${story}.pxids.json`, "{}");
    // The number of jobs the worker that ran this one has run.
    const sync = async (text = "Hello.\n") => {
      await writeFile(story, text);
      const outcome = await syncIdsInWorker({projectRoot: root, path: story}, sdk);
      assert.equal(outcome.status, "write");
      return (outcome as {added: number}).added;
    };
    await body(sync);
  } finally {
    await stopStoryWorkers();
    await rm(root, {recursive: true, force: true});
  }
}

// Why the last workers started, for a failure's message.
const startedBecause = () => `workers started because: ${storyWorkerStarts().slice(-4).join("; ")}`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("an idle Story worker ends, and the next job starts another", () => withStory(async (sync) => {
  storyLimits.idleMs = 100;
  assert.equal(await sync(), 1, startedBecause());
  assert.equal(await sync(), 2, startedBecause());
  assert.equal(storyWorkerCount(), 1, startedBecause());
  await sleep(400);
  assert.equal(storyWorkerCount(), 0, startedBecause());
  // A fresh worker: the SDK was imported again.
  assert.equal(await sync(), 1, startedBecause());
  assert.equal(storyWorkerCount(), 1, startedBecause());
}));

test("a Story worker running a job is not ended for being idle", () => withStory(async (sync) => {
  storyLimits.idleMs = 150;
  assert.equal(await sync(), 1, startedBecause());
  assert.equal(await sync("slow\n"), 2, startedBecause());
  assert.equal(await sync(), 3, startedBecause());
}));

test("the Story worker's idle time starts again with every job", () => withStory(async (sync) => {
  storyLimits.idleMs = 500;
  for (let at = 1; at <= 4; at += 1) {
    assert.equal(await sync(), at, startedBecause());
    await sleep(150);
  }
  assert.equal(storyWorkerCount(), 1, startedBecause());
}));
