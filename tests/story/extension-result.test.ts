// An extension command that gives a value back (`-> name`), names a Story
// label (editorHint "target") or is skipped by the Preview: its fields in
// words, and `-> name` kept last on the line whatever is edited.

import assert from "node:assert/strict";
import {test} from "node:test";
import {extensionCommandSpec, setExtensionCommands} from "../../src/lib/story/catalog.ts";
import {readParam, readResult, unknownArgs, writeParam, writeResult} from "../../src/lib/story/edit.ts";
import type {CommandBlock} from "../../src/lib/story/model.ts";
import {parseStoryText, serializeStory, withChanges} from "../../src/lib/story/parse.ts";
import {previewSkipOf, type ExtensionCommand} from "../../src/lib/extensions/manifest.ts";

const ask: ExtensionCommand = {id: "quiz.ask", result: "string", preview: {mode: "skip", effect: "asks the player"},
  parameters: [{name: "prompt", type: "string"}, {name: "place", type: "string", editorHint: "target"}]};

setExtensionCommands([extensionCommandSpec(ask.id, ask.parameters, {extension: "Extensions/local/quiz/quiz.pxextension", result: ask.result,
  previewSkipped: previewSkipOf(ask, {})})]);

const line = (text: string) => parseStoryText(`${text}\n`).blocks[0] as CommandBlock;
const written = (block: CommandBlock) => serializeStory({blocks: [block]} as never).trim();

test("a command's result variable is read and written as `-> name`, last on the line", () => {
  const block = line(`[quiz.ask prompt="Where?" -> answer]`);
  assert.equal(readResult(block), "answer");
  assert.equal(readParam(block, "prompt"), "Where?");
  assert.deepEqual(unknownArgs(block), [], "`-> answer` is the result, not an unknown argument");
  // A parameter written after the result stays before it.
  const placed = withChanges(block, {args: writeParam(block, "place", "school")}) as CommandBlock;
  assert.equal(written(placed), `[quiz.ask prompt="Where?" place=school -> answer]`);
  assert.equal(written(withChanges(placed, {args: writeResult(placed, "picked")}) as CommandBlock), `[quiz.ask prompt="Where?" place=school -> picked]`);
  assert.equal(written(withChanges(placed, {args: writeResult(placed, undefined)}) as CommandBlock), `[quiz.ask prompt="Where?" place=school]`);
  assert.equal(written(withChanges(line(`[quiz.ask]`), {args: writeResult(line(`[quiz.ask]`), "answer")}) as CommandBlock), `[quiz.ask -> answer]`);
});

test("an extension's label parameter takes the label picker; its result type and Preview skip reach the Inspector", () => {
  const spec = extensionCommandSpec(ask.id, ask.parameters, {result: ask.result, previewSkipped: previewSkipOf(ask, {})});
  assert.deepEqual(spec.params.find((param) => param.name === "place")?.kind, {type: "label"});
  assert.equal(spec.result, "string");
  assert.deepEqual(spec.previewSkipped, {effect: "asks the player"});
  const safety = {previewSafe: false, deterministic: true, seekSafe: true, rollbackSafe: true};
  assert.deepEqual(previewSkipOf({id: "a", parameters: [], safety}, {}), {}, "not preview-safe and no preview: skipped");
  assert.equal(previewSkipOf({id: "a", parameters: [], safety, preview: "run"}, {}), undefined, "the author says it runs");
  assert.equal(previewSkipOf({id: "a", parameters: []}, {safety: {...safety, previewSafe: true}}), undefined);
});
