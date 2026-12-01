// Leaving a project (src/lib/project/leave.ts): closing it or opening another
// saves first (editor buffers included) and asks before dropping an edit that
// could not be saved. Against a fake bridge (tests/support).
// Run: pnpm test

import assert from "node:assert/strict";
import {afterEach, describe, test} from "node:test";
import {setupHarness, storyPath, useProject} from "../support/project-harness.ts";
import {registerPendingEdits} from "../../src/lib/project/store.ts";
import {closeProject, openProject, setLeaveUi} from "../../src/lib/project/leave.ts";

const h = setupHarness();
const state = () => useProject.getState();

async function openScene(text = "one") {
  h.project({"Story/main.pxstory": text});
  await h.open();
  await h.load(storyPath);
  h.bridge.writes.length = 0;
}

/** Records what the UI was asked and answers with `answer`. */
function fakeUi(answer: boolean) {
  const asked: string[][] = [];
  const saving: boolean[] = [];
  setLeaveUi({saving: (on) => void saving.push(on), ask: async (unsaved) => {
    asked.push(unsaved);
    return answer;
  }});
  return {asked, saving};
}

afterEach(() => setLeaveUi(null));

/** Runs `work` while letting virtual time pass, so saves and their retries can settle. */
async function during<T>(work: Promise<T>, ms = 100): Promise<T> {
  // A rejection is the caller's to check, after the time has passed.
  work.catch(() => undefined);
  await h.clock.advance(ms);
  return work;
}

describe("closing the project", () => {
  test("saves a pending edit before closing instead of dropping it", async () => {
    await openScene();
    const ui = fakeUi(false);
    state().setText(storyPath, "two");
    const closed = await during(closeProject());
    assert.equal(closed, true);
    assert.equal(h.bridge.text(storyPath), "two");
    assert.equal(state().root, null);
    assert.deepEqual(ui.asked, [], "nothing to ask once saved");
    assert.deepEqual(ui.saving, [true, false]);
  });

  test("flushes what an editor still holds", async () => {
    await openScene();
    fakeUi(false);
    const stop = registerPendingEdits(() => state().setText(storyPath, "typed"));
    try {
      await during(closeProject());
    } finally {
      stop();
    }
    assert.equal(h.bridge.text(storyPath), "typed");
  });

  test("asks when a save fails, and stays open when the author says so", async () => {
    await openScene();
    const ui = fakeUi(false);
    h.bridge.failUntilStopped("fs.write", {code: "EPERM", message: "operation not permitted"});
    state().setText(storyPath, "two");
    const closed = await during(closeProject());
    assert.equal(closed, false);
    assert.deepEqual(ui.asked, [[storyPath]]);
    assert.equal(state().root, h.root);
    assert.equal(state().documents[storyPath]?.text, "two", "the edit is still there");
  });

  test("closes anyway when the author chooses to", async () => {
    await openScene();
    const ui = fakeUi(true);
    h.bridge.failUntilStopped("fs.write", {code: "EPERM"});
    state().setText(storyPath, "two");
    assert.equal(await during(closeProject()), true);
    assert.equal(ui.asked.length, 1);
    assert.equal(state().root, null);
  });

  test("with nothing on screen to ask, the edits are kept rather than dropped", async () => {
    await openScene();
    h.bridge.failUntilStopped("fs.write", {code: "EPERM"});
    state().setText(storyPath, "two");
    assert.equal(await during(closeProject()), false);
    assert.equal(state().root, h.root);
  });
});

describe("opening another project", () => {
  test("saves the open one first", async () => {
    await openScene();
    fakeUi(false);
    h.bridge.seed("/work/other/prismatix.json", "{\"name\":\"Other\"}\n");
    state().setText(storyPath, "two");
    const opened = await during(openProject("/work/other"), 200);
    assert.equal(opened, true);
    assert.equal(h.bridge.text(storyPath), "two");
    assert.equal(state().root, "/work/other");
  });

  test("a folder that is no project leaves the open one alone and asks nothing", async () => {
    await openScene();
    const ui = fakeUi(true);
    h.bridge.failUntilStopped("fs.write", {code: "EPERM"});
    state().setText(storyPath, "two");
    await assert.rejects(during(openProject("/nowhere")), /not-a-project/u);
    assert.deepEqual(ui.asked, []);
    assert.equal(state().root, h.root);
  });

  test("staying keeps the open project", async () => {
    await openScene();
    fakeUi(false);
    h.bridge.seed("/work/other/prismatix.json", "{}\n");
    h.bridge.failUntilStopped("fs.write", {code: "EPERM"});
    state().setText(storyPath, "two");
    assert.equal(await during(openProject("/work/other")), false);
    assert.equal(state().root, h.root);
  });
});
