// Play syncs the save-identity map of every Story first: one bridge call for
// all of them (story.syncIdsMany), and one per Story from a bridge that does
// not have it (src/lib/project/store.ts syncManyStoryIds).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {setupHarness} from "../support/project-harness.ts";
import {syncManyStoryIds} from "../../src/lib/project/store.ts";

const h = setupHarness();

const stories = () => [h.abs("Story/a.pxstory"), h.abs("Story/b.pxstory"), h.abs("Story/c.pxstory")];

test("every Story is synced in one call", async () => {
  h.project({"Story/a.pxstory": "A", "Story/b.pxstory": "B", "Story/c.pxstory": "C"});
  await h.open();
  h.bridge.calls.length = 0;
  await syncManyStoryIds(h.root, stories());
  assert.deepEqual(h.bridge.callsTo("story.syncIdsMany").map((call) => call.params), [{projectRoot: h.root, paths: stories()}]);
  assert.equal(h.bridge.callsTo("story.syncIds").length, 0);
});

test("a bridge without the batch call gets one call per Story", async () => {
  h.project({"Story/a.pxstory": "A", "Story/b.pxstory": "B", "Story/c.pxstory": "C"});
  await h.open();
  h.bridge.calls.length = 0;
  h.bridge.failUntilStopped("story.syncIdsMany", {code: "unknown-method"});
  await syncManyStoryIds(h.root, stories());
  assert.deepEqual(h.bridge.callsTo("story.syncIds").map((call) => call.params.path), stories());
});

test("no Stories, no call", async () => {
  h.project({});
  await h.open();
  h.bridge.calls.length = 0;
  await syncManyStoryIds(h.root, []);
  assert.equal(h.bridge.calls.filter((call) => call.method.startsWith("story.")).length, 0);
});
