// Every parameter field reads and writes the same thing (review finding 4):
// for each command line of the Story corpus (the engine's samples, the
// reference's examples, the SDK's own test sources), each parameter the
// catalog describes is read the way a field shows it and written back
// unchanged: the line must come out byte for byte. Then the parameters that
// are an expression or free text are changed, and the line must read back
// the new value whole and compile without a new error (with the engine's
// SDK, PRISMATIX_ENGINE_ROOT).
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {commandSpec} from "../../src/lib/story/catalog.ts";
import {readParam, writeParam} from "../../src/lib/story/edit.ts";
import type {CommandBlock} from "../../src/lib/story/model.ts";
import {parseStoryText, withChanges} from "../../src/lib/story/parse.ts";
import {corpus} from "./corpus.ts";

test("reading a parameter and writing it back unchanged leaves every command line of the corpus as it was", () => {
  const broken: string[] = [];
  let checked = 0;
  for (const fixture of corpus()) {
    for (const block of parseStoryText(fixture.source).blocks) {
      if (block.kind !== "command") continue;
      const spec = commandSpec(block.name);
      if (!spec) continue;
      for (const param of spec.params) {
        const value = readParam(block, param.name);
        if (value === undefined) continue;
        checked += 1;
        // As the editor writes a field (setParam): the same arguments write nothing.
        const args = writeParam(block, param.name, value);
        const written = JSON.stringify(args) === JSON.stringify(block.args) ? block : withChanges(block, {args});
        if (written.lines.join("\n") !== block.lines.join("\n")) broken.push(`${fixture.name}: ${block.lines[0]!.trim()} (${param.name} = ${JSON.stringify(value)}) → ${written.lines[0]!.trim()}`);
      }
    }
  }
  assert.ok(checked > 300, `checked ${checked} parameters`);
  assert.deepEqual(broken.slice(0, 20), []);
});

// The parameters that are an expression or free text, from a real line each: [line, parameter, value read, new value, line written].
const changes: [string, string, string, string, string][] = [
  ["[while 回数 < 3]", "condition", "回数 < 3", "回数 < 5", "[while 回数 < 5]"],
  ["[while count(所持品) > 0 && 回数 < 3]", "condition", "count(所持品) > 0 && 回数 < 3", "回数 <= 2", "[while 回数 <= 2]"],
  ["[if 好感度 > 2]", "condition", "好感度 > 2", "好感度 >= 3 && 回数 < 2", "[if 好感度 >= 3 && 回数 < 2]"],
  ["[elseif 好感度 > 2]", "condition", "好感度 > 2", "好感度 == 1", "[elseif 好感度 == 1]"],
  ["[for もの in 所持品]", "loop", "もの in 所持品", "品 in 所持品", "[for 品 in 所持品]"],
  ["[return n + t]", "value", "n + t", "n * 2", "[return n * 2]"],
  ["[chapter 第一章 天台]", "title", "第一章 天台", "第二章 屋上", "[chapter 第二章 屋上]"],
  // Engine e3233a78: after the list (and the key) the rest of the line is one calculation, spaces and all.
  ["[list.add 所持品 \"薬草\"]", "value", "\"薬草\"", "回数 + 3", "[list.add 所持品 回数 + 3]"],
  ["[list.add 所持品 回数 + 3]", "value", "回数 + 3", "max(1, 2)", "[list.add 所持品 max(1, 2)]"],
  ["[list.remove 所持品 max(1, 2)]", "value", "max(1, 2)", "\"薬草\"", "[list.remove 所持品 \"薬草\"]"],
  ["[table.set 表 \"会話\" 回数 + 2]", "value", "回数 + 2", "max(回数, 2) * 3", "[table.set 表 \"会話\" max(回数, 2) * 3]"],
  ["[table.add 表 \"会話\" 回数 * 2]", "amount", "回数 * 2", "回数 + 1", "[table.add 表 \"会話\" 回数 + 1]"],
  ["[table.set 表 \"会話\" 回数 + 2]", "key", "\"会話\"", "\"買い物\"", "[table.set 表 \"買い物\" 回数 + 2]"],
];

interface Engine {
  errors(text: string): string[];
}

async function loadEngine(): Promise<Engine | undefined> {
  const roots = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(import.meta.dirname, "..", "..", "..", "PrismatiXEngine")].filter(Boolean) as string[];
  for (const root of roots) {
    const entry = path.join(root, "packages", "authoring-sdk", "dist", "src", "index.js");
    if (!existsSync(entry)) continue;
    const sdk = await import(pathToFileURL(entry).href) as {
      parseStory(text: string, path: string): unknown;
      compileStory(document: unknown, options: {documentId: string}): {diagnostics: {severity: string; code: string}[]};
    };
    return {errors: (text) => sdk.compileStory(sdk.parseStory(text, "story/main.pxstory"), {documentId: "main"}).diagnostics.filter((d) => d.severity === "error").map((d) => d.code)};
  }
  return undefined;
}
const engine = await loadEngine();

/** The line in a scene where it means something (declarations, a subroutine, a block's end). */
function sceneWith(line: string): string {
  const name = /^\[(\w+)/u.exec(line)![1]!;
  const close = name === "while" ? "[add 回数 1]\n[endwhile]\n" : name === "for" ? "[endfor]\n" : name === "if" ? "[endif]\n" : "";
  const body = name === "elseif" ? `[if 回数 > 0]\n${line}\n[endif]\n` : name === "return" ? `[local t=0]\n${line}\n` : `${line}\n${close}`;
  const head = name === "return" ? "*start\n[call 計算 n=1 -> 結果]\n[end]\n*計算 n=1\n" : "*start\n";
  return `[var 好感度=0]\n[var 回数=0]\n[var 結果=0]\n[var 所持品=["薬草"]]\n[var 表={}]\n${head}${body}${name === "return" ? "" : "[end]\n"}`;
}

for (const [line, param, read, value, written] of changes) {
  test(`${line}: ${param} reads whole and an edit writes the line it should`, () => {
    const block = parseStoryText(`${line}\n`).blocks[0] as CommandBlock;
    assert.equal(readParam(block, param), read);
    const next = withChanges(block, {args: writeParam(block, param, value)});
    assert.equal(next.lines[0], written);
    assert.equal(readParam(next as CommandBlock, param), value);
    if (engine) {
      const before = engine.errors(sceneWith(line));
      assert.deepEqual(before, [], `the line compiles before: ${sceneWith(line)}`);
      assert.deepEqual(engine.errors(sceneWith(written)), [], sceneWith(written));
    }
  });
}
