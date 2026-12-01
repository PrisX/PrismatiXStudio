// The Story status bar's writing counts (src/lib/story/stats.ts): dialogue and
// narration only, CJK counted by character, other scripts by word.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {parseStoryText} from "../../src/lib/story/parse.ts";
import {countText, countsByCharacter, writingStats} from "../../src/lib/story/stats.ts";

test("counts words outside CJK text and characters without whitespace", () => {
  assert.deepEqual(countText("It's a well-known fact, 42 times."), {characters: 28, cjk: 0, words: 6});
  assert.deepEqual(countText("今天下雨了。"), {characters: 6, cjk: 5, words: 0});
  assert.deepEqual(countText("我在 Tokyo 等你"), {characters: 9, cjk: 4, words: 1});
});

test("counts what the player reads, not commands, labels or comments", () => {
  const scene = [
    "*start",
    "[bg file=room]",
    "; a note to self",
    "The rain has not stopped.",
    "@hikari 今天也在下雨呢。",
    "",
    "@kai",
    "Yeah.",
    "Again.",
  ].join("\n");
  const stats = writingStats(parseStoryText(scene).blocks);
  assert.equal(stats.lines, 4);
  assert.equal(stats.cjk, 7);
  assert.equal(stats.words, 7);
});

test("a mostly CJK scene is counted by character", () => {
  assert.equal(countsByCharacter(writingStats(parseStoryText("今天也在下雨呢。\nOK.\n").blocks)), true);
  assert.equal(countsByCharacter(writingStats(parseStoryText("The rain has not stopped.\n").blocks)), false);
  assert.equal(countsByCharacter(writingStats(parseStoryText("").blocks)), false);
});
