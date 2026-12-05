// "+ New label" in a choice option's target (src/lib/story/new-label.ts): the
// branch is made after the choice with a placeholder line and a jump back to
// where the story continues; names are written in any script (revision 4).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {labelIdFor, labelTitleOf, labelTitles, newLabelUnavailable, planNewLabel} from "../../src/lib/story/new-label.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";
import {optionRowsOf} from "../../src/lib/story/flat.ts";
import type {StoryDocumentModel} from "../../src/lib/story/model.ts";

/** Option row `sub` of the `nth` choice. */
function optionRow(model: StoryDocumentModel, sub: number, nth = 0): number {
  const head = model.blocks.map((block, at) => (block.kind === "choiceHead" ? at : -1)).filter((at) => at >= 0)[nth]!;
  return optionRowsOf(model.blocks, head)[sub]!;
}

const scene = [
  "*start",
  "下雨了。",
  "[choice]",
  "- 撐傘",
  "- 跑回家",
  "[endchoice]",
  "雨停了。",
  "",
].join("\n");

test("label names: the typed name in any script, spaces joined, punctuation left out", () => {
  assert.equal(labelIdFor("umbrella", new Set()), "umbrella");
  assert.equal(labelIdFor("umbrella", new Set(["Umbrella"])), "umbrella-2");
  assert.equal(labelIdFor("撐傘", new Set()), "撐傘");
  assert.equal(labelIdFor("撐傘", new Set(["撐傘"])), "撐傘-2");
  assert.equal(labelIdFor("Umbrella 傘", new Set()), "Umbrella_傘");
  assert.equal(labelIdFor("go home", new Set()), "go_home");
  assert.equal(labelIdFor("公園　夜", new Set()), "公園_夜");
  assert.equal(labelIdFor("「回家」。", new Set()), "回家");
  assert.equal(labelIdFor("ＨＰ", new Set()), "HP", "NFKC");
  assert.equal(labelIdFor("。、", new Set()), "branch1");
});

test("a new label goes after the choice, with a placeholder line and a jump back to the line after the choice", () => {
  const model = parseStoryText(scene);
  const plan = planNewLabel(model, optionRow(model, 0), "撐傘", "（在這裡寫「撐傘」這條路線）", {names: {rejoin: "選擇之後"}});
  assert.ok(plan);
  assert.equal(plan.id, "撐傘");
  assert.equal(plan.rejoin, "選擇之後");
  const lines = plan.text.split("\n");
  assert.deepEqual(lines, [
    "*start",
    "下雨了。",
    "[choice]",
    "- 撐傘 -> 撐傘",
    "- 跑回家",
    "[endchoice]",
    "[jump 選擇之後]",
    "",
    "*撐傘",
    "（在這裡寫「撐傘」這條路線）",
    "[jump 選擇之後]",
    "",
    "*選擇之後",
    "雨停了。",
    "",
  ]);
  assert.equal(lines[plan.focusLine - 1], "（在這裡寫「撐傘」這條路線）");
  assert.ok(!plan.text.includes("@title"), "no title comment for new labels");
});

test("a title comment written by an older Studio is still read", () => {
  const reparsed = parseStoryText("; @title 撐傘\n*branch1\nText\n");
  assert.equal(labelTitles(reparsed.blocks).get("branch1"), "撐傘");
  assert.equal(labelTitleOf(reparsed.blocks.find((block) => block.kind === "comment")), "撐傘");
});

test("the second branch jumps back to the same place and sits after the first", () => {
  const base = parseStoryText(scene);
  const first = planNewLabel(base, optionRow(base, 0), "撐傘", "A")!;
  const model = parseStoryText(first.text);
  const second = planNewLabel(model, optionRow(model, 1), "run", "B")!;
  assert.equal(second.id, "run");
  assert.equal(second.rejoin, "after_choice");
  const lines = second.text.split("\n");
  assert.ok(lines.indexOf("*run") > lines.indexOf("*撐傘"));
  assert.ok(lines.indexOf("*run") < lines.indexOf("*after_choice"));
  assert.equal(lines.filter((line) => line === "*after_choice").length, 1);
  assert.equal(lines[second.focusLine - 1], "B");
});

test("a choice at the end of a scene: the branch has no jump back", () => {
  const model = parseStoryText("[choice]\n- 好\n[endchoice]\n");
  const plan = planNewLabel(model, optionRow(model, 0), "yes", "…")!;
  assert.equal(plan.rejoin, null);
  assert.ok(!plan.text.includes("[jump"));
});

test("an existing label right after the choice is where the branch returns", () => {
  const model = parseStoryText("[choice]\n- a\n[endchoice]\n*later\nText.\n");
  const plan = planNewLabel(model, optionRow(model, 0), "a", "…")!;
  assert.equal(plan.rejoin, "later");
  assert.ok(plan.text.includes("[jump later]"));
});

// The flow never changes: a small runner plays a scene (choices picked in order, `[if name]` true
// when `name` is in `flags`) and lists what the player sees, before and after the new label.

function play(source: string, picks: number[], flags: ReadonlySet<string> = new Set()): string[] {
  const blocks = parseStoryText(source).blocks;
  const labels = new Map<string, number>();
  blocks.forEach((block, at) => {
    if (block.kind === "label") labels.set(block.name, at);
  });
  const isCmd = (at: number, ...names: string[]) => {
    const block = blocks[at];
    return block?.kind === "command" && names.includes(block.name);
  };
  // From inside a chain at `at`, the matching [else]/[elseif]/[endif] (`stopAtElse`) or [endif].
  const skip = (from: number, stopAtElse: boolean) => {
    let open = 0;
    for (let at = from; at < blocks.length; at += 1) {
      if (isCmd(at, "if")) open += 1;
      else if (isCmd(at, "endif")) {
        if (open === 0) return at;
        open -= 1;
      } else if (open === 0 && stopAtElse && isCmd(at, "else", "elseif")) return at;
    }
    return blocks.length;
  };
  const out: string[] = [];
  const pending: string[] = [];
  const queue = [...picks];
  let at = 0;
  for (let steps = 0; at < blocks.length && steps < 1000; steps += 1) {
    const block = blocks[at]!;
    if (block.kind === "narration" || block.kind === "dialogue") {
      out.push(block.text);
      at += 1;
    } else if (block.kind === "choiceHead") {
      const rows = optionRowsOf(blocks, at);
      const pick = queue.shift();
      if (pick === undefined) return [...out, "<waiting at a choice>"];
      const row = rows[pick]!;
      const option = (blocks[row] as {option: {text: string; target: string}}).option;
      out.push(`> ${option.text}`);
      pending.push(option.target.trim());
      at = row + 1;
    } else if (block.kind === "option" || block.kind === "choiceEnd") {
      // The end of the picked option's lines: its target, else after [endchoice].
      const target = pending.pop() ?? "";
      if (target) {
        const label = labels.get(target);
        if (label === undefined) return [...out, "<no target>"];
        at = label;
      } else {
        let depth = 0;
        for (; at < blocks.length; at += 1) {
          if (blocks[at]!.kind === "choiceHead") depth += 1;
          if (blocks[at]!.kind === "choiceEnd" && depth-- === 0) break;
        }
        at += 1;
      }
    } else if (block.kind === "command" && block.name === "jump") {
      const target = labels.get(block.args[0]!.raw);
      if (target === undefined) return [...out, "<no label>"];
      at = target;
    } else if (block.kind === "command" && block.name === "end") {
      return out;
    } else if (block.kind === "command" && (block.name === "if" || block.name === "elseif")) {
      if (flags.has(block.args.map((arg) => arg.raw).join(" "))) at += 1;
      else {
        const stop = skip(at + 1, true);
        at = isCmd(stop, "else") || isCmd(stop, "endif") ? stop + 1 : stop;
      }
    } else if (block.kind === "command" && block.name === "else") {
      at = skip(at + 1, false) + 1; // the true part ran: past the [endif]
    } else at += 1;
  }
  return out;
}

function addBranch(source: string, sub: number, typed = "new", nth = 0) {
  const model = parseStoryText(source);
  return planNewLabel(model, optionRow(model, sub, nth), typed, "(write here)");
}

/** No label line between an [if] and its [endif]. */
function labelsOutsideIfs(source: string) {
  let depth = 0;
  for (const line of source.split("\n").map((item) => item.trim())) {
    if (line.startsWith("[if ")) depth += 1;
    else if (line === "[endif]") depth -= 1;
    else if (line.startsWith("*")) assert.equal(depth, 0, `label ${line} inside an [if]`);
  }
}

test("a branch that ran on into the rejoin label still goes there, not into the new branch", () => {
  const before = [
    "*start", "[choice]", "- A -> a", "- B -> b", "- C", "[endchoice]", "",
    "*a", "A text", "[jump end]", "", "*b", "B text", "", "*end", "The end", "",
  ].join("\n");
  const plan = addBranch(before, 2, "c")!;
  assert.equal(plan.rejoin, "end");
  assert.deepEqual(play(plan.text, [0]), play(before, [0]));
  assert.deepEqual(play(plan.text, [1]), ["> B", "B text", "The end"]);
  assert.deepEqual(play(plan.text, [1]), play(before, [1]));
  assert.deepEqual(play(plan.text, [2]), ["> C", "(write here)", "The end"]);
  assert.equal(plan.text.split("\n")[plan.focusLine - 1], "(write here)");
  assert.equal(plan.text.split("\n").filter((line) => line === "[jump end]").length, 3, "B gets its own jump to end");
});

test("an option that goes straight to the rejoin label: the new branch still goes before that label", () => {
  const before = [
    "*start", "[choice]", "- A -> a", "- B -> b", "- Skip -> end", "- C", "[endchoice]", "",
    "*a", "A text", "[jump end]", "", "*b", "B text", "", "*end", "The end", "",
  ].join("\n");
  const plan = addBranch(before, 3, "c")!;
  const lines = plan.text.split("\n");
  assert.ok(lines.indexOf("*c") < lines.indexOf("*end"));
  assert.ok(!plan.text.includes("scene_end"));
  for (const pick of [0, 1, 2]) assert.deepEqual(play(plan.text, [pick]), play(before, [pick]));
  assert.deepEqual(play(plan.text, [3]), ["> C", "(write here)", "The end"]);
});

test("a choice inside [if]: the branch goes after the [endif] and returns to the line after it", () => {
  const before = [
    "*start", "[if flag]", "[choice]", "- A -> a", "- B", "[endchoice]", "[endif]", "after if", "[end]", "",
    "*a", "A text", "[jump start]", "",
  ].join("\n");
  const plan = addBranch(before, 1, "b")!;
  labelsOutsideIfs(plan.text);
  const flag = new Set(["flag"]);
  assert.deepEqual(play(plan.text, []), play(before, []));
  assert.deepEqual(play(plan.text, [], flag), play(before, [], flag));
  assert.deepEqual(play(plan.text, [1], flag), ["> B", "(write here)", "after if"]);
  assert.equal(plan.text.split("\n")[plan.focusLine - 1], "(write here)");
});

test("a choice that ends the true part of [if] … [else]: the branch rejoins after the [endif]", () => {
  const before = ["[if flag]", "[choice]", "- A", "[endchoice]", "[else]", "No choice.", "[endif]", "Then.", ""].join("\n");
  const plan = addBranch(before, 0, "a")!;
  labelsOutsideIfs(plan.text);
  assert.deepEqual(play(plan.text, []), play(before, []));
  assert.deepEqual(play(plan.text, [0], new Set(["flag"])), ["> A", "(write here)", "Then."]);
});

test("a choice inside [if] with more of the [if] after it: no new label, unless another branch shows where to rejoin", () => {
  const stuck = ["[if flag]", "[choice]", "- A", "[endchoice]", "Still inside.", "[endif]", ""].join("\n");
  const model = parseStoryText(stuck);
  assert.equal(newLabelUnavailable(model, optionRow(model, 0)), "inside-if");
  assert.equal(planNewLabel(model, optionRow(model, 0), "a", "…"), null);

  const rejoins = [
    "[if flag]", "[choice]", "- A -> a", "- B", "[endchoice]", "Still inside.", "[endif]", "Out.", "",
    "*a", "A text", "[jump later]", "*later", "Later.", "",
  ].join("\n");
  assert.equal(newLabelUnavailable(parseStoryText(rejoins), optionRow(parseStoryText(rejoins), 1)), null);
  const plan = addBranch(rejoins, 1, "b")!;
  labelsOutsideIfs(plan.text);
  const flag = new Set(["flag"]);
  assert.deepEqual(play(plan.text, []), play(rejoins, []));
  assert.deepEqual(play(plan.text, [0], flag), play(rejoins, [0], flag));
  assert.deepEqual(play(plan.text, [1], flag), ["> B", "(write here)", "Later."]);
});

test("a choice inside another choice's branch: both choices' paths stay as they were", () => {
  const before = [
    "*start", "[choice]", "- A -> a", "- B -> b", "[endchoice]",
    "*a", "A", "[choice]", "- A1 -> a1", "- A2", "[endchoice]",
    "*a1", "A1 text",
    "*b", "B", "",
  ].join("\n");
  const plan = addBranch(before, 1, "a2", 1)!;
  assert.equal(plan.rejoin, "b", "the inner choice's other branch runs on into *b");
  assert.deepEqual(play(plan.text, [0, 0]), play(before, [0, 0]));
  assert.deepEqual(play(plan.text, [1]), play(before, [1]));
  assert.deepEqual(play(plan.text, [0, 1]), ["> A", "A", "> A2", "(write here)", "B"]);
  // The outer choice still works too.
  const outer = addBranch(before, 0, "x", 0);
  assert.ok(outer);
});

test("a choice that is the last thing in a scene, its branch running off the end: it still ends there", () => {
  const before = ["*start", "[choice]", "- A -> a", "- B", "[endchoice]", "*a", "A text", ""].join("\n");
  const plan = addBranch(before, 1, "b")!;
  assert.equal(plan.rejoin, null);
  assert.deepEqual(play(plan.text, [0]), ["> A", "A text"]);
  assert.deepEqual(play(plan.text, [1]), ["> B", "(write here)"]);
  // A second new branch keeps both endings.
  const reparsed = parseStoryText(plan.text);
  const again = planNewLabel(reparsed, optionRow(reparsed, 0), "a2", "(two)");
  assert.ok(again);
});
