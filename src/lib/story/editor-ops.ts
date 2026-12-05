import {blockId, type SpeakerBlock, type StoryBlock, type StoryDocumentModel} from "./model";
import {escapeOptionText, isProse, serializeStory} from "./parse";

// Line-level operations the block editor performs. Every operation works on
// source lines, so whatever a block holds (unknown commands, malformed lines,
// comments inside choices) is carried over exactly. The caller writes the
// result back with serializeStory and lets the parser rebuild the blocks.

/** A block that only carries lines (the parser rebuilds the real one). */
export function rawBlock(lines: string[]): StoryBlock {
  return {id: blockId(), kind: "narration", lines, text: ""};
}

/** 0-based first line of every block, plus the total line count at the end. */
export function lineStarts(blocks: readonly StoryBlock[]): number[] {
  const starts: number[] = [];
  let line = 0;
  for (const block of blocks) {
    starts.push(line);
    line += block.lines.length;
  }
  starts.push(line);
  return starts;
}

/** Index of the block holding 0-based `line` (clamped). */
export function blockAtLine(starts: readonly number[], line: number): number {
  const count = starts.length - 1;
  if (count <= 0) return -1;
  if (line <= 0) return 0;
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle]! <= line) low = middle;
    else high = middle - 1;
  }
  return low;
}

export function indentOfLine(line: string | undefined): string {
  return line === undefined ? "" : /^[ \t]*/u.exec(line)![0];
}

/**
 * Prose text (with "\n" for continued lines) as source lines. A line that
 * starts with "- " is written "-- " (inside a choice it would read as an
 * option; the escape means the same everywhere and shows one hyphen).
 */
export function proseToLines(text: string, indent = ""): string[] {
  const parts = text.split("\n");
  // A continued line is written as typed, at the left edge: the engine this Studio runs on shows a continuation
  // line's indentation and a "-- " as written, and never reads it as an option. When the engine trims and unescapes
  // continuation lines like first lines, they can take the indentation and the escape too (see placeRow, shownProse).
  return parts.map((part, index) => `${index === 0 ? `${indent}${escapeOptionText(part)}` : part}${index < parts.length - 1 ? "\\" : ""}`);
}

/** For each displayed line of a speaker block: its first and last line index in `block.lines`. */
export function speakerTextRanges(block: SpeakerBlock): {start: number; end: number}[] {
  const ranges: {start: number; end: number}[] = [];
  let index = 1;
  while (index < block.lines.length) {
    const start = index;
    while (index < block.lines.length - 1 && continues(block.lines[index]!.trim())) index += 1;
    ranges.push({start, end: index});
    index += 1;
  }
  return ranges;
}

function continues(text: string): boolean {
  const trailing = /\\+$/u.exec(text)?.[0].length ?? 0;
  return trailing % 2 === 1;
}

/** Writes `@speaker text` (with continuations) the way the scene writes it. */
export function dialogueLines(speaker: string, text: string, indent = "", options = ""): string[] {
  const opensWithBracket = /^[「『（(“]/u.test(text);
  const gap = options ? " " : opensWithBracket ? "" : " ";
  return proseToLines(`@${speaker}${options}${gap}${text}`, indent);
}

/** Replaces blocks `start..start+count` with blocks rebuilt from `lines` (one raw block). */
export function spliceLines(blocks: readonly StoryBlock[], start: number, count: number, lines: string[] | null): StoryBlock[] {
  const next = blocks.slice();
  next.splice(start, count, ...(lines && lines.length > 0 ? [rawBlock(lines)] : []));
  return next;
}

/** Replaces some lines inside one block. */
export function replaceInnerLines(blocks: readonly StoryBlock[], index: number, from: number, to: number, lines: string[]): StoryBlock[] {
  const block = blocks[index]!;
  const next = block.lines.slice();
  next.splice(from, to - from + 1, ...lines);
  return spliceLines(blocks, index, 1, next);
}

export function moveBlocks(blocks: readonly StoryBlock[], first: number, last: number, delta: -1 | 1): StoryBlock[] | null {
  if (delta < 0 && first <= 0) return null;
  if (delta > 0 && last >= blocks.length - 1) return null;
  const next = blocks.slice();
  if (delta < 0) {
    const [moved] = next.splice(first - 1, 1);
    next.splice(last, 0, moved!);
  } else {
    const [moved] = next.splice(last + 1, 1);
    next.splice(first, 0, moved!);
  }
  return next;
}

export function blockLines(blocks: readonly StoryBlock[], first: number, last: number): string[] {
  return blocks.slice(first, last + 1).flatMap((block) => block.lines);
}

/** Comments every non-empty line, or uncomments when all of them already are. */
export function toggleCommentLines(lines: readonly string[]): string[] {
  const content = lines.filter((line) => line.trim().length > 0);
  const allCommented = content.length > 0 && content.every((line) => line.trimStart().startsWith(";"));
  return lines.map((line) => {
    if (line.trim().length === 0) return line;
    const indent = indentOfLine(line);
    const body = line.slice(indent.length);
    if (allCommented) return indent + body.replace(/^; ?/u, "");
    return `${indent}; ${body}`;
  });
}

/** Splits pasted text into source lines. */
export function textToLines(text: string): string[] {
  const normalized = text.replace(/^﻿/u, "");
  const lines = normalized.split(/\r?\n/u);
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

export function serializeBlocks(model: StoryDocumentModel, blocks: readonly StoryBlock[]): string {
  return serializeStory({...model, blocks: blocks as StoryBlock[]});
}

/** Speakers in the order they were last heard before `index`, then the rest of the scene. */
export function recentSpeakers(blocks: readonly StoryBlock[], index: number, limit = 9): string[] {
  const seen: string[] = [];
  const add = (speaker: string) => {
    if (!seen.includes(speaker)) seen.push(speaker);
  };
  for (let at = Math.min(index, blocks.length - 1); at >= 0 && seen.length < limit; at -= 1) {
    const block = blocks[at]!;
    if (block.kind === "dialogue" || block.kind === "speaker") add(block.speaker);
  }
  for (let at = index + 1; at < blocks.length && seen.length < limit; at += 1) {
    const block = blocks[at]!;
    if (block.kind === "dialogue" || block.kind === "speaker") add(block.speaker);
  }
  return seen.slice(0, limit);
}

/** Whether prose `text` would still read back as prose (not a command, label, comment or speaker). */
export function staysProse(text: string): boolean {
  const first = text.split("\n")[0]!.trim();
  return first.length === 0 || isProse(first);
}

// Find and replace ---------------------------------------------------------------

export interface FindOptions {
  caseSensitive?: boolean;
  regex?: boolean;
  wholeWord?: boolean;
}

export interface TextMatch {
  /** 0-based line. */
  line: number;
  column: number;
  length: number;
}

export function findPattern(query: string, options: FindOptions): RegExp | null {
  if (!query) return null;
  let source = options.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  if (options.wholeWord) source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`;
  try {
    return new RegExp(source, `gu${options.caseSensitive ? "" : "i"}`);
  } catch {
    return null;
  }
}

export function findMatches(text: string, query: string, options: FindOptions, limit = 5000): TextMatch[] {
  const pattern = findPattern(query, options);
  if (!pattern) return [];
  const matches: TextMatch[] = [];
  const lines = text.replace(/^﻿/u, "").split(/\r?\n/u);
  for (let line = 0; line < lines.length && matches.length < limit; line += 1) {
    pattern.lastIndex = 0;
    const value = lines[line]!;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(value)) && matches.length < limit) {
      if (match[0].length === 0) {
        pattern.lastIndex += 1;
        continue;
      }
      matches.push({line, column: match.index, length: match[0].length});
    }
  }
  return matches;
}

/** Replaces every match line by line (line endings and BOM are kept). */
export function replaceAll(text: string, query: string, replacement: string, options: FindOptions): {text: string; count: number} {
  const pattern = findPattern(query, options);
  if (!pattern) return {text, count: 0};
  let count = 0;
  const bom = text.startsWith("﻿");
  const body = bom ? text.slice(1) : text;
  const parts = body.split(/(\r?\n)/u);
  for (let index = 0; index < parts.length; index += 2) {
    const found = parts[index]!.match(pattern);
    if (!found) continue;
    count += found.length;
    parts[index] = options.regex ? parts[index]!.replace(pattern, replacement) : parts[index]!.replace(pattern, () => replacement);
  }
  return {text: (bom ? "﻿" : "") + parts.join(""), count};
}

/** Replaces one match on one source line. */
export function replaceOne(line: string, match: TextMatch, replacement: string): string {
  return line.slice(0, match.column) + replacement + line.slice(match.column + match.length);
}

// Labels ---------------------------------------------------------------------------

/** Rewrites jumps, calls and choice targets in the same scene from one label to another. */
export function renameLabelReferences(lines: readonly string[], from: string, to: string): {lines: string[]; count: number} {
  let count = 0;
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const command = new RegExp(`^(\\s*\\[(?:jump|call)\\s+(?:target=|goto=)?)${escaped}(?=[\\s\\]])`, "u");
  const named = new RegExp(`(\\s(?:goto|target)=)${escaped}(?=[\\s\\]])`, "u");
  const option = new RegExp(`^(\\s*-\\s.*?->\\s*)${escaped}(?=\\s|$)`, "u");
  const next = lines.map((line) => {
    if (/\sscene=/u.test(line) && !/->/u.test(line)) return line;
    let result = line.replace(command, (_, head: string) => `${head}${to}`);
    if (result === line) result = line.replace(named, (_, head: string) => `${head}${to}`);
    if (result === line) result = line.replace(option, (_, head: string) => `${head}${to}`);
    if (result !== line) count += 1;
    return result;
  });
  return {lines: next, count};
}

/** Fuzzy match score (higher is better), or -1 when `query` is not a subsequence. */
export function fuzzyScore(query: string, target: string): number {
  if (!query) return 0;
  const q = query.toLowerCase();
  const t = target.toLowerCase();
  const direct = t.indexOf(q);
  if (direct >= 0) return 1000 - direct * 4 - (t.length - q.length);
  let score = 0;
  let at = 0;
  let streak = 0;
  for (const character of q) {
    const found = t.indexOf(character, at);
    if (found < 0) return -1;
    streak = found === at ? streak + 1 : 0;
    score += 10 + streak * 5 - Math.min(9, found - at);
    at = found + 1;
  }
  return score;
}
