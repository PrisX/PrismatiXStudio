// The translation editor's text rules (src/lib/l10n/text.ts): the CSV that
// `prismatix l10n export` writes, a line's tags and placeholders kept whole
// while typing, the characters a reader sees, and an outdated line's diff.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {codesOf, csvRecords, insideCode, keepsCodesWhole, parseCsv, visibleLength, wholeCodeRange, wordDiff} from "../../src/lib/l10n/text.ts";

test("the export's CSV reads back: quotes, commas, line breaks and a byte order mark", () => {
  const text = "\uFEFFid,speaker,source,target\r\nstory-1,白音,\"Oh, you came. \"\"Hi\"\"\",\r\nstory-2,,\"two\nlines\",二行\r\n";
  assert.deepEqual(parseCsv(text), [["id", "speaker", "source", "target"], ["story-1", "白音", "Oh, you came. \"Hi\"", ""], ["story-2", "", "two\nlines", "二行"]]);
  assert.deepEqual(csvRecords(text)[1], {id: "story-2", speaker: "", source: "two\nlines", target: "二行"});
});

test("tags and placeholders are found, and the reader's length leaves them out", () => {
  const line = "I brought [b]{gold}[/b] coins, [if gold > 2]a lot[else]a few[/if].";
  assert.deepEqual(codesOf(line).map((code) => code.text), ["[b]", "{gold}", "[/b]", "[if gold > 2]", "[else]", "[/if]"]);
  assert.equal(visibleLength("[b]{gold}[/b]枚"), 1);
  assert.deepEqual(codesOf("a \\[not a tag] b"), [], "an escaped bracket is text");
});

test("typing cannot break a code; Backspace and Delete take a whole one", () => {
  const codes = ["[b]", "{gold}", "[/b]"];
  assert.equal(keepsCodesWhole("コインを[b]{gold}[/b]枚", codes), true);
  assert.equal(keepsCodesWhole("コインを[b]{gol}[/b]枚", codes), false, "a placeholder typed into");
  assert.equal(keepsCodesWhole("コインを[b]{gold}[/b枚", codes), false, "a closing tag cut short");
  assert.equal(keepsCodesWhole("コインを[i]{gold}", codes), false, "a tag the source does not have");
  assert.equal(keepsCodesWhole("コインを枚", codes), true, "a code removed whole (the import says if it must stay)");
  const text = "コイン[b]{gold}[/b]枚";
  assert.equal(insideCode(text, 5), true);
  assert.equal(insideCode(text, 6), false, "between two codes is outside both");
  assert.deepEqual(wholeCodeRange(text, 16, 16, "Backspace"), {start: 12, end: 16}, "Backspace after [/b] takes it whole");
  assert.deepEqual(wholeCodeRange(text, 6, 6, "Delete"), {start: 6, end: 12}, "Delete before {gold} takes it whole");
  assert.equal(wholeCodeRange(text, 2, 2, "Backspace"), null, "plain text deletes as usual");
  assert.deepEqual(wholeCodeRange(text, 4, 8, "Backspace"), {start: 3, end: 12}, "a selection cutting into codes grows to them");
});

test("an outdated line's old and new source differ word by word (CJK by character)", () => {
  assert.deepEqual(wordDiff("Good idea. The shopping can wait.", "Good idea. The shopping can wait; let's rest.").filter((part) => part.kind !== "same").map((part) => [part.kind, part.text.trim()]),
    [["removed", "wait."], ["added", "wait; let's rest."]]);
  assert.deepEqual(wordDiff("今日は晴れ", "今日は雨").filter((part) => part.kind !== "same"), [{text: "晴れ", kind: "removed"}, {text: "雨", kind: "added"}]);
});
