// Changes made outside the Studio (another editor, git, the CLI) as the
// project store hears of them through the watcher: taking in, conflicting,
// ignoring the Studio's own writes and temporary files, and keeping the file
// list in step (src/lib/project/store.ts). Against a fake bridge (tests/support).
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {manifestPath, setupHarness, storyPath, useProject} from "../support/project-harness.ts";
import {onExternalChange, onSaveProblems, registerPendingEdits} from "../../src/lib/project/store.ts";
import {FakeEventSource} from "../support/fake-bridge.ts";

const h = setupHarness();
const state = () => useProject.getState();
const doc = () => h.doc("Story/main.pxstory")!;

async function openScene(text = "one", extra: Record<string, string> = {}) {
  h.project({"Story/main.pxstory": text, ...extra});
  await h.open();
  await h.load(storyPath);
  h.bridge.writes.length = 0;
  h.bridge.calls.length = 0;
}

const reads = (path: string) => h.bridge.callsTo("fs.read").filter((call) => call.params.path === path).length;
const writes = () => h.bridge.callsTo("fs.write").length;
/** Long enough for the Studio's own write to stop counting as recent. */
const pastSelfWrite = 1600;

describe("a change while the document has no unsaved edits", () => {
  test("is taken in, and the edit history is told", async () => {
    await openScene("one");
    let heard = "";
    const stop = onExternalChange((path) => void (heard = path));
    h.bridge.edit(storyPath, "from git");
    await h.clock.advance(0);
    stop();
    assert.equal(doc().text, "from git");
    assert.equal(doc().saved, "from git");
    assert.equal(doc().conflict, false);
    assert.equal(heard, storyPath);
    await h.clock.advance(5000);
    assert.equal(writes(), 0, "nothing is written back");
  });

  test("a change to a file that is not open only refreshes the file list", async () => {
    await openScene("one", {"Assets/a.txt": "t"});
    h.bridge.edit(`${h.root}/Assets/a.txt`, "tt");
    await h.clock.advance(500);
    assert.equal(h.doc("Assets/a.txt"), undefined);
    assert.equal(state().files.find((file) => file.path === `${h.root}/Assets/a.txt`)?.size, 2);
  });

  test("the file reading as it did is no change", async () => {
    await openScene("one");
    let heard = 0;
    const stop = onExternalChange(() => void (heard += 1));
    h.bridge.emitChange(storyPath, true); // touched, same text
    await h.clock.advance(0);
    stop();
    assert.equal(heard, 0);
    assert.equal(doc().text, "one");
  });

  test("a file that cannot be read at that moment is left alone", async () => {
    await openScene("one");
    h.bridge.failNext("fs.read", {code: "EBUSY"});
    h.bridge.edit(storyPath, "two");
    await h.clock.advance(0);
    assert.equal(doc().text, "one");
    assert.equal(doc().conflict, false);
  });

  test("a deleted file keeps its document and leaves the file list", async () => {
    await openScene("one");
    h.bridge.remove(storyPath);
    await h.clock.advance(500);
    assert.equal(doc().text, "one");
    assert.ok(!state().files.some((file) => file.path === storyPath));
  });
});

describe("a change while the document has unsaved edits", () => {
  test("a different text on disk is a conflict: autosave stops and both versions are kept", async () => {
    await openScene("one");
    state().setText(storyPath, "mine");
    h.bridge.edit(storyPath, "theirs");
    const reports: {failed: string[]; conflicts: string[]}[] = [];
    const stop = onSaveProblems((problems) => void reports.push(problems));
    let heard = 0;
    const unlisten = onExternalChange(() => void (heard += 1));
    await h.clock.advance(60_000);
    stop();
    unlisten();
    assert.equal(doc().conflict, true);
    assert.equal(doc().disk, "theirs");
    assert.equal(doc().text, "mine");
    assert.equal(writes(), 0, "the debounced save was cancelled");
    assert.equal(h.bridge.text(storyPath), "theirs");
    assert.deepEqual(reports.at(-1), {failed: [], conflicts: [storyPath]});
    assert.equal(heard, 1);
  });

  test("a conflict also stops the retry of a failed save", async () => {
    await openScene("one");
    h.bridge.failUntilStopped("fs.write", {code: "EPERM"});
    state().setText(storyPath, "mine", {immediate: true});
    await h.clock.advance(0);
    assert.ok(doc().error);
    h.bridge.calls.length = 0;
    h.bridge.edit(storyPath, "theirs");
    await h.clock.advance(120_000);
    assert.equal(writes(), 0);
    assert.equal(doc().conflict, true);
  });

  test("the disk catching up with the editor marks the text saved", async () => {
    await openScene("one");
    state().setText(storyPath, "same");
    h.bridge.edit(storyPath, "same");
    await h.clock.advance(60_000);
    assert.equal(doc().saved, "same");
    assert.equal(doc().conflict, false);
    assert.equal(writes(), 0, "no write is needed");
  });

  test("a failed save whose text then appears on disk stops failing", async () => {
    await openScene("one");
    h.bridge.failUntilStopped("fs.write", {code: "EPERM"});
    state().setText(storyPath, "mine", {immediate: true});
    await h.clock.advance(0);
    assert.ok(doc().error);
    const reports: {failed: string[]; conflicts: string[]}[] = [];
    const stop = onSaveProblems((problems) => void reports.push(problems));
    h.bridge.edit(storyPath, "mine");
    await h.clock.advance(0);
    stop();
    assert.equal(doc().error, null);
    assert.deepEqual(reports.at(-1), {failed: [], conflicts: []});
  });

  test("undoing the outside change lets the edits be saved again", async () => {
    await openScene("one");
    state().setText(storyPath, "mine");
    h.bridge.edit(storyPath, "theirs");
    await h.clock.advance(0);
    assert.equal(doc().conflict, true);
    h.bridge.edit(storyPath, "one"); // back to what the document last read
    await h.clock.advance(0);
    assert.equal(doc().conflict, false);
    assert.equal(doc().disk, undefined);
    await h.clock.advance(5000);
    assert.equal(h.bridge.text(storyPath), "mine");
  });

  test("a second outside change updates what the conflict compares against", async () => {
    await openScene("one");
    state().setText(storyPath, "mine");
    h.bridge.edit(storyPath, "theirs");
    await h.clock.advance(0);
    h.bridge.edit(storyPath, "theirs again");
    await h.clock.advance(0);
    assert.equal(doc().conflict, true);
    assert.equal(doc().disk, "theirs again");
  });

  test("text an editor is still holding counts as unsaved edits, not as something to replace", async () => {
    await openScene("one");
    // The line editor types "held" but has not handed it over yet.
    const stop = registerPendingEdits(() => state().setText(storyPath, "held"));
    h.bridge.edit(storyPath, "theirs");
    await h.clock.advance(0);
    stop();
    assert.equal(doc().text, "held", "not replaced by the file");
    assert.equal(doc().conflict, true);
    assert.equal(h.bridge.text(storyPath), "theirs");
  });
});

describe("the Studio's own writes", () => {
  test("coming back as change events are not outside changes", async () => {
    await openScene("one");
    let heard = 0;
    const stop = onExternalChange(() => void (heard += 1));
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(100);
    stop();
    assert.equal(heard, 0);
    assert.equal(doc().text, "two");
    assert.equal(reads(storyPath), 0, "the file was not even read again");
    assert.equal(doc().conflict, false);
  });

  test("do not make the project reload or the story identities sync again", async () => {
    await openScene("one");
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(100);
    assert.equal(h.bridge.callsTo("story.syncIds").length, 1, "once, by the save");
    assert.equal(h.bridge.callsTo("fs.list").length, 0);
  });

  test("an event that arrives before the write's reply is not a conflict either", async () => {
    await openScene("one");
    h.bridge.echoTiming = "before";
    h.bridge.latency("fs.write", 200);
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(1000);
    assert.equal(doc().conflict, false);
    assert.equal(doc().text, "two");
    assert.equal(doc().saved, "two");
  });

  test("an event for a write in flight, while newer text was typed, keeps the newer text", async () => {
    await openScene("one");
    h.bridge.echoTiming = "before";
    h.bridge.latency("fs.write", 500);
    state().setText(storyPath, "A", {immediate: true});
    await h.clock.advance(100);
    state().setText(storyPath, "B", {immediate: true});
    await h.clock.advance(5000);
    assert.equal(doc().conflict, false);
    assert.equal(doc().text, "B");
    assert.equal(h.bridge.text(storyPath), "B");
    assert.deepEqual(h.bridge.writes.map((write) => write.text), ["A", "B"]);
  });

  test("the sidecar the identity sync writes is not an outside change", async () => {
    await openScene("one");
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(0);
    const calls = h.bridge.calls.length;
    h.bridge.emitChange(`${storyPath}.pxids.json`, true);
    await h.clock.advance(1000);
    assert.equal(h.bridge.calls.slice(calls).filter((call) => call.method === "fs.list").length, 0, "no reload for it");
  });

  test("an outside edit right after a save is not read (the conflict is caught by the next write instead)", async () => {
    await openScene("one");
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(100);
    h.bridge.edit(storyPath, "theirs"); // within 1.5 s of our write
    await h.clock.advance(0);
    assert.equal(doc().text, "two", "unnoticed for now");
    state().setText(storyPath, "three", {immediate: true});
    await h.clock.advance(0);
    assert.equal(doc().conflict, true, "but never overwritten");
    assert.equal(h.bridge.text(storyPath), "theirs");
  });

  test("an outside edit after that moment is heard", async () => {
    await openScene("one");
    state().setText(storyPath, "two", {immediate: true});
    await h.clock.advance(pastSelfWrite);
    h.bridge.edit(storyPath, "theirs");
    await h.clock.advance(0);
    assert.equal(doc().text, "theirs");
  });
});

describe("temporary files and other noise", () => {
  test("an atomic write's temporary files change nothing", async () => {
    await openScene("one");
    const before = state().editedAt;
    const revision = state().revision;
    for (const name of ["x.json.pxtmp", "Story/main.pxstory.123.ab12.tmp", "a.9.z.tmp"]) {
      h.bridge.emitChange(`${h.root}/${name}`, true);
      h.bridge.emitChange(`${h.root}/${name}`, false);
    }
    await h.clock.advance(2000);
    assert.equal(state().editedAt, before);
    assert.equal(state().revision, revision);
    assert.equal(h.bridge.callsTo("fs.list").length, 0);
    assert.equal(h.bridge.callsTo("fs.stat").length, 0);
  });

  test("a file ending in .tmp that is not an atomic write's temporary is a real file", async () => {
    await openScene("one");
    h.bridge.edit(`${h.root}/notes.tmp`, "hi");
    await h.clock.advance(500);
    assert.ok(state().files.some((file) => file.path === `${h.root}/notes.tmp`));
  });

  test("events for another root are ignored", async () => {
    await openScene("one");
    h.bridge.watches.set("stray", "/elsewhere");
    h.bridge.seed("/elsewhere/Story/main.pxstory", "x");
    h.bridge.emitChange(storyPath, true);
    h.bridge.watches.delete("stray");
    const {FakeEventSource} = await import("../support/fake-bridge.ts");
    FakeEventSource.dispatch("fs.change", {root: "/elsewhere", path: storyPath, exists: true});
    h.bridge.seed(storyPath, "changed, silently");
    FakeEventSource.dispatch("fs.change", {root: "/elsewhere", path: storyPath, exists: true});
    await h.clock.advance(1000);
    assert.equal(doc().text, "one");
  });

  test("editedAt moves for a project file but not for build output or tool folders", async () => {
    await openScene("one");
    await h.clock.advance(10);
    let at = state().editedAt;
    for (const generated of ["dist/index.html", "out/game.js", "release/game.zip", ".git/index", "node_modules/x/y.js", "Tools/.prismatix-cache/a.json"]) {
      h.bridge.edit(`${h.root}/${generated}`, "x");
      await h.clock.advance(10);
      assert.equal(state().editedAt, at, `${generated} is not a project edit`);
    }
    h.bridge.edit(`${h.root}/Assets/new.txt`, "x");
    await h.clock.advance(10);
    assert.ok(state().editedAt > at);
    at = state().editedAt;
  });

  test("a story edited elsewhere gets its identity sidecar brought in step", async () => {
    await openScene("one");
    h.bridge.edit(storyPath, "two");
    await h.clock.advance(0);
    assert.deepEqual(h.bridge.callsTo("story.syncIds").map((call) => call.params.path), [storyPath]);
  });

  test("a story that is not open is synced too (git changed it)", async () => {
    await openScene("one", {"Story/other.pxstory": "x"});
    h.bridge.edit(`${h.root}/Story/other.pxstory`, "y");
    await h.clock.advance(0);
    assert.deepEqual(h.bridge.callsTo("story.syncIds").map((call) => call.params.path), [`${h.root}/Story/other.pxstory`]);
  });
});

describe("the file list follows changes", () => {
  const list = () => state().files.map((file) => file.path);

  test("new files in known folders are added without listing the project", async () => {
    await openScene("one", {"Assets/a.png": "x"});
    const revision = state().revision;
    h.bridge.edit(`${h.root}/Assets/b.png`, "yy");
    h.bridge.edit(`${h.root}/Assets/c.png`, "zzz");
    await h.clock.advance(300);
    assert.ok(list().includes(`${h.root}/Assets/b.png`) && list().includes(`${h.root}/Assets/c.png`));
    assert.equal(h.bridge.callsTo("fs.list").length, 0);
    assert.equal(state().revision, revision + 1, "changes arriving together are one update");
  });

  test("changes wait 250 ms for more", async () => {
    await openScene("one", {"Assets/a.png": "x"});
    h.bridge.edit(`${h.root}/Assets/b.png`, "yy");
    await h.clock.advance(200);
    assert.ok(!list().includes(`${h.root}/Assets/b.png`));
    h.bridge.edit(`${h.root}/Assets/c.png`, "zzz");
    await h.clock.advance(200);
    assert.ok(!list().includes(`${h.root}/Assets/b.png`), "the wait restarted");
    await h.clock.advance(60);
    assert.ok(list().includes(`${h.root}/Assets/b.png`));
  });

  test("a changed file gets its new size and time", async () => {
    await openScene("one", {"Assets/a.png": "x"});
    h.bridge.edit(`${h.root}/Assets/a.png`, "xxxxx");
    await h.clock.advance(300);
    const entry = state().files.find((file) => file.path === `${h.root}/Assets/a.png`)!;
    assert.equal(entry.size, 5);
    assert.equal(entry.mtime, h.bridge.files.get(entry.path)!.mtime);
  });

  test("a file removed leaves the list", async () => {
    await openScene("one", {"Assets/a.png": "x", "Assets/b.png": "y"});
    h.bridge.remove(`${h.root}/Assets/a.png`);
    await h.clock.advance(300);
    assert.ok(!list().includes(`${h.root}/Assets/a.png`));
    assert.ok(list().includes(`${h.root}/Assets/b.png`));
    assert.equal(h.bridge.callsTo("fs.list").length, 0);
  });

  test("a removed folder takes its contents with it", async () => {
    await openScene("one", {"Assets/sub/a.png": "x", "Assets/sub/deep/b.png": "y", "Assets/keep.png": "z"});
    for (const path of [`${h.root}/Assets/sub/a.png`, `${h.root}/Assets/sub/deep/b.png`]) h.bridge.files.delete(path);
    h.bridge.directories.delete(`${h.root}/Assets/sub`);
    h.bridge.directories.delete(`${h.root}/Assets/sub/deep`);
    h.bridge.emitChange(`${h.root}/Assets/sub`, false);
    await h.clock.advance(300);
    assert.ok(!list().some((path) => path.includes("/Assets/sub")));
    assert.ok(list().includes(`${h.root}/Assets/keep.png`));
  });

  test("a new folder lists the project again", async () => {
    await openScene("one");
    h.bridge.directories.add(`${h.root}/Fresh`);
    h.bridge.emitChange(`${h.root}/Fresh`, true);
    await h.clock.advance(300);
    assert.equal(h.bridge.callsTo("fs.list").length, 1);
    assert.ok(list().includes(`${h.root}/Fresh`));
  });

  test("a file in a folder the list lacks lists the project again", async () => {
    await openScene("one");
    h.bridge.edit(`${h.root}/New/Deeper/a.png`, "x");
    await h.clock.advance(300);
    assert.equal(h.bridge.callsTo("fs.list").length, 1);
    assert.ok(list().includes(`${h.root}/New/Deeper/a.png`));
  });

  test("up to 64 changes are patched one by one", async () => {
    await openScene("one", {"Assets/a.png": "x"});
    for (let i = 0; i < 64; i += 1) h.bridge.edit(`${h.root}/Assets/f${i}.png`, "x");
    await h.clock.advance(300);
    assert.equal(h.bridge.callsTo("fs.list").length, 0);
    assert.equal(h.bridge.callsTo("fs.stat").length, 64);
    assert.equal(list().filter((path) => path.includes("/Assets/f")).length, 64);
  });

  test("more than 64 at once (a git checkout) list the project again instead", async () => {
    await openScene("one", {"Assets/a.png": "x"});
    for (let i = 0; i < 65; i += 1) h.bridge.edit(`${h.root}/Assets/f${i}.png`, "x");
    await h.clock.advance(300);
    assert.equal(h.bridge.callsTo("fs.list").length, 1);
    assert.equal(h.bridge.callsTo("fs.stat").length, 0, "no per-file stat");
    assert.equal(list().filter((path) => path.includes("/Assets/f")).length, 65);
  });

  test("a manifest, character or index change reloads the project; so does any .json", async () => {
    await openScene("one");
    for (const path of ["prismatix.json", "Cast/a.pxcharacter", "Story/story.pxindex", "x.pxproject", "Data/table.json"]) {
      const revision = state().revision;
      h.bridge.calls.length = 0;
      h.bridge.edit(`${h.root}/${path}`, JSON.stringify({displayName: "A", chapters: [], scenes: [], touched: path}));
      await h.clock.advance(300);
      assert.ok(state().revision > revision, `${path} bumps the revision`);
      assert.ok(h.bridge.callsTo("fs.list").length >= 1, `${path} lists the project`);
    }
  });

  test("an outside edit of the manifest shows in the store", async () => {
    await openScene("one");
    h.bridge.edit(manifestPath, JSON.stringify({name: "Renamed outside", defaultLocale: "en"}));
    await h.clock.advance(300);
    assert.equal(state().manifest?.name, "Renamed outside");
  });

  test("hidden and ignored paths never enter the list", async () => {
    await openScene("one");
    for (const path of [".git/config", "node_modules/p/x.js", "dist/a.js", ".hidden/x", "Story/main.pxstory.pxtmp"]) h.bridge.edit(`${h.root}/${path}`, "x");
    await h.clock.advance(300);
    assert.ok(!list().some((path) => /\.git|node_modules|\/dist\/|\.hidden|pxtmp/u.test(path)), list().join("\n"));
  });

  test("a patch for a project that closed meanwhile is dropped", async () => {
    await openScene("one", {"Assets/a.png": "x"});
    h.bridge.latency("fs.stat", 100);
    h.bridge.edit(`${h.root}/Assets/b.png`, "y");
    await h.clock.advance(300);
    state().close();
    await h.clock.advance(1000);
    assert.deepEqual(state().files, []);
  });
});

describe("the watch coming back after it was lost", () => {
  test("changes made meanwhile are taken in: open documents and the file list", async () => {
    await openScene("one");
    // Changed while nothing was watching: no change events.
    h.bridge.seed(storyPath, "edited while unwatched");
    h.bridge.seed(`${h.root}/Assets/new.png`, "x");
    FakeEventSource.dispatch("fs.watchState", {root: h.root, state: "restored"});
    await h.clock.advance(500);
    assert.equal(doc().text, "edited while unwatched");
    assert.equal(doc().conflict, false);
    assert.ok(state().files.some((file) => file.path === `${h.root}/Assets/new.png`));
  });

  test("another project's watch coming back changes nothing here", async () => {
    await openScene("one");
    h.bridge.seed(storyPath, "edited while unwatched");
    FakeEventSource.dispatch("fs.watchState", {root: "/elsewhere", state: "restored"});
    await h.clock.advance(500);
    assert.equal(doc().text, "one");
  });
});
