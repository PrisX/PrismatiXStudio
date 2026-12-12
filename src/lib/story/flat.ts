// A Story's choice blocks laid out flat (see model.ts): the `[choice]` line,
// each option line followed by its body's rows, and `[endchoice]`, so the
// editor, the checks and the flow views see every line of a branch as a row
// of its own. The rows keep the SDK's blocks (and their ids) for the body
// lines; the choice's own rows take ids derived from the choice block's id,
// so they stay the same while the choice block does.
//
// choiceStructure() reads the nesting back from a flat list alone: which
// option each row's branch belongs to, how deep it is nested, where each
// choice ends. No React: node tests run it.

import {isStoryOptionLine, parseStoryCst, storySpeakerAfter} from "./sdk/story-syntax.js";
import type {SdkChoiceBlock, SdkStoryBlock, StoryBlock, StoryDocumentModel} from "./model.ts";
import type {StorySyntaxDocument} from "./sdk/story-syntax.js";

function lineOf(choice: SdkChoiceBlock, line: number): {lines: string[]; eols?: SdkChoiceBlock["eols"]} {
  const text = choice.lines[line] ?? "";
  const ending = choice.eols?.[line];
  return ending === undefined ? {lines: [text]} : {lines: [text], eols: [ending]};
}

/** A misplaced line inside a choice (before its first option) as the block it would be on its own. */
function rawRow(choice: SdkChoiceBlock, line: number, raw: string): StoryBlock {
  const parsed = parseStoryCst(raw).blocks;
  const own = parsed.length === 1 && parsed[0]!.kind !== "choice" ? parsed[0]! as StoryBlock : null;
  const base = lineOf(choice, line);
  const id = `${choice.id}:r${line}`;
  if (own) return {...own, id, ...base};
  return {id, kind: "narration", text: raw.trim(), ...base};
}

function flattenInto(blocks: readonly SdkStoryBlock[], out: StoryBlock[]): void {
  for (const block of blocks) {
    if (block.kind !== "choice") {
      out.push(block);
      continue;
    }
    out.push({id: `${block.id}:h`, kind: "choiceHead", ...lineOf(block, 0), ...(block.args ? {args: block.args} : {}), closed: block.closed});
    block.items.forEach((item, at) => {
      const line = item.line ?? at + 1;
      const raw = item.raw;
      if (item.option) {
        out.push({id: `${block.id}:o${line}`, kind: "option", ...lineOf(block, line), option: item.option});
      } else if (raw !== undefined && (item.body !== undefined || isStoryOptionLine(raw.trim()))) {
        out.push({id: `${block.id}:o${line}`, kind: "option", ...lineOf(block, line), raw});
      } else if (raw !== undefined) {
        const trimmed = raw.trim();
        if (trimmed.length === 0) out.push({id: `${block.id}:r${line}`, kind: "blank", ...lineOf(block, line)});
        else if (trimmed.startsWith(";")) out.push({id: `${block.id}:r${line}`, kind: "comment", text: trimmed.slice(1).trim(), ...lineOf(block, line)});
        else out.push(rawRow(block, line, raw));
      }
      if (item.body) flattenInto(item.body, out);
    });
    if (block.closed) out.push({id: `${block.id}:e`, kind: "choiceEnd", ...lineOf(block, block.lines.length - 1)});
  }
}

const flatCache = new WeakMap<object, StoryDocumentModel>();
const nestedCache = new WeakMap<StoryDocumentModel, StorySyntaxDocument>();

/** The SDK's document with its choice blocks laid out flat. Unchanged blocks keep their objects. */
export function flattenDocument(document: StorySyntaxDocument): StoryDocumentModel {
  const cached = flatCache.get(document);
  if (cached) return cached;
  const blocks: StoryBlock[] = [];
  flattenInto(document.blocks, blocks);
  const model: StoryDocumentModel = {...document, blocks};
  flatCache.set(document, model);
  nestedCache.set(model, document);
  return model;
}

/** The SDK document a flat model was laid out from (for re-parsing around an edit), if it was. */
export function nestedOf(model: StoryDocumentModel): StorySyntaxDocument | undefined {
  return nestedCache.get(model);
}

// Structure ------------------------------------------------------------------------------

export interface ChoiceStructure {
  /** How many choice branches each row is inside (an option row and the `[choice]`/`[endchoice]` rows count as outside their own choice). */
  depth: number[];
  /** The option row whose branch holds the row (the nearest one), or -1. */
  owner: number[];
  /** For an option or `[endchoice]` row: its `[choice]` row; for a `[choice]` row, itself; else -1. */
  head: number[];
  /** For a `[choice]` row: its `[endchoice]` row, or the index after its last row when it is not closed. */
  end: Map<number, number>;
  /** For a `[choice]` row: its option rows in order. */
  options: Map<number, number[]>;
  /** For an option row: the index after its branch's last row (its next option, the `[endchoice]`, or the end). */
  bodyEnd: Map<number, number>;
}

const structureCache = new WeakMap<readonly StoryBlock[], ChoiceStructure>();

/** The choices' nesting, read from the rows' kinds. */
export function choiceStructure(blocks: readonly StoryBlock[]): ChoiceStructure {
  const cached = structureCache.get(blocks);
  if (cached) return cached;
  const count = blocks.length;
  const depth = new Array<number>(count).fill(0);
  const owner = new Array<number>(count).fill(-1);
  const head = new Array<number>(count).fill(-1);
  const end = new Map<number, number>();
  const options = new Map<number, number[]>();
  const bodyEnd = new Map<number, number>();
  // Open choices, innermost last: their head and the option whose branch is being read.
  const stack: {head: number; option: number}[] = [];
  const closeOption = (frame: {option: number}, at: number) => {
    if (frame.option >= 0) bodyEnd.set(frame.option, at);
  };
  for (let index = 0; index < count; index += 1) {
    const block = blocks[index]!;
    const frame = stack.at(-1);
    if (block.kind === "option" && frame) {
      closeOption(frame, index);
      frame.option = index;
      head[index] = frame.head;
      options.get(frame.head)!.push(index);
      depth[index] = stack.length - 1;
      owner[index] = stack.length > 1 ? stack[stack.length - 2]!.option : -1;
      continue;
    }
    if (block.kind === "choiceEnd" && frame) {
      closeOption(frame, index);
      stack.pop();
      head[index] = frame.head;
      end.set(frame.head, index);
      depth[index] = stack.length;
      owner[index] = stack.at(-1)?.option ?? -1;
      continue;
    }
    depth[index] = frame ? stack.length - (frame.option < 0 ? 1 : 0) : 0;
    owner[index] = frame?.option ?? -1;
    if (frame && frame.option < 0) owner[index] = stack.length > 1 ? stack[stack.length - 2]!.option : -1;
    if (block.kind === "choiceHead") {
      head[index] = index;
      options.set(index, []);
      stack.push({head: index, option: -1});
    }
  }
  // Choices left open run to the end.
  while (stack.length > 0) {
    const frame = stack.pop()!;
    closeOption(frame, count);
    end.set(frame.head, count);
  }
  const structure = {depth, owner, head, end, options, bodyEnd};
  structureCache.set(blocks, structure);
  return structure;
}

/** The option rows of the choice that `row` (its `[choice]`, an option, `[endchoice]`) belongs to. */
export function optionRowsOf(blocks: readonly StoryBlock[], row: number): number[] {
  const structure = choiceStructure(blocks);
  const headRow = structure.head[row] ?? -1;
  return headRow < 0 ? [] : structure.options.get(headRow) ?? [];
}

/** Rows `[start, end)` of option `row`'s branch (its body). */
export function bodyRange(blocks: readonly StoryBlock[], row: number): [number, number] {
  const end = choiceStructure(blocks).bodyEnd.get(row) ?? row + 1;
  return [row + 1, end];
}

/** The rows of a choice, `[choice]` to `[endchoice]` inclusive, for its `[choice]` row (`[start, end)`). */
export function choiceRange(blocks: readonly StoryBlock[], headRow: number): [number, number] {
  const end = choiceStructure(blocks).end.get(headRow) ?? headRow;
  return [headRow, Math.min(blocks.length, end + 1)];
}

/** Whether `row` is inside option `option`'s branch (at any depth). */
export function isWithin(blocks: readonly StoryBlock[], row: number, option: number): boolean {
  const owner = choiceStructure(blocks).owner;
  for (let at = owner[row] ?? -1; at >= 0; at = owner[at] ?? -1) if (at === option) return true;
  return false;
}

// Custom command definitions as rows ---------------------------------------------------------
//
// The Story editor lays a `[macro …] … [endmacro]` definition out as rows too
// (lib/story/macro-rows.ts): its `[macro]` line and its `[endmacro]` line as
// command rows named "macro" and "endmacro", its body as ordinary rows between
// them. Every other view keeps the definition as one block, where no row is a
// command named "macro" (the parser always opens a body there), so the
// functions below read the same either way.

export interface MacroStructure {
  /** For each row: the `[macro]` row of the definition that holds it (its own `[macro]` and `[endmacro]` rows included), or -1. */
  head: number[];
  /** For a `[macro]` row: its `[endmacro]` row, or the last row when it is not closed. */
  end: Map<number, number>;
}

const macroCache = new WeakMap<readonly StoryBlock[], MacroStructure>();

/** Whether a row is a definition's `[macro …]` line laid out as a row. */
export function isMacroHeadRow(block: StoryBlock | undefined): boolean {
  return block?.kind === "command" && block.name === "macro";
}

/** Whether a row is a definition's `[endmacro]` line. */
export function isMacroEndRow(block: StoryBlock | undefined): boolean {
  return block?.kind === "command" && block.name === "endmacro";
}

/** Which definition each row belongs to. Definitions do not nest: a `[macro]` row inside one is the body's problem, not a new one. */
export function macroStructure(blocks: readonly StoryBlock[]): MacroStructure {
  const cached = macroCache.get(blocks);
  if (cached) return cached;
  const head = new Array<number>(blocks.length).fill(-1);
  const end = new Map<number, number>();
  let open = -1;
  for (let row = 0; row < blocks.length; row += 1) {
    const block = blocks[row]!;
    if (open < 0 && isMacroHeadRow(block)) open = row;
    head[row] = open;
    if (open >= 0 && isMacroEndRow(block)) {
      end.set(open, row);
      open = -1;
    }
  }
  if (open >= 0) end.set(open, blocks.length - 1);
  const structure = {head, end};
  macroCache.set(blocks, structure);
  return structure;
}

/** Whether row `row` is a line of a definition's body (not its `[macro]` or `[endmacro]` row). */
export function inMacroBody(blocks: readonly StoryBlock[], row: number): boolean {
  const head = macroStructure(blocks).head[row] ?? -1;
  return head >= 0 && head !== row && !(isMacroEndRow(blocks[row]) && macroStructure(blocks).end.get(head) === row);
}

/**
 * The rows the story runs through to reach `row` from the scene's top, for
 * what is on stage there: every row before it except the branches of other
 * options (a line in one branch never sees what another branch did; a line
 * after a choice sees what came before the choice) and the custom commands
 * defined on the way (a definition runs only where it is used). A row inside
 * a definition sees the rows of that definition before it.
 */
export function rowsLeadingTo(blocks: readonly StoryBlock[], row: number): number[] {
  const structure = choiceStructure(blocks);
  const macros = macroStructure(blocks);
  const ownMacro = macros.head[row] ?? -1;
  const result: number[] = [];
  // Options whose branch holds `row`: their own rows and branch rows are on the way.
  const path = new Set<number>();
  for (let at = structure.owner[row] ?? -1; at >= 0; at = structure.owner[at] ?? -1) path.add(at);
  // Inside a definition only its own rows lead there: it runs wherever it is used.
  for (let index = ownMacro >= 0 ? ownMacro + 1 : 0; index < Math.min(row, blocks.length); index += 1) {
    const macro = macros.head[index] ?? -1;
    if (macro >= 0 && macro !== ownMacro) {
      index = macros.end.get(macro) ?? index;
      continue;
    }
    if (macro >= 0 && macro === index) continue;
    const owner = structure.owner[index] ?? -1;
    if (owner >= 0 && !path.has(owner)) {
      // Skip the branch of an option not taken (and everything nested in it).
      index = (structure.bodyEnd.get(owner) ?? index + 1) - 1;
      continue;
    }
    result.push(index);
  }
  return result;
}

/**
 * The speaker in effect at the start of each row: a speaker goes on to the
 * next blank line, and a choice, each of its options and its end close it
 * (the SDK's storySpeakerScopes, per branch).
 */
export function speakerScopes(blocks: readonly StoryBlock[]): (string | null)[] {
  const scopes = new Array<string | null>(blocks.length);
  let active: string | null = null;
  for (let index = 0; index < blocks.length; index += 1) {
    scopes[index] = active;
    const block = blocks[index]!;
    // A choice, each option and its end close a speaker's lines; so do a custom command definition's first and last lines.
    active = block.kind === "choiceHead" || block.kind === "option" || block.kind === "choiceEnd" || isMacroHeadRow(block) || isMacroEndRow(block)
      ? null
      : storySpeakerAfter(block as SdkStoryBlock, active);
  }
  return scopes;
}

/** Whether a flat row list still reads as the same choices: every `[choice]` is closed, no line sits before a choice's first option. */
export function choiceShapeProblems(blocks: readonly StoryBlock[]): string[] {
  const problems: string[] = [];
  let open = 0;
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]!;
    if (block.kind === "choiceHead") {
      open += 1;
      for (let next = index + 1; next < blocks.length; next += 1) {
        const kind = blocks[next]!.kind;
        if (kind === "option") break;
        if (kind !== "blank" && kind !== "comment") {
          problems.push(`line before the first option at row ${next}`);
          break;
        }
      }
    } else if (block.kind === "choiceEnd") open -= 1;
  }
  if (open !== 0) problems.push("unbalanced choice");
  return problems;
}
