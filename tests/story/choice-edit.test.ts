// Branches inside a choice in the block editor (src/lib/story/flat.ts and
// choice-edit.ts): a choice laid out flat, moving lines in and out of an
// option's lines, deleting and copying whole units, pasting where lines may
// go, and turning a label-and-jump branch into the option's own lines and
// back. Every edit is checked against the Authoring SDK's own reading of the
// result (the same options, each with the lines it should have).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {parseStoryCst, type StoryBlock as SdkBlock} from "../../src/lib/story/sdk/story-syntax.js";
import {analyzeStory} from "../../src/lib/story/analyze.ts";
import {bodyRange, choiceStructure, optionRowsOf, rowsLeadingTo, speakerScopes} from "../../src/lib/story/flat.ts";
import {
  branchSummary, branchToLabel, branchToLabelBlock, deleteUnits, duplicateUnits, insertionPoint, labelToBranch, labelToBranchBlock, moveUnits,
  pasteRows, widenToUnits,
} from "../../src/lib/story/choice-edit.ts";
import type {StoryBlock, StoryDocumentModel} from "../../src/lib/story/model.ts";
import {parseStoryText, serializeStory} from "../../src/lib/story/parse.ts";
import {reparseStory} from "../../src/lib/story/incremental.ts";

const scene = [
  "*start",
  "下雨了。",
  "[choice]",
  "- 撐傘",
  "  @店長 一起撐吧。",
  "  兩人走進雨裡。",
  "- 淋雨",
  "  好冷！",
  "  - 這行開頭是連字號",
  "[endchoice]",
  "雨停了。",
  "",
].join("\n").replace("  - 這行", "  -- 這行");

const text = (model: StoryDocumentModel, blocks: readonly StoryBlock[]) => serializeStory({...model, blocks: blocks as StoryBlock[]});
const row = (model: StoryDocumentModel, line: string) => model.blocks.findIndex((block) => block.lines[0]!.trim() === line);

/** Each choice of `source` as the SDK reads it: option text → its lines (trimmed), in order. */
function choices(source: string): Record<string, string[]>[] {
  const result: Record<string, string[]>[] = [];
  const visit = (blocks: readonly SdkBlock[]) => {
    for (const block of blocks) {
      if (block.kind !== "choice") continue;
      const options: Record<string, string[]> = {};
      for (const item of block.items) {
        if (!item.option) continue;
        options[item.option.text] = (item.body ?? []).flatMap((inner) => inner.lines.map((line) => line.trim())).filter(Boolean);
        visit(item.body ?? []);
      }
      result.push(options);
    }
  };
  visit(parseStoryCst(source).blocks);
  return result;
}

test("a choice is laid out flat: [choice], each option followed by its lines, [endchoice]; the text comes back byte for byte", () => {
  const model = parseStoryText(scene);
  assert.deepEqual(model.blocks.map((block) => block.kind), [
    "label", "narration", "choiceHead", "option", "dialogue", "narration", "option", "narration", "narration", "choiceEnd", "narration",
  ]);
  assert.equal(serializeStory(model), scene);
  for (const variant of [scene.replaceAll("\n", "\r\n"), `﻿${scene}`, scene.slice(0, -1)]) assert.equal(serializeStory(parseStoryText(variant)), variant);
  const structure = choiceStructure(model.blocks);
  const head = row(model, "[choice]");
  assert.deepEqual(optionRowsOf(model.blocks, head), [3, 6]);
  assert.deepEqual(bodyRange(model.blocks, 3), [4, 6]);
  assert.deepEqual(bodyRange(model.blocks, 6), [7, 9]);
  assert.equal(structure.end.get(head), 9);
  assert.deepEqual(structure.depth, [0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0]);
  assert.deepEqual(structure.owner.slice(4, 9), [3, 3, -1, 6, 6]);
});

test("nested choices: options and lines one level deeper per choice", () => {
  const source = ["[choice]", "- A", "  [choice]", "  - A1", "    a1", "  - A2", "  [endchoice]", "- B", "[endchoice]", ""].join("\n");
  const model = parseStoryText(source);
  const structure = choiceStructure(model.blocks);
  assert.deepEqual(model.blocks.map((block) => block.kind), ["choiceHead", "option", "choiceHead", "option", "narration", "option", "choiceEnd", "option", "choiceEnd"]);
  assert.deepEqual(structure.depth.slice(0, 9), [0, 0, 1, 1, 2, 1, 1, 0, 0]);
  assert.deepEqual(optionRowsOf(model.blocks, 2), [3, 5]);
  assert.deepEqual(optionRowsOf(model.blocks, 0), [1, 7]);
});

test("each branch starts without a speaker, and a line in one branch does not see another branch", () => {
  const source = ["@白音", "第一句", "[choice]", "- A", "  narration A", "  [bg room]", "- B", "  narration B", "[endchoice]", "after", ""].join("\n");
  const model = parseStoryText(source);
  const scopes = speakerScopes(model.blocks);
  assert.equal(scopes[row(model, "narration A")], null);
  const facts = analyzeStory(model);
  assert.equal(facts.speakerOf.get(model.blocks[row(model, "narration B")]!.id), null);
  // What leads to a line of B: everything before it except A's lines.
  const leading = rowsLeadingTo(model.blocks, row(model, "narration B"));
  assert.ok(!leading.includes(row(model, "[bg room]")));
  assert.ok(leading.includes(row(model, "- A")));
  // After the choice, neither branch is on the way (what came before the choice is).
  assert.ok(!rowsLeadingTo(model.blocks, row(model, "after")).includes(row(model, "[bg room]")));
});

test("editing inside a choice re-reads the choice; rows elsewhere keep their objects", () => {
  const model = parseStoryText(scene);
  const changed = scene.replace("好冷！", "好冷啊！");
  const next = reparseStory({text: scene, model}, changed);
  assert.equal(serializeStory(next), changed);
  assert.equal(next.blocks[0], model.blocks[0], "the label before the choice is the same row");
  assert.deepEqual(next.blocks.map((block) => block.kind), model.blocks.map((block) => block.kind));
});

// Moving -------------------------------------------------------------------------------------

function move(source: string, line: string, delta: -1 | 1, times = 1): string {
  let current = source;
  let at = row(parseStoryText(current), line);
  for (let step = 0; step < times; step += 1) {
    const model = parseStoryText(current);
    const edit = moveUnits(model.blocks, at, at, delta);
    assert.ok(edit, `move ${step}`);
    current = text(model, edit.blocks);
    at = edit.first;
  }
  return current;
}

test("a line moves within its option, out of it past the option above, and into the option above from below", () => {
  // Up within the branch.
  assert.deepEqual(choices(move(scene, "兩人走進雨裡。", -1))[0], {撐傘: ["兩人走進雨裡。", "@店長 一起撐吧。"], 淋雨: ["好冷！", "-- 這行開頭是連字號"]});
  // Up from the first line of the second option: the end of the first option's lines.
  assert.deepEqual(choices(move(scene, "好冷！", -1))[0], {撐傘: ["@店長 一起撐吧。", "兩人走進雨裡。", "好冷！"], 淋雨: ["-- 這行開頭是連字號"]});
  // Up from the first line of the first option: above the choice.
  const out = move(scene, "@店長 一起撐吧。", -1);
  assert.deepEqual(choices(out)[0], {撐傘: ["兩人走進雨裡。"], 淋雨: ["好冷！", "-- 這行開頭是連字號"]});
  assert.ok(out.includes("下雨了。\n@店長 一起撐吧。\n[choice]"), "unindented, right above [choice]");
  // Down from the last line: out of the choice, right after it.
  const after = move(scene, "-- 這行開頭是連字號", 1);
  assert.deepEqual(choices(after)[0], {撐傘: ["@店長 一起撐吧。", "兩人走進雨裡。"], 淋雨: ["好冷！"]});
  assert.ok(after.includes("[endchoice]\n-- 這行開頭是連字號\n雨停了。"));
  // From above the choice down: into the first option's lines, indented.
  const into = move(scene, "下雨了。", 1);
  assert.deepEqual(choices(into)[0], {撐傘: ["下雨了。", "@店長 一起撐吧。", "兩人走進雨裡。"], 淋雨: ["好冷！", "-- 這行開頭是連字號"]});
  assert.ok(into.includes("- 撐傘\n  下雨了。\n"));
  // From below the choice up: the last option's lines.
  assert.deepEqual(choices(move(scene, "雨停了。", -1))[0]!.淋雨, ["好冷！", "-- 這行開頭是連字號", "雨停了。"]);
});

test("a line that starts with \"- \" moving into a choice is written \"-- \" and stays a line", () => {
  const source = ["- 不是選項的一行", "[choice]", "- A", "[endchoice]", ""].join("\n");
  const moved = move(source, "- 不是選項的一行", 1);
  assert.deepEqual(choices(moved)[0], {A: ["-- 不是選項的一行"]});
});

test("an option moves with its lines among the options; a whole choice moves as one", () => {
  const swapped = move(scene, "- 淋雨", -1);
  assert.deepEqual(Object.keys(choices(swapped)[0]!), ["淋雨", "撐傘"]);
  assert.deepEqual(choices(swapped)[0]!.淋雨, ["好冷！", "-- 這行開頭是連字號"]);
  assert.equal(moveUnits(parseStoryText(scene).blocks, row(parseStoryText(scene), "- 撐傘"), row(parseStoryText(scene), "- 撐傘"), -1), null, "the first option stays first");
  const whole = move(scene, "[choice]", -1);
  assert.ok(whole.startsWith("*start\n[choice]\n"));
  assert.deepEqual(choices(whole)[0], choices(scene)[0]);
  // Moving a whole choice down past a line, then into another choice's option.
  const two = `${scene}[choice]\n- X\n[endchoice]\n`;
  const nested = move(two, "[choice]", 1, 2);
  const read = choices(nested);
  assert.equal(read.length, 2, "nested: the outer choice and the moved one");
  assert.ok(read.some((choice) => Object.keys(choice).join() === "X"));
  assert.ok(nested.includes("- X\n  [choice]\n  - 撐傘\n    @店長 一起撐吧。"), "re-indented one level deeper");
});

test("a selection across levels widens to whole units", () => {
  const model = parseStoryText(scene);
  // From a line inside the first option to the line after the choice: the whole choice and that line.
  const units = widenToUnits(model.blocks, row(model, "兩人走進雨裡。"), row(model, "雨停了。"))!;
  assert.deepEqual([units.first, units.last], [row(model, "[choice]"), row(model, "雨停了。")]);
  // An option: with its lines.
  const option = widenToUnits(model.blocks, row(model, "- 撐傘"), row(model, "- 撐傘"))!;
  assert.deepEqual([option.first, option.last, option.options], [3, 5, true]);
  // [endchoice]: the whole choice.
  const end = widenToUnits(model.blocks, row(model, "[endchoice]"), row(model, "[endchoice]"))!;
  assert.deepEqual([end.first, end.last], [2, 9]);
  // Every option of a choice: the whole choice.
  const all = widenToUnits(model.blocks, 3, 8)!;
  assert.deepEqual([all.first, all.last, all.options], [2, 9, false]);
});

test("deleting an option takes its lines; deleting the last option takes the choice", () => {
  const model = parseStoryText(scene);
  const one = deleteUnits(model.blocks, row(model, "- 撐傘"), row(model, "- 撐傘"))!;
  assert.deepEqual(choices(text(model, one.blocks))[0], {淋雨: ["好冷！", "-- 這行開頭是連字號"]});
  const again = parseStoryText(text(model, one.blocks));
  const none = deleteUnits(again.blocks, row(again, "- 淋雨"), row(again, "- 淋雨"))!;
  assert.equal(text(again, none.blocks), "*start\n下雨了。\n雨停了。\n");
});

test("duplicating an option copies it with its lines, as another option", () => {
  const model = parseStoryText(scene);
  const copy = duplicateUnits(model.blocks, row(model, "- 淋雨"), row(model, "- 淋雨"))!;
  const read = parseStoryCst(text(model, copy.blocks)).blocks.find((block) => block.kind === "choice");
  assert.equal(read?.kind === "choice" && read.items.filter((item) => item.option).length, 3);
});

test("pasting lands where lines may go: never between [choice] and its first option; option lines outside a choice become a choice", () => {
  const model = parseStoryText(scene);
  const head = row(model, "[choice]");
  assert.equal(insertionPoint(model.blocks, head + 1), head + 2, "after [choice]: into the first option's lines");
  const pasted = pasteRows(model.blocks, head + 1, ["貼上的一行"]);
  assert.deepEqual(choices(text(model, pasted.blocks))[0]!.撐傘, ["貼上的一行", "@店長 一起撐吧。", "兩人走進雨裡。"]);
  // Option lines (cut from a choice) pasted at the top level: a choice of their own.
  const options = pasteRows(model.blocks, 1, ["- 新的選項", "  它的一行"]);
  const read = choices(text(model, options.blocks));
  assert.equal(read.length, 2);
  assert.deepEqual(read[0], {新的選項: ["它的一行"]});
  // Pasted at the end of a branch (before the next option): another option of that choice.
  const among = pasteRows(model.blocks, row(model, "- 淋雨"), ["- 第三個", "  它的一行"]);
  assert.deepEqual(Object.keys(choices(text(model, among.blocks))[0]!), ["撐傘", "第三個", "淋雨"]);
});

test("a one-line summary of an option's lines: the first line the player sees and how many rows", () => {
  const model = parseStoryText(scene);
  assert.deepEqual(branchSummary(model.blocks, row(model, "- 撐傘")), {first: "店長：一起撐吧。", count: 2});
  assert.equal(branchSummary(parseStoryText("[choice]\n- A\n[endchoice]\n").blocks, 1), null);
});

// Converting ---------------------------------------------------------------------------------

test("an option's lines become a label after the choice (jumping back), and come back again", () => {
  const model = parseStoryText(scene);
  const at = row(model, "- 撐傘");
  assert.equal(branchToLabelBlock(model, at), null);
  const plan = branchToLabel(model, at, {rejoin: "選擇之後"})!;
  const lines = plan.text.split("\n");
  assert.ok(lines.includes("- 撐傘 -> 撐傘"));
  assert.ok(lines.includes("*撐傘"));
  assert.ok(lines.includes("@店長 一起撐吧。"), "unindented under the label");
  assert.ok(lines.includes("[jump 選擇之後]"));
  assert.deepEqual(choices(plan.text)[0], {撐傘: [], 淋雨: ["好冷！", "-- 這行開頭是連字號"]});
  // And back: the label's lines under the option, the label and its jump back gone.
  const converted = parseStoryText(plan.text);
  const option = row(converted, "- 撐傘 -> 撐傘");
  assert.equal(labelToBranchBlock(converted, analyzeStory(converted), option), null);
  const back = labelToBranch(converted, analyzeStory(converted), option)!;
  assert.deepEqual(choices(back.text)[0], choices(scene)[0]);
  assert.ok(!back.text.includes("*撐傘"));
});

test("a label used by another jump, or in another scene, stays a label", () => {
  const source = ["[choice]", "- A -> a", "- B", "[endchoice]", "[jump a]", "*a", "A", "[end]", ""].join("\n");
  const model = parseStoryText(source);
  assert.equal(labelToBranchBlock(model, analyzeStory(model), 1), "shared");
  const single = parseStoryText(["[choice]", "- A -> a", "- B", "[endchoice]", "B", "[end]", "*a", "A", "[end]", ""].join("\n"));
  assert.equal(labelToBranchBlock(single, analyzeStory(single), 1), null);
  assert.equal(labelToBranchBlock(single, analyzeStory(single), 1, 1), "shared", "referenced from another scene");
  // A label that ran on into the next one keeps going there: after [endchoice] the story reaches it anyway...
  const runsOn = parseStoryText(["[choice]", "- A -> a", "- B -> b", "[endchoice]", "*a", "A", "*b", "B", "[end]", ""].join("\n"));
  const plan = labelToBranch(runsOn, analyzeStory(runsOn), 1)!;
  assert.deepEqual(choices(plan.text)[0], {A: ["A"], B: []});
  assert.ok(plan.text.includes("[endchoice]\n*b"));
  // ...and where it would not, the lines end with a jump there.
  const elsewhere = parseStoryText(["[choice]", "- A -> a", "- B", "[endchoice]", "After.", "[end]", "*a", "A", "*b", "B", "[end]", ""].join("\n"));
  const kept = labelToBranch(elsewhere, analyzeStory(elsewhere), 1)!;
  assert.deepEqual(choices(kept.text)[0], {A: ["A", "[jump b]"], B: []});
});

test("an option inside another option's lines, or in a subroutine, is not converted", () => {
  const nested = parseStoryText(["[choice]", "- A", "  [choice]", "  - A1", "    x", "  [endchoice]", "[endchoice]", ""].join("\n"));
  assert.equal(branchToLabelBlock(nested, 3), "nested");
  const sub = parseStoryText(["*shop count=1", "[choice]", "- A", "  x", "[endchoice]", "[return]", ""].join("\n"));
  assert.equal(branchToLabelBlock(sub, 2), "subroutine");
});
