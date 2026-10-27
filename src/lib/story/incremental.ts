import type {StoryBlock, StoryDocumentModel} from "./model.ts";
import {parseStoryText} from "./parse.ts";

// Re-parses a Story after an edit by parsing only the lines around the
// change, with parseStoryText itself (the parser is not changed), and keeps
// every block before and after it as the same object. A typed character
// then costs a few lines of parsing instead of the whole scene, and the
// editor's memoised rows see unchanged blocks as unchanged.
//
// It rests on one property of parseStoryText: each block is decided by the
// lines from its first line on, and the parse from a block's first line
// never depends on the lines before it. So:
// - the blocks before the change stay, except the ones whose decision could
//   look at the changed lines (the one just before it peeks at its next line;
//   a bare `[choice]` looks ahead over blank and comment lines);
// - after the change, as soon as the new parse starts a block on a line that
//   was also a block start before and lies in the unchanged tail, every
//   block from there on is the old one.
// The window parsed is cut short of the end of the text; anything that could
// have looked past the cut (an unclosed choice or macro, a bare `[choice]`)
// makes it fall back to a full parse.

export interface ParsedText {
  text: string;
  model: StoryDocumentModel;
}

interface Layout {
  lines: string[];
  /** First line of each block. */
  starts: number[];
}

const layouts = new WeakMap<StoryDocumentModel, Layout>();

function splitLines(source: string): {lines: string[]; bom: boolean; eol: "\n" | "\r\n"; finalNewline: boolean} {
  const bom = source.startsWith("﻿");
  const text = bom ? source.slice(1) : source;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const finalNewline = text.endsWith("\n");
  const lines = text.split(/\r?\n/u);
  if (finalNewline) lines.pop();
  return {lines, bom, eol, finalNewline};
}

function layoutOf(model: StoryDocumentModel): Layout {
  let layout = layouts.get(model);
  if (!layout) {
    const lines: string[] = [];
    const starts: number[] = [];
    for (const block of model.blocks) {
      starts.push(lines.length);
      for (const line of block.lines) lines.push(line);
    }
    layout = {lines, starts};
    layouts.set(model, layout);
  }
  return layout;
}

const bareChoice = (block: StoryBlock) => block.kind === "command" && block.name === "choice" && block.args.length === 0;

/** The last index in sorted `values` whose value is <= `target` (-1 if none). */
function floorIndex(values: readonly number[], target: number): number {
  let low = 0;
  let high = values.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (values[middle]! <= target) {
      found = middle;
      low = middle + 1;
    } else high = middle - 1;
  }
  return found;
}

/** Lines past the changed ones the window reads, so the parse can line up with the old blocks again. */
const slack = 48;

/**
 * The model parseStoryText(text) would return, reusing `previous`'s blocks
 * where the text did not change. Blocks are equal in kind, fields and lines
 * to a full parse; unchanged ones keep their object (and id).
 */
export function reparseStory(previous: ParsedText | undefined, text: string): StoryDocumentModel {
  if (!previous) return parseStoryText(text);
  if (previous.text === text) return previous.model;
  const old = previous.model;
  const next = splitLines(text);
  if (next.bom !== old.bom || next.eol !== old.eol || next.finalNewline !== old.finalNewline || old.blocks.length === 0) return parseStoryText(text);
  const {lines: oldLines, starts} = layoutOf(old);
  const lines = next.lines;

  // The changed lines: [head, lines.length - tail) now, [head, oldLines.length - tail) before.
  const shortest = Math.min(lines.length, oldLines.length);
  let head = 0;
  while (head < shortest && lines[head] === oldLines[head]) head += 1;
  let tail = 0;
  while (tail < shortest - head && lines[lines.length - 1 - tail] === oldLines[oldLines.length - 1 - tail]) tail += 1;
  const delta = lines.length - oldLines.length;
  const oldChangedEnd = oldLines.length - tail;
  const changedEnd = lines.length - tail;

  // Start one block before the one holding the change, and before any blank
  // or comment lines a bare [choice] above could be looking across.
  let first = Math.max(0, floorIndex(starts, Math.min(head, oldLines.length - 1)));
  if (first > 0) first -= 1;
  while (first > 0 && (old.blocks[first]!.kind === "blank" || old.blocks[first]!.kind === "comment")) first -= 1;
  const from = starts[first]!;

  // Old block starts in the unchanged tail, where the new parse may line up.
  const candidates: number[] = [];
  for (let at = floorIndex(starts, oldChangedEnd - 1) + 1; at < starts.length && candidates.length < 3; at += 1) candidates.push(starts[at]! + delta);
  const until = Math.min(lines.length, Math.max(changedEnd, candidates.at(-1) ?? changedEnd) + slack);
  // Every window line ends with a break, so a last empty line stays a line (parseStoryText drops a final break).
  const window = from < until ? parseStoryText(`${lines.slice(from, until).join("\n")}\n`).blocks : [];
  const reachesEnd = until === lines.length;

  /** The old block that started on `oldStart` when it is this block again (a block is a function of its kind and lines). */
  const same = (block: StoryBlock, oldStart: number): StoryBlock => {
    if (oldStart < 0) return block;
    const index = floorIndex(starts, oldStart);
    const candidate = index >= 0 && starts[index] === oldStart ? old.blocks[index]! : undefined;
    return candidate && candidate.kind === block.kind && candidate.lines.length === block.lines.length &&
      candidate.lines.every((value, at) => value === block.lines[at]) ? candidate : block;
  };
  const blocks: StoryBlock[] = old.blocks.slice(0, first);
  let line = from;
  for (const block of window) {
    if (line >= changedEnd) {
      // A block starts here: was one starting on the same line of the old text?
      const oldStart = line - delta;
      if (oldStart >= oldChangedEnd) {
        const oldIndex = floorIndex(starts, oldStart);
        if (oldIndex >= 0 && starts[oldIndex] === oldStart && (reachesEnd || line + 2 <= until)) {
          for (let at = oldIndex; at < old.blocks.length; at += 1) blocks.push(old.blocks[at]!);
          return {blocks, eol: old.eol, bom: old.bom, finalNewline: old.finalNewline};
        }
      }
    }
    // Before the cut, a bare [choice] may have looked past it.
    if (!reachesEnd && bareChoice(block)) return parseStoryText(text);
    blocks.push(same(block, line < head ? line : line >= changedEnd ? line - delta : -1));
    line += block.lines.length;
  }
  if (!reachesEnd) return parseStoryText(text);
  return {blocks, eol: old.eol, bom: old.bom, finalNewline: old.finalNewline};
}
