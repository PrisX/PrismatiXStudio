// The storyboard (src/lib/play/storyboard.ts) plays two [choice] blocks in a
// row as two menus, as the engine does since 7760dd28 (a Duplicate on a
// choice makes exactly that), and shows an escaped text line ("-- ", "-->")
// as the player sees it.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {parseStoryText} from "../../src/lib/story/parse.ts";

// storyboard.ts is written for the app's build ("@/" imports): loaded at run time, outside the tests' type check.
interface TraceStep {kind: string; text?: string; choice?: {options: {text: string}[]}}
const storyboard = "../../src/lib/play/storyboard.ts";
const {buildTrace} = await import(storyboard) as {
  buildTrace(source: unknown, start: {sceneId: string}, options?: {decisions?: number[]}): {steps: TraceStep[]};
};

const scene = (text: string) => ({scenes: [{id: "main", title: "main", path: "Story/main.pxstory", model: parseStoryText(text)}]});

test("two choices in a row are two menus, each picked on its own", () => {
  const text = "*開始\n前一句。\n[choice]\n- 去公園\n  公園一。\n- 回家\n  家一。\n[endchoice]\n[choice]\n- 回家\n  家二。\n- 去公園\n  公園二。\n[endchoice]\n結尾。\n";
  const trace = buildTrace(scene(text), {sceneId: "main"}, {decisions: [0, 1]});
  const menus = trace.steps.filter((step) => step.kind === "choice");
  assert.equal(menus.length, 2);
  assert.deepEqual(menus.map((menu) => menu.choice!.options.map((option) => option.text)), [["去公園", "回家"], ["回家", "去公園"]]);
  const lines = trace.steps.filter((step) => step.kind === "text").map((step) => step.text);
  assert.deepEqual(lines, ["前一句。", "公園一。", "公園二。", "結尾。"]);
});

test("an escaped line shows one hyphen fewer, on a first line and on a continuation line", () => {
  const text = "*開始\n[choice]\n- A\n  -- 破折號\\\n  -->箭頭\n[endchoice]\n";
  const trace = buildTrace(scene(text), {sceneId: "main"});
  const lines = trace.steps.filter((step) => step.kind === "text").map((step) => step.text);
  assert.deepEqual(lines, ["- 破折號\n->箭頭"]);
});
