// Re-parsing a Story after an edit (src/lib/story/incremental.ts) parses only
// the lines around the change; the result must equal a full parse block for
// block, whatever the edit, and unchanged blocks must stay the same objects.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {reparseStory} from "../../src/lib/story/incremental.ts";
import type {StoryDocumentModel} from "../../src/lib/story/model.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";

const vocabulary = [
  "", "", "", "; a comment", "*label", "@guide", "@guide 你好。", "@guide[happy] 嗨", "@\"A B\" quoted", "@ broken",
  "窗外的天空正在變色。", "continued \\", "more prose", "[b]bold[/b] text", "[bg room-dusk]", "[show guide smile center]",
  "[choice]", "- 留下 -> stay", "- \"A -> B\" -> b if x > 1", "[endchoice]", "[choice text=a goto=b]",
  "[macro shout who]", "@%who !", "[endmacro]", "[credits]", "# 原畫", "[endcredits]", "[if affection > 2]", "[endif]", "  [jump scene=next]",
];

/** A small deterministic random generator, so a failure can be replayed. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const shape = (model: StoryDocumentModel) => ({...model, blocks: model.blocks.map(({id: _id, ...rest}) => rest)});

function text(next: () => number, count: number, eol: string, finalNewline: boolean): string {
  const lines = Array.from({length: count}, () => vocabulary[Math.floor(next() * vocabulary.length)]!);
  return lines.join(eol) + (finalNewline ? eol : "");
}

function edit(next: () => number, source: string, eol: string): string {
  const lines = source.split(eol);
  const kind = next();
  const at = Math.floor(next() * (lines.length + 1));
  if (kind < 0.3) {
    // Type or delete a few characters in one line.
    const line = lines[Math.min(at, lines.length - 1)] ?? "";
    const cut = Math.floor(next() * (line.length + 1));
    lines[Math.min(at, lines.length - 1)] = next() < 0.5 ? line.slice(0, cut) + "字" + line.slice(cut) : line.slice(0, cut) + line.slice(cut + 1);
  } else if (kind < 0.6) {
    lines.splice(at, 0, ...Array.from({length: 1 + Math.floor(next() * 3)}, () => vocabulary[Math.floor(next() * vocabulary.length)]!));
  } else if (kind < 0.85) {
    lines.splice(at, 1 + Math.floor(next() * 3));
  } else {
    lines.splice(at, 2, vocabulary[Math.floor(next() * vocabulary.length)]!);
  }
  return lines.join(eol);
}

test("an edited Story re-parses exactly as a full parse would", () => {
  let checked = 0;
  for (let seed = 1; seed <= 300; seed += 1) {
    const next = random(seed);
    const eol = seed % 5 === 0 ? "\r\n" : "\n";
    let source = text(next, 20 + Math.floor(next() * 220), eol, seed % 3 !== 0);
    let model = parseStoryText(source);
    for (let step = 0; step < 12; step += 1) {
      const changed = edit(next, source, eol);
      const incremental = reparseStory({text: source, model}, changed);
      assert.deepEqual(shape(incremental), shape(parseStoryText(changed)), `seed ${seed}, step ${step}`);
      const ids = new Set(incremental.blocks.map((block) => block.id));
      assert.equal(ids.size, incremental.blocks.length, `unique ids, seed ${seed}, step ${step}`);
      source = changed;
      model = incremental;
      checked += 1;
    }
  }
  assert.equal(checked, 3600);
});

test("blocks away from the edit stay the same objects", () => {
  const lines = Array.from({length: 400}, (_, at) => (at % 7 === 0 ? "" : at % 7 === 1 ? "@guide" : `第 ${at} 行。`));
  const source = `${lines.join("\n")}\n`;
  const model = parseStoryText(source);
  lines[200] = `${lines[200]}字`;
  const next = reparseStory({text: source, model}, `${lines.join("\n")}\n`);
  assert.equal(next.blocks.length, model.blocks.length);
  const kept = next.blocks.filter((block, at) => block === model.blocks[at]).length;
  assert.equal(kept, model.blocks.length - 1, "only the edited block is new");
  // Nothing changed: the same model.
  assert.equal(reparseStory({text: source, model}, source), model);
});

test("a change of line endings or byte order mark parses everything", () => {
  const source = "@guide\n你好\n";
  const model = parseStoryText(source);
  for (const changed of ["@guide\r\n你好\r\n", "﻿@guide\n你好\n", "@guide\n你好"]) {
    assert.deepEqual(shape(reparseStory({text: source, model}, changed)), shape(parseStoryText(changed)));
  }
});
