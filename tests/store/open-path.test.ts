// One route for everything the system hands the Studio to open
// (src/lib/project/open-path.ts): a project folder or a file in one opens
// that project (saving the open one first); anything else says so.
// Run: pnpm test

import assert from "node:assert/strict";
import {afterEach, describe, test} from "node:test";
import {setupHarness, storyPath, useProject} from "../support/project-harness.ts";
import {toasts} from "../support/sonner-stub.ts";
import {isProjectFolder, openPaths} from "../../src/lib/project/open-path.ts";
import {setLeaveUi} from "../../src/lib/project/leave.ts";

const h = setupHarness();
const state = () => useProject.getState();

afterEach(() => setLeaveUi(null));

async function during<T>(work: Promise<T>, ms = 200): Promise<T> {
  work.catch(() => undefined);
  await h.clock.advance(ms);
  return work;
}

describe("openPaths", () => {
  test("a file inside a project opens that project", async () => {
    h.project({"Story/main.pxstory": "x"});
    const opened = await during(openPaths([storyPath]));
    assert.equal(opened, h.root);
    assert.equal(state().root, h.root);
  });

  test("the first project among several opens; paths that are not projects are skipped", async () => {
    h.project();
    h.bridge.seed("/elsewhere/readme.txt", "hi");
    assert.equal(await during(openPaths(["/elsewhere/readme.txt", h.root])), h.root);
  });

  test("nothing that is a project: says so and opens nothing", async () => {
    h.bridge.seed("/elsewhere/readme.txt", "hi");
    assert.equal(await during(openPaths(["/elsewhere/readme.txt"])), null);
    assert.equal(state().root, null);
    assert.equal(toasts.at(-1)?.kind, "error");
    assert.match(toasts.at(-1)!.message, /readme\.txt/u);
  });

  test("with a project open, the edits are saved before another opens", async () => {
    h.project({"Story/main.pxstory": "one"});
    await h.open();
    await h.load(storyPath);
    setLeaveUi({saving: () => undefined, ask: async () => false});
    h.bridge.seed("/work/other/prismatix.json", "{}\n");
    state().setText(storyPath, "two");
    assert.equal(await during(openPaths(["/work/other"])), "/work/other");
    assert.equal(h.bridge.text(storyPath), "two");
  });
});

describe("isProjectFolder", () => {
  test("the project folder and its manifest are; a folder inside a project is not", async () => {
    h.project({"Story/main.pxstory": "x"});
    assert.equal(await during(isProjectFolder(h.root)), true);
    assert.equal(await during(isProjectFolder(`${h.root}/prismatix.json`)), true);
    assert.equal(await during(isProjectFolder(`${h.root}/Story`)), false);
    assert.equal(await during(isProjectFolder("/nowhere")), false);
  });
});
