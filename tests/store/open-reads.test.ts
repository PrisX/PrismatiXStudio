// How opening a project reads it (src/lib/project/store.ts, load-texts.ts):
// the listing runs beside the manifest and index reads, the CLI is located
// meanwhile, and views asking for the same Story files share one read.
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {manifestPath, setupHarness, useProject} from "../support/project-harness.ts";
import {settle} from "../support/fake-clock.ts";
import {loadTexts} from "../../src/lib/project/load-texts.ts";
import {scanProject} from "../../src/workspaces/story/scan.ts";

const h = setupHarness();
const state = () => useProject.getState();

/** A project with `count` scenes in a story index. */
function sceneProject(count: number) {
  const ids = Array.from({length: count}, (_, at) => `s${at}`);
  const files: Record<string, string> = {
    "Story/story.pxindex": JSON.stringify({
      entryScene: "s0",
      chapters: [{id: "c1", title: "One", scenes: ids}],
      scenes: ids.map((id) => ({id, title: id, sources: {en: `Story/en/${id}.pxstory`}})),
    }),
  };
  for (const id of ids) files[`Story/en/${id}.pxstory`] = `*start\n${id} says hello\n[var ${id}_seen=false]\n`;
  h.project(files, {name: "Big", defaultLocale: "en"});
  return ids.map((id) => h.abs(`Story/en/${id}.pxstory`));
}

/** The paths every fs.readMany call asked for, in order. */
const readManyPaths = () => h.bridge.callsTo("fs.readMany").flatMap((call) => call.params.paths as string[]);

describe("opening", () => {
  test("lists the project while the manifest and index are read, and locates the CLI meanwhile", async () => {
    sceneProject(3);
    for (const method of ["fs.list", "fs.read", "cli.locate"]) h.bridge.latency(method, 100);
    const opening = state().open(h.root);
    await h.clock.advance(1000);
    await opening;
    const at = (method: string, path?: string) => h.bridge.callsTo(method).find((call) => path === undefined || call.params.path === path)!.at;
    const start = at("project.detect");
    assert.equal(at("fs.list") - start, 0, "the listing starts at once");
    assert.equal(at("cli.locate") - start, 0, "so does finding the CLI");
    assert.equal(at("fs.read", manifestPath) - start, 0);
    assert.equal(at("fs.read", h.abs("Story/story.pxindex")) - start, 100, "the index is read as soon as the manifest names it, not after the listing");
    assert.deepEqual(state().scenes.map((scene) => scene.id), ["s0", "s1", "s2"]);
    assert.equal(state().loading, false);
    assert.equal(state().cliSource, "project");
  });

  test("an index the listing does not have is not used, even when it could be read", async () => {
    sceneProject(2);
    // The listing leaves it out (a file being replaced, say): the project opens without an index.
    h.bridge.handle("fs.list", () => [{path: manifestPath, name: "prismatix.json", kind: "file", size: 1, mtime: 1}]);
    await h.open();
    assert.equal(state().storyIndex, null);
  });

  test("an index listed twice in the chapters, or a scene described twice, still gives each scene once", async () => {
    h.project({
      "Story/story.pxindex": JSON.stringify({
        entryScene: "a",
        chapters: [{id: "c1", scenes: ["a", "b"]}],
        scenes: [
          {id: "a", title: "First A", sources: {en: "Story/a.pxstory"}},
          {id: "b", sources: {en: "Story/b.pxstory"}},
          {id: "c", sources: {en: "Story/c.pxstory"}},
          {id: "c", title: "Second C", sources: {en: "Story/c2.pxstory"}},
          {id: "a", title: "Second A", sources: {en: "Story/a2.pxstory"}},
        ],
      }),
    });
    await h.open();
    assert.deepEqual(state().scenes.map((scene) => [scene.id, scene.title, scene.path.slice(h.root.length + 1)]), [
      ["a", "First A", "Story/a.pxstory"],
      ["b", "b", "Story/b.pxstory"],
      ["c", "c", "Story/c.pxstory"],
    ]);
  });
});

describe("reading many Story files", () => {
  test("views asking for the same files while they are read share the read", async () => {
    const paths = sceneProject(200);
    await h.open();
    h.bridge.latency("fs.readMany", 30);
    // The macro catalog (every story), Flow (the scenes) and Cast all ask at once.
    const all = loadTexts(paths);
    const scenes = loadTexts(paths.slice(0, 150));
    const some = loadTexts([...paths.slice(100), h.abs("Story/en/none.pxstory")]);
    await h.clock.advance(1000);
    const [, , missing] = await Promise.all([all, scenes, some]);
    const read = readManyPaths();
    assert.equal(read.length, new Set(read).size, "no file is read twice");
    assert.equal(read.length, 201);
    assert.deepEqual([...missing], [h.abs("Story/en/none.pxstory")]);
    for (const path of paths) assert.ok(state().documents[path], path);
  });

  test("a few batches are read at a time", async () => {
    const paths = sceneProject(300);
    await h.open();
    h.bridge.latency("fs.readMany", 50);
    const reading = loadTexts(paths);
    await h.clock.advance(0);
    await settle();
    assert.equal(h.bridge.callsTo("fs.readMany").length, 3, "three batches start together");
    await h.clock.advance(50);
    await settle();
    assert.equal(h.bridge.callsTo("fs.readMany").length, 6);
    await h.clock.advance(1000);
    await reading;
    assert.equal(h.bridge.callsTo("fs.readMany").length, Math.ceil(300 / 48));
  });

  test("files another view gave up reading are read by the view still waiting for them", async () => {
    const paths = sceneProject(300);
    await h.open();
    h.bridge.latency("fs.readMany", 50);
    let stop = false;
    const first = loadTexts(paths, () => stop);
    const second = loadTexts(paths);
    await h.clock.advance(0);
    await settle();
    stop = true;
    await h.clock.advance(1000);
    const [, missing] = await Promise.all([first, second]);
    assert.equal(missing.size, 0);
    for (const path of paths) assert.ok(state().documents[path], path);
    const read = readManyPaths();
    assert.equal(read.length, new Set(read).size, "still no file read twice");
  });

  test("texts read for a project that has closed are dropped, and not read again for the next one", async () => {
    const paths = sceneProject(150);
    await h.open();
    h.bridge.latency("fs.readMany", 50);
    const reading = loadTexts(paths);
    const waiting = loadTexts(paths);
    await h.clock.advance(0);
    await settle();
    state().close();
    await h.clock.advance(1000);
    await Promise.all([reading, waiting]);
    assert.deepEqual(state().documents, {});
    assert.ok(h.bridge.callsTo("fs.readMany").length <= 3, "the batches not started are not read");
  });

  test("the Story scan reads through the store and shares a read under way", async () => {
    const paths = sceneProject(100);
    await h.open();
    h.bridge.latency("fs.readMany", 30);
    const reading = loadTexts(paths);
    const scanning = scanProject();
    await h.clock.advance(1000);
    const [, scan] = await Promise.all([reading, scanning]);
    assert.equal(readManyPaths().length, 100, "every scene read once");
    assert.equal(scan.labels.size, 100);
    assert.deepEqual(scan.variables.slice(0, 2).map((variable) => variable.name), ["s0_seen", "s1_seen"]);
    // Nothing changed: the next scan is the cached one.
    assert.equal(await scanProject(), scan);
  });
});
