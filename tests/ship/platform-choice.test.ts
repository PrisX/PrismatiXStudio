// The desktop platforms Ship packs for (src/lib/ship/platform-choice.ts): a
// project starts with this computer's platform only (the installed-app test
// found Linux and macOS ticked in a new project, from a choice made in
// another); a choice is kept per project folder.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {chosenPlatforms, selectedPlatforms, withChosenPlatforms} from "../../src/lib/ship/platform-choice.ts";

const statuses = [
  {platform: "win32-x64", host: true},
  {platform: "linux-x64", host: false},
  {platform: "darwin-arm64", host: false},
];

test("a project with no choice of its own ticks this computer's platform only", () => {
  assert.deepEqual(selectedPlatforms(chosenPlatforms({}, "C:/Games/A"), statuses), ["win32-x64"]);
  // A list saved for every project by an earlier development build is no project's choice.
  assert.deepEqual(selectedPlatforms(chosenPlatforms(["win32-x64", "linux-x64", "darwin-arm64"], "C:/Games/A"), statuses), ["win32-x64"]);
  assert.deepEqual(selectedPlatforms(null, undefined), []);
});

test("a choice belongs to its project", () => {
  const saved = withChosenPlatforms({}, "C:\\Games\\A\\", ["win32-x64", "linux-x64"]);
  assert.deepEqual(chosenPlatforms(saved, "c:/games/a"), ["win32-x64", "linux-x64"]);
  assert.equal(chosenPlatforms(saved, "C:/Games/B"), null);
  const both = withChosenPlatforms(saved, "C:/Games/B", []);
  assert.deepEqual(chosenPlatforms(both, "C:/Games/A"), ["win32-x64", "linux-x64"]);
  // Nothing ticked is a choice too.
  assert.deepEqual(selectedPlatforms(chosenPlatforms(both, "C:/Games/B"), statuses), []);
  // A platform the engine no longer lists is not ticked.
  assert.deepEqual(selectedPlatforms(["linux-x64", "freebsd-x64"], statuses), ["linux-x64"]);
});
