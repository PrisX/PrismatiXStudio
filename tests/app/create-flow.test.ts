// Home's New project (src/lib/project/create-flow.ts): every project starts
// on the engine's built-in screens, and the sample story is on for a first
// project, then follows the author's last choice.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {createArgs, sampleDefault} from "../../src/lib/project/create-flow.ts";

const base = {id: "first-light", name: "First Light", locale: "zh-TW", width: 1920, height: 1080};

test("create always passes --template minimal", () => {
  for (const sample of [true, false]) {
    const args = createArgs({...base, sample});
    const at = args.indexOf("--template");
    assert.ok(at > 0, "the template is named");
    assert.equal(args[at + 1], "minimal");
    assert.equal(args.filter((arg) => arg === "--template").length, 1);
    assert.equal(args.includes("adv"), false);
  }
});

test("the rest of the arguments", () => {
  assert.deepEqual(createArgs({...base, sample: false}), [
    "create", "first-light", "--name", "First Light", "--id", "first-light", "--locale", "zh-TW", "--width", "1920", "--height", "1080", "--template", "minimal", "--empty",
  ]);
  assert.equal(createArgs({...base, sample: true}).includes("--empty"), false, "the sample story comes with it");
  assert.deepEqual(createArgs({...base, name: "", sample: true}).slice(2, 4), ["--name", "first-light"], "an empty name uses the ID");
});

test("the sample story is on for a first project, then remembers the last choice", () => {
  assert.equal(sampleDefault(0, undefined), true);
  assert.equal(sampleDefault(0, false), true, "no project yet: on, whatever was chosen before");
  assert.equal(sampleDefault(3, undefined), false);
  assert.equal(sampleDefault(3, true), true);
  assert.equal(sampleDefault(3, false), false);
});
