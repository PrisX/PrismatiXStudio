// Level of detail of the Story map (src/lib/flow/lod.ts): when scenes are
// drawn as title and colour only, and where a low-detail scene's connections
// attach.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {isLowDetail, lowDetailBelow, lowDetailHandle} from "../../src/lib/flow/lod.ts";

test("scenes are simplified only below the threshold zoom", () => {
  assert.equal(isLowDetail(0.04), true, "the whole of a big project");
  assert.equal(isLowDetail(lowDetailBelow - 0.001), true);
  assert.equal(isLowDetail(lowDetailBelow), false, "the threshold itself is full detail");
  assert.equal(isLowDetail(0.5), false);
  assert.equal(isLowDetail(1), false);
  assert.ok(lowDetailBelow < 0.5, "the hover toolbar already appears from 0.5");
});

test("a low-detail scene connects at its own in and out", () => {
  assert.equal(lowDetailHandle("out"), "out");
  assert.equal(lowDetailHandle("out:night"), "out");
  assert.equal(lowDetailHandle("out:@top"), "out");
  assert.equal(lowDetailHandle("in"), "in");
  assert.equal(lowDetailHandle("in:night"), "in");
  assert.equal(lowDetailHandle("rin:night"), "in", "a jump inside an expanded scene returns to it");
  assert.equal(lowDetailHandle(null), null);
  assert.equal(lowDetailHandle(undefined), undefined);
  assert.equal(lowDetailHandle("something"), "something");
});
