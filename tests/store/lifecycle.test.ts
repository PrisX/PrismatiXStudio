// The project store's open / reload / close lifecycle and its batched reads
// (src/lib/project/store.ts), against a fake bridge (tests/support).
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {manifestPath, setupHarness, storyPath, useProject} from "../support/project-harness.ts";
import {lastProject} from "../../src/lib/project/store.ts";

const h = setupHarness();
const state = () => useProject.getState();

describe("open", () => {
  test("loads the manifest, the file list, the scenes and the default locale", async () => {
    h.project({"Story/main.pxstory": "hello", "Assets/a.png": "x"}, {name: "Demo", defaultLocale: "en", supportedLocales: ["zh-TW"]});
    await h.open();
    assert.equal(state().root, h.root);
    assert.equal(state().manifestPath, manifestPath);
    assert.equal(state().manifestKind, "prismatix.json");
    assert.equal(state().manifest?.name, "Demo");
    assert.deepEqual(state().locales, ["en", "zh-TW"]);
    assert.deepEqual(state().files.filter((file) => file.kind === "file").map((file) => file.path), [`${h.root}/Assets/a.png`, storyPath, manifestPath]);
    assert.deepEqual(state().scenes.map((scene) => [scene.id, scene.path]), [["main", storyPath]]);
    assert.equal(state().loading, false);
    assert.equal(state().cliSource, "project");
    assert.ok(state().revision >= 1);
  });

  test("starts watching the project and remembers it for the next launch", async () => {
    h.project();
    await h.open();
    assert.deepEqual([...h.bridge.watches.values()], [h.root]);
    assert.equal(lastProject(), h.root);
    const recent = h.bridge.settings.recentProjects as {root: string; name: string}[];
    assert.deepEqual(recent.map((item) => [item.root, item.name]), [[h.root, "Test Game"]]);
  });

  test("keeps the recent list free of duplicates, newest first, and at twelve", async () => {
    h.bridge.settings = {
      theme: "dark",
      recentProjects: [{root: "/a", name: "a", opened: 1}, {root: h.root, name: "old", opened: 2}, ...Array.from({length: 14}, (_, i) => ({root: `/p${i}`, name: `p${i}`, opened: 3}))],
    };
    h.project();
    await h.open();
    const recent = h.bridge.settings.recentProjects as {root: string}[];
    assert.equal(recent[0]!.root, h.root);
    assert.equal(recent.length, 12);
    assert.equal(recent.filter((item) => item.root === h.root).length, 1);
    assert.equal(h.bridge.settings.theme, "dark", "the other settings are kept");
  });

  test("a failure to record the recent project does not fail the open", async () => {
    h.project();
    h.bridge.failUntilStopped("settings.write", {code: "EPERM"});
    await h.open();
    assert.equal(state().root, h.root);
  });

  test("a folder that is not a project is refused and changes nothing", async () => {
    await assert.rejects(state().open("/nowhere"), /not-a-project/u);
    assert.equal(state().root, null);
    assert.equal(h.bridge.watches.size, 0);
  });

  test("runs validation: its diagnostics land in the store with absolute file paths", async () => {
    h.project();
    h.bridge.handle("cli.exec", () => ({
      code: 1, stdout: "", stderr: "",
      records: [
        {severity: "error", code: "PX1", message: "bad", span: {path: "Story/main.pxstory", start: {line: 3, column: 4}, end: {line: 3, column: 9}}},
        {severity: "warning", code: "PX2", message: "meh", path: "Assets/x.png"},
        {severity: "information", code: "PX3", message: "fyi"},
        {valid: false},
      ],
    }));
    await h.open();
    assert.equal(state().validation.state, "done");
    assert.equal(state().validation.valid, false);
    assert.deepEqual(state().diagnostics.map((item) => [item.code, item.file, item.line, item.column]), [
      ["PX1", storyPath, 3, 4],
      ["PX2", `${h.root}/Assets/x.png`, undefined, undefined],
    ]);
  });

  test("opening another project closes the first: documents, watch and last-project key move on", async () => {
    h.project({"Story/main.pxstory": "one"});
    await h.open();
    await h.load(storyPath);
    h.bridge.seed("/other/prismatix.json", JSON.stringify({name: "Other"}));
    await state().open("/other");
    await h.clock.advance(20);
    assert.equal(state().root, "/other");
    assert.deepEqual(state().documents, {});
    assert.deepEqual([...h.bridge.watches.values()], ["/other"]);
    assert.equal(lastProject(), "/other");
  });
});

describe("close", () => {
  test("forgets the project, stops watching and no longer reopens it on launch", async () => {
    h.project({"Story/main.pxstory": "one"});
    await h.open();
    await h.load(storyPath);
    state().close();
    assert.equal(state().root, null);
    assert.deepEqual(state().documents, {});
    assert.deepEqual(state().files, []);
    assert.equal(state().validation.state, "idle");
    await h.clock.advance(0);
    assert.equal(h.bridge.watches.size, 0);
    assert.equal(lastProject(), null);
  });

  test("keepLast leaves the launch-time project in place", async () => {
    h.project();
    await h.open();
    state().close({keepLast: true});
    assert.equal(lastProject(), h.root);
  });

  test("an edit waiting to be saved is dropped, never written afterwards", async () => {
    h.project({"Story/main.pxstory": "one"});
    await h.open();
    await h.load(storyPath);
    state().setText(storyPath, "two");
    state().close();
    await h.clock.advance(10_000);
    assert.equal(h.bridge.text(storyPath), "one");
    assert.equal(h.bridge.writes.length, 0);
  });

  test("change events after close are ignored", async () => {
    h.project({"Story/main.pxstory": "one"});
    await h.open();
    await h.load(storyPath);
    state().close();
    h.bridge.edit(storyPath, "outside");
    await h.clock.advance(1000);
    assert.equal(state().root, null);
    assert.deepEqual(state().documents, {});
  });

  test("a read that finished but waits for its batch does not land after the project closed", async () => {
    h.project({"Story/main.pxstory": "one"});
    await h.open();
    const read = state().loadText(storyPath);
    await h.clock.advance(1); // fs.read and fs.stat are done, the batch (16 ms) has not flushed
    state().close();
    await h.clock.advance(100);
    await read;
    assert.deepEqual(state().documents, {});
  });
});

describe("closing while the project is still opening", () => {
  test("the closed project is not remembered, watched or left open", async () => {
    h.project({"Story/main.pxstory": "one"});
    h.bridge.latency("cli.locate", 100);
    const opening = state().open(h.root);
    await h.clock.advance(50);
    state().close();
    await h.clock.advance(500);
    await opening;
    assert.equal(state().root, null, "stays closed");
    assert.equal(lastProject(), null, "not reopened at the next launch");
    assert.equal(h.bridge.watches.size, 0, "nothing keeps watching");
    assert.equal(state().cliSource, null);
    assert.equal(state().loading, false);
  });
});


describe("reload racing close", () => {
  test("a reload in flight when the project closes does not fill the closed store", async () => {
    h.project({"Story/main.pxstory": "one"});
    await h.open();
    h.bridge.latency("fs.list", 50);
    const reloading = state().reload();
    await h.clock.advance(10);
    state().close();
    await h.clock.advance(100);
    await reloading;
    assert.equal(state().root, null);
    assert.equal(state().manifest, null);
    assert.deepEqual(state().files, []);
    assert.deepEqual(state().scenes, []);
  });

  test("a file list in flight when the project closes does not fill the closed store", async () => {
    h.project({"Story/main.pxstory": "one"});
    await h.open();
    h.bridge.latency("fs.list", 50);
    const refreshing = state().refreshFiles();
    await h.clock.advance(10);
    state().close();
    await h.clock.advance(100);
    await refreshing;
    assert.deepEqual(state().files, []);
  });
});

describe("reload", () => {
  test("reads the manifest, files, characters and story index again", async () => {
    h.project({"Story/main.pxstory": "one"}, {name: "A", defaultLocale: "en"});
    await h.open();
    const before = state().revision;
    h.bridge.seed(manifestPath, JSON.stringify({name: "B", defaultLocale: "en"}));
    h.bridge.seed(`${h.root}/Cast/hero.pxcharacter`, JSON.stringify({displayName: "Hero", aliases: ["hero"]}));
    await state().reload();
    assert.equal(state().manifest?.name, "B");
    assert.equal(state().revision, before + 1);
    assert.deepEqual(state().characters.map((item) => [item.alias, item.displayName]), [["hero", "Hero"]]);
  });

  test("a story index orders the scenes by chapter and keeps unplaced ones last", async () => {
    h.project({
      "Story/story.pxindex": JSON.stringify({
        chapters: [{id: "c1", scenes: ["b"]}],
        scenes: [{id: "a", sources: {en: "Story/a.pxstory"}}, {id: "b", title: "Bee", sources: {en: "Story/b.pxstory", "zh-TW": "Story/b.zh.pxstory"}}],
      }),
    });
    await h.open();
    assert.deepEqual(state().scenes.map((scene) => [scene.id, scene.title, scene.chapterId, scene.path]), [
      ["b", "Bee", "c1", `${h.root}/Story/b.pxstory`],
      ["a", "a", null, `${h.root}/Story/a.pxstory`],
    ]);
  });

  test("a story index missing its chapters, scenes or sources still opens the project", async () => {
    h.project({"Story/story.pxindex": "{}", "Story/main.pxstory": "x"});
    await h.open();
    assert.equal(state().root, h.root);
    assert.deepEqual(state().scenes, []);
    h.bridge.seed(`${h.root}/Story/story.pxindex`, JSON.stringify({scenes: [{id: "a"}], chapters: [{id: "c", scenes: ["a"]}, {id: "d"}]}));
    await state().reload();
    assert.deepEqual(state().scenes.map((scene) => [scene.id, scene.chapterId, scene.path]), [["a", "c", ""]]);
  });

  test("an unreadable manifest falls back to defaults rather than failing", async () => {
    h.project({"Story/main.pxstory": "one"});
    h.bridge.seed(manifestPath, "{ not json");
    await h.open();
    assert.deepEqual(state().manifest, {});
    assert.deepEqual(state().locales, ["zh-TW"]);
  });

  test("a character file that does not parse is listed with its error", async () => {
    h.project({"Cast/bad.pxcharacter": "{"});
    await h.open();
    const bad = state().characters.find((item) => item.path.endsWith("bad.pxcharacter"));
    assert.equal(bad?.doc, null);
    assert.ok(bad?.error);
  });

  test("a character the manifest declares but whose file is gone is listed as missing", async () => {
    h.project({}, {name: "A", characters: [{source: "Cast/gone.pxcharacter", alias: "gone", displayName: "Gone"}]});
    await h.open();
    assert.deepEqual(state().characters.map((item) => [item.alias, item.error]), [["gone", "missing"]]);
  });

  test("does nothing without an open project", async () => {
    await state().reload();
    await state().refreshFiles();
    assert.equal(state().revision, 0);
    assert.equal(h.bridge.calls.length, 0);
  });
});

describe("loadText", () => {
  const reads = (path: string) => h.bridge.callsTo("fs.read").filter((call) => call.params.path === path).length;

  test("reads a file into the store once and serves later reads from it", async () => {
    h.project({"Story/main.pxstory": "one"});
    await h.open();
    assert.equal(await h.load(storyPath), "one");
    assert.equal(reads(storyPath), 1);
    h.bridge.seed(storyPath, "changed behind our back");
    assert.equal(await h.load(storyPath), "one", "the store's copy is the document");
    assert.equal(reads(storyPath), 1);
    const document = h.doc("Story/main.pxstory");
    assert.deepEqual({...document, mtime: 0}, {text: "one", saved: "one", mtime: 0, saving: false, conflict: false, onDisk: true});
    assert.ok(document!.mtime > 0, "with the file's modification time");
  });

  test("reads asked for together share one store update", async () => {
    const names = Array.from({length: 40}, (_, index) => `Story/s${index}.pxstory`);
    h.project(Object.fromEntries(names.map((name) => [name, `text ${name}`])));
    await h.open();
    let updates = 0;
    let seen = 0;
    const stop = useProject.subscribe((next, previous) => {
      if (next.documents !== previous.documents) {
        updates += 1;
        seen = Object.keys(next.documents).length;
      }
    });
    const pending = names.map((name) => state().loadText(`${h.root}/${name}`));
    await h.clock.advance(20);
    const texts = await Promise.all(pending);
    stop();
    assert.equal(texts[7], "text Story/s7.pxstory");
    assert.equal(updates, 1);
    assert.equal(seen, 40);
  });

  test("two reads of the same file at once share one read", async () => {
    h.project({"Story/main.pxstory": "one"});
    await h.open();
    const pending = [state().loadText(storyPath), state().loadText(storyPath)];
    await h.clock.advance(20);
    const [a, b] = await Promise.all(pending);
    assert.deepEqual([a, b], ["one", "one"]);
    assert.equal(reads(storyPath), 1);
  });

  test("reads spread over time make a batch each", async () => {
    h.project({"Story/a.pxstory": "a", "Story/b.pxstory": "b"});
    await h.open();
    let updates = 0;
    const stop = useProject.subscribe((next, previous) => void (next.documents !== previous.documents && (updates += 1)));
    await h.load(`${h.root}/Story/a.pxstory`);
    await h.load(`${h.root}/Story/b.pxstory`);
    stop();
    assert.equal(updates, 2);
  });

  test("a document edited while its read waited for the batch keeps the edit", async () => {
    h.project({"Story/main.pxstory": "one"});
    await h.open();
    const read = state().loadText(storyPath);
    await h.clock.advance(1); // fs.read and fs.stat are done, the batch has not flushed
    state().setText(storyPath, "typed meanwhile");
    await h.clock.advance(20);
    assert.equal(await read, "typed meanwhile");
    assert.equal(h.doc("Story/main.pxstory")?.text, "typed meanwhile");
  });

  test("a missing file rejects and leaves no document behind", async () => {
    h.project();
    await h.open();
    const missing = assert.rejects(state().loadText(`${h.root}/Story/none.pxstory`), /ENOENT/u);
    await h.clock.advance(20);
    await missing;
    assert.equal(h.doc("Story/none.pxstory"), undefined);
    h.bridge.seed(`${h.root}/Story/none.pxstory`, "now here");
    assert.equal(await h.load(`${h.root}/Story/none.pxstory`), "now here", "a later read tries again");
  });
});
