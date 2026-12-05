// What block-mode edits keep (src/lib/story/edit-guard.ts with the rows of
// choice-edit.ts), one review finding per test: who says a line, a timed
// choice's default, blocks and labels kept whole, the selection after a move,
// structural lines that do not delete alone, an unclosed choice, and the
// writing that matches the engine this Studio runs on. The random version of
// all of this is fuzz.test.ts.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {
  continuesLine, deleteUnits, duplicateUnits, labelToBranch, branchToLabel, moveUnits, moveUnitsToOption, neighbourOption, pasteRows, placeRow, widenToUnits,
} from "../../src/lib/story/choice-edit.ts";
import {closingLineAt, settleRowsEdit, storyShape, wholeBlockDelete, type EditKind} from "../../src/lib/story/edit-guard.ts";
import {storyFacts} from "../../src/lib/story/analyze.ts";
import type {StoryDocumentModel} from "../../src/lib/story/model.ts";
import {parseStoryText, shownStoryText} from "../../src/lib/story/parse.ts";
import {proseToLines} from "../../src/lib/story/editor-ops.ts";
import {adjacentChoicesMerge} from "../../src/lib/story/sdk-version.ts";
import type {RowsEdit} from "../../src/lib/story/choice-edit.ts";

const rowOf = (model: StoryDocumentModel, line: string) => model.blocks.findIndex((block) => block.lines[0]!.trim() === line);

function apply(text: string, make: (model: StoryDocumentModel) => RowsEdit | null, kind: EditKind, options = {}) {
  const model = parseStoryText(text);
  const edit = make(model);
  return edit ? settleRowsEdit(model, edit, kind, options) : {refused: "null" as const};
}
const written = (result: ReturnType<typeof apply>) => {
  assert.ok(!("refused" in result), `refused: ${JSON.stringify(result)}`);
  return result as Exclude<ReturnType<typeof apply>, {refused: unknown}>;
};
/** Who says each displayed line, by its text. */
const who = (text: string) => {
  const model = parseStoryText(text);
  const facts = storyShape(model.blocks).lines;
  const out: Record<string, string | null> = {};
  let line = 0;
  for (const block of model.blocks) for (const source of block.lines) {
    const speaker = facts[line++]?.speaker;
    if (speaker !== undefined) out[source.trim().replace(/^@\S+ /u, "")] = speaker;
  }
  return out;
};

test("finding 1: a narration line moved up past the blank line that ends a speaker's lines stays narration", () => {
  const text = "*s\n@guide\n一行目。\n\n地の文。\n[end]\n";
  const result = written(apply(text, (model) => moveUnits(model.blocks, rowOf(model, "地の文。"), rowOf(model, "地の文。"), -1), "move"));
  assert.equal(result.text, "*s\n地の文。\n@guide\n一行目。\n\n[end]\n", "it steps over the speaker's lines");
  assert.equal(who(result.text)["地の文。"], null);
  // And down again: back where it was.
  const back = written(apply(result.text, (model) => moveUnits(model.blocks, 1, 1, 1), "move"));
  assert.equal(back.text, text);
});

test("finding 1: a blank line alone is no unit to move, and deleting the one that ends a speaker's lines is refused", () => {
  const text = "*s\n@guide\n一行目。\n\n地の文。\n[end]\n";
  const model = parseStoryText(text);
  const blank = model.blocks.findIndex((block) => block.kind === "blank");
  assert.equal(widenToUnits(model.blocks, blank, blank), null);
  assert.equal(moveUnits(model.blocks, blank, blank, -1), null);
  assert.deepEqual(apply(text, (m) => deleteUnits(m.blocks, blank, blank), "delete"), {refused: "speakerOthers"});
});

test("finding 1: a speaker's line moved out of their lines is written as theirs; others never change speaker", () => {
  const text = "*s\n@guide\nA\n[wait 100ms]\nB\n\n[end]\n";
  // B (guide's, after a command) moved down past the blank line: written @guide B.
  const out = written(apply(text, (model) => moveUnits(model.blocks, rowOf(model, "B"), rowOf(model, "B"), 1), "move"));
  assert.equal(out.text, "*s\n@guide\nA\n[wait 100ms]\n\n@guide B\n[end]\n");
  assert.equal(who(out.text).B, "guide");
  // The command moved above the speaker line would leave A and B... still guide's (no change); moving the speaker away from B is refused.
  const model = parseStoryText("*s\n@guide\nA\n[wait 100ms]\nB\n\n[end]\n");
  const speaker = model.blocks.findIndex((block) => block.kind === "speaker");
  const moved = settleRowsEdit(model, moveUnits(model.blocks, speaker, speaker, 1)!, "move");
  if (!("refused" in moved)) assert.equal(who(moved.text).B, "guide");
});

test("finding 1: a line dropped between two of a speaker's lines becomes theirs, and says so", () => {
  const text = "*s\n@guide\nA\n[wait 100ms]\nB\nC\n\nN\n[end]\n";
  const model = parseStoryText(text);
  const result = written(settleRowsEdit(model, pasteRows(model.blocks, rowOf(model, "B") + 1, ["新しい行。"]), "paste", {pastedSpeakers: [null]}));
  assert.deepEqual(result.joined, {speaker: "guide", count: 1});
  assert.equal(who(result.text)["新しい行。"], "guide");
  // Pasted elsewhere after a speaker's last line: a blank line keeps it narration.
  const after = written(settleRowsEdit(model, pasteRows(model.blocks, rowOf(model, "C") + 1, ["地の文。"]), "paste"));
  assert.equal(who(after.text)["地の文。"], null);
  assert.equal(who(after.text).C, "guide");
  assert.equal(after.joined, undefined);
});

test("finding 2: two choices never end up with nothing between them (while the engine reads them as one)", () => {
  assert.equal(adjacentChoicesMerge(4), true);
  assert.equal(adjacentChoicesMerge(5), false, "an engine with the fix: the guard goes away");
  const choice = "*s\n[choice]\n- 傘\n  一緒に。\n- 雨\n  冷たい。\n[endchoice]\n[end]\n";
  assert.deepEqual(apply(choice, (model) => duplicateUnits(model.blocks, 1, 1), "duplicate"), {refused: "adjacentChoices"});
  const between = "*s\n[choice]\n- 傘\n[endchoice]\n\n間の行。\n[choice]\n- 帰る\n[endchoice]\n[end]\n";
  assert.deepEqual(apply(between, (model) => deleteUnits(model.blocks, rowOf(model, "間の行。"), rowOf(model, "間の行。")), "delete"), {refused: "adjacentChoices"});
  // With an engine that keeps them apart, the same edits are fine.
  assert.ok(!("refused" in apply(choice, (model) => duplicateUnits(model.blocks, 1, 1), "duplicate", {adjacentChoices: false})));
});

test("finding 3: a timed choice's default follows its option; cleared (and said) when that option goes", () => {
  const text = "*s\n[choice duration=5s default=2]\n- 手を伸ばす\n  届いた。\n- 何もしない\n  見送った。\n[endchoice]\n[end]\n";
  const option = (model: StoryDocumentModel, name: string) => model.blocks.findIndex((block) => block.kind === "option" && block.option?.text === name);
  const moved = written(apply(text, (model) => moveUnits(model.blocks, option(model, "何もしない"), option(model, "何もしない"), -1), "move"));
  assert.match(moved.text, /\[choice duration=5s default=1\]\n- 何もしない/u);
  const deleted = written(apply(text, (model) => deleteUnits(model.blocks, option(model, "手を伸ばす"), option(model, "手を伸ばす")), "delete"));
  assert.match(deleted.text, /\[choice duration=5s default=1\]\n- 何もしない/u);
  const gone = written(apply(text, (model) => deleteUnits(model.blocks, option(model, "何もしない"), option(model, "何もしない")), "delete"));
  assert.match(gone.text, /\[choice duration=5s\]\n/u);
  assert.equal(gone.clearedDefault, true);
  const copied = written(apply(text, (model) => duplicateUnits(model.blocks, option(model, "手を伸ばす"), option(model, "手を伸ばす")), "duplicate"));
  assert.match(copied.text, /default=3\]/u, "the copy went before it: still the same option");
});

test("finding 8: [if] … [endif] and loops are units; labels never land inside an option or a block", () => {
  const ifs = "[var a=0]\n*s\n[if a > 1]\nx\n[else]\ny\n[endif]\nz\n[end]\n";
  const model = parseStoryText(ifs);
  for (const line of ["[if a > 1]", "[else]", "[endif]"]) assert.deepEqual(widenToUnits(model.blocks, rowOf(model, line), rowOf(model, line)), {first: 2, last: 6, options: false});
  // An inner line still moves on its own (here into the other branch).
  const inner = written(apply(ifs, (m) => moveUnits(m.blocks, rowOf(m, "x"), rowOf(m, "x"), 1), "move"));
  assert.equal(inner.text, "[var a=0]\n*s\n[if a > 1]\n[else]\nx\ny\n[endif]\nz\n[end]\n");
  // The whole block moves past the line below; a lone [endif] duplicates as the whole block.
  assert.equal(written(apply(ifs, (m) => moveUnits(m.blocks, rowOf(m, "[endif]"), rowOf(m, "[endif]"), 1), "move")).text,
    "[var a=0]\n*s\nz\n[if a > 1]\nx\n[else]\ny\n[endif]\n[end]\n");
  const label = "*s\n[choice]\n- 傘\n  一緒に。\n[endchoice]\n*後\n[end]\n";
  assert.deepEqual(apply(label, (m) => moveUnits(m.blocks, rowOf(m, "*後"), rowOf(m, "*後"), -1), "move"), {refused: "labelInBranch"});
  const inIf = "[var a=0]\n*s\n[if a > 1]\nx\n[endif]\n*後\n[end]\n";
  assert.deepEqual(apply(inIf, (m) => moveUnits(m.blocks, rowOf(m, "*後"), rowOf(m, "*後"), -1), "move"), {refused: "labelInBlock"});
  assert.deepEqual(apply(inIf, (m) => duplicateUnits(m.blocks, rowOf(m, "*後"), rowOf(m, "*後")), "duplicate"), {refused: "duplicateLabel"});
  // Into a subroutine: refused with its reason.
  const sub = "*start\n[call 計算 n=1]\n[end]\n\n*計算 n=1\n[local t=0]\n[return n + t]\n";
  assert.deepEqual(apply(sub, (m) => moveUnits(m.blocks, rowOf(m, "[end]"), rowOf(m, "[end]"), -1), "move"), {refused: "runsIntoSubroutine"});
});

test("finding 12: after a move the rows written are selected where their lines are now", () => {
  const text = "*s\n@guide\n一行目。\n\n地の文。\n[end]\n";
  const result = written(apply(text, (model) => moveUnits(model.blocks, rowOf(model, "地の文。"), rowOf(model, "地の文。"), -1), "move"));
  assert.deepEqual(result.lines, [1, 1]);
  assert.equal(result.text.split("\n")[result.lines![0]], "地の文。");
  // A moved option with its lines: the option's line to its last line.
  const timed = "*s\n[choice]\n- a\n  1\n- b\n  2\n  3\n[endchoice]\n[end]\n";
  const moved = written(apply(timed, (m) => moveUnits(m.blocks, rowOf(m, "- b"), rowOf(m, "- b"), -1), "move"));
  assert.deepEqual(moved.text.split("\n").slice(moved.lines![0], moved.lines![1] + 1), ["- b", "  2", "  3"]);
});

test("finding 13: a [choice], [endchoice], [if] or end line alone is no Delete: the whole block goes only by name, with its count", () => {
  const text = "*s\n[choice]\n- 傘\n  一緒に。\n- 雨\n[endchoice]\n後。\n[end]\n";
  const model = parseStoryText(text);
  for (const line of ["[choice]", "[endchoice]"]) {
    const row = rowOf(model, line);
    assert.deepEqual(wholeBlockDelete(model.blocks, row, row, widenToUnits(model.blocks, row, row)), {first: 1, last: 5, lines: 5});
  }
  const option = rowOf(model, "- 傘");
  assert.equal(wholeBlockDelete(model.blocks, option, option, widenToUnits(model.blocks, option, option)), null, "an option deletes with its lines");
  assert.equal(wholeBlockDelete(model.blocks, 1, 5, widenToUnits(model.blocks, 1, 5)), null, "the whole choice selected");
  const ifs = parseStoryText("[var a=0]\n*s\n[if a > 1]\nx\n[endif]\n[end]\n");
  const end = rowOf(ifs, "[endif]");
  assert.deepEqual(wholeBlockDelete(ifs.blocks, end, end, widenToUnits(ifs.blocks, end, end)), {first: 2, last: 4, lines: 3});
});

test("finding 16: a scene with an unclosed choice takes no structural edit, and offers to close it here", () => {
  const text = "*s\n[choice]\n- 傘\n  一緒に。\n後。\n";
  assert.deepEqual(apply(text, (model) => moveUnits(model.blocks, rowOf(model, "後。"), rowOf(model, "後。"), -1), "move"), {refused: "unclosed"});
  const model = parseStoryText(text);
  assert.equal(closingLineAt(model.blocks, rowOf(model, "一緒に。")), "[endchoice]");
  assert.equal(closingLineAt(parseStoryText("*s\n  [if a]\nx\n").blocks, 2), "  [endif]");
  assert.equal(closingLineAt(parseStoryText("*s\nx\n").blocks, 1), null);
});

test("finding 16: lines → label → lines leaves no jump or label behind", () => {
  const text = "*s\n[choice]\n- 傘\n  一緒に。\n- 雨\n  冷たい。\n[endchoice]\n続き。\n[end]\n";
  const model = parseStoryText(text);
  const plan = branchToLabel(model, rowOf(model, "- 傘"), {rejoin: "合流", continue: "続き", end: "終わり"})!;
  assert.match(plan.text, /\*合流/u);
  const middle = parseStoryText(plan.text);
  const back = labelToBranch(middle, storyFacts("s.pxstory", plan.text).facts, rowOf(middle, "- 傘 -> 傘"), 0, "合流")!;
  assert.equal(back.text, text);
});

test("walkthrough: lines move to the previous or next option from a menu", () => {
  const text = "*s\n[choice]\n- a\n  1\n- b\n  2\n[endchoice]\n[end]\n";
  const model = parseStoryText(text);
  const two = rowOf(model, "2");
  assert.equal(neighbourOption(model.blocks, two, two, 1), null, "the last option has no next");
  assert.ok(neighbourOption(model.blocks, two, two, -1));
  const result = written(settleRowsEdit(model, moveUnitsToOption(model.blocks, two, two, -1)!, "move"));
  assert.equal(result.text, "*s\n[choice]\n- a\n  1\n  2\n- b\n[endchoice]\n[end]\n");
});

test("a continuation line is placed like a first line: indented, and escaped when it would read as an option", () => {
  assert.ok(continuesLine("前半\\") && !continuesLine("前半\\\\"));
  const block = parseStoryText("前半\\\n      -- 後半\n").blocks[0]!;
  assert.deepEqual(placeRow(block, 1), ["  前半\\", "  -- 後半"], "an escaped line stays escaped once");
  const dashed = parseStoryText("前半\\\n- 後半\\\n->矢印\n").blocks[0]!;
  assert.deepEqual(placeRow(dashed, 1), ["  前半\\", "  -- 後半\\", "  -->矢印"]);
  const said = parseStoryText("@湊 前半\\\n- 後半\n").blocks[0]!;
  assert.deepEqual(placeRow(said, 1), ["  @湊 前半\\", "  -- 後半"]);
  // What is typed, written: every line escaped and at the row's indentation; shown back as typed.
  const lines = proseToLines("- 一\n->二\n-- 三", "  ");
  assert.deepEqual(lines, ["  -- 一\\", "  -->二\\", "  --- 三"]);
  const read = parseStoryText(`[choice]\n- A\n${lines.join("\n")}\n[endchoice]\n`).blocks.find((item) => item.kind === "narration")!;
  assert.equal(shownStoryText((read as {text: string}).text), "- 一\n->二\n-- 三");
});
