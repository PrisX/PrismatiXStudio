// Preferences in the settings file (src/lib/prefs.ts): what "Reset
// preferences" clears, and how one entry of an object preference is written.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {resettableKeys} from "../../src/lib/prefs.ts";

test("reset leaves projects, recent projects, trust answers and the engine location alone", () => {
  for (const kept of ["recentProjects", "projectTrust", "engineRoot", "lastProject"]) assert.equal((resettableKeys as readonly string[]).includes(kept), false, kept);
  assert.ok((resettableKeys as readonly string[]).includes("locale"));
});

test("one entry of an object preference merges into what the file holds", async () => {
  const {withEntry} = await import("../../src/lib/prefs.ts");
  assert.deepEqual(withEntry({tour: "offered"}, "writeHint", "dismissed"), {tour: "offered", writeHint: "dismissed"});
  assert.deepEqual(withEntry({tour: "offered", writeHint: "x"}, "tour", undefined), {writeHint: "x"});
  assert.deepEqual(withEntry({a: 1, b: 2, c: 3}, "d", 4, 3), {b: 2, c: 3, d: 4}, "the oldest go first");
  assert.deepEqual(withEntry({a: 1, b: 2}, "a", 9, 3), {b: 2, a: 9}, "a changed entry becomes the newest");
  assert.deepEqual(withEntry("broken", "a", 1), {a: 1});
});
