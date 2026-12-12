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

test("from engine 0.1.0 on, create --json's progress records are the steps; other output on stderr is skipped", () => {
  // What `create --json` writes on stderr (engine 1864b144, docs/cli.md "Progress records"), with npm's own lines between.
  const record = (fields: Record<string, unknown>) => `${JSON.stringify({event: "progress", severity: "information", code: "PXCLI1505", ...fields})}\n`;
  const watcher = createPhaseWatcher();
  assert.equal(watcher.push("npm warn deprecated something@1.0.0\n{not json\n"), null);
  assert.equal(watcher.push(record({phase: "create-template", done: true, message: "Copied the starter template"})), null);
  const install = record({phase: "create-install", done: false, packageManager: "npm", message: "Installing the project's tools with npm"});
  // A record split across chunks still counts.
  assert.equal(watcher.push(install.slice(0, 40)), null);
  assert.equal(watcher.push(`${install.slice(40)}Preparing the project's pinned PrismatiX tools with npm…\n`), "install");
  assert.equal(watcher.push(record({phase: "create-install", done: true, packageManager: "npm"})), null, "once");
  // Records come: the readable line alone no longer decides (the engine says when the install starts).
  const recorded = createPhaseWatcher();
  assert.equal(recorded.push(record({phase: "create-template", done: true})), null);
  assert.equal(recorded.push("added 12 packages; Preparing the project's pinned PrismatiX tools with npm is not a step here\n"), null);
  assert.equal(recorded.push(record({phase: "create-install", done: false, packageManager: "pnpm"})), "install");
  // Another command's progress record, or a broken one, is not create's.
  const other = createPhaseWatcher();
  assert.equal(other.push(`${JSON.stringify({event: "progress", code: "PXCLI1241", phase: "create-install", done: false})}\n{"code":"PXCLI1505","phase":\n`), null);
});

test("what New project adds after create, for each choice in the dialog", () => {
  // The defaults: the built-in look, no sample story, the sample characters.
  assert.deepEqual(newProjectPlan({sample: false, cast: "sample", look: "builtin"}), {starter: {titleBackdrop: true}, look: null, template: null});
  assert.deepEqual(newProjectPlan({sample: false, cast: "sample", look: "washi"}), {starter: {titleBackdrop: false}, look: "washi", template: null});
  // The sample story and the placeholder art bring their own background and characters.
  assert.deepEqual(newProjectPlan({sample: true, cast: "sample", look: "builtin"}), {starter: null, look: null, template: null});
  assert.deepEqual(newProjectPlan({sample: false, cast: "placeholder", look: "builtin"}), {starter: null, look: null, template: null});
  // A template is the story: the starter's background and characters, whatever the sample switches say.
  assert.deepEqual(newProjectPlan({sample: true, cast: "placeholder", look: "builtin", template: "romance"}), {starter: {titleBackdrop: true}, look: null, template: "romance"});
  assert.deepEqual(newProjectPlan({sample: false, cast: "sample", look: "pastel", template: "nvl"}), {starter: {titleBackdrop: false}, look: "pastel", template: "nvl"});
});
