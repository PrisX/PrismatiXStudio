// Plurals in message tables (src/lib/i18n/index.ts): `{count, one {...} other {...}}`
// follows the language's plural rule, and `#` is the number.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {format} from "../../src/lib/i18n/index.ts";

test("English picks one or other", () => {
  const template = "{count, one {# file} other {# files}} couldn't be saved";
  assert.equal(format(template, {count: 1}, "en"), "1 file couldn't be saved");
  assert.equal(format(template, {count: 2}, "en"), "2 files couldn't be saved");
  assert.equal(format(template, {count: 0}, "en"), "0 files couldn't be saved");
  assert.equal(format(template, {count: 1200}, "en"), "1,200 files couldn't be saved");
});

test("an exact match wins, and other placeholders still fill", () => {
  const template = "{count, =0 {No files} one {# file} other {# files}} in {name}";
  assert.equal(format(template, {count: 0, name: "Story"}, "en"), "No files in Story");
  assert.equal(format(template, {count: 1, name: "Story"}, "en"), "1 file in Story");
});

test("Chinese has one form", () => {
  assert.equal(format("{count, other {# 個檔案}}", {count: 1}, "zh-TW"), "1 個檔案");
});

test("a placeholder inside a branch is filled", () => {
  assert.equal(format("{count, one {# scene in {chapter}} other {# scenes in {chapter}}}", {count: 3, chapter: "One"}, "en"), "3 scenes in One");
});

test("plain placeholders and text with commas are left as they were", () => {
  assert.equal(format("Hello, {name}", {name: "Ann"}, "en"), "Hello, Ann");
  assert.equal(format("{a}, {b}", {a: 1, b: 2}, "en"), "1, 2");
  assert.equal(format("{missing, one {x} other {y}}", {count: 1}, "en"), "{missing, one {x} other {y}}");
});

test("converted English strings agree in number", async () => {
  const {format: fill} = await import("../../src/lib/i18n/index.ts");
  const {assets} = await import("../../src/lib/i18n/messages/assets.ts");
  const {sceneMessages: scenes} = await import("../../src/lib/i18n/messages/scenes.ts");
  const {story} = await import("../../src/lib/i18n/messages/story.ts");
  assert.match(fill(assets.en["delete.body"], {files: 1}, "en"), /^1 file moves /u);
  assert.match(fill(assets.en["delete.body"], {files: 3}, "en"), /^3 files move /u);
  assert.equal(fill(scenes.en["delete.incoming"], {count: 1}, "en"), "1 place goes to this scene and will break:");
  assert.equal(fill(story.en["toolbar.malformed"], {count: 1}, "en"), "1 line could not be read and is kept as raw text");
});
