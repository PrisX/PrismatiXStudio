// The Extensions workspace's macro editor reads a [macro] line's parameters
// with their types (`who:character=kei`), as the Story editor and the SDK do,
// and writes them back unchanged when another part of the line is edited.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {parseStoryText, withChanges} from "../../src/lib/story/parse.ts";
// stories.ts is written for the app's build ("@/" imports): loaded at run time, outside the tests' type check.
const storiesModule = "../../src/lib/extensions/stories.ts";
const {macroArgs, macroParams} = await import(storiesModule) as {
  macroParams(args: readonly {name?: string; raw: string}[]): {name: string; type?: {kind: string}; defaultRaw?: string}[];
  macroArgs(name: string, params: readonly {name: string; type?: {kind: string}; defaultRaw?: string}[]): {name?: string; raw: string}[];
};

test("a macro's parameters are read with their types and written back with them", () => {
  const block = parseStoryText("[macro greet who:character pos:position=center mood:happy|sad=happy note]\n@%who %note\n[endmacro]\n").blocks[0]!;
  assert.equal(block.kind, "macro");
  const params = macroParams(block.args);
  assert.deepEqual(params.map((param) => [param.name, param.type?.kind, param.defaultRaw]), [
    ["who", "character", undefined], ["pos", "position", "center"], ["mood", "choice", "happy"], ["note", undefined, undefined]]);
  // Renaming the macro keeps every type and default as written.
  assert.equal(withChanges(block, {args: macroArgs("hello", params)}).lines[0], "[macro hello who:character pos:position=center mood:happy|sad=happy note]");
  // A new type and a new default.
  const next = params.map((param) => (param.name === "note" ? {...param, type: {kind: "number"}, defaultRaw: "3"} : param));
  assert.equal(withChanges(block, {args: macroArgs("greet", next)}).lines[0], "[macro greet who:character pos:position=center mood:happy|sad=happy note:number=3]");
});
