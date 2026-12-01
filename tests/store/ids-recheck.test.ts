// The Story live check runs again once a save has rewritten the scene's
// save-ID map (src/workspaces/story/live-check.ts, src/lib/project/store.ts):
// a check from before the save still reports the new lines as unsaved
// (PXSTORY1405). Against a fake bridge (tests/support).
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {setupHarness, storyPath, useProject} from "../support/project-harness.ts";
import type {StoryCheckDiagnostic} from "../../src/lib/host/bridge.ts";
import {syncManyStoryIds} from "../../src/lib/project/store.ts";
import {recheckAfterIdSync, runLiveCheck} from "../../src/workspaces/story/live-check.ts";

const h = setupHarness();
const state = () => useProject.getState();

const unsaved: StoryCheckDiagnostic = {
  severity: "warning", code: "PXSTORY1405", message: "Story lines changed since their save IDs were written (1 new); checks and playtests use temporary IDs for them",
  line: 3, column: 1, endLine: 3, endColumn: 0,
};

/** A scene whose map is behind its text until a sync rewrites it. */
async function openScene() {
  h.project({"Story/main.pxstory": "; @prismatix-ids\n*start\nhello\n", "Story/main.pxstory.pxids.json": "{}"});
  await h.open();
  await h.load(storyPath);
  let mapInStep = true;
  h.bridge.handle("story.check", () => ({status: "project", diagnostics: mapInStep ? [] : [unsaved], variables: [], ms: 1}));
  h.bridge.handle("story.syncIds", () => {
    if (mapInStep) return {status: "unchanged"};
    mapInStep = true;
    return {status: "updated", added: 1, removed: 0};
  });
  return {behind: () => (mapInStep = false), checks: () => h.bridge.callsTo("story.check").length};
}

const codes = () => state().diagnostics.map((item) => item.code);

describe("live check after the save IDs are synced", () => {
  test("a save that rewrites the map checks the scene again, and the warning goes", async () => {
    const scene = await openScene();
    const stop = recheckAfterIdSync(h.root, storyPath, () => state().documents[storyPath]?.text ?? null);
    state().setText(storyPath, "; @prismatix-ids\n*start\nhello\nnew line\n");
    scene.behind();
    await runLiveCheck(h.root, storyPath, state().documents[storyPath]!.text, state().revision);
    assert.deepEqual(codes(), ["PXSTORY1405"], "before the save: the new line has no ID");
    const before = scene.checks();
    await h.clock.advance(700);
    await h.clock.advance(20);
    assert.equal(scene.checks(), before + 1, "checked once more after the sync");
    assert.deepEqual(codes(), [], "the warning is gone");
    stop();
  });

  test("a sync that changes nothing does not check again, so a check never leads to another", async () => {
    const scene = await openScene();
    const stop = recheckAfterIdSync(h.root, storyPath, () => state().documents[storyPath]?.text ?? null);
    state().setText(storyPath, "; @prismatix-ids\n*start\nhello again\n");
    await h.clock.advance(720);
    assert.equal(scene.checks(), 0);
    await h.clock.advance(5000);
    assert.equal(scene.checks(), 0, "nothing runs by itself afterwards");
    stop();
  });

  test("another scene's sync, and a sync after unsubscribing, leave this scene alone", async () => {
    const scene = await openScene();
    const stop = recheckAfterIdSync(h.root, h.abs("Story/other.pxstory"), () => "x");
    scene.behind();
    await syncManyStoryIds(h.root, [storyPath]);
    assert.equal(scene.checks(), 0);
    stop();
    const again = recheckAfterIdSync(h.root, storyPath, () => "x");
    again();
    scene.behind();
    state().setText(storyPath, "; @prismatix-ids\n*start\nbye\n");
    await h.clock.advance(720);
    assert.equal(scene.checks(), 0);
  });

  test("Play's batch sync checks the scenes it rewrote", async () => {
    const scene = await openScene();
    h.bridge.handle("story.syncIdsMany", (params) => Object.fromEntries((params.paths as string[]).map((path) => [path, {status: "updated", added: 1, removed: 0}])));
    const stop = recheckAfterIdSync(h.root, storyPath, () => state().documents[storyPath]?.text ?? null);
    await syncManyStoryIds(h.root, [storyPath]);
    await h.clock.advance(0);
    assert.equal(scene.checks(), 1);
    stop();
  });
});
