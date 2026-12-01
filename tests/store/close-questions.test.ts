// One close question at a time (src/lib/close-questions.ts): a new question
// settles the one on screen as "stay", so the window's close guard and a
// project switch never leave each other waiting, and their flags reset.
// Run: pnpm test

import assert from "node:assert/strict";
import {afterEach, beforeEach, describe, test} from "node:test";
import {setupHarness, storyPath, useProject} from "../support/project-harness.ts";
import {askClose, questionSurfaceMounted, useCloseAsk} from "../../src/lib/close-questions.ts";
import {readyToLeave, setLeaveUi} from "../../src/lib/project/leave.ts";

const h = setupHarness();
let unmount: () => void = () => undefined;

beforeEach(() => {
  unmount = questionSurfaceMounted();
  setLeaveUi({saving: () => undefined, ask: (unsaved) => askClose({question: "unsaved", unsaved: unsaved.length}, false)});
});

afterEach(() => {
  useCloseAsk.getState().answer?.(false);
  unmount();
  setLeaveUi(null);
});

const answer = (close: boolean) => useCloseAsk.getState().answer!(close);

describe("one question at a time", () => {
  test("a second question (a second launch opening a project) settles the window's question as 'stay'", async () => {
    const windowClose = askClose({question: "unsaved", unsaved: 2});
    const switching = askClose({question: "unsaved", unsaved: 1});
    assert.equal(await windowClose, false, "the window stays open, and its guard is free again");
    answer(true);
    assert.equal(await switching, true);
    assert.equal(useCloseAsk.getState().answer, null);
  });

  test("Alt+F4 during 'close project?' settles the project question, and leaving can be asked again", async () => {
    h.project({"Story/main.pxstory": "one"});
    await h.open();
    await h.load(storyPath);
    h.bridge.failUntilStopped("fs.write", {code: "EPERM"});
    useProject.getState().setText(storyPath, "two");
    const leaving = readyToLeave();
    await h.clock.advance(200);
    assert.notEqual(useCloseAsk.getState().answer, null, "the project question is on screen");

    const windowClose = askClose({question: "running", running: ["build"]});
    assert.equal(await leaving, false, "the project stays open");
    answer(false);
    assert.equal(await windowClose, false);

    // Not stuck: the next leave asks again.
    const again = readyToLeave();
    await h.clock.advance(200);
    answer(true);
    assert.equal(await again, true);
  });

  test("with nothing on screen to ask, the fallback decides", async () => {
    unmount();
    unmount = () => undefined;
    assert.equal(await askClose({question: "unsaved", unsaved: 1}), true);
    assert.equal(await askClose({question: "unsaved", unsaved: 1}, false), false);
  });
});
