// An extension's requiredEngineVersion against the engine's version, as the
// SDK checks it (engineSatisfiesRange): a pre-release engine counts as its
// release MAJOR.MINOR.PATCH, so 0.1.0-rc.1 meets >=0.1.0.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {engineRangeFor, satisfiesRange} from "../../src/lib/extensions/manifest.ts";

test("a pre-release engine meets the ranges its release meets", () => {
  assert.equal(satisfiesRange(">=0.1.0 <0.2.0", "0.1.0-rc.1"), true);
  assert.equal(satisfiesRange("^0.1.0", "0.1.0-rc.1"), true);
  assert.equal(satisfiesRange(">=0.1.1", "0.1.0-rc.1"), false);
  assert.equal(satisfiesRange(">=0.2.0", "0.2.0-beta.3+build.7"), true);
});

test("a new extension asks for the pre-release engine's minor line", () => {
  assert.equal(engineRangeFor("0.1.0-rc.1"), ">=0.1.0 <0.2.0");
  assert.equal(engineRangeFor("1.2.0-rc.1"), ">=1.2.0 <2.0.0");
});
