// New project shows which step `prismatix create` is on (src/lib/project/
// create-flow.ts): the bridge reports when the run enters a step
// (`proc.phase`, bridge/create-progress.ts): the starter is copied first,
// then the engine packages install, the long part (the installed-app retest
// saw "1/4 正在複製範本…" for the whole 35–65 s when the step was guessed from
// the folder create works in).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {createPhaseWatcher} from "../../bridge/create-progress.ts";
import {createPhaseOf, createSteps, newProjectPlan} from "../../src/lib/project/create-flow.ts";

test("the step is the last one the bridge reported; copying the starter until the install starts", () => {
  assert.equal(createPhaseOf(undefined), "template");
  assert.equal(createPhaseOf({}), "template");
  assert.equal(createPhaseOf({phase: {name: "template"}}), "template");
  assert.equal(createPhaseOf({phase: {name: "install"}}), "install");
  assert.deepEqual(createSteps(true), ["template", "install", "starter", "opening"]);
  assert.deepEqual(createSteps(false), ["template", "install", "opening"]);
});

test("the bridge sees the install start in create's own line, once, also when the line comes in pieces", () => {
  const watcher = createPhaseWatcher();
  assert.equal(watcher.push("Copying…\n"), null);
  assert.equal(watcher.push("Preparing the project's pinned Prisma"), null);
  assert.equal(watcher.push("tiX tools with npm…\n"), "install");
  assert.equal(watcher.push("Preparing the project's pinned PrismatiX tools with npm…\n"), null);
  assert.equal(createPhaseWatcher().push("Preparing the project's pinned PrismatiX tools with pnpm…\n"), "install");
});

test("what New project adds after create, for each choice in the dialog", () => {
  // The defaults: the built-in look, no sample story, the sample characters.
  assert.deepEqual(newProjectPlan({sample: false, cast: "sample", look: "builtin"}), {starter: {titleBackdrop: true}, look: null});
  assert.deepEqual(newProjectPlan({sample: false, cast: "sample", look: "washi"}), {starter: {titleBackdrop: false}, look: "washi"});
  // The sample story and the placeholder art bring their own background and characters.
  assert.deepEqual(newProjectPlan({sample: true, cast: "sample", look: "builtin"}), {starter: null, look: null});
  assert.deepEqual(newProjectPlan({sample: false, cast: "placeholder", look: "builtin"}), {starter: null, look: null});
});
