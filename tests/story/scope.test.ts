// What is in reach where (src/lib/story/scope.ts): subroutines and their
// parameters and locals, loop variables, and the labels a jump may go to,
// so the pickers offer only what the compiler accepts.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {parseStoryText} from "../../src/lib/story/parse.ts";
import {
  callTarget, forLoops, labelHead, labelLine, mayLeaveScene, namesInScope, reachableLabelRows, readCall, subroutineAt, subroutines, writeCall,
} from "../../src/lib/story/scope.ts";

const scene = [
  "[var 所持金=500]",            // 0
  "[var 所持品=[]]",              // 1
  "*start",                       // 2
  "[call 値段を出す 品物=\"剣\" -> 所持金]", // 3
  "[for もの in 所持品]",         // 4
  "*loop_inside",                 // 5
  "{もの}",                       // 6
  "[endfor]",                     // 7
  "[end]",                        // 8
  "*値段を出す 品物=\"\" 個数=1",  // 9
  "[local 単価=50]",              // 10
  "*inner",                       // 11
  "[if 品物 == \"剣\"]",          // 12
  "[return 0]",                   // 13
  "[endif]",                      // 14
  "[return 単価 * 個数]",         // 15
  "*after",                       // 16
  "おわり。",                      // 17
  "",
].join("\n");

const rows = () => parseStoryText(scene).blocks;

test("a label's name and parameters, read and written in any script", () => {
  assert.deepEqual(labelHead("値段を出す 品物=\"\" 個数=1"), {name: "値段を出す", params: [{name: "品物", raw: "\"\""}, {name: "個数", raw: "1"}]});
  assert.deepEqual(labelHead("start"), {name: "start", params: []});
  assert.equal(labelLine("値段", [{name: "品物", raw: ""}, {name: "個数", raw: "1"}]), "*値段 品物=\"\" 個数=1");
});

test("a subroutine runs from its label to its first [return] outside an [if]; labels before it are inside", () => {
  const blocks = rows();
  const subs = subroutines(blocks);
  assert.deepEqual(subs.map((sub) => [sub.name, sub.row, sub.end, sub.returns]), [["値段を出す", 9, 15, true]]);
  assert.equal(subroutineAt(blocks, 11)?.name, "値段を出す");
  assert.equal(subroutineAt(blocks, 16), undefined);
  assert.equal(callTarget(blocks[3]!), "値段を出す");
  // A label named by a [call] is one, even without parameters.
  const called = parseStoryText("*a\n[call b]\n[end]\n*b\n[return]\n").blocks;
  assert.deepEqual(subroutines(called).map((sub) => sub.name), ["b"]);
});

test("parameters and locals are in reach only inside their subroutine, a local from its line on", () => {
  const blocks = rows();
  assert.deepEqual(namesInScope(blocks, 6).map((name) => [name.name, name.kind]), [["もの", "loop"]]);
  assert.deepEqual(namesInScope(blocks, 10).map((name) => name.name), ["品物", "個数"]);
  assert.deepEqual(namesInScope(blocks, 12).map((name) => [name.name, name.kind]), [["品物", "param"], ["個数", "param"], ["単価", "local"]]);
  assert.deepEqual(namesInScope(blocks, 17), []);
  assert.deepEqual(namesInScope(blocks, 3), []);
  assert.deepEqual(forLoops(blocks).map((loop) => [loop.row, loop.end, loop.variable, loop.list]), [[4, 7, "もの", "所持品"]]);
});

test("jumps never go into or out of a subroutine, or into a [for] loop", () => {
  const blocks = rows();
  const names = (from: number) => reachableLabelRows(blocks, from).map((row) => (blocks[row] as {name: string}).name);
  // From the top level: not the subroutine's label or one inside it, not into the loop.
  assert.deepEqual(names(8), ["start", "after"]);
  // Inside the loop, its own label is fine.
  assert.deepEqual(names(6), ["start", "loop_inside", "after"]);
  // Inside the subroutine: only its own inner labels.
  assert.deepEqual(names(12), ["inner"]);
  assert.equal(mayLeaveScene(blocks, 12), false);
  assert.equal(mayLeaveScene(blocks, 8), true);
});

test("a [call] reads and writes its label, arguments and result", () => {
  const block = parseStoryText("[call 値段を出す 品物=\"剣\" 個数=所持金 / 250 -> 値段]\n").blocks[0]!;
  assert.equal(block.kind, "command");
  const parts = readCall((block as {args: {name?: string; raw: string}[]}).args);
  assert.equal(parts.target, "値段を出す");
  assert.equal(parts.result, "値段");
  assert.deepEqual(parts.args.map((arg) => [arg.name, arg.raw]), [["品物", "\"剣\""], ["個数", "所持金 / 250"]]);
  const written = writeCall({target: "値段を出す", args: [{name: "品物", raw: "\"盾\""}, {name: "個数", raw: ""}], result: "値段"});
  assert.deepEqual(written, [{raw: "値段を出す"}, {name: "品物", raw: "\"盾\""}, {raw: "->"}, {raw: "値段"}]);
  assert.deepEqual(writeCall({target: "shop", scene: "day2", args: []}), [{raw: "shop"}, {name: "scene", raw: "day2"}]);
});

test("a list's and a table's starting items are read and written without the author typing quotes", async () => {
  const {itemOf, listItems, tableEntries, writeList, writeTable} = await import("../../src/lib/story/collections.ts");
  assert.deepEqual(listItems("[\"薬草\", 2]"), ["薬草", 2]);
  assert.equal(writeList([...listItems("[]")!, itemOf("古い鍵"), itemOf("3")]), "[\"古い鍵\", 3]");
  assert.deepEqual(tableEntries("{\"会話\": 1}"), [["会話", 1]]);
  assert.equal(writeTable([["ルート", itemOf("葵")]]), "{\"ルート\": \"葵\"}");
  assert.equal(listItems("[[1]]"), null);
});

// Review finding 7: a [return] in an option's lines runs only when that option is picked; the subroutine goes on after the choice.
test("a [return] inside an option's lines does not end the subroutine", () => {
  const blocks = parseStoryText([
    "*start", "[call 値段 n=1 -> 結果]", "[end]",
    "*値段 n=1", "[local t=0]",
    "[choice]", "- 早く", "  [return n]", "- 続ける", "[endchoice]",
    "*値段の続き", "[return n + t]", "",
  ].join("\n")).blocks;
  const sub = subroutines(blocks).find((item) => item.name === "値段")!;
  const last = blocks.findIndex((block) => block.lines[0] === "[return n + t]");
  assert.equal(sub.end, last, "it ends at the [return] outside the choice");
  const inner = blocks.findIndex((block) => block.lines[0] === "*値段の続き");
  assert.equal(subroutineAt(blocks, inner)?.name, "値段", "a label after the choice is still inside it");
});
