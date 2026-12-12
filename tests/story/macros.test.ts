// Author-defined commands (typed macros, engine b873de50): read as the SDK
// reads them, offered with the same pickers as built-in commands, made from
// selected lines (the SDK proposes, the author shapes), renamed and deleted
// with their calls in mind.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {type ExtractedField, bindCall, expandCall, fieldProblem, macroCommandSpecOf, macroWords, macrosOfText, renameMacroIn, renameParams, withCommandInFile, withoutMacro} from "../../src/lib/story/macros.ts";
import {commandSpecs} from "../../src/lib/story/catalog.ts";
import type {CommandBlock} from "../../src/lib/story/model.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";

const file = `; 角色登場：角色從左邊走進來
[macro 角色登場 誰:character 表情:text=neutral 位置:position=center-left 樣式:fade|dissolve=fade 音效:se=門 音量:number=80 再見:flag=false]
[show %誰 %表情 offstage-left transition=none]
[move %誰 %位置 duration=800ms]
[se %音效 volume=%音量]
[endmacro]

[macro plain who line=hi]
@%who %line
[endmacro]
`;

const command = (line: string) => parseStoryText(`${line}\n`).blocks.find((block) => block.kind === "command") as CommandBlock;

test("typed parameters and the comment above [macro] make a command with pickers", () => {
  const [entrance, plain] = macrosOfText(file, "Story/_macros.pxstory", true);
  assert.equal(entrance!.name, "角色登場");
  assert.equal(entrance!.description, "角色登場：角色從左邊走進來");
  assert.equal(entrance!.line, 2);
  const spec = macroCommandSpecOf(entrance!);
  // "名稱：做什麼" reads as the command's label and its hint.
  assert.equal(spec.label, "角色登場");
  assert.equal(spec.description, "角色從左邊走進來");
  assert.deepEqual(spec.params.map((param) => [param.name, param.kind.type, param.required ?? false, param.defaultValue]), [
    ["誰", "character", true, undefined], ["表情", "text", false, "neutral"], ["位置", "position", false, "center-left"],
    ["樣式", "enum", false, "fade"], ["音效", "asset", false, "門"], ["音量", "number", false, "80"], ["再見", "boolean", false, "false"],
  ]);
  assert.equal(plain!.description, undefined);
  assert.deepEqual(macroCommandSpecOf(plain!).params.map((param) => param.kind.type), ["text", "text"]);
});

test("a call binds in order and by name, defaults filling the rest, and plays its lines", () => {
  const spec = macroCommandSpecOf(macrosOfText(file, "Story/_macros.pxstory", true)[0]!);
  const call = command("[角色登場 人偶丙 happy 位置=center]");
  assert.deepEqual([...bindCall(spec, call.args)], [["誰", "人偶丙"], ["表情", "happy"], ["位置", "center"], ["樣式", "fade"], ["音效", "門"], ["音量", "80"], ["再見", "false"]]);
  const lines = expandCall(call, spec)!.map((block) => block.lines.join("\n"));
  assert.deepEqual(lines, ["[show 人偶丙 happy offstage-left transition=none]", "[move 人偶丙 center duration=800ms]", "[se 門 volume=80]"]);
});

test("renaming follows every call; deleting takes the definition and its label", () => {
  const scene = "[角色登場 人偶甲]\n  [角色登場 人偶乙 happy]\n[角色登場x]\n";
  assert.equal(renameMacroIn(scene, "角色登場", "登場", false), "[登場 人偶甲]\n  [登場 人偶乙 happy]\n[角色登場x]\n");
  assert.match(renameMacroIn(file, "角色登場", "登場", true), /^\[macro 登場 誰:character/mu);
  const macro = macrosOfText(file, "Story/_macros.pxstory", true)[0]!;
  assert.equal(withoutMacro(file, macro), "[macro plain who line=hi]\n@%who %line\n[endmacro]\n");
});

test("a command's words follow the interface language, and fields keep theirs", () => {
  const text = "; 角色登場：角色從左邊走進來\n; 誰：登場的角色\n; 誰@en: Who enters\n; @en: Character enters\n[macro 角色登場 誰:character]\n[show %誰]\n[endmacro]\n";
  const [macro] = macrosOfText(text, "Story/_macros.pxstory", true);
  assert.deepEqual(macroWords(macro!, "en"), {label: "Character enters", hint: "角色從左邊走進來"});
  assert.deepEqual(macroWords(macro!, "ja"), {label: "角色登場", hint: "角色從左邊走進來"});
  const spec = macroCommandSpecOf(macro!);
  assert.equal(spec.params[0]!.description, "登場的角色");
  assert.equal(spec.params[0]!.labels?.en, "Who enters");
  // Deleting takes every documentation line with it.
  assert.equal(withoutMacro(text, macro!), "");
});

test("finishing a proposal renames fields in the body, keeps %% and checks defaults", () => {
  assert.deepEqual(renameParams(["@%who 「%line」 100%% %whoの"], new Map([["who", "誰"], ["line", "台詞"]])), ["@%誰 「%台詞」 100%% %誰の"]);
  const fields: ExtractedField[] = [{from: "where", name: "where", type: "position", value: "left", required: false}];
  assert.equal(fieldProblem(fields[0]!, fields), null);
  assert.equal(fieldProblem({...fields[0]!, type: "number"}, fields), "value");
  assert.equal(fieldProblem({...fields[0]!, type: "number", required: true}, fields), null);
  assert.equal(fieldProblem({...fields[0]!, name: "1st"}, fields), "name");
  assert.equal(withCommandInFile("a\n  b\nc\n", 2, 2, "[x]", "[macro x]\nb\n[endmacro]\n"), "a\n  [x]\nc\n\n[macro x]\nb\n[endmacro]\n");
});
