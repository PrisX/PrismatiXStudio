// A scene's outline (src/lib/story/outline.ts) is built from the blocks it is
// given, not from whichever scene the block editor bound last, so the Story
// navigator shows a scene's labels, chapters and choices as soon as it opens.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {outlineOf} from "../../src/lib/story/outline.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";

const scene = [
  "[chapter title=\"Morning\"]",
  "*start",
  "The alarm rings.",
  "",
  "[choice]",
  "- Get up -> *up",
  "- Sleep in -> *sleep",
  "[endchoice]",
  "",
  "*up",
  "You get up.",
].join("\n");

test("lists labels, chapter titles and choices with their 1-based lines", () => {
  const {items} = outlineOf(parseStoryText(scene).blocks);
  assert.deepEqual(items.map((item) => [item.kind, item.line]), [["chapter", 1], ["label", 2], ["choice", 5], ["label", 10]]);
  assert.equal(items[0]!.title, "Morning");
  assert.equal(items[1]!.title, "start");
  assert.equal(items[3]!.title, "up");
});

test("follows the text it is given, with nothing bound first", () => {
  assert.deepEqual(outlineOf(parseStoryText("Just narration.\n").blocks).items, []);
  const after = outlineOf(parseStoryText("*opening\nJust narration.\n").blocks).items;
  assert.deepEqual(after.map((item) => [item.kind, item.title, item.line]), [["label", "opening", 1]]);
});

test("block starts match the item lines and end with the line count", () => {
  const {blocks} = parseStoryText(scene);
  const {items, starts} = outlineOf(blocks);
  assert.equal(starts.length, blocks.length + 1);
  assert.equal(starts.at(-1), blocks.reduce((total, block) => total + block.lines.length, 0));
  for (const item of items) assert.ok(starts.includes(item.line - 1));
});
