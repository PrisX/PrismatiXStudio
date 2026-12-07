// The sample data a screen is previewed and checked with
// (src/lib/screens/mock.ts): the game's language with the Player's own words
// and the project's replacements, short or long names, two to four options,
// and save slots with the project's pictures.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {defaultMock, stockTextValues} from "../../src/lib/screens/mock.ts";
import {applyHudState} from "../../src/lib/screens/hud-states.ts";

test("the Player's words follow the sample language, and the project's ui.<key> strings replace them", () => {
  assert.equal(defaultMock("ja-JP").values["stockText.title.start"], "はじめから");
  assert.equal(defaultMock("zh-TW").values["stockText.title.start"], "開始遊戲");
  assert.equal(defaultMock("en-US").values["stockText.title.start"], "New Game");
  assert.equal(stockTextValues("ja", {"ui.title.start": "最初から"})["stockText.title.start"], "最初から");
  // The language of the sample wins over the Studio's own.
  const japanese = defaultMock("zh-TW", {}, {language: "ja"});
  assert.equal(japanese.values["dialogue.speaker"], "ひかり");
  assert.equal(japanese.values["stockText.back"], "戻る");
});

test("names, options and pictures follow the author's choice", () => {
  const short = defaultMock("en");
  const long = defaultMock("en", {}, {names: "long", choices: 4, pictures: ["Assets/Backgrounds/a.jpg", "Assets/Backgrounds/b.png"]});
  assert.equal(short.lists["dialogue.choices"]!.length, 3);
  assert.equal(long.lists["dialogue.choices"]!.length, 4);
  assert.equal(defaultMock("en", {}, {choices: 2}).lists["dialogue.choices"]!.length, 2);
  assert.ok(String(long.values["dialogue.speaker"]).length > 2 * String(short.values["dialogue.speaker"]).length);
  assert.ok(String(long.lists["dialogue.choices"]![0]!.text).length > String(short.lists["dialogue.choices"]![0]!.text).length);
  // Occupied slots show the pictures in turn; empty slots and locked CGs show none.
  const slots = long.lists["saveLoad.slots"]!;
  assert.deepEqual(slots.slice(0, 4).map((slot) => slot.image), ["Assets/Backgrounds/a.jpg", "Assets/Backgrounds/b.png", "Assets/Backgrounds/a.jpg", "Assets/Backgrounds/b.png"]);
  assert.equal(slots[5]!.image, "");
  assert.equal(short.lists["saveLoad.slots"]![0]!.image, "");
  // The backlog speaks with the long name too.
  assert.ok(long.lists["backlog.entries"]!.some((entry) => entry.speaker === long.values["dialogue.speaker"]));
});

test("a HUD's choice state shows the chosen options", () => {
  const base = defaultMock("ja", {}, {choices: 4});
  const shown = applyHudState(base, {mode: "adv", overlays: ["choices"]}, "ja");
  assert.equal(shown.lists["dialogue.choices"]!.length, 4);
  assert.equal(shown.lists["dialogue.choices"]![0]!.text, "一緒に星を見に行く");
});
