// The Story workspace layout (src/lib/story/layout.ts): size classes and the
// panels each shows by default, rows that are drawn but never selected (the
// save marker, the template comment, a label's title line), where a scene
// opens (the first dialogue line, or the line last worked on), and when the
// right column shows details.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {
  blockOfLine, hasDetails, initialBlock, isIdsMarker, isPassiveRow, isTemplateComment, navPinned, readPanelChoice, readPlace, rightColumnWidth,
  rightShown, selectableNear, sizeClass, withChoice,
} from "../../src/lib/story/layout.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";

function lineStarts(blocks: readonly {lines: string[]}[]): number[] {
  const starts: number[] = [];
  let line = 0;
  for (const block of blocks) {
    starts.push(line);
    line += block.lines.length;
  }
  starts.push(line);
  return starts;
}

const template = [
  "; @prismatix-ids",
  "; Edit dialogue, save, and watch Preview update. The SDK keeps stable save IDs beside this file.",
  "[var bread=false]",
  "",
  "*start",
  "[bg street duration=1s]",
  "午後的大街。",
  "@白音 啊，你來了。",
  "@小春 對不起，我來晚了！",
  "",
].join("\n");

test("size classes: compact below 1100, wide from 1600; the right column is about 400px at 1280", () => {
  assert.equal(sizeClass(884), "compact");
  assert.equal(sizeClass(1196), "regular");
  assert.equal(sizeClass(1700), "wide");
  assert.equal(sizeClass(0), "regular");
  assert.ok(Math.abs(rightColumnWidth(1204) - 400) <= 8);
});

test("the scene list is pinned by default only on a wide workspace, and the author's choice is kept per size class", () => {
  const none = readPanelChoice(null);
  assert.equal(navPinned(none, "wide"), true);
  assert.equal(navPinned(none, "regular"), false);
  assert.equal(navPinned(none, "compact"), false);
  const chosen = withChoice(none, "nav", "regular", true);
  assert.equal(navPinned(chosen, "regular"), true);
  assert.equal(navPinned(chosen, "wide"), true);
  assert.equal(navPinned(withChoice(none, "nav", "compact", true), "compact"), false, "compact never pins");
  const hidden = withChoice(none, "right", "regular", false);
  assert.equal(rightShown(hidden, "regular"), false);
  assert.equal(rightShown(hidden, "wide"), true);
  // Round trip through storage; junk is ignored.
  assert.deepEqual(readPanelChoice(JSON.stringify(hidden)), hidden);
  assert.deepEqual(readPanelChoice("{\"nav\":{\"wide\":\"yes\"}}"), {nav: {}, right: {}});
  assert.deepEqual(readPanelChoice("not json"), {nav: {}, right: {}});
});

test("the save marker and the template comment are drawn but never selected", () => {
  const {blocks} = parseStoryText(template);
  assert.equal(isIdsMarker(blocks[0]), true);
  assert.equal(isTemplateComment(blocks[1]), true);
  assert.equal(isPassiveRow(blocks[2]), false);
  assert.equal(selectableNear(blocks, 0), 2);
  assert.equal(selectableNear(blocks, 1, -1), 2, "nothing above: the nearest the other way");
  assert.equal(isTemplateComment(parseStoryText("; Edit dialogue, then save\n").blocks[0]), false, "only the template's exact sentence");
});

test("a scene opens at its first dialogue line, or at the line last worked on", () => {
  const {blocks} = parseStoryText(template);
  const starts = lineStarts(blocks);
  const first = initialBlock(blocks, starts, null);
  assert.equal(blocks[first]!.kind, "dialogue");
  assert.equal(starts[first]! + 1, 8);
  // Reopened: the saved line (9, 小春's line) comes back.
  const saved = initialBlock(blocks, starts, 9);
  assert.equal(starts[saved]! + 1, 9);
  // A saved line on the marker is not taken: the first dialogue line instead.
  assert.equal(initialBlock(blocks, starts, 1), first);
  // A saved line past the end of a shortened scene lands on the last block, not on nothing.
  assert.ok(initialBlock(blocks, starts, 500) >= 0);
  assert.equal(blockOfLine(starts, 7), blocks.findIndex((block) => block.kind === "narration" && block.text === "午後的大街。"));
});

test("a scene with no dialogue opens at its first written line, and an empty one at its first selectable row", () => {
  const narration = parseStoryText("; @prismatix-ids\n[bg street]\nNarration only.\n").blocks;
  assert.equal(narration[initialBlock(narration, lineStarts(narration), null)]!.kind, "narration");
  const empty = parseStoryText("; @prismatix-ids\n").blocks;
  assert.equal(initialBlock(empty, lineStarts(empty), null), 0);
});

test("the remembered place reads back and refuses junk", () => {
  assert.deepEqual(readPlace(JSON.stringify({line: 12, top: 4})), {line: 12, top: 4});
  assert.deepEqual(readPlace(JSON.stringify({line: 12})), {line: 12, top: 12});
  assert.equal(readPlace(JSON.stringify({line: 0})), null);
  assert.equal(readPlace("oops"), null);
  assert.equal(readPlace(null), null);
});

test("the right column shows details only for a row with settings", () => {
  const {blocks} = parseStoryText(template);
  assert.equal(hasDetails(blocks.find((block) => block.kind === "blank"), false), false);
  assert.equal(hasDetails(blocks[0], false), false, "a comment has none");
  assert.equal(hasDetails(blocks.find((block) => block.kind === "command"), false), true);
  assert.equal(hasDetails(blocks.find((block) => block.kind === "dialogue"), false), true);
  assert.equal(hasDetails(blocks.find((block) => block.kind === "dialogue"), true), false, "a multi-selection has none");
});
