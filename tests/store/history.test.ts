// Undo for everything the Studio writes (src/lib/project/history.ts): the
// text history per document, and the edit history per workspace with its
// merging, multi-document steps, file operations and the rule that refuses a
// step whose files changed since. The real store and history run against a
// fake bridge (tests/support).
// Run: pnpm test

import assert from "node:assert/strict";
import {afterEach, describe, test} from "node:test";
import {windowTarget} from "../support/project-env.ts";
import {manifestPath, setupHarness, storyPath, useProject} from "../support/project-harness.ts";
import {toasts} from "../support/sonner-stub.ts";
import {t} from "../../src/lib/i18n/index.ts";
import {project as messages} from "../../src/lib/i18n/messages/project.ts";
import {
  addFileAction, breakGroup, canRedo, canRedoEdit, canUndo, canUndoEdit, clearHistory, currentText, enterEditScope, historyStep,
  nextRedoLabel, nextUndoLabel, recentEdits, recordChange, recordDiskChange, redo, redoEdit, subscribeHistory, textUndoAt, undo,
  undoEdit, undoLatest, undoStepAt, untracked, writeWithHistory,
} from "../../src/lib/project/history.ts";
import {onExternalChange} from "../../src/lib/project/store.ts";

const h = setupHarness();
const state = () => useProject.getState();
const doc = (relative = "Story/main.pxstory") => h.doc(relative)!;
const other = () => `${h.root}/Cast/hero.json`;

const exits: (() => void)[] = [];
afterEach(() => void exits.splice(0).forEach((exit) => exit()));
/** Makes a workspace the one recording writes, as its mounted editor does. */
function enter(scope: string, options?: Parameters<typeof enterEditScope>[1]) {
  const exit = enterEditScope(scope, options);
  exits.push(exit);
  return exit;
}

async function openScene(text = "one", extra: Record<string, string> = {}) {
  h.project({"Story/main.pxstory": text, "Cast/hero.json": "hero", ...extra});
  await h.open();
  await h.load(storyPath);
  await h.load(other());
  h.bridge.writes.length = 0;
  h.bridge.calls.length = 0;
}

/** A write by the editor of the workspace on screen. */
const type = (path: string, text: string) => state().setText(path, text);
const pointer = (kind: "pointerdown" | "pointerup" | "pointercancel" | "focusin") => windowTarget.dispatchEvent(new Event(kind));

describe("text history of one document", () => {
  test("writeWithHistory writes, records the text before, and undo and redo walk it", async () => {
    await openScene("one");
    assert.equal(writeWithHistory(storyPath, "two"), true);
    await h.clock.advance(5000); // a new entry for each change
    writeWithHistory(storyPath, "three");
    assert.equal(canUndo(storyPath), true);
    assert.equal(canRedo(storyPath), false);
    assert.equal(undo(storyPath, "three")?.text, "two");
    assert.equal(doc().text, "two");
    assert.equal(undo(storyPath, "two")?.text, "one");
    assert.equal(doc().text, "one");
    assert.equal(undo(storyPath, "one"), null, "nothing left");
    assert.equal(canRedo(storyPath), true);
    assert.equal(redo(storyPath, "one")?.text, "two");
    assert.equal(doc().text, "two");
    assert.equal(redo(storyPath, "two")?.text, "three");
    assert.equal(doc().text, "three");
    assert.equal(redo(storyPath, "three"), null);
  });

  test("writeWithHistory refuses an unloaded document and an unchanged text", async () => {
    await openScene("one");
    assert.equal(writeWithHistory(`${h.root}/Story/never.pxstory`, "x"), false);
    assert.equal(writeWithHistory(storyPath, "one"), false);
    assert.equal(canUndo(storyPath), false);
  });

  test("undone and redone text is saved by autosave like any edit", async () => {
    await openScene("one");
    writeWithHistory(storyPath, "two");
    undo(storyPath, "two");
    await h.clock.advance(800);
    assert.equal(h.bridge.text(storyPath), "one");
  });

  test("changes with one group key merge while they keep coming within 1.2 seconds", async () => {
    await openScene("one");
    recordChange(storyPath, "one", {group: "typing"});
    await h.clock.advance(1000);
    recordChange(storyPath, "one+", {group: "typing"});
    await h.clock.advance(1000);
    recordChange(storyPath, "one++", {group: "typing"});
    state().setText(storyPath, "one+++", {history: false});
    assert.equal(undo(storyPath, "one+++")?.text, "one", "all three came back as one step");
    assert.equal(canUndo(storyPath), false);
  });

  test("a pause, another group, breakGroup or no group each start a new step", async () => {
    await openScene("one");
    recordChange(storyPath, "a", {group: "g"});
    await h.clock.advance(1300);
    recordChange(storyPath, "b", {group: "g"});
    recordChange(storyPath, "c", {group: "other"});
    recordChange(storyPath, "d", {group: "other"});
    breakGroup(storyPath);
    recordChange(storyPath, "e", {group: "other"});
    recordChange(storyPath, "f");
    recordChange(storyPath, "g");
    const back: string[] = [];
    for (let entry = undo(storyPath, "x"); entry; entry = undo(storyPath, "x")) back.push(entry.text);
    assert.deepEqual(back, ["g", "f", "e", "c", "b", "a"]);
  });

  test("a new change drops what could have been redone", async () => {
    await openScene("one");
    recordChange(storyPath, "one");
    undo(storyPath, "two");
    assert.equal(canRedo(storyPath), true);
    recordChange(storyPath, "one");
    assert.equal(canRedo(storyPath), false);
  });

  test("the editor's state comes back with the entry", async () => {
    await openScene("one");
    recordChange(storyPath, "one", {state: {cursor: 3}});
    assert.deepEqual(undo(storyPath, "two", {cursor: 9})?.state, {cursor: 3});
    assert.deepEqual(redo(storyPath, "one")?.state, {cursor: 9});
  });

  test("only the newest 300 entries are kept", async () => {
    await openScene("one");
    for (let i = 0; i < 305; i += 1) recordChange(storyPath, `t${i}`);
    let count = 0;
    let oldest = "";
    for (let entry = undo(storyPath, "x"); entry; entry = undo(storyPath, "x")) {
      count += 1;
      oldest = entry.text;
    }
    assert.equal(count, 300);
    assert.equal(oldest, "t5");
  });

  test("textUndoAt says when the text Undo would restore was recorded", async () => {
    await openScene("one");
    assert.equal(textUndoAt(storyPath), 0);
    assert.equal(textUndoAt(null), 0);
    recordChange(storyPath, "one");
    assert.equal(textUndoAt(storyPath), h.clock.now);
    assert.equal(canUndo(null), false);
    assert.equal(canRedo(undefined), false);
  });

  test("a change made outside the Studio drops the document's text history", async () => {
    await openScene("one");
    recordChange(storyPath, "one");
    h.bridge.edit(storyPath, "outside");
    await h.clock.advance(0);
    assert.equal(canUndo(storyPath), false);
  });

  test("closing the project, or opening another, clears all history", async () => {
    await openScene("one");
    enter("story");
    recordChange(storyPath, "one");
    type(storyPath, "two");
    assert.equal(canUndoEdit("story"), true);
    state().close();
    assert.equal(canUndo(storyPath), false);
    assert.equal(canUndoEdit("story"), false);
  });

  test("listeners hear every change to the histories", async () => {
    await openScene("one");
    let heard = 0;
    const stop = subscribeHistory(() => void (heard += 1));
    recordChange(storyPath, "one");
    undo(storyPath, "two");
    redo(storyPath, "one");
    clearHistory();
    stop();
    recordChange(storyPath, "one");
    assert.equal(heard, 4);
  });
});

describe("edit history of a workspace", () => {
  test("nothing is recorded while no workspace is on screen", async () => {
    await openScene("one");
    type(storyPath, "two");
    assert.equal(canUndoEdit("story"), false);
    assert.deepEqual(recentEdits(), []);
  });

  test("a write is a step named after the file; undo writes the old text back and redo the new", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    assert.equal(nextUndoLabel("assets"), "main.pxstory");
    assert.equal(canUndoEdit("assets"), true);
    assert.equal(await undoEdit("assets"), true);
    assert.equal(doc().text, "one");
    assert.equal(canUndoEdit("assets"), false);
    assert.equal(canRedoEdit("assets"), true);
    assert.equal(nextRedoLabel("assets"), "main.pxstory");
    await h.clock.advance(100);
    assert.equal(h.bridge.text(storyPath), "one", "autosave puts the undone text on disk");
    assert.equal(await redoEdit("assets"), true);
    assert.equal(doc().text, "two");
    await h.clock.advance(100);
    assert.equal(h.bridge.text(storyPath), "two");
  });

  test("undo and redo with nothing to do answer false", async () => {
    await openScene("one");
    assert.equal(await undoEdit("nowhere"), false);
    assert.equal(await redoEdit("nowhere"), false);
    enter("assets");
    assert.equal(await undoEdit("assets"), false);
  });

  test("undoing and redoing are not themselves recorded", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    await undoEdit("assets");
    await redoEdit("assets");
    await undoEdit("assets");
    assert.equal(canUndoEdit("assets"), false);
    assert.equal(canRedoEdit("assets"), true);
  });

  test("writes marked history:false and writes inside untracked are not recorded", async () => {
    await openScene("one");
    enter("assets");
    state().setText(storyPath, "two", {history: false});
    await untracked(async () => type(storyPath, "three"));
    assert.equal(canUndoEdit("assets"), false);
    type(storyPath, "four");
    assert.equal(canUndoEdit("assets"), true, "recording resumes after untracked");
  });

  test("a document unchanged by the write records nothing", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "one");
    assert.equal(canUndoEdit("assets"), false);
  });

  test("a file being written for the first time is a step too; undo trashes it, redo brings it back", async () => {
    await openScene("one");
    enter("assets");
    const created = `${h.root}/Story/new.pxstory`;
    type(created, "fresh");
    await h.clock.advance(800);
    assert.equal(h.bridge.text(created), "fresh");
    assert.equal(await undoEdit("assets"), true);
    assert.equal(state().documents[created], undefined, "the store let go of it");
    assert.deepEqual(h.bridge.trashed.map((item) => item.from), [created]);
    assert.equal(h.bridge.text(created), undefined);
    assert.equal(await redoEdit("assets"), true);
    await h.clock.advance(800);
    assert.equal(h.bridge.text(created), "fresh");
  });

  test("a file the project has but the store never loaded is not recorded (its old text is unknown)", async () => {
    await openScene("one", {"Cast/unread.json": "old"});
    enter("assets");
    type(`${h.root}/Cast/unread.json`, "new");
    assert.equal(canUndoEdit("assets"), false);
  });

  test("a hidden-folder file that was never loaded is not recorded (the list cannot say whether it exists); writeJson marks a missing file as new", async () => {
    await openScene("one");
    enter("assets");
    type(`${h.root}/.prismatix-studio/state.json`, "{}");
    assert.equal(canUndoEdit("assets"), false);
    await state().writeJson(`${h.root}/Cast/fresh.json`, {a: 1});
    assert.equal(nextUndoLabel("assets"), "fresh.json");
  });

  test("the manifest is named Project settings, and a workspace can name its own files", async () => {
    await openScene("one");
    await h.load(manifestPath);
    enter("assets", {describe: (path) => (path.endsWith("hero.json") ? "Hero data" : undefined)});
    type(manifestPath, JSON.stringify({name: "x"}));
    assert.equal(nextUndoLabel("assets"), t(messages, "history.settings"));
    type(other(), "hero 2");
    assert.equal(nextUndoLabel("assets"), "Hero data");
  });

  test("the innermost workspace on screen records", async () => {
    await openScene("one");
    enter("assets");
    const leave = enter("flow");
    type(storyPath, "two");
    assert.equal(canUndoEdit("flow"), true);
    assert.equal(canUndoEdit("assets"), false);
    leave();
    type(storyPath, "three");
    assert.equal(canUndoEdit("assets"), true);
  });
});

describe("merging typing into one step", () => {
  test("writes to one file within 1.2 seconds are one step", async () => {
    await openScene("one");
    enter("assets");
    for (const text of ["o", "on", "one!"]) {
      type(storyPath, text);
      await h.clock.advance(500);
    }
    await undoEdit("assets");
    assert.equal(doc().text, "one", "back to before the first keystroke");
    assert.equal(canUndoEdit("assets"), false);
    await redoEdit("assets");
    assert.equal(doc().text, "one!", "forward to after the last");
  });

  test("a pause longer than that starts a new step", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    await h.clock.advance(1300);
    type(storyPath, "three");
    await undoEdit("assets");
    assert.equal(doc().text, "two");
    await undoEdit("assets");
    assert.equal(doc().text, "one");
  });

  test("holding the pointer (a drag) keeps one step however long it takes", async () => {
    await openScene("one");
    enter("assets");
    pointer("pointerdown");
    type(storyPath, "a");
    await h.clock.advance(5000);
    type(storyPath, "b");
    await h.clock.advance(5000);
    type(storyPath, "c");
    pointer("pointerup");
    await undoEdit("assets");
    assert.equal(doc().text, "one");
    assert.equal(canUndoEdit("assets"), false);
  });

  test("a new gesture, or focus moving to another field, ends the step", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "a");
    pointer("pointerdown");
    pointer("pointerup");
    type(storyPath, "ab");
    pointer("focusin");
    type(storyPath, "abc");
    await undoEdit("assets");
    assert.equal(doc().text, "ab");
    await undoEdit("assets");
    assert.equal(doc().text, "a");
    await undoEdit("assets");
    assert.equal(doc().text, "one");
  });

  test("a cancelled pointer lets time end the step again", async () => {
    await openScene("one");
    enter("assets");
    pointer("pointerdown");
    pointer("pointercancel");
    type(storyPath, "a");
    await h.clock.advance(2000);
    type(storyPath, "b");
    await undoEdit("assets");
    assert.equal(doc().text, "a");
  });

  test("writes to different files are different steps", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    type(other(), "hero 2");
    type(storyPath, "three");
    assert.equal(await undoEdit("assets"), true);
    assert.equal(doc().text, "two");
    await undoEdit("assets");
    assert.equal(doc("Cast/hero.json").text, "hero");
    await undoEdit("assets");
    assert.equal(doc().text, "one");
  });

  test("leaving a workspace seals its last step", async () => {
    await openScene("one");
    const leave = enter("assets");
    type(storyPath, "two");
    leave();
    enter("assets");
    type(storyPath, "three");
    await undoEdit("assets");
    assert.equal(doc().text, "two");
  });

  test("a new edit drops what could have been redone", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    await undoEdit("assets");
    assert.equal(canRedoEdit("assets"), true);
    type(storyPath, "three");
    assert.equal(canRedoEdit("assets"), false);
  });

  test("a merged edit that ends where it began is still one undoable step", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    type(storyPath, "one");
    assert.equal(canUndoEdit("assets"), true);
    assert.equal(await undoEdit("assets"), true);
    assert.equal(doc().text, "one");
  });

  test("each workspace has its own steps, and each keeps only the newest 300", async () => {
    await openScene("one");
    enter("assets");
    for (let i = 0; i < 305; i += 1) {
      type(storyPath, `t${i}`);
      pointer("focusin");
    }
    let count = 0;
    while (await undoEdit("assets")) count += 1;
    assert.equal(count, 300);
    assert.equal(canUndoEdit("flow"), false);
  });
});

describe("one user action over several documents", () => {
  test("is one step: undo restores every document, redo writes them all again", async () => {
    await openScene("one");
    enter("cast");
    await historyStep("cast", "Rename hero", async () => {
      type(storyPath, "two");
      type(other(), "hero 2");
    });
    assert.equal(nextUndoLabel("cast"), "Rename hero");
    assert.equal(await undoEdit("cast"), true);
    assert.equal(doc().text, "one");
    assert.equal(doc("Cast/hero.json").text, "hero");
    assert.equal(await redoEdit("cast"), true);
    assert.equal(doc().text, "two");
    assert.equal(doc("Cast/hero.json").text, "hero 2");
    await h.clock.advance(800);
    assert.equal(h.bridge.text(storyPath), "two");
    assert.equal(h.bridge.text(other()), "hero 2");
  });

  test("records even when no workspace is on screen, and returns what the action returns", async () => {
    await openScene("one");
    const result = await historyStep("cast", "Edit", async () => {
      type(storyPath, "two");
      return 42;
    });
    assert.equal(result, 42);
    assert.equal(canUndoEdit("cast"), true);
  });

  test("several writes to one document in a step keep the first before and the last after", async () => {
    await openScene("one");
    await historyStep("cast", "Edit", () => {
      type(storyPath, "two");
      type(storyPath, "three");
    });
    await undoEdit("cast");
    assert.equal(doc().text, "one");
    await redoEdit("cast");
    assert.equal(doc().text, "three");
  });

  test("a step that changed nothing, or ended where it began, is not recorded", async () => {
    await openScene("one");
    await historyStep("cast", "Nothing", () => undefined);
    await historyStep("cast", "Round trip", () => {
      type(storyPath, "two");
      type(storyPath, "one");
    });
    assert.equal(canUndoEdit("cast"), false);
  });

  test("nested steps join the outer one", async () => {
    await openScene("one");
    await historyStep("cast", "Outer", async () => {
      type(storyPath, "two");
      await historyStep("cast", "Inner", () => type(other(), "hero 2"));
    });
    assert.equal(nextUndoLabel("cast"), "Outer");
    await undoEdit("cast");
    assert.equal(doc("Cast/hero.json").text, "hero");
    assert.equal(canUndoEdit("cast"), false);
  });

  test("an action that fails keeps what it changed as a step and passes the failure on", async () => {
    await openScene("one");
    await assert.rejects(historyStep("cast", "Broken", () => {
      type(storyPath, "two");
      throw new Error("boom");
    }), /boom/u);
    assert.equal(canUndoEdit("cast"), true);
    await undoEdit("cast");
    assert.equal(doc().text, "one");
    // and later steps still record
    await historyStep("cast", "Fine", () => type(storyPath, "three"));
    assert.equal(nextUndoLabel("cast"), "Fine");
  });

  test("a step ends the open step of a lone write before it", async () => {
    await openScene("one");
    enter("cast");
    type(storyPath, "two");
    await historyStep("cast", "Then", () => type(storyPath, "three"));
    await undoEdit("cast");
    assert.equal(doc().text, "two");
    await undoEdit("cast");
    assert.equal(doc().text, "one");
  });

  test("a document made by the step is trashed on undo and created on redo", async () => {
    await openScene("one");
    const created = `${h.root}/Cast/new.json`;
    await historyStep("cast", "Add", () => type(created, "{}"));
    await h.clock.advance(800);
    assert.equal(h.bridge.text(created), "{}");
    await undoEdit("cast");
    assert.equal(h.bridge.text(created), undefined);
    assert.equal(h.bridge.trashed.length, 1);
    await redoEdit("cast");
    await h.clock.advance(800);
    assert.equal(h.bridge.text(created), "{}");
  });

  test("undoing a step that created a file the disk no longer has does not trash anything", async () => {
    await openScene("one");
    const created = `${h.root}/Cast/new.json`;
    await historyStep("cast", "Add", () => type(created, "{}"));
    await h.clock.advance(800);
    h.bridge.files.delete(created);
    await undoEdit("cast");
    assert.equal(h.bridge.trashed.length, 0);
  });
});

describe("file operations", () => {
  const log: string[] = [];
  const action = (name: string, options: {failUndo?: boolean} = {}) => ({
    undo: () => {
      log.push(`undo ${name}`);
      if (options.failUndo) throw new Error(`${name} cannot be undone`);
    },
    redo: () => void log.push(`redo ${name}`),
  });

  test("a step's actions run in reverse on undo, in order on redo, around its texts", async () => {
    await openScene("one");
    log.length = 0;
    await historyStep("assets", "Move and edit", () => {
      type(storyPath, "two");
      addFileAction(action("move"));
      addFileAction(action("import"));
    });
    await undoEdit("assets");
    assert.deepEqual(log, ["undo import", "undo move"]);
    assert.equal(doc().text, "one");
    await redoEdit("assets");
    assert.deepEqual(log.slice(2), ["redo move", "redo import"]);
    assert.equal(doc().text, "two");
  });

  test("a step of file operations alone has no texts", async () => {
    await openScene("one");
    log.length = 0;
    await historyStep("assets", "Trash", () => addFileAction(action("trash")));
    assert.equal(await undoEdit("assets"), true);
    assert.deepEqual(log, ["undo trash"]);
  });

  test("undo and redo of file operations list the project again", async () => {
    await openScene("one");
    await historyStep("assets", "Trash", () => addFileAction(action("trash")));
    h.bridge.calls.length = 0;
    await undoEdit("assets");
    assert.ok(h.bridge.callsTo("fs.list").length >= 1, "the files came or went");
    h.bridge.calls.length = 0;
    await redoEdit("assets");
    assert.ok(h.bridge.callsTo("fs.list").length >= 1);
  });

  test("a plain text step does not list the project again", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    h.bridge.calls.length = 0;
    await undoEdit("assets");
    assert.equal(h.bridge.callsTo("fs.list").length, 0);
  });

  test("an action added outside any step becomes a step of its own when given a fallback", async () => {
    await openScene("one");
    log.length = 0;
    addFileAction(action("lone"), {scope: "assets", label: "Move file"});
    addFileAction(action("ignored"));
    assert.equal(nextUndoLabel("assets"), "Move file");
    await undoEdit("assets");
    assert.deepEqual(log, ["undo lone"]);
    assert.equal(canUndoEdit("assets"), false);
  });

  test("an action that fails to undo reports it, drops the step, and recording carries on", async () => {
    await openScene("one");
    log.length = 0;
    await historyStep("assets", "Fragile", () => addFileAction(action("fragile", {failUndo: true})));
    assert.equal(await undoEdit("assets"), false);
    assert.equal(canUndoEdit("assets"), false);
    assert.equal(canRedoEdit("assets"), false, "neither undone nor redoable");
    assert.deepEqual(toasts.at(-1), {
      kind: "error",
      message: t(messages, "history.failed", {label: "Fragile", message: "fragile cannot be undone"}),
      options: {id: "edit-history"},
    });
    enter("assets");
    type(storyPath, "two");
    assert.equal(canUndoEdit("assets"), true, "writes are recorded again after the failure");
  });
});

describe("refusing a step whose files changed since", () => {
  test("an undo is refused when the document was edited elsewhere since, and that edit stays", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    state().setText(storyPath, "two, edited in another workspace", {history: false});
    assert.equal(await undoEdit("assets"), false);
    assert.equal(doc().text, "two, edited in another workspace");
    assert.deepEqual(toasts.at(-1), {
      kind: "error",
      message: t(messages, "history.conflict", {label: "main.pxstory", file: "main.pxstory"}),
      options: {id: "edit-history"},
    });
    await h.clock.advance(800);
    assert.equal(h.bridge.text(storyPath), "two, edited in another workspace");
  });

  test("a refused step is dropped: the next undo goes to the one before", async () => {
    await openScene("one");
    enter("assets");
    type(other(), "hero 2");
    type(storyPath, "two");
    state().setText(storyPath, "changed", {history: false});
    assert.equal(await undoEdit("assets"), false);
    assert.equal(canRedoEdit("assets"), false);
    assert.equal(await undoEdit("assets"), true);
    assert.equal(doc("Cast/hero.json").text, "hero");
  });

  test("a multi-document step is refused whole when any of its files changed", async () => {
    await openScene("one");
    await historyStep("cast", "Both", () => {
      type(storyPath, "two");
      type(other(), "hero 2");
    });
    state().setText(other(), "someone else", {history: false});
    assert.equal(await undoEdit("cast"), false);
    assert.equal(doc().text, "two", "the other document was not touched either");
    assert.equal(toasts.at(-1)!.message, t(messages, "history.conflict", {label: "Both", file: "hero.json"}));
  });

  test("a redo is refused when the document changed after the undo", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    await undoEdit("assets");
    state().setText(storyPath, "new direction", {history: false});
    assert.equal(await redoEdit("assets"), false);
    assert.equal(doc().text, "new direction");
  });

  test("an outside edit that reloaded the document also refuses the step", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    await h.clock.advance(3000); // saved; the write's echo is old news
    h.bridge.edit(storyPath, "git changed it");
    await h.clock.advance(0);
    assert.equal(doc().text, "git changed it");
    assert.equal(await undoEdit("assets"), false);
    assert.equal(doc().text, "git changed it");
  });

  test("a step whose file is no longer in the store is refused rather than guessed", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    state().forget(storyPath);
    assert.equal(await undoEdit("assets"), false);
  });

  test("an edit that was undone elsewhere to the same text is accepted", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    state().setText(storyPath, "scratch", {history: false});
    state().setText(storyPath, "two", {history: false});
    assert.equal(await undoEdit("assets"), true);
    assert.equal(doc().text, "one");
  });

  test("a step in one workspace does not look at another workspace's history", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    await historyStep("cast", "Hero", () => type(other(), "hero 2"));
    assert.equal(await undoEdit("assets"), true);
    assert.equal(doc("Cast/hero.json").text, "hero 2");
  });
});

describe("toasts confirm undo and redo", () => {
  test("naming the step, unless the workspace turned them off", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    await undoEdit("assets");
    assert.deepEqual(toasts.at(-1), {kind: "info", message: t(messages, "history.undone", {label: "main.pxstory"}), options: {id: "edit-history", duration: 2500}});
    await redoEdit("assets");
    assert.equal(toasts.at(-1)!.message, t(messages, "history.redone", {label: "main.pxstory"}));
    const shown = toasts.length;
    enter("quiet", {toasts: false});
    await historyStep("quiet", "Hush", () => type(other(), "x"));
    await undoEdit("quiet");
    assert.equal(toasts.length, shown);
  });

  test("a toast's Undo button undoes the step only while it is still the latest", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    pointer("focusin");
    type(other(), "hero 2");
    undoLatest("assets", "main.pxstory"); // another step came after it
    await h.clock.advance(0);
    assert.equal(doc().text, "two");
    assert.match(toasts.at(-1)!.message, /Ctrl|mod|\+/u);
    undoLatest("assets", "hero.json");
    await h.clock.advance(0);
    assert.equal(doc("Cast/hero.json").text, "hero");
  });
});

describe("what changed most recently, per history", () => {
  test("lists each workspace's next undo, and each Story document's text history", async () => {
    await openScene("one");
    enter("assets");
    type(other(), "hero 2");
    await h.clock.advance(10);
    await historyStep("flow", "Connect", () => type(storyPath, "two"));
    await h.clock.advance(10);
    recordChange(storyPath, "two");
    const edits = recentEdits();
    assert.deepEqual(edits.map((edit) => [edit.scope, edit.label, edit.path]), [
      ["assets", "hero.json", undefined],
      ["flow", "Connect", undefined],
      ["story", "main.pxstory", storyPath],
    ]);
    assert.ok(edits[0]!.at < edits[1]!.at && edits[1]!.at < edits[2]!.at);
    assert.equal(undoStepAt("flow"), edits[1]!.at);
    assert.equal(undoStepAt("nowhere"), 0);
  });

  test("a workspace with nothing to undo is not listed", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    await undoEdit("assets");
    assert.deepEqual(recentEdits(), []);
  });

  test("undoStepAt moves back as steps are undone", async () => {
    await openScene("one");
    enter("assets");
    type(storyPath, "two");
    const first = undoStepAt("assets");
    await h.clock.advance(5000);
    type(storyPath, "three");
    assert.ok(undoStepAt("assets") > first);
    await undoEdit("assets");
    assert.equal(undoStepAt("assets"), first);
  });
});

describe("files changed outside the store", () => {
  test("recordDiskChange puts the change in the step and brings the store up to date", async () => {
    await openScene("one");
    await historyStep("assets", "CLI", async () => {
      h.bridge.seed(storyPath, "written by the CLI");
      await recordDiskChange(storyPath, "one");
    });
    assert.equal(doc().text, "written by the CLI");
    assert.equal(doc().saved, "written by the CLI");
    assert.equal(await undoEdit("assets"), true);
    assert.equal(doc().text, "one");
    await h.clock.advance(800);
    assert.equal(h.bridge.text(storyPath), "one");
  });

  test("a file the CLI created is loaded and undone by trashing it", async () => {
    await openScene("one");
    const created = `${h.root}/Cast/made.json`;
    await historyStep("assets", "CLI", async () => {
      h.bridge.seed(created, "{}");
      const recording = recordDiskChange(created, null);
      await h.clock.advance(20);
      await recording;
    });
    assert.equal(state().documents[created]?.text, "{}");
    await undoEdit("assets");
    assert.equal(h.bridge.text(created), undefined);
    assert.equal(state().documents[created], undefined);
  });

  test("a file the CLI removed leaves the store, and undo writes it back", async () => {
    await openScene("one");
    await historyStep("assets", "CLI", async () => {
      h.bridge.files.delete(other());
      await recordDiskChange(other(), "hero");
    });
    assert.equal(state().documents[other()], undefined);
    assert.equal(await undoEdit("assets"), true);
    await h.clock.advance(800);
    assert.equal(h.bridge.text(other()), "hero");
  });

  test("a disk change that left the text as it was records nothing", async () => {
    await openScene("one");
    await historyStep("assets", "CLI", () => recordDiskChange(storyPath, "one"));
    assert.equal(canUndoEdit("assets"), false);
  });

  test("outside a step it only updates the store", async () => {
    await openScene("one");
    h.bridge.seed(storyPath, "changed");
    await recordDiskChange(storyPath, "one");
    assert.equal(doc().text, "changed");
    assert.equal(canUndoEdit("assets"), false);
  });

  test("currentText answers from the store, else from the disk, else null", async () => {
    await openScene("one", {"Cast/unread.json": "on disk"});
    type(storyPath, "typed, unsaved");
    assert.equal(await currentText(storyPath), "typed, unsaved");
    assert.equal(await currentText(`${h.root}/Cast/unread.json`), "on disk");
    assert.equal(await currentText(`${h.root}/Cast/none.json`), null);
  });

  test("the store hearing of an outside change tells the history through onExternalChange", async () => {
    await openScene("one");
    let heard = 0;
    const stop = onExternalChange(() => void (heard += 1));
    h.bridge.edit(storyPath, "outside");
    await h.clock.advance(0);
    stop();
    assert.equal(heard, 1);
  });
});
