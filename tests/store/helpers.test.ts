// The store's path helpers, loadJson and its behaviour without browser
// storage (src/lib/project/store.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {setupHarness, storyPath, useProject} from "../support/project-harness.ts";
import {basename, dirname, extension, join, lastProject, loadJson, relative, stem} from "../../src/lib/project/store.ts";

const h = setupHarness();

describe("path helpers", () => {
  test("join drops empty parts, turns backslashes into slashes and squeezes doubles", () => {
    assert.equal(join("a", "", "b\\c", "/d"), "a/b/c/d");
    assert.equal(join("C:\\proj", "Story\\x.pxstory"), "C:/proj/Story/x.pxstory");
  });

  test("relative strips the root only at a folder boundary", () => {
    assert.equal(relative("/p", "/p/a/b.txt"), "a/b.txt");
    assert.equal(relative("/p", "/p2/a.txt"), "/p2/a.txt");
    assert.equal(relative("C:/p", "C:\\p\\a.txt"), "a.txt");
  });

  test("basename, stem, dirname and extension", () => {
    assert.equal(basename("/p/a/b.tar.gz"), "b.tar.gz");
    assert.equal(basename("C:\\p\\b.txt"), "b.txt");
    assert.equal(stem("/p/a/b.tar.gz"), "b.tar");
    assert.equal(stem("/p/Makefile"), "Makefile");
    assert.equal(dirname("/p/a/b.txt"), "/p/a");
    assert.equal(dirname("b.txt"), "");
    assert.equal(extension("/p/a/B.PNG"), ".png");
    assert.equal(extension("/p.d/readme"), "");
  });
});

describe("loadJson", () => {
  test("reads a document through the store and parses it", async () => {
    h.project({"Data/t.json": `{"a": 1}`, "Data/bad.json": "{"});
    await h.open();
    const pending = loadJson<{a: number}>(`${h.root}/Data/t.json`);
    await h.clock.advance(20);
    assert.deepEqual(await pending, {a: 1});
  });

  test("answers null for a missing or unparsable file", async () => {
    h.project({"Data/bad.json": "{"});
    await h.open();
    assert.equal(await loadJson(`${h.root}/Data/none.json`), null);
    const pending = loadJson(`${h.root}/Data/bad.json`);
    await h.clock.advance(20);
    assert.equal(await pending, null);
  });

  test("sees unsaved edits, not the file", async () => {
    h.project({"Data/t.json": `{"a": 1}`});
    await h.open();
    await h.load(`${h.root}/Data/t.json`);
    useProject.getState().setText(`${h.root}/Data/t.json`, `{"a": 2}`);
    assert.deepEqual(await loadJson(`${h.root}/Data/t.json`), {a: 2});
  });
});

describe("without browser storage", () => {
  test("opening and closing a project work, and the project is still remembered (the settings file keeps it)", async () => {
    const real = globalThis.localStorage;
    const broken = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
      removeItem: () => { throw new Error("blocked"); },
    };
    Object.defineProperty(globalThis, "localStorage", {value: broken, configurable: true, writable: true});
    try {
      h.project({"Story/main.pxstory": "one"});
      await h.open();
      assert.equal(useProject.getState().root, h.root);
      assert.equal(lastProject(), h.root);
      await h.load(storyPath);
      useProject.getState().close();
      assert.equal(useProject.getState().root, null);
    } finally {
      Object.defineProperty(globalThis, "localStorage", {value: real, configurable: true, writable: true});
    }
  });
});
