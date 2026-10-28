// Autosave in the project store (src/lib/project/store.ts): the debounced
// save, saves that never overlap, retry with backoff, and the conflict a
// conditional write reports. Against a fake bridge (tests/support).
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {sha256} from "../support/fake-bridge.ts";
import {manifestPath, setupHarness, storyPath, useProject} from "../support/project-harness.ts";
import {onDocumentWrite, onExternalChange, onSaveProblems, registerPendingEdits} from "../../src/lib/project/store.ts";
import {retryDelay} from "../../src/lib/project/save-queue.ts";

const h = setupHarness();
const state = () => useProject.getState();
const doc = () => h.doc("Story/main.pxstory")!;

/** A project with one loaded scene. */
async function openScene(text = "one") {
  h.project({"Story/main.pxstory": text});
  await h.open();
  await h.load(storyPath);
  h.bridge.writes.length = 0;
  h.bridge.calls.length = 0;
}

const writeCalls = () => h.bridge.callsTo("fs.write");

describe("setText and the debounced save", () => {
  test("typing marks the document unsaved and saves 700 ms after the last edit", async () => {
    await openScene();
    state().setText(storyPath, "two");
    assert.equal(doc().text, "two");
    assert.equal(doc().saved, "one");
    await h.clock.advance(699);
    assert.equal(h.bridge.writes.length, 0, "not yet");
    await h.clock.advance(1);
    assert.deepEqual(h.bridge.writes, [{path: storyPath, text: "two"}]);
    assert.equal(doc().saved, "two");
    assert.equal(doc().saving, false);
    assert.equal(doc().error, null);
    assert.ok(doc().mtime > 0);
  });

  test("each edit restarts the wait, and one write carries the newest text", async () => {
    await openScene();
    for (const text of ["a", "ab", "abc"]) {
      state().setText(storyPath, text);
      await h.clock.advance(400);
    }
    assert.equal(h.bridge.writes.length, 0);
    await h.clock.advance(300);
    assert.deepEqual(h.bridge.writes, [{path: storyPath, text: "abc"}]);
  });

  test("immediate saves at once", async () => {
    await openScene();
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0);
    assert.deepEqual(h.bridge.writes, [{path: storyPath, text: "two"}]);
  });

  test("the write is conditional on the text last read or written", async () => {
    await openScene("one");
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0);
    state().setText(storyPath, "three", {immediate: true});
    await h.clock.advance(0);
    assert.deepEqual(writeCalls().map((call) => call.params.expectedHash), [sha256("one"), sha256("two")]);
  });

  test("setting the text a document already has writes nothing and tells no listener", async () => {
    await openScene("one");
    const seen: string[] = [];
    const stop = onDocumentWrite((_path, before, after) => void seen.push(`${before}>${after}`));
    state().setText(storyPath, "one");
    await h.clock.advance(5000);
    stop();
    assert.deepEqual(seen, []);
    assert.equal(h.bridge.writes.length, 0);
  });

  test("write listeners hear the text before and after, and the options", async () => {
    await openScene("one");
    const seen: unknown[] = [];
    const stop = onDocumentWrite((path, before, after, options) => void seen.push([path, before, after, options]));
    state().setText(storyPath, "two", {history: false});
    state().setText(`${h.root}/Story/new.pxstory`, "fresh");
    stop();
    assert.deepEqual(seen, [[storyPath, "one", "two", {history: false}], [`${h.root}/Story/new.pxstory`, undefined, "fresh", {}]]);
  });

  test("a document never loaded is created by its first write, which overwrites without a condition", async () => {
    await openScene();
    const created = `${h.root}/Story/new.pxstory`;
    state().setText(created, "fresh");
    await h.clock.advance(700);
    assert.equal(h.bridge.text(created), "fresh");
    assert.equal(writeCalls().at(-1)!.params.expectedHash, undefined);
    assert.equal(state().documents[created]!.onDisk, true);
    // from then on writes are conditional again
    state().setText(created, "fresher", {immediate: true});
    await h.clock.advance(0);
    assert.equal(writeCalls().at(-1)!.params.expectedHash, sha256("fresh"));
  });

  test("a file the Studio created joins the file list without listing the project", async () => {
    await openScene();
    const before = state().revision;
    const created = `${h.root}/Story/new.pxstory`;
    state().setText(created, "fresh");
    await h.clock.advance(700);
    assert.ok(state().files.some((file) => file.path === created && file.kind === "file" && file.size === 5));
    assert.equal(state().revision, before + 1);
    assert.equal(h.bridge.callsTo("fs.list").length, 0);
  });

  test("a file in a folder the list does not have lists the project again", async () => {
    await openScene();
    const created = `${h.root}/Brand/new/thing.json`;
    state().setText(created, "{}");
    await h.clock.advance(700);
    assert.equal(h.bridge.callsTo("fs.list").length, 1);
    assert.ok(state().files.some((file) => file.path === created));
  });

  test("saving a story updates its identity sidecar; other files do not", async () => {
    await openScene();
    h.bridge.seed(`${h.root}/Cast/x.txt`, "t");
    await h.load(`${h.root}/Cast/x.txt`);
    state().setText(`${h.root}/Cast/x.txt`, "u", {immediate: true});
    await h.clock.advance(0);
    assert.equal(h.bridge.callsTo("story.syncIds").length, 0);
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0);
    assert.deepEqual(h.bridge.callsTo("story.syncIds").map((call) => call.params), [{projectRoot: h.root, path: storyPath}]);
  });

  test("a failing identity sync does not fail the save", async () => {
    await openScene();
    h.bridge.failUntilStopped("story.syncIds", {code: "boom"});
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0);
    assert.equal(doc().saved, "two");
    assert.equal(doc().error, null);
  });

  test("saving the manifest, a character or the story index reloads the project", async () => {
    await openScene();
    h.bridge.seed(`${h.root}/Cast/a.pxcharacter`, "{}");
    h.bridge.seed(`${h.root}/Story/story.pxindex`, JSON.stringify({chapters: [], scenes: []}));
    for (const [path, text] of [[manifestPath, JSON.stringify({name: "Renamed"})], [`${h.root}/Cast/a.pxcharacter`, JSON.stringify({displayName: "Ann"})], [`${h.root}/Story/story.pxindex`, JSON.stringify({chapters: [], scenes: [], version: 2})]] as const) {
      await h.load(path);
      const before = state().revision;
      state().setText(path, text, {immediate: true});
      await h.clock.advance(0);
      assert.ok(state().revision > before, `${path} reloads`);
    }
    assert.equal(state().manifest?.name, "Renamed");
    assert.deepEqual(state().characters.map((item) => item.displayName), ["Ann"]);
  });

  test("editedAt moves when the Studio saves", async () => {
    await openScene();
    const before = state().editedAt;
    await h.clock.advance(100);
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0);
    assert.ok(state().editedAt > before);
  });
});

describe("saves never overlap", () => {
  test("an edit made while a slow write runs waits, then writes the newest text last", async () => {
    await openScene();
    h.bridge.latency("fs.write", 1000);
    state().setText(storyPath, "A", {immediate: true});
    await h.clock.advance(100);
    assert.equal(doc().saving, true);
    state().setText(storyPath, "B", {immediate: true});
    state().setText(storyPath, "C", {immediate: true});
    await h.clock.advance(100);
    assert.equal(writeCalls().length, 1, "no second write while the first runs");
    await h.clock.advance(5000);
    assert.deepEqual(h.bridge.writes.map((write) => write.text), ["A", "C"], "B was superseded; the newest lands last");
    assert.equal(h.bridge.text(storyPath), "C");
    assert.equal(doc().saved, "C");
    assert.equal(doc().text, "C");
    assert.equal(doc().saving, false);
  });

  test("the follow-up write is conditional on what the first one wrote", async () => {
    await openScene("zero");
    h.bridge.latency("fs.write", 500);
    state().setText(storyPath, "A", {immediate: true});
    await h.clock.advance(10);
    state().setText(storyPath, "B", {immediate: true});
    await h.clock.advance(3000);
    assert.deepEqual(writeCalls().map((call) => call.params.expectedHash), [sha256("zero"), sha256("A")]);
    assert.equal(doc().conflict, false);
  });

  test("a debounce that fires during a write joins the same follow-up", async () => {
    await openScene();
    h.bridge.latency("fs.write", 2000);
    state().setText(storyPath, "A", {immediate: true});
    await h.clock.advance(500);
    state().setText(storyPath, "B");
    await h.clock.advance(800); // the debounce fired while A is still being written
    assert.equal(writeCalls().length, 1);
    await h.clock.advance(10_000);
    assert.deepEqual(h.bridge.writes.map((write) => write.text), ["A", "B"]);
  });

  test("saveAll and the debounce do not write the same text twice", async () => {
    await openScene();
    state().setText(storyPath, "two");
    await state().saveAll();
    await h.clock.advance(5000);
    assert.equal(h.bridge.writes.length, 1);
  });

  test("two documents save independently, in parallel", async () => {
    h.project({"Story/a.pxstory": "a", "Story/b.pxstory": "b"});
    await h.open();
    const [a, b] = [`${h.root}/Story/a.pxstory`, `${h.root}/Story/b.pxstory`];
    await h.load(a);
    await h.load(b);
    h.bridge.calls.length = 0;
    h.bridge.latency("fs.write", 500);
    state().setText(a, "a2", {immediate: true});
    state().setText(b, "b2", {immediate: true});
    await h.clock.advance(10);
    assert.equal(writeCalls().length, 2);
    await h.clock.advance(1000);
    assert.deepEqual(h.bridge.writes.map((write) => write.text).sort(), ["a2", "b2"]);
  });
});

describe("a failed save", () => {
  const eperm = {code: "EPERM", message: "EPERM: operation not permitted, rename 'main.pxstory.tmp'"};

  test("keeps the text, records why, and reports the problem", async () => {
    await openScene();
    const reports: {failed: string[]; conflicts: string[]}[] = [];
    const stop = onSaveProblems((problems) => void reports.push(problems));
    h.bridge.failUntilStopped("fs.write", eperm);
    state().setText(storyPath, "two");
    await h.clock.advance(700);
    stop();
    assert.equal(doc().text, "two");
    assert.equal(doc().saved, "one");
    assert.equal(doc().saving, false);
    assert.match(doc().error ?? "", /EPERM/u);
    assert.equal(doc().conflict, false);
    assert.deepEqual(reports.at(-1), {failed: [storyPath], conflicts: []});
    assert.equal(h.bridge.text(storyPath), "one");
  });

  test("is retried after 1, 2, 5, 10 and then every 30 seconds", async () => {
    await openScene();
    h.bridge.failUntilStopped("fs.write", eperm);
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0);
    for (let i = 0; i < 6; i += 1) await h.clock.advance(retryDelay(i + 1));
    const times = writeCalls().map((call) => call.at);
    assert.equal(times.length, 7, "the first try and six retries");
    assert.deepEqual(times.slice(1).map((time, index) => time - times[index]!), [1000, 2000, 5000, 10_000, 30_000, 30_000]);
    assert.match(doc().error ?? "", /EPERM/u, "the error state persists");
  });

  test("a retry that works clears the error and writes the newest text", async () => {
    await openScene();
    const reports: {failed: string[]; conflicts: string[]}[] = [];
    const stop = onSaveProblems((problems) => void reports.push(problems));
    const heal = h.bridge.failUntilStopped("fs.write", eperm);
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0);
    state().setText(storyPath, "three");
    heal();
    await h.clock.advance(1100);
    stop();
    assert.equal(h.bridge.text(storyPath), "three");
    assert.equal(doc().saved, "three");
    assert.equal(doc().error, null);
    assert.deepEqual(reports.at(-1), {failed: [], conflicts: []});
    const calls = writeCalls().length;
    await h.clock.advance(60_000);
    assert.equal(writeCalls().length, calls, "no retries are left behind");
  });

  test("the backoff starts over after a success", async () => {
    await openScene();
    h.bridge.failNext("fs.write", eperm, {times: 3});
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0 + 1000 + 2000 + 5000);
    assert.equal(doc().error, null);
    h.bridge.failNext("fs.write", eperm, {times: 1});
    h.bridge.calls.length = 0;
    state().setText(storyPath, "three", {immediate: true});
    await h.clock.advance(0 + 1000);
    assert.deepEqual(writeCalls().map((call) => call.at - writeCalls()[0]!.at), [0, 1000], "the first delay again, not the fourth");
    assert.equal(doc().saved, "three");
  });

  test("retrySaves tries every failed document now, without waiting", async () => {
    await openScene();
    const heal = h.bridge.failUntilStopped("fs.write", eperm);
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0);
    heal();
    await state().retrySaves();
    assert.equal(h.bridge.text(storyPath), "two");
    assert.equal(doc().error, null);
  });

  test("a document without a failure is not touched by retrySaves", async () => {
    await openScene();
    await state().retrySaves();
    assert.equal(writeCalls().length, 0);
  });

  test("typing the saved text back after a failure clears the failure", async () => {
    await openScene("one");
    const reports: {failed: string[]; conflicts: string[]}[] = [];
    const stop = onSaveProblems((problems) => void reports.push(problems));
    h.bridge.failUntilStopped("fs.write", eperm);
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0);
    assert.match(doc().error ?? "", /EPERM/u);
    // The author types the old text back: there is nothing left to save.
    state().setText(storyPath, "one");
    await h.clock.advance(60_000);
    stop();
    assert.equal(doc().text, doc().saved);
    assert.equal(doc().error, null, "nothing is unsaved, so nothing has failed");
    assert.deepEqual(reports.at(-1), {failed: [], conflicts: []});
  });

  test("a close cancels the retry", async () => {
    await openScene();
    h.bridge.failUntilStopped("fs.write", eperm);
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0);
    state().close();
    h.bridge.calls.length = 0;
    await h.clock.advance(120_000);
    assert.equal(writeCalls().length, 0);
  });

  test("a failure that carries no message still gives a reason", async () => {
    await openScene();
    h.bridge.failUntilStopped("fs.write", {code: "EIO", message: ""});
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0);
    assert.ok((doc().error ?? "").length > 0);
  });
});

describe("a write that finds the file changed", () => {
  test("keeps both versions: the document waits in conflict and nothing is written", async () => {
    await openScene("one");
    h.bridge.seed(storyPath, "theirs"); // changed on disk; the Studio has not heard yet
    const reports: {failed: string[]; conflicts: string[]}[] = [];
    const stop = onSaveProblems((problems) => void reports.push(problems));
    let heard = 0;
    const unlisten = onExternalChange(() => void (heard += 1));
    state().setText(storyPath, "mine");
    await h.clock.advance(700);
    stop();
    unlisten();
    assert.equal(doc().conflict, true);
    assert.equal(doc().disk, "theirs");
    assert.equal(doc().text, "mine");
    assert.equal(doc().saving, false);
    assert.equal(doc().error, null);
    assert.equal(h.bridge.text(storyPath), "theirs", "the other change is not overwritten");
    assert.deepEqual(reports.at(-1), {failed: [], conflicts: [storyPath]});
    assert.equal(heard, 1, "the edit history is told the file moved on");
  });

  test("autosave stays off while the conflict stands, however much is typed", async () => {
    await openScene("one");
    h.bridge.seed(storyPath, "theirs");
    state().setText(storyPath, "mine");
    await h.clock.advance(700);
    h.bridge.writes.length = 0;
    h.bridge.calls.length = 0;
    state().setText(storyPath, "mine, and more");
    state().setText(storyPath, "mine, and even more", {immediate: true});
    await h.clock.advance(120_000);
    assert.equal(writeCalls().length, 0);
    assert.equal(doc().text, "mine, and even more");
    assert.equal(doc().conflict, true);
  });

  test("keep mine writes the editor's text over the file", async () => {
    await openScene("one");
    h.bridge.seed(storyPath, "theirs");
    state().setText(storyPath, "mine");
    await h.clock.advance(700);
    await state().resolveConflict(storyPath, "mine");
    assert.equal(h.bridge.text(storyPath), "mine");
    assert.equal(doc().conflict, false);
    assert.equal(doc().disk, undefined);
    assert.equal(doc().saved, "mine");
    assert.equal(writeCalls().at(-1)!.params.expectedHash, undefined, "unconditional: the author chose");
  });

  test("keep mine writes what was typed since, too", async () => {
    await openScene("one");
    h.bridge.seed(storyPath, "theirs");
    state().setText(storyPath, "mine");
    await h.clock.advance(700);
    state().setText(storyPath, "mine, longer");
    await state().resolveConflict(storyPath, "mine");
    assert.equal(h.bridge.text(storyPath), "mine, longer");
  });

  test("load disk takes the file's text and tells the history", async () => {
    await openScene("one");
    h.bridge.seed(storyPath, "theirs");
    state().setText(storyPath, "mine");
    await h.clock.advance(700);
    let heard = 0;
    const unlisten = onExternalChange(() => void (heard += 1));
    await state().resolveConflict(storyPath, "disk");
    unlisten();
    assert.equal(doc().text, "theirs");
    assert.equal(doc().saved, "theirs");
    assert.equal(doc().conflict, false);
    assert.equal(doc().error, null);
    assert.equal(heard, 1);
    assert.equal(h.bridge.text(storyPath), "theirs");
    await h.clock.advance(5000);
    assert.equal(h.bridge.writes.length, 0, "nothing is written afterwards");
  });

  test("load disk with the file gone falls back to the text seen at the conflict", async () => {
    await openScene("one");
    h.bridge.seed(storyPath, "theirs");
    state().setText(storyPath, "mine");
    await h.clock.advance(700);
    h.bridge.files.delete(storyPath);
    await state().resolveConflict(storyPath, "disk");
    assert.equal(doc().text, "theirs");
  });

  test("resolving a document that is not in conflict does nothing", async () => {
    await openScene("one");
    await state().resolveConflict(storyPath, "disk");
    await state().resolveConflict(`${h.root}/Story/none.pxstory`, "mine");
    assert.equal(doc().text, "one");
    assert.equal(h.bridge.calls.length, 0);
  });

  test("the other editor wrote the same text: the document is simply saved", async () => {
    await openScene("one");
    h.bridge.seed(storyPath, "same edit");
    state().setText(storyPath, "same edit");
    await h.clock.advance(700);
    assert.equal(doc().conflict, false);
    assert.equal(doc().saved, "same edit");
    assert.equal(doc().error, null);
  });

  test("a conflict reply is not retried", async () => {
    await openScene("one");
    h.bridge.failNext("fs.write", {code: "conflict", message: "changed"}, {times: 5});
    h.bridge.seed(storyPath, "theirs");
    state().setText(storyPath, "mine", {immediate: true});
    await h.clock.advance(0);
    const calls = writeCalls().length;
    await h.clock.advance(120_000);
    assert.equal(writeCalls().length, calls);
    assert.equal(doc().conflict, true);
  });

  test("a file that was deleted outside is written again", async () => {
    await openScene("one");
    h.bridge.files.delete(storyPath);
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0);
    assert.equal(h.bridge.text(storyPath), "two");
    assert.equal(doc().conflict, false);
  });
});

describe("saveAll, flush and forget", () => {
  test("saveAll writes every unsaved document now", async () => {
    h.project({"Story/a.pxstory": "a", "Story/b.pxstory": "b"});
    await h.open();
    for (const name of ["a", "b"]) await h.load(`${h.root}/Story/${name}.pxstory`);
    state().setText(`${h.root}/Story/a.pxstory`, "a2");
    state().setText(`${h.root}/Story/b.pxstory`, "b2");
    await state().saveAll();
    assert.equal(h.bridge.text(`${h.root}/Story/a.pxstory`), "a2");
    assert.equal(h.bridge.text(`${h.root}/Story/b.pxstory`), "b2");
  });

  test("editors holding typing are asked to hand it over before a save-all", async () => {
    await openScene("one");
    let held = "";
    const stop = registerPendingEdits(() => state().setText(storyPath, held));
    held = "held text";
    await state().saveAll();
    stop();
    assert.equal(h.bridge.text(storyPath), "held text");
  });

  test("an editor that throws while flushing does not stop the others or the save", async () => {
    await openScene("one");
    const quiet = console.error;
    console.error = () => undefined;
    const stops = [registerPendingEdits(() => { throw new Error("editor broke"); }), registerPendingEdits(() => state().setText(storyPath, "two"))];
    try {
      await state().saveAll();
    } finally {
      console.error = quiet;
      for (const stop of stops) stop();
    }
    assert.equal(h.bridge.text(storyPath), "two");
  });

  test("flush returns the documents still unsaved: failed ones and conflicts", async () => {
    h.project({"Story/a.pxstory": "a", "Story/b.pxstory": "b", "Story/c.pxstory": "c"});
    await h.open();
    const [a, b, c] = ["a", "b", "c"].map((name) => `${h.root}/Story/${name}.pxstory`) as [string, string, string];
    for (const path of [a, b, c]) await h.load(path);
    h.bridge.failUntilStopped("fs.write", {code: "EPERM"}, (params) => params.path === a);
    h.bridge.seed(b, "theirs");
    state().setText(a, "a2");
    state().setText(b, "b2");
    state().setText(c, "c2");
    assert.deepEqual((await state().flush()).sort(), [a, b]);
    assert.equal(h.bridge.text(c), "c2");
  });

  test("flush of a clean project returns nothing", async () => {
    await openScene();
    assert.deepEqual(await state().flush(), []);
  });

  test("forget drops the document and its pending save", async () => {
    await openScene();
    state().setText(storyPath, "two");
    state().forget(storyPath);
    await h.clock.advance(10_000);
    assert.equal(h.doc("Story/main.pxstory"), undefined);
    assert.equal(h.bridge.writes.length, 0);
  });

  test("forget also cancels a retry and a queued follow-up", async () => {
    await openScene();
    h.bridge.latency("fs.write", 500);
    state().setText(storyPath, "A", {immediate: true});
    await h.clock.advance(10);
    state().setText(storyPath, "B", {immediate: true});
    state().forget(storyPath);
    await h.clock.advance(10_000);
    assert.deepEqual(h.bridge.writes.map((write) => write.text), ["A"]);
  });

  test("forgetting a document that failed to save clears the problem", async () => {
    await openScene();
    const reports: {failed: string[]; conflicts: string[]}[] = [];
    const stop = onSaveProblems((problems) => void reports.push(problems));
    h.bridge.failUntilStopped("fs.write", {code: "EPERM"});
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0);
    state().forget(storyPath);
    stop();
    assert.deepEqual(reports.at(-1), {failed: [], conflicts: []});
  });
});

describe("writeJson, updateManifest and validate", () => {
  test("writeJson writes two-space JSON with a newline, at once", async () => {
    await openScene();
    const path = `${h.root}/Cast/data.json`;
    const writing = state().writeJson(path, {a: 1, b: [true]});
    await h.clock.advance(20);
    await writing;
    assert.equal(h.bridge.text(path), `{\n  "a": 1,\n  "b": [\n    true\n  ]\n}\n`);
    assert.equal(state().documents[path]!.text, h.bridge.text(path));
  });

  test("writeJson over an existing file loads it first so the history knows what it replaced", async () => {
    await openScene();
    const path = `${h.root}/Cast/data.json`;
    h.bridge.seed(path, `{"old":true}`);
    const seen: unknown[] = [];
    const stop = onDocumentWrite((changed, before, after) => void seen.push([changed, before, after]));
    const writing = state().writeJson(path, {fresh: 1});
    await h.clock.advance(20);
    await writing;
    stop();
    assert.deepEqual(seen, [[path, `{"old":true}`, `{\n  "fresh": 1\n}\n`]]);
    assert.equal(writeCalls().at(-1)!.params.expectedHash, sha256(`{"old":true}`));
  });

  test("writeJson of a file that does not exist is told to the history as missing", async () => {
    await openScene();
    const {missingFiles} = await import("../../src/lib/project/store.ts");
    const path = `${h.root}/Cast/never.json`;
    const seen: unknown[] = [];
    const stop = onDocumentWrite((_changed, before) => void seen.push([before, missingFiles.has(path)]));
    await state().writeJson(path, {x: 1});
    stop();
    assert.deepEqual(seen, [[undefined, true]]);
    assert.equal(h.bridge.text(path), `{\n  "x": 1\n}\n`);
  });

  test("updateManifest applies the change to a copy, saves it and reloads", async () => {
    h.project({}, {name: "A", defaultLocale: "en"});
    await h.open();
    const original = state().manifest;
    const updating = state().updateManifest((manifest) => {
      manifest.name = "B";
      return manifest;
    });
    await h.clock.advance(20);
    await updating;
    assert.equal(original?.name, "A", "the manifest in the store was not mutated");
    assert.equal(state().manifest?.name, "B");
    assert.equal(JSON.parse(h.bridge.text(manifestPath)!).name, "B");
  });

  test("updateManifest without a project does nothing", async () => {
    await state().updateManifest((manifest) => manifest);
    assert.equal(h.bridge.calls.length, 0);
  });

  test("validate saves first, runs the CLI and reports the result", async () => {
    await openScene();
    state().setText(storyPath, "two");
    h.bridge.latency("cli.exec", 100);
    const validating = state().validate();
    await h.clock.advance(50);
    assert.equal(state().validation.state, "running");
    await h.clock.advance(100);
    await validating;
    assert.equal(h.bridge.text(storyPath), "two", "the CLI sees the unsaved edit");
    assert.equal(state().validation.state, "done");
    assert.equal(state().validation.valid, true);
    assert.deepEqual(h.bridge.callsTo("cli.exec")[0]!.params.args, ["validate", h.root, "--json"]);
  });

  test("without a summary record, valid means no errors", async () => {
    await openScene();
    h.bridge.handle("cli.exec", () => ({code: 0, stdout: "", stderr: "", records: [{severity: "warning", message: "w"}]}));
    await state().validate();
    assert.equal(state().validation.valid, true);
    h.bridge.handle("cli.exec", () => ({code: 1, stdout: "", stderr: "", records: [{severity: "error", message: "e"}]}));
    await state().validate();
    assert.equal(state().validation.valid, false);
  });

  test("a CLI that cannot run marks the validation failed and keeps the old diagnostics", async () => {
    await openScene();
    h.bridge.handle("cli.exec", () => ({code: 1, stdout: "", stderr: "", records: [{severity: "error", message: "e"}]}));
    await state().validate();
    h.bridge.failUntilStopped("cli.exec", {code: "spawn"});
    await state().validate();
    assert.equal(state().validation.state, "failed");
    assert.equal(state().diagnostics.length, 1);
  });

  test("validate without a project does nothing", async () => {
    await state().validate();
    assert.equal(state().validation.state, "idle");
  });
});

describe("paths", () => {
  test("abs and rel convert between project-relative and absolute paths", async () => {
    await openScene();
    assert.equal(state().abs("Story/main.pxstory"), storyPath);
    assert.equal(state().abs(storyPath), storyPath);
    assert.equal(state().abs("C:\\x\\y"), "C:/x/y");
    assert.equal(state().rel(storyPath), "Story/main.pxstory");
    assert.equal(state().rel("/elsewhere/x"), "/elsewhere/x");
  });
});
