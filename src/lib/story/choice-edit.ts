// Editing choices and their branches in the flat rows (flat.ts): each
// function takes the scene's rows and returns new rows (or text) in which
// the story still reads as the same choices. Indentation means nothing to
// the language; the lines the Studio writes or moves get the indentation
// `prismatix format` gives them (two spaces per branch level), and text that
// starts with "- " is written "-- " so it never reads as an option.
//
// Units: a `[choice] … [endchoice]` moves, copies and deletes whole; an
// option moves, copies and deletes with its branch; a selection is widened to
// whole units before any of that. No React: node tests run it.

import {storyIndentUnit} from "./sdk/story-syntax.js";
import type {OptionBlock, StoryBlock, StoryDocumentModel} from "./model.ts";
import {bodyRange, choiceRange, choiceShapeProblems, choiceStructure, optionRowsOf} from "./flat.ts";
import {escapeOptionText, optionLine, parseStoryText, serializeStory} from "./parse.ts";
import {conditionDepths, labelIdFor, labelTitleOf, newLabelUnavailable, planNewLabel} from "./new-label.ts";
import {parseFlowTarget, type StoryFacts} from "./analyze.ts";
import {blockId} from "./model.ts";

/** A block that only carries lines (the parser rebuilds the real one). */
function linesBlock(lines: string[]): StoryBlock {
  return {id: blockId(), kind: "narration", lines, text: ""};
}

const leading = /^[ \t　]*/u;

/** Indentation for a row at choice depth `depth` (as `prismatix format` writes it). */
export function indentAtDepth(depth: number): string {
  return storyIndentUnit.repeat(Math.max(0, depth));
}

/**
 * A row's lines at choice depth `depth`: leading whitespace replaced (a macro
 * or credits body's own lines keep theirs), and a prose line that starts with
 * "- " escaped as "-- ".
 */
export function placeRow(block: StoryBlock, depth: number): string[] {
  const indent = indentAtDepth(depth);
  const raw = block.kind === "macro" || block.kind === "credits";
  return block.lines.map((line, at) => {
    const body = line.replace(leading, "");
    if (body.length === 0) return "";
    if (raw && at > 0 && at < block.lines.length - (block.closed ? 1 : 0)) return line;
    // A text line written "- x" (fine outside a choice) would be an option inside one: "-- x" means the same everywhere.
    const prose = block.kind === "narration" || (block.kind === "speaker" && at > 0);
    return indent + (prose && /^-(?:[ \t\u3000]|$)/u.test(body) ? escapeOptionText(body) : body);
  });
}

/** The depth (choice branches) a row inserted before row `at` will be at. */
export function depthBefore(blocks: readonly StoryBlock[], at: number): number {
  const structure = choiceStructure(blocks);
  const previous = blocks[at - 1];
  if (!previous) return 0;
  if (previous.kind === "option") return (structure.depth[at - 1] ?? 0) + 1;
  if (previous.kind === "choiceHead") return (structure.depth[at - 1] ?? 0) + 1;
  return structure.depth[at - 1] ?? 0;
}

/** Whether a line may go before row `at`: never between a `[choice]` and its first option. */
export function insertionPoint(blocks: readonly StoryBlock[], at: number): number {
  let point = Math.max(0, Math.min(at, blocks.length));
  // Between [choice] and its first option (past blank lines and comments there): into the first option's lines.
  let back = point - 1;
  while (back >= 0 && (blocks[back]!.kind === "blank" || blocks[back]!.kind === "comment")) back -= 1;
  if (back >= 0 && blocks[back]!.kind === "choiceHead") {
    const first = optionRowsOf(blocks, back)[0];
    if (first !== undefined && first >= point) point = first + 1;
  }
  return point;
}

// Units ------------------------------------------------------------------------------------

/** The last row of the unit starting at `row`: a whole choice for `[choice]`, an option with its lines, else the row. */
export function unitEnd(blocks: readonly StoryBlock[], row: number): number {
  const block = blocks[row];
  if (block?.kind === "choiceHead") return choiceRange(blocks, row)[1] - 1;
  if (block?.kind === "option") return bodyRange(blocks, row)[1] - 1;
  return row;
}

export interface Units {
  first: number;
  last: number;
  /** The units are options of one choice (they move among its options). */
  options: boolean;
}

/**
 * Rows `[first, last]` widened to whole units at one level: a `[choice]` or
 * `[endchoice]` takes its whole choice, an option its lines, and rows of
 * different branches take the smallest unit that holds them all. Every option
 * of a choice selected is the whole choice.
 */
export function widenToUnits(blocks: readonly StoryBlock[], first: number, last: number): Units | null {
  if (blocks.length === 0 || last < first) return null;
  const structure = choiceStructure(blocks);
  let start = Math.max(0, first);
  let end = Math.min(blocks.length - 1, last);
  // The level a unit sits at: the options of one choice, or the rows of one branch (or the scene's top).
  const level = (row: number) => (blocks[row]!.kind === "option" ? `o${structure.head[row]}` : `r${structure.owner[row]}`);
  for (let guard = 0; guard < blocks.length + 2; guard += 1) {
    if (blocks[start]!.kind === "choiceEnd") start = structure.head[start] ?? start;
    let ok = true;
    for (let row = start; row <= end;) {
      if (blocks[row]!.kind === "choiceEnd" || level(row) !== level(start)) {
        ok = false;
        break;
      }
      const unit = unitEnd(blocks, row);
      if (unit > end) end = unit;
      row = unit + 1;
    }
    if (ok) break;
    // The selection leaves the level it starts at: take the unit that holds it.
    if (blocks[start]!.kind === "option") start = structure.head[start]!;
    else if ((structure.owner[start] ?? -1) >= 0) start = structure.owner[start]!;
    else return null;
  }
  const options = blocks[start]!.kind === "option";
  if (options) {
    // Every option of the choice: the whole choice.
    const head = structure.head[start]!;
    const rows = optionRowsOf(blocks, head);
    if (rows[0] === start && unitEnd(blocks, rows.at(-1)!) <= end) {
      const [from, to] = choiceRange(blocks, head);
      return {first: from, last: to - 1, options: false};
    }
  }
  return {first: start, last: end, options};
}

// Writing rows ------------------------------------------------------------------------------

export interface RowsEdit {
  blocks: StoryBlock[];
  /** The rows to select afterwards (in the new rows). */
  first: number;
  last: number;
}

/** Re-reads rows (as text) so their structure is current, keeping the document's settings. */
export function reread(model: Omit<StoryDocumentModel, "blocks">, blocks: readonly StoryBlock[]): StoryDocumentModel {
  return parseStoryText(serializeStory({...model, blocks: blocks as StoryBlock[]}));
}

function placed(rows: readonly StoryBlock[], depthOf: (row: StoryBlock, at: number) => number): StoryBlock[] {
  return rows.map((row, at) => linesBlock(placeRow(row, depthOf(row, at))));
}

/**
 * Moves the units at rows `[first, last]` one step up (-1) or down (1):
 * past the neighbouring unit at the same level; into a choice's branch from
 * right above or below it (the first option's lines from above, the last
 * option's from below); out of a branch past its option (or `[endchoice]`);
 * options move among the options of their choice. Null when nothing moves.
 */
export function moveUnits(blocks: readonly StoryBlock[], first: number, last: number, delta: -1 | 1): RowsEdit | null {
  const units = widenToUnits(blocks, first, last);
  if (!units) return null;
  const structure = choiceStructure(blocks);
  const {first: start, last: end} = units;
  const moving = blocks.slice(start, end + 1);
  const relativeDepth = (row: number) => (structure.depth[row] ?? 0) - (structure.depth[start] ?? 0);

  if (units.options) {
    const head = structure.head[start]!;
    const rows = optionRowsOf(blocks, head);
    const at = rows.indexOf(start);
    const endAt = rows.findIndex((row) => row > end);
    if (delta < 0) {
      if (at <= 0) return null;
      const previous = rows[at - 1]!;
      const next = [...blocks.slice(0, previous), ...moving, ...blocks.slice(previous, start), ...blocks.slice(end + 1)];
      return {blocks: next, first: previous, last: previous + moving.length - 1};
    }
    if (endAt < 0) return null;
    const following = rows[endAt]!;
    const followingEnd = unitEnd(blocks, following);
    const swapped = blocks.slice(following, followingEnd + 1);
    const next = [...blocks.slice(0, start), ...swapped, ...moving, ...blocks.slice(followingEnd + 1)];
    return {blocks: next, first: start + swapped.length, last: start + swapped.length + moving.length - 1};
  }

  // Where the units go: before row `to` of the rows without them, at depth `depth`.
  const rest = [...blocks.slice(0, start), ...blocks.slice(end + 1)];
  const restIndex = (row: number) => (row < start ? row : row - moving.length);
  let to: number;
  let depth: number;
  if (delta < 0) {
    const above = start - 1;
    if (above < 0) return null;
    const block = blocks[above]!;
    if (block.kind === "option") {
      // Out of this branch: to the end of the option above it, or above the choice.
      const head = structure.head[above]!;
      const rows = optionRowsOf(blocks, head);
      const at = rows.indexOf(above);
      if (at > 0) {
        to = restIndex(above);
        depth = (structure.depth[above] ?? 0) + 1;
      } else {
        to = restIndex(head);
        depth = structure.depth[head] ?? 0;
      }
    } else if (block.kind === "choiceHead") {
      to = restIndex(above);
      depth = structure.depth[above] ?? 0;
    } else if (block.kind === "choiceEnd") {
      // Into the choice above, at the end of its last option's lines.
      to = restIndex(above);
      depth = (structure.depth[above] ?? 0) + 1;
    } else {
      // Past the unit above at this level (a whole choice, when it ends right here).
      to = restIndex(above);
      depth = structure.depth[start] ?? 0;
    }
  } else {
    const below = end + 1;
    if (below >= blocks.length) return null;
    const block = blocks[below]!;
    if (block.kind === "choiceHead") {
      // Into the choice below, at the start of its first option's lines.
      const firstOption = optionRowsOf(blocks, below)[0];
      if (firstOption === undefined) return null;
      to = restIndex(firstOption) + 1;
      depth = (structure.depth[firstOption] ?? 0) + 1;
    } else if (block.kind === "option") {
      // Into the next option's lines, at their start.
      to = restIndex(below) + 1;
      depth = (structure.depth[below] ?? 0) + 1;
    } else if (block.kind === "choiceEnd") {
      // Out of the choice, right after it.
      to = restIndex(below) + 1;
      depth = structure.depth[below] ?? 0;
    } else {
      to = restIndex(below) + 1;
      depth = structure.depth[start] ?? 0;
    }
  }
  const rows = placed(moving, (_, at) => depth + relativeDepth(start + at));
  const next = [...rest.slice(0, to), ...rows, ...rest.slice(to)];
  return {blocks: next, first: to, last: to + rows.length - 1};
}

/** The rows with `[first, last]` (widened to units) removed; a choice left with no option goes too. */
export function deleteUnits(blocks: readonly StoryBlock[], first: number, last: number): RowsEdit | null {
  const units = widenToUnits(blocks, first, last);
  if (!units) return null;
  const next = [...blocks.slice(0, units.first), ...blocks.slice(units.last + 1)];
  const at = Math.max(0, Math.min(units.first, next.length - 1));
  return {blocks: next, first: at, last: at};
}

/** A copy of the units right after them. */
export function duplicateUnits(blocks: readonly StoryBlock[], first: number, last: number): RowsEdit | null {
  const units = widenToUnits(blocks, first, last);
  if (!units) return null;
  const copy = blocks.slice(units.first, units.last + 1).map((row) => linesBlock(row.lines.slice()));
  const next = [...blocks.slice(0, units.last + 1), ...copy, ...blocks.slice(units.last + 1)];
  return {blocks: next, first: units.last + 1, last: units.last + copy.length};
}

/**
 * Pasted lines placed before row `at`: never between `[choice]` and its first
 * option; indented for where they land; option lines pasted outside a choice
 * come wrapped in `[choice]` … `[endchoice]`.
 */
export function pasteRows(blocks: readonly StoryBlock[], at: number, lines: readonly string[]): RowsEdit {
  const point = insertionPoint(blocks, at);
  const depth = depthBefore(blocks, point);
  const pasted = parseStoryText(`${lines.join("\n")}\n`);
  const structure = choiceStructure(pasted.blocks);
  const startsWithOption = pasted.blocks.find((row) => row.kind !== "blank" && row.kind !== "comment")?.kind === "narration" &&
    /^-\s/u.test(lines.find((line) => line.trim())?.trim() ?? "");
  // Where options may go: right after a branch (before an option or [endchoice]) of a choice.
  const owner = choiceStructure(blocks).owner[point - 1] ?? -1;
  const atOptions = blocks[point]?.kind === "option" || blocks[point]?.kind === "choiceEnd" || owner >= 0 && (bodyRange(blocks, owner)[1] === point);
  let rows: string[][];
  if (startsWithOption && !atOptions) {
    // Option lines outside a choice: a choice of their own.
    const wrapped = parseStoryText(`[choice]\n${lines.join("\n")}\n[endchoice]\n`);
    const inner = choiceStructure(wrapped.blocks);
    rows = wrapped.blocks.map((row, index) => placeRow(row, depth + (inner.depth[index] ?? 0)));
  } else if (startsWithOption) {
    const optionDepth = Math.max(0, depth - 1);
    const reread = parseStoryText(`[choice]\n${lines.join("\n")}\n[endchoice]\n`);
    const inner = choiceStructure(reread.blocks);
    rows = reread.blocks.slice(1, -1).map((row, index) => placeRow(row, optionDepth + (inner.depth[index + 1] ?? 0)));
  } else {
    rows = pasted.blocks.map((row, index) => placeRow(row, depth + (structure.depth[index] ?? 0)));
  }
  const added = rows.map((row) => linesBlock(row));
  const next = [...blocks.slice(0, point), ...added, ...blocks.slice(point)];
  return {blocks: next, first: point, last: point + added.length - 1};
}

/** Whether the rows read as the same choices as before an edit (no new structural problem). */
export function keepsChoices(before: readonly StoryBlock[], after: StoryDocumentModel): boolean {
  return choiceShapeProblems(after.blocks).length <= choiceShapeProblems(before).length;
}

// Options -----------------------------------------------------------------------------------

/** The option row's line for a new option after option row `after`'s lines (or as the first, after `[choice]`). */
export function newOptionRow(blocks: readonly StoryBlock[], before: number, text: string): {at: number; line: string} {
  const structure = choiceStructure(blocks);
  const block = blocks[before];
  const head = block?.kind === "choiceEnd" || block?.kind === "option" ? structure.head[before] ?? -1 : -1;
  const depth = head >= 0 ? structure.depth[head] ?? 0 : Math.max(0, depthBefore(blocks, before) - 1);
  return {at: before, line: indentAtDepth(depth) + optionLine({lines: [""]}, {text, target: "", condition: null})};
}

/** Where the lines of option `row` end (the row before which a new line of it goes). */
export function branchEnd(blocks: readonly StoryBlock[], row: number): number {
  const [, end] = bodyRange(blocks, row);
  // Blank lines and comments at the very end of a branch stay after the new line.
  let at = end;
  while (at - 1 > row && (blocks[at - 1]!.kind === "blank" || blocks[at - 1]!.kind === "comment")) at -= 1;
  return at;
}

/** A one-line summary of option `row`'s lines: the first line the player sees (or the first row) and how many rows there are. */
export function branchSummary(blocks: readonly StoryBlock[], row: number): {first: string; count: number} | null {
  const [from, to] = bodyRange(blocks, row);
  const rows = blocks.slice(from, to).filter((block) => block.kind !== "blank");
  if (rows.length === 0) return null;
  const text = rows.find((block) => block.kind === "dialogue" || block.kind === "narration" || block.kind === "speaker");
  const first = text?.kind === "dialogue" ? `${text.speaker.replace(/^"|"$/gu, "")}：${text.text}`
    : text?.kind === "narration" ? text.text
      : text?.kind === "speaker" ? `${text.speaker.replace(/^"|"$/gu, "")}：${text.texts[0] ?? ""}`
        : rows[0]!.lines[0]!.trim();
  return {first, count: rows.length};
}

// Converting between a branch in the choice and a label with jumps ------------------------------

export type ConversionBlock = "not-option" | "has-target" | "no-lines" | "nested" | "subroutine" | "inside-if" | "no-target" |
  "other-scene" | "shared" | "not-after" | "label-params" | "runs-off" | "inside-condition";

/** The label of the section holding row `row` (the nearest label above it), or null. */
function sectionLabelRow(blocks: readonly StoryBlock[], row: number): number {
  for (let at = row; at >= 0; at -= 1) if (blocks[at]!.kind === "label") return at;
  return -1;
}

function inSubroutine(blocks: readonly StoryBlock[], row: number): boolean {
  const label = sectionLabelRow(blocks, row);
  const block = blocks[label];
  return block?.kind === "label" && /\s/u.test(block.name.trim());
}

/**
 * Whether option `row`'s lines can become a label of their own the option
 * jumps to (and back), and why not. The new label goes where "+ New label"
 * would put it (new-label.ts).
 */
export function branchToLabelBlock(model: StoryDocumentModel, row: number): ConversionBlock | null {
  const blocks = model.blocks;
  const block = blocks[row];
  if (block?.kind !== "option" || !block.option) return "not-option";
  if (block.option.target.trim()) return "has-target";
  if (!branchSummary(blocks, row)) return "no-lines";
  if ((choiceStructure(blocks).owner[row] ?? -1) >= 0) return "nested";
  if (inSubroutine(blocks, row)) return "subroutine";
  if (newLabelUnavailable(model, row)) return "inside-if";
  return null;
}

/** The scene with option `row`'s lines moved into a new label after the choice, the option jumping there. */
export function branchToLabel(model: StoryDocumentModel, row: number, names?: {rejoin?: string; continue?: string; end?: string}): {text: string; focusLine: number; id: string} | null {
  if (branchToLabelBlock(model, row)) return null;
  const blocks = model.blocks;
  const option = blocks[row] as OptionBlock;
  const [from, to] = bodyRange(blocks, row);
  let end = to;
  while (end - 1 > from && (blocks[end - 1]!.kind === "blank" || blocks[end - 1]!.kind === "comment")) end -= 1;
  const structure = choiceStructure(blocks);
  const base = (structure.depth[row] ?? 0) + 1;
  const lines = blocks.slice(from, end).flatMap((block, at) => placeRow(block, (structure.depth[from + at] ?? base) - base));
  const plan = planNewLabel(model, row, option.option!.text, lines, {remove: [from, end], names});
  return plan ? {text: plan.text, focusLine: plan.focusLine, id: plan.id} : null;
}

/** References to label `name` in the scene: jumps, calls and options that go there (this scene only). */
function referencesTo(facts: StoryFacts, name: string): number {
  return facts.edges.filter((edge) => edge.label === name && edge.scene === undefined).length;
}

interface LabelSection {
  label: number;
  /** Rows after the label line, trailing blank lines and comments excluded: `[from, to)`. */
  from: number;
  to: number;
  /** The row the section ends at (the next label, or the end). */
  next: number;
}

function sectionOf(blocks: readonly StoryBlock[], label: number): LabelSection {
  let next = label + 1;
  while (next < blocks.length && blocks[next]!.kind !== "label" && !labelTitleOf(blocks[next]) ) next += 1;
  let to = next;
  while (to - 1 > label && (blocks[to - 1]!.kind === "blank" || blocks[to - 1]!.kind === "comment")) to -= 1;
  return {label, from: label + 1, to, next};
}

/** What the story runs first from row `at` on (past blank lines and comments): a label's name, a local jump's target, or null. */
function leadsTo(blocks: readonly StoryBlock[], at: number, skip?: readonly [number, number]): {label?: string; end?: boolean} {
  for (let row = at; row < blocks.length; row += 1) {
    if (skip && row >= skip[0] && row < skip[1]) continue;
    const block = blocks[row]!;
    if (block.kind === "blank" || block.kind === "comment") continue;
    if (block.kind === "label") return {label: block.name};
    if (block.kind === "command" && block.name === "jump" && !block.args.some((arg) => arg.name === "scene")) {
      const arg = block.args.find((item) => item.name === "target") ?? block.args.find((item) => !item.name);
      return {label: arg?.raw.replace(/^\*/u, "")};
    }
    return {};
  }
  return {end: true};
}

/**
 * Whether option `row`'s label (its `-> label` in this scene) can become the
 * option's own lines, and why not: the label must be used by this option
 * only (`otherScenes`: references from other scenes), come after the choice,
 * take no parameters, and its section must end in a way the option's lines
 * can say too.
 */
export function labelToBranchBlock(model: StoryDocumentModel, facts: StoryFacts, row: number, otherScenes = 0): ConversionBlock | null {
  const blocks = model.blocks;
  const block = blocks[row];
  if (block?.kind !== "option" || !block.option) return "not-option";
  const target = parseFlowTarget(block.option.target);
  if (!block.option.target.trim() || !target.label) return "no-target";
  if (target.scene) return "other-scene";
  if (inSubroutine(blocks, row)) return "subroutine";
  const label = blocks.findIndex((item) => item.kind === "label" && item.name === target.label);
  if (label < 0) return "no-target";
  const labelBlock = blocks[label] as Extract<StoryBlock, {kind: "label"}>;
  if (/\s/u.test(labelBlock.name.trim())) return "label-params";
  const structure = choiceStructure(blocks);
  const end = structure.end.get(structure.head[row] ?? -1) ?? row;
  if (label <= end) return "not-after";
  if (conditionDepths(blocks)[label]! > 0) return "inside-condition";
  if (referencesTo(facts, target.label) !== 1 || otherScenes > 0) return "shared";
  const section = sectionOf(blocks, label);
  const last = blocks[section.to - 1];
  const leaves = last && section.to > section.from && last.kind === "command" && ["jump", "end", "return"].includes(last.name);
  if (!leaves && section.next >= blocks.length) {
    // Runs off the scene's end: the same only when the story after the choice does too.
    if (!leadsTo(blocks, end + 1, [label - (labelTitleOf(blocks[label - 1]) ? 1 : 0), section.next]).end) return "runs-off";
  }
  return null;
}

/** The scene with option `row`'s label section moved into the option's lines (the label removed, the option no longer jumping). */
export function labelToBranch(model: StoryDocumentModel, facts: StoryFacts, row: number, otherScenes = 0): {text: string; first: number} | null {
  if (labelToBranchBlock(model, facts, row, otherScenes)) return null;
  const blocks = model.blocks;
  const option = blocks[row] as OptionBlock;
  const name = parseFlowTarget(option.option!.target).label!;
  const label = blocks.findIndex((item) => item.kind === "label" && item.name === name);
  const section = sectionOf(blocks, label);
  const titled = labelTitleOf(blocks[label - 1]) ? label - 1 : label;
  const structure = choiceStructure(blocks);
  const end = structure.end.get(structure.head[row] ?? -1) ?? row;
  const removed: [number, number] = [titled, section.to];
  // Drop one blank line the section leaves behind when the lines around it are blank too.
  if (blocks[titled - 1]?.kind === "blank" && (section.to >= blocks.length || blocks[section.to]?.kind === "blank")) removed[0] = titled - 1;
  let content = blocks.slice(section.from, section.to);
  const last = content.at(-1);
  const after = leadsTo(blocks, end + 1, removed);
  if (last?.kind === "command" && last.name === "jump" && !last.args.some((arg) => arg.name === "scene")) {
    // The jump back is what the story does after [endchoice] anyway: not needed.
    const arg = last.args.find((item) => item.name === "target") ?? last.args.find((item) => !item.name);
    if (after.label && arg?.raw.replace(/^\*/u, "") === after.label) content = content.slice(0, -1);
  } else if (!(last?.kind === "command" && ["end", "return"].includes(last.name))) {
    // The section ran on into the next label: the lines go there too, unless the story after the choice does.
    const next = blocks[section.next];
    if (next?.kind === "label" && after.label !== next.name) content = [...content, linesBlock([`[jump ${next.name}]`])];
    else if (labelTitleOf(next) && blocks[section.next + 1]?.kind === "label") {
      const nextName = (blocks[section.next + 1] as Extract<StoryBlock, {kind: "label"}>).name;
      if (after.label !== nextName) content = [...content, linesBlock([`[jump ${nextName}]`])];
    }
  }
  const depth = (structure.depth[row] ?? 0) + 1;
  const insertAt = branchEnd(blocks, row);
  const moved = content.map((block) => linesBlock(placeRow(block, depth)));
  const newOption = {...option.option!, target: ""};
  const next: StoryBlock[] = [];
  blocks.forEach((block, at) => {
    if (at === insertAt) next.push(...moved);
    if (at >= removed[0] && at < removed[1]) return;
    next.push(at === row ? {...option, option: newOption, lines: [optionLine(option, newOption)]} : block);
  });
  if (insertAt >= blocks.length) next.push(...moved);
  return {text: serializeStory({...model, blocks: next}), first: insertAt};
}

export {labelIdFor};
