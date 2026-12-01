// "+ New label" in a choice option's target (src/lib/story/new-label.ts): the
// branch is made after the choice with a placeholder line and a jump back to
// where the story continues; a name the engine does not take yet (Chinese,
// Japanese) gets an ASCII label and keeps the typed name as its title.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {labelIdFor, labelTitleOf, labelTitles, planNewLabel} from "../../src/lib/story/new-label.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";

const scene = [
  "*start",
  "下雨了。",
  "[choice]",
  "- 撐傘 -> ",
  "- 跑回家 -> ",
  "[endchoice]",
  "雨停了。",
  "",
].join("\n");

test("label names: the typed name when the engine takes it, else an ASCII one", () => {
  assert.equal(labelIdFor("umbrella", new Set()), "umbrella");
  assert.equal(labelIdFor("umbrella", new Set(["Umbrella"])), "umbrella-2");
  assert.equal(labelIdFor("撐傘", new Set()), "branch1");
  assert.equal(labelIdFor("撐傘", new Set(["branch1"])), "branch2");
  assert.equal(labelIdFor("Umbrella 傘", new Set()), "Umbrella");
  assert.equal(labelIdFor("go home", new Set()), "go_home");
});

test("a new label goes after the choice, with a placeholder line and a jump back to the line after the choice", () => {
  const model = parseStoryText(scene);
  const choice = model.blocks.findIndex((block) => block.kind === "choice");
  const plan = planNewLabel(model, choice, 0, "撐傘", "（在這裡寫「撐傘」這條路線）");
  assert.ok(plan);
  assert.equal(plan.id, "branch1");
  assert.equal(plan.rejoin, "after_choice");
  const lines = plan.text.split("\n");
  assert.deepEqual(lines.slice(0, 15), [
    "*start",
    "下雨了。",
    "[choice]",
    "- 撐傘 -> branch1",
    "- 跑回家 -> ",
    "[endchoice]",
    "; @title 撐傘",
    "*branch1",
    "（在這裡寫「撐傘」這條路線）",
    "[jump after_choice]",
    "",
    "*after_choice",
    "雨停了。",
    "",
    "",
  ].slice(0, lines.length >= 15 ? 15 : lines.length));
  assert.equal(lines[plan.focusLine - 1], "（在這裡寫「撐傘」這條路線）");
  // The title line names the label in the editor.
  const reparsed = parseStoryText(plan.text);
  assert.equal(labelTitles(reparsed.blocks).get("branch1"), "撐傘");
  assert.equal(labelTitleOf(reparsed.blocks.find((block) => block.kind === "comment")), "撐傘");
});

test("the second branch jumps back to the same place and sits after the first", () => {
  const first = planNewLabel(parseStoryText(scene), 2, 0, "撐傘", "A")!;
  const model = parseStoryText(first.text);
  const choice = model.blocks.findIndex((block) => block.kind === "choice");
  const second = planNewLabel(model, choice, 1, "run", "B")!;
  assert.equal(second.id, "run");
  assert.equal(second.rejoin, "after_choice");
  const lines = second.text.split("\n");
  assert.ok(lines.indexOf("*run") > lines.indexOf("*branch1"));
  assert.ok(lines.indexOf("*run") < lines.indexOf("*after_choice"));
  assert.equal(lines.filter((line) => line === "*after_choice").length, 1);
  assert.ok(!second.text.includes("; @title run"), "a name the engine takes needs no title line");
  assert.equal(lines[second.focusLine - 1], "B");
});

test("a choice at the end of a scene: the branch has no jump back", () => {
  const model = parseStoryText("[choice]\n- 好 -> \n[endchoice]\n");
  const plan = planNewLabel(model, 0, 0, "yes", "…")!;
  assert.equal(plan.rejoin, null);
  assert.ok(!plan.text.includes("[jump"));
});

test("an existing label right after the choice is where the branch returns", () => {
  const model = parseStoryText("[choice]\n- a -> \n[endchoice]\n*later\nText.\n");
  const plan = planNewLabel(model, 0, 0, "a", "…")!;
  assert.equal(plan.rejoin, "later");
  assert.ok(plan.text.includes("[jump later]"));
});
