// New project shows which step `prismatix create` is on (src/lib/project/
// create-flow.ts): it prints nothing until it is done (the installed-app test
// saw only "正在建立專案…" for 35–55 s), so the step is read from the hidden
// folder create builds the project in: the starter first, then the engine
// packages (node_modules) install.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {createPhase, createSteps, stagingFolderOf} from "../../src/lib/project/create-flow.ts";

const dir = (name: string) => ({name, path: `D:/Games/${name}`, kind: "directory"});

test("the staging folder of the project being made is found among its siblings", () => {
  const entries = [dir("雨停之後"), dir(".雨停之後-2.prismatix-create.lock"), dir(".雨停之後-2.prismatix-create-a1B2c3"), {name: ".x", path: "D:/Games/.x", kind: "file"}];
  assert.equal(stagingFolderOf(entries, "雨停之後-2"), "D:/Games/.雨停之後-2.prismatix-create-a1B2c3");
  assert.equal(stagingFolderOf(entries, "雨停之後"), null);
  assert.equal(stagingFolderOf([], "x"), null);
});

test("the starter is copied first, then the engine packages install", () => {
  assert.equal(createPhase([{name: "Story"}, {name: "package.json"}]), "template");
  assert.equal(createPhase([{name: "Story"}, {name: "node_modules"}]), "install");
  assert.deepEqual(createSteps(true), ["template", "install", "starter", "opening"]);
  assert.deepEqual(createSteps(false), ["template", "install", "opening"]);
});
