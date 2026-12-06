// The named eases are the Authoring SDK's: the same names, and the same
// curve (storyEase, Engine/Support/Easing.h) wherever the Studio draws one.
// Run: pnpm test

import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {actionEase, ease, engineEaseNames} from "../../src/lib/motion/easing.ts";

const schema = JSON.parse(readFileSync(new URL("../../src/lib/story/sdk-schema.generated.json", import.meta.url), "utf8")) as {easeNames: string[]};

test("the Studio's ease names are the SDK's, and each reaches 0 and 1 at the ends", () => {
  assert.deepEqual([...engineEaseNames], schema.easeNames);
  for (const name of engineEaseNames) {
    assert.equal(ease(name, 0), 0, name);
    assert.equal(ease(name, 1), 1, name);
  }
  assert.equal(ease("outCubic", 0.5), 0.875);
  assert.equal(ease("no-such-ease", 0.25), 0.25);
  assert.equal(ease(actionEase("inout"), 0.25), 0.125);
});
