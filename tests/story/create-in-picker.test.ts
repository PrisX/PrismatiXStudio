// "新增變數" and "新增副程式" in the pickers (lib/story/create-in-picker.ts):
// names in any script, refused when already in reach; a variable declared
// where the compiler wants it (a [local] under its subroutine's label when
// asked, else with the scene's [var] lines); a subroutine at the scene's end
// with its parameters and [return], after an [end] when the scene's last line
// would run on into it. With the engine's SDK the result compiles without a
// new error, the [call] or [set] that took the name included.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {defaultValue, newNameProblem, planSubroutine, planVariable} from "../../src/lib/story/create-in-picker.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const sdkEntry = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src", "index.js") : "";
const sdk = sdkEntry && existsSync(sdkEntry) ? await import(pathToFileURL(sdkEntry).href) as {
  parseStory(text: string, path: string): unknown;
  compileStory(document: unknown, options: {documentId: string}): {diagnostics: {severity: string; code: string; message: string}[]};
} : undefined;
const errors = (text: string) => sdk!.compileStory(sdk!.parseStory(text, "Story/main.pxstory"), {documentId: "main"}).diagnostics.filter((item) => item.severity === "error");

/** `source` with `lines` inserted before row `at` (rows as the editor lays them out). */
function insert(source: string, at: number, lines: readonly string[]): string {
  const blocks = parseStoryText(source).blocks;
  const before = blocks.slice(0, at).flatMap((block) => block.lines);
  const after = blocks.slice(at).flatMap((block) => block.lines);
  return [...before, ...lines, ...after].join("\n");
}

test("a new name: any script, no spaces or signs, not one already in reach", () => {
  const taken = new Set(["好感度"]);
  assert.equal(newNameProblem("所持金", taken), null);
  assert.equal(newNameProblem("hp_max", taken), null);
  assert.equal(newNameProblem("호감도", taken), null);
  assert.equal(newNameProblem("", taken), "empty");
  assert.equal(newNameProblem("好 感", taken), "spaces");
  assert.equal(newNameProblem("好感度！", taken), "signs");
  assert.equal(newNameProblem("1st", taken), "digit");
  assert.equal(newNameProblem("好感度", taken), "taken");
  assert.equal(defaultValue("string", "早安"), "\"早安\"");
  assert.equal(defaultValue("integer", "abc"), "0");
  assert.equal(defaultValue("list"), "[]");
});

const scene = ["; 第一章", "", "[var 好感度=0]", "*開始", "開場。", "[call 計算 n=2]", "[end]", "*計算 n=1", "[local t=0]", "[set t = n]", "[return]", ""].join("\n");

test("a game variable goes with the scene's [var] lines; a local one under its subroutine's label", () => {
  const blocks = parseStoryText(scene).blocks;
  const useRow = blocks.findIndex((block) => block.lines[0] === "開場。");
  const game = planVariable(blocks, useRow, {name: "所持金", type: "integer", value: "100"});
  assert.deepEqual(game, {at: 3, line: "[var 所持金=100]", local: false});
  const insideRow = blocks.findIndex((block) => block.lines[0] === "[set t = n]");
  const local = planVariable(blocks, insideRow, {name: "合計", type: "integer", local: true});
  assert.deepEqual(local, {at: blocks.findIndex((block) => block.lines[0] === "*計算 n=1") + 1, line: "[local 合計=0]", local: true});
  // Outside a subroutine, "local" has nowhere to go: a game variable.
  assert.equal(planVariable(blocks, useRow, {name: "x", type: "string", local: true}).local, false);
  if (sdk) {
    // The [set] that took the name, then the declaration: compiles.
    const used = scene.replace("開場。", "[set 所持金 = 5]");
    assert.deepEqual(errors(insert(used, game.at, [game.line])), []);
    const usedLocal = scene.replace("[set t = n]", "[set 合計 = n]");
    assert.deepEqual(errors(insert(usedLocal, local.at, [local.line])), []);
  }
});

test("a new subroutine at the scene's end, after an [end] when the scene would run on into it", () => {
  const source = "*開始\n開場。\n[call 買い物]\n結尾。\n";
  const blocks = parseStoryText(source).blocks;
  const plan = planSubroutine(blocks, {name: "買い物", params: [{name: "品物", type: "string", value: "薬草"}, {name: "個数", type: "integer"}]});
  assert.deepEqual(plan.lines, ["[end]", "", "*買い物 品物=\"薬草\" 個数=0", "[return]"]);
  const ended = planSubroutine(parseStoryText("*開始\n[call x]\n[end]\n").blocks, {name: "x", params: []});
  assert.deepEqual(ended.lines, ["", "*x", "[return]"], "no second [end]");
  if (sdk) assert.deepEqual(errors(insert(source, plan.at, plan.lines)), []);
});

test("a decimal (小數) is written with its point, so the engine reads a number; a point typed for an integer makes it a decimal", async () => {
  const {typeForValue} = await import("../../src/lib/story/create-in-picker.ts");
  assert.equal(defaultValue("number"), "0.0");
  assert.equal(defaultValue("number", "1"), "1.0");
  assert.equal(defaultValue("number", "1.0"), "1.0");
  assert.equal(defaultValue("number", ".5"), "0.5");
  assert.equal(defaultValue("number", "-2."), "-2.0");
  assert.equal(defaultValue("integer", "1.5"), "0", "an integer never writes a point");
  assert.equal(typeForValue("integer", "1.0"), "number");
  assert.equal(typeForValue("integer", "3"), "integer");
  assert.equal(typeForValue("string", "1.0"), "string");
  const blocks = parseStoryText("[var 好感度=0]\n開場。\n").blocks;
  assert.equal(planVariable(blocks, 1, {name: "速度", type: "number", value: "1"}).line, "[var 速度=1.0]");
  // [var x=1.0], a parameter rate=0.0 and [local] keep their text through the editor's model.
  for (const source of ["[var x=1.0]\n", "*計算 rate=0.0\n[local r=0.0]\n[return]\n"]) {
    const model = parseStoryText(source);
    assert.equal(model.blocks.flatMap((block) => block.lines).join("\n") + "\n", source);
  }
  if (sdk) assert.deepEqual(errors("[var 速度=1.0]\n[set 速度 = 速度 + 0.5]\n"), [], "a decimal default takes fractions (engine bfd31802)");
});
