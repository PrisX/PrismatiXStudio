// Preferences move from the WebView's storage into the settings file
// (src/lib/prefs.ts): the first start of this version reads the old keys
// once; a value the settings already have wins.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {migrateLegacy, resettableKeys} from "../../src/lib/prefs.ts";

function storage(items: Record<string, string>) {
  const keys = Object.keys(items);
  return {
    length: keys.length,
    key: (index: number) => keys[index] ?? null,
    getItem: (key: string) => items[key] ?? null,
    removeItem: (key: string) => void delete items[key],
  };
}

test("the old keys become settings, and the keys they came from are listed for removal", () => {
  const {add, keys} = migrateLegacy({}, storage({
    "prismatix.locale": "en",
    "prismatix.lastProject": "C:/Games/demo",
    "prismatix.ambient": "off",
    "prismatix.tour": "offered",
    "prismatix.storyTutorial.offer": "offered",
    "prismatix.story.writeHint": "dismissed",
    "prismatix.storyTutorial:C:/Games/demo": JSON.stringify({lesson: "basics", step: 2}),
    "prismatix.assets.view": "\"grid\"",
  }));
  assert.deepEqual(add, {
    locale: "en",
    lastProject: "C:/Games/demo",
    ambientLight: false,
    onboarding: {tour: "offered", storyTutorial: "offered", writeHint: "dismissed"},
    tutorialProgress: {"C:/Games/demo": {lesson: "basics", step: 2}},
  });
  assert.equal(keys.includes("prismatix.assets.view"), false, "layout stays where it is");
  assert.equal(keys.length, 7);
});

test("what the settings already hold wins", () => {
  const {add} = migrateLegacy({locale: "zh-TW", onboarding: {tour: "done"}}, storage({"prismatix.locale": "en", "prismatix.tour": "offered", "prismatix.story.writeHint": "dismissed"}));
  assert.equal(add.locale, undefined);
  assert.deepEqual(add.onboarding, {tour: "done", writeHint: "dismissed"});
});

test("an unknown language and unreadable progress are dropped", () => {
  const {add} = migrateLegacy({}, storage({"prismatix.locale": "fr", "prismatix.storyTutorial:/x": "{broken"}));
  assert.deepEqual(add, {});
});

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
