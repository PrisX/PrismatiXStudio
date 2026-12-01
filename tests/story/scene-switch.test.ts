// The scene switcher in the Story editor's header (src/lib/story/scene-switch.ts):
// recent scenes first, then story order, filtered by title or file name.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {readRecent, recentLimit, switchList, withRecent} from "../../src/lib/story/scene-switch.ts";

const scenes = [
  {path: "C:/p/Story/main.pxstory", title: "序章"},
  {path: "C:/p/Story/day2.pxstory", title: "第二天"},
  {path: "C:/p/Story/rain.pxstory", title: "雨停之後"},
  {path: "C:/p/Story/end.pxstory", title: "結局"},
];

test("recently opened scenes come first, most recent first; the rest keep story order", () => {
  const recent = withRecent(withRecent([], "C:/p/Story/end.pxstory"), "c:/p/story/RAIN.pxstory");
  assert.deepEqual(switchList(scenes, recent, "").map((scene) => scene.title), ["雨停之後", "結局", "序章", "第二天"]);
});

test("typing filters by title or file name", () => {
  assert.deepEqual(switchList(scenes, [], "雨").map((scene) => scene.title), ["雨停之後"]);
  assert.deepEqual(switchList(scenes, [], "DAY").map((scene) => scene.title), ["第二天"]);
  assert.deepEqual(switchList(scenes, [], "nothing"), []);
});

test("the recent list stays short, unique and readable after junk", () => {
  let recent: string[] = [];
  for (let at = 0; at < recentLimit + 3; at += 1) recent = withRecent(recent, `C:/p/${at}.pxstory`);
  assert.equal(recent.length, recentLimit);
  assert.equal(withRecent(recent, recent[3]!.toUpperCase()).filter((item) => item.toLowerCase() === recent[3]!.toLowerCase()).length, 1);
  assert.deepEqual(readRecent("oops"), []);
  assert.deepEqual(readRecent(JSON.stringify(["a", 3, "b"])), ["a", "b"]);
});
