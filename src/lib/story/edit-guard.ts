// What every block-mode edit (move, paste, duplicate, delete) must keep: the
// story the author wrote. settleRowsEdit() takes the rows an operation
// produced and either hands back the text to write, or says in one word why
// the operation cannot be done. The rules:
//
// - No line changes who says it (the speaker scope: a speaker goes on to the
//   next blank line, past commands, comments and labels). A moved or pasted
//   line keeps its speaker: a blank line goes before it where it would fall
//   into a speaker's lines, and a line a speaker said that lands outside
//   their lines is written `@speaker text`. A line dropped between two of a
//   speaker's lines becomes that speaker's line (it reads as theirs, and the
//   row says so); the caller tells the author. A line the operation did not
//   touch never changes speaker: when it would, the edit is refused.
// - No line the operation did not touch changes the choice branch, the
//   `[if]`/loop branch or the subroutine it is in.
// - No structural problem the engine would report appears: a label inside an
//   option's lines or a block, an `[else]` or end line that belongs to a block
//   opened elsewhere, `[local]`/`[return value]` outside a subroutine, a
//   jump into or out of a subroutine, a choice left without its end, and
//   (with an engine that merges them) two choices with nothing between them.
// - A timed choice's `default=N` follows its option.
// - Line endings stay the file's own: a line keeps its ending, a new one
//   takes the file's prevailing ending.
// No React: node tests (and the fuzz test) run it.

import {choiceShapeProblems, choiceStructure, macroStructure, speakerScopes} from "./flat.ts";
import type {StoryBlock, StoryDocumentModel, StoryLineEnding} from "./model.ts";
import {parseStoryText, unescapeOptionText} from "./parse.ts";
import {hasMacroRows, withMacroRows} from "./macro-rows.ts";
import {isGeneratedLabel, parseFlowTarget} from "./analyze.ts";
import {callTarget, labelHead} from "./scope.ts";

// Facts per line ------------------------------------------------------------------------------

export interface LineFact {
  /** The row (flat block) holding the line. */
  row: number;
  /** Who says the line: the speaker as written, null for the narrator, undefined when it is not a displayed line. */
  speaker: string | null | undefined;
  /** The option lines whose branch holds the line, outermost first. */
  branch: number[];
  /** The `[if]`/`[elseif]`/`[else]`/`[for]`/`[while]` lines open around it, outermost first. */
  blocks: number[];
  /** The label line of the subroutine it belongs to, or -1. */
  owner: number;
  /** The `[macro]` line of the custom command definition laid out as rows that holds it, or -1. */
  macro: number;
}

// A custom command's definition laid out as rows (lib/story/macro-rows.ts) is a block too: its lines stay in it.
const openers = new Set(["if", "for", "while", "macro"]);
const closers: Record<string, string> = {endif: "if", endfor: "for", endwhile: "while", endmacro: "macro"};

export function commandName(block: StoryBlock | undefined): string | undefined {
  return block?.kind === "command" ? block.name : undefined;
}

/** A row that only holds a block's structure: `[choice]`, `[endchoice]`, `[if]`, `[else]`, `[endif]`, a loop's lines. */
export function isStructuralRow(block: StoryBlock | undefined): boolean {
  if (!block) return false;
  if (block.kind === "choiceHead" || block.kind === "choiceEnd") return true;
  const name = commandName(block);
  return name !== undefined && (openers.has(name) || name === "else" || name === "elseif" || closers[name] !== undefined);
}

function rowStarts(blocks: readonly StoryBlock[]): number[] {
  const starts: number[] = [];
  let line = 0;
  for (const block of blocks) {
    starts.push(line);
    line += block.lines.length;
  }
  starts.push(line);
  return starts;
}

function labelName(block: StoryBlock): string {
  return block.kind === "label" ? labelHead(block.name).name : "";
}

/** The label a `[jump]` (in this scene) goes to. */
function jumpTarget(block: StoryBlock): string | undefined {
  if (block.kind !== "command" || block.name !== "jump" || block.args.some((arg) => arg.name === "scene")) return undefined;
  const arg = block.args.find((item) => item.name === "target") ?? block.args.find((item) => !item.name);
  const raw = arg?.raw.replace(/^\*/u, "").replace(/^"|"$/gu, "");
  return raw || undefined;
}

/** The subroutine label row each row belongs to (-1: none), as the compiler decides it. */
function subroutineOwners(blocks: readonly StoryBlock[]): number[] {
  const structure = choiceStructure(blocks);
  const called = new Set<string>();
  for (const block of blocks) {
    const target = callTarget(block);
    if (target) called.add(target);
  }
  const owners = new Array<number>(blocks.length).fill(-1);
  let owner = -1;
  let ended = false;
  let depth = 0;
  for (let row = 0; row < blocks.length; row += 1) {
    const block = blocks[row]!;
    if (block.kind === "label") {
      const inside = owner >= 0 && !ended;
      let sub = false;
      if (!isGeneratedLabel(block.name)) {
        const head = labelHead(block.name);
        if (head.params.length > 0 || called.has(head.name)) sub = true;
        else if (!inside) {
          for (let at = row + 1; at < blocks.length && blocks[at]!.kind !== "label"; at += 1) {
            const item = blocks[at]!;
            if (item.kind === "command" && (item.name === "local" || (item.name === "return" && item.args.length > 0))) {
              sub = true;
              break;
            }
          }
        }
      }
      if (sub) {
        owner = row;
        ended = false;
        depth = 0;
      } else if (!inside) owner = -1;
    }
    owners[row] = owner;
    // A [return] in an option's lines runs only when the option is picked.
    if (owner >= 0 && !ended && block.kind === "command" && (structure.owner[row] ?? -1) < 0) {
      if (openers.has(block.name)) depth += 1;
      else if (closers[block.name]) depth = Math.max(0, depth - 1);
      else if (block.name === "return" && depth === 0) ended = true;
    }
  }
  return owners;
}

/** Whether the story runs on into row `row` from the line above (not after [jump], [return], [end] or a choice whose every option goes somewhere). */
function runsInto(blocks: readonly StoryBlock[], row: number): boolean {
  const structure = choiceStructure(blocks);
  for (let at = row - 1; at >= 0; at -= 1) {
    const block = blocks[at]!;
    if (block.kind === "blank" || block.kind === "comment" || (block.kind === "speaker" && block.lines.length === 1)) continue;
    // A `@` line that names no speaker is an error the compiler leaves out.
    if (block.kind === "narration" && (block.lines[0] ?? "").trim().startsWith("@")) continue;
    if (block.kind === "choiceEnd") {
      const options = structure.options.get(structure.head[at] ?? -1) ?? [];
      return !options.every((option) => {
        const item = blocks[option];
        return item?.kind === "option" && !!item.option?.target.trim() && !item.option.condition;
      });
    }
    const name = commandName(block);
    return !(name === "jump" || name === "return" || name === "end");
  }
  return true;
}

export type GuardProblem =
  | "choiceShape" | "unclosed" | "labelInBranch" | "labelInBlock" | "blockAcrossOption" | "elseInLoop" | "unbalanced"
  | "subroutineOnly" | "flowAcrossSubroutine" | "runsIntoSubroutine";

export interface StoryShape {
  lines: LineFact[];
  /** Structural problems, by kind, with the 0-based line of each. */
  problems: {kind: GuardProblem; line: number}[];
  /** The scene has a choice, `[if]` or loop without its end. */
  unclosed: boolean;
}

/** Per line: who says it, which branches and blocks hold it, its subroutine; and the scene's structural problems. */
export function storyShape(blocks: readonly StoryBlock[]): StoryShape {
  const structure = choiceStructure(blocks);
  const scopes = speakerScopes(blocks);
  const owners = subroutineOwners(blocks);
  const macros = macroStructure(blocks);
  const starts = rowStarts(blocks);
  const problems: StoryShape["problems"] = [];
  const lines: LineFact[] = [];
  const branchOf = new Map<number, number[]>();
  const branchPath = (row: number): number[] => {
    const option = structure.owner[row] ?? -1;
    if (option < 0) return [];
    const cached = branchOf.get(option);
    if (cached) return cached;
    const path = [...branchPath(option), starts[option]!];
    branchOf.set(option, path);
    return path;
  };
  const labelRows = new Map<string, number>();
  blocks.forEach((block, row) => {
    if (block.kind === "label" && !labelRows.has(labelName(block))) labelRows.set(labelName(block), row);
  });
  let unclosed = false;
  // Open [if]/loop blocks: the line of their current branch, their kind, the option branch they were opened in.
  const open: {line: number; name: string; branch: number}[] = [];
  for (let row = 0; row < blocks.length; row += 1) {
    const block = blocks[row]!;
    const start = starts[row]!;
    const branch = structure.owner[row] ?? -1;
    // An option or [endchoice] ends the branch before it: a block opened there and still open crosses it.
    if (block.kind === "option" || block.kind === "choiceEnd") {
      const head = structure.head[row] ?? -1;
      const options = new Set(structure.options.get(head) ?? []);
      for (let at = open.length - 1; at >= 0; at -= 1) {
        let inside = false;
        for (let option = open[at]!.branch; option >= 0; option = structure.owner[option] ?? -1) if (options.has(option)) inside = true;
        if (inside) {
          problems.push({kind: "blockAcrossOption", line: open[at]!.line});
          open.splice(at, 1);
        }
      }
    }
    const name = commandName(block);
    let blockPath = open.map((frame) => frame.line);
    if (name !== undefined && openers.has(name)) {
      open.push({line: start, name, branch});
    } else if (name === "else" || name === "elseif") {
      const top = open.at(-1);
      blockPath = blockPath.slice(0, -1);
      if (!top) problems.push({kind: "unbalanced", line: start});
      else if (top.name !== "if") problems.push({kind: "elseInLoop", line: start});
      else if (top.branch !== branch) problems.push({kind: "blockAcrossOption", line: start});
      else top.line = start;
    } else if (name !== undefined && closers[name]) {
      const top = open.at(-1);
      if (top && top.name === closers[name] && top.branch === branch) {
        open.pop();
        blockPath = blockPath.slice(0, -1);
      } else problems.push({kind: top && top.name === closers[name] ? "blockAcrossOption" : "unbalanced", line: start});
    }
    if (block.kind === "label") {
      if (branch >= 0) problems.push({kind: "labelInBranch", line: start});
      else if (open.length > 0) problems.push({kind: "labelInBlock", line: start});
    }
    if (block.kind === "command" && owners[row]! < 0 && (block.name === "local" || (block.name === "return" && block.args.length > 0))) {
      problems.push({kind: "subroutineOnly", line: start});
    }
    const targets: string[] = [];
    const jump = jumpTarget(block);
    if (jump) targets.push(jump);
    if (block.kind === "option" && block.option) {
      const target = parseFlowTarget(block.option.target);
      if (target.label && !target.scene) targets.push(target.label);
    }
    for (const target of targets) {
      const at = labelRows.get(target);
      if (at !== undefined && owners[at] !== owners[row]) problems.push({kind: "flowAcrossSubroutine", line: start});
    }
    if (block.kind === "label" && owners[row] === row && runsInto(blocks, row)) problems.push({kind: "runsIntoSubroutine", line: start});
    // A [choice] or [endchoice] line the choice layout could not place (a stray one).
    if (name === "choice" || name === "endchoice") problems.push({kind: "unbalanced", line: start});
    // Who says each line.
    const scope = scopes[row] ?? null;
    const path = branchPath(row);
    block.lines.forEach((_, at) => {
      let speaker: string | null | undefined;
      if (block.kind === "speaker") speaker = at === 0 ? undefined : block.speaker;
      else if (block.kind === "dialogue") speaker = block.text === "" ? undefined : block.speaker;
      else if (block.kind === "narration") speaker = (block.lines[0] ?? "").trim().startsWith("@") ? undefined : scope;
      const macro = macros.head[row] ?? -1;
      lines.push({row, speaker, branch: path, blocks: blockPath, owner: owners[row]! >= 0 ? starts[owners[row]!]! : -1, macro: macro >= 0 ? starts[macro]! : -1});
    });
  }
  if (open.length > 0) unclosed = true;
  for (const frame of open) problems.push({kind: "unclosed", line: frame.line});
  for (const [head, end] of structure.end) {
    if (end >= blocks.length || blocks[end]?.kind !== "choiceEnd") {
      unclosed = true;
      problems.push({kind: "unclosed", line: starts[head]!});
    }
  }
  for (const problem of choiceShapeProblems(blocks)) if (!problem.startsWith("unbalanced")) problems.push({kind: "choiceShape", line: 0});
  return {lines, problems, unclosed};
}

/**
 * The line that closes the innermost choice, `[if]` or loop still open at row
 * `row` ("close the choice here"), indented like its opening line; null when
 * nothing is open there.
 */
export function closingLineAt(blocks: readonly StoryBlock[], row: number): string | null {
  const open: StoryBlock[] = [];
  for (let at = 0; at <= Math.min(row, blocks.length - 1); at += 1) {
    const block = blocks[at]!;
    const name = commandName(block);
    if (block.kind === "choiceHead" || (name !== undefined && openers.has(name))) open.push(block);
    else if (block.kind === "choiceEnd") {
      const index = open.map((item) => item.kind).lastIndexOf("choiceHead");
      if (index >= 0) open.splice(index);
    } else if (name !== undefined && closers[name]) {
      const index = open.findLastIndex((item) => commandName(item) === closers[name]);
      if (index >= 0) open.splice(index);
    }
  }
  const top = open.at(-1);
  if (!top) return null;
  const indent = leading.exec(top.lines[0] ?? "")![0];
  return `${indent}[${top.kind === "choiceHead" ? "endchoice" : `end${commandName(top)}`}]`;
}

/**
 * Deleting a selection that holds a `[choice]`, `[endchoice]`, `[if]`,
 * `[else]` or end line but not its whole block would take the whole block
 * (every option and its lines): that is no Delete key's job. The block it
 * would take (rows and how many lines), for an explicit "delete the whole
 * block" with its count; null when the selection deletes as it is.
 */
export function wholeBlockDelete(blocks: readonly StoryBlock[], first: number, last: number, widened: {first: number; last: number} | null): {first: number; last: number; lines: number} | null {
  if (!widened) return null;
  let from = first;
  let to = last;
  while (from <= to && blocks[from]?.kind === "blank") from += 1;
  while (to >= from && blocks[to]?.kind === "blank") to -= 1;
  if (from > to || !blocks.slice(from, to + 1).some((block) => isStructuralRow(block))) return null;
  if (widened.first >= from && widened.last <= to) return null;
  const lines = blocks.slice(widened.first, widened.last + 1).flatMap((block) => block.lines).filter((line) => line.trim() !== "").length;
  return {first: widened.first, last: widened.last, lines};
}

// Settling an edit ---------------------------------------------------------------------------

export type EditKind = "move" | "duplicate" | "delete" | "paste";

/** Why a block-mode edit cannot be done (each has a one-line explanation in the interface). */
const brokenKinds = new Set<GuardProblem>(["unbalanced", "blockAcrossOption", "elseInLoop", "choiceShape"]);

export type RowsRefusal = GuardProblem | "brokenBlocks" | "speakerOthers" | "subroutineMove" | "macroMove" | "contextOthers" | "nothing" | "duplicateLabel";

export interface RowsEditInput {
  /** The rows after the operation (rows of the scene kept as the same objects, new ones built from lines). */
  blocks: readonly StoryBlock[];
  /** The rows the operation wrote (in `blocks`). */
  first: number;
  last: number;
  /** For a move or duplicate: the rows of the scene the written rows come from (`[from, to]`, the same count). */
  from?: readonly [number, number];
}

export interface SettledEdit {
  text: string;
  /** 0-based lines of the rows the operation wrote, in `text` (null: nothing written, as after a delete). */
  lines: [number, number] | null;
  /** Lines that became a speaker's lines because they were dropped between two of them. */
  joined?: {speaker: string; count: number};
  /** A timed choice whose default option was deleted: its `default=` was cleared. */
  clearedDefault?: boolean;
  /** For a move: where each moved line went (for save identities: lib/story/identity-moves.ts). */
  moved?: {from: number; to: number}[];
  /**
   * For each line of `text`: the scene's line it is, or -1 for a line the
   * edit wrote anew (a copy, a pasted line, a new one). A moved line counts
   * as the line it was (lib/story/identity-moves.ts).
   */
  origins?: number[];
}

interface LineRec {
  text: string;
  eol: StoryLineEnding | "";
  /** The scene's line this is (moved or not), or -1 for a new line. */
  origin: number;
  /** Written by the operation. */
  op: boolean;
  /** The speaker the line must have (from the scene's line it copies, or from the pasted text). */
  want?: string | null;
  /** Accepted as a speaker's line (dropped between two of them). */
  joined?: boolean;
}

function endingOf(model: Pick<StoryDocumentModel, "eol">, block: StoryBlock, line: number): StoryLineEnding {
  return (block.eols?.[line] ?? model.eol) as StoryLineEnding;
}

function textOf(model: Pick<StoryDocumentModel, "bom" | "finalNewline" | "eol">, recs: readonly LineRec[]): string {
  let text = model.bom ? "﻿" : "";
  recs.forEach((rec, at) => {
    text += rec.text;
    if (at < recs.length - 1) text += rec.eol || model.eol;
    else if (model.finalNewline) text += rec.eol || model.eol;
  });
  if (recs.length === 0 && model.finalNewline) text += model.eol;
  return text;
}

const leading = /^[ \t　]*/u;

/** A narration line written as the line `speaker` says (`@speaker text`), its indentation kept. */
export function asDialogueLine(line: string, speaker: string): string {
  const indent = leading.exec(line)![0];
  const body = unescapeOptionText(line.slice(indent.length));
  return `${indent}@${speaker} ${body}`;
}

/** The scene's text with the operation's rows, the speakers kept, or why it cannot be. */
export function settleRowsEdit(
  model: StoryDocumentModel,
  edit: RowsEditInput,
  kind: EditKind,
  options: {pastedSpeakers?: readonly (string | null | undefined)[]} = {},
): SettledEdit | {refused: RowsRefusal} {
  const before = model.blocks;
  // The text after the edit is read as the rows before it were: with custom command definitions as rows when they were.
  const macroRows = hasMacroRows(before);
  const reread = (text: string): StoryDocumentModel => (macroRows ? withMacroRows(parseStoryText(text)) : parseStoryText(text));
  const beforeShape = storyShape(before);
  // Block-mode structural edits need the scene's blocks to match up: an edit could not say what it keeps otherwise.
  if (beforeShape.unclosed) return {refused: "unclosed"};
  if (beforeShape.problems.some((problem) => brokenKinds.has(problem.kind))) return {refused: "brokenBlocks"};
  const beforeStarts = rowStarts(before);
  const rowOf = new Map<StoryBlock, number>();
  before.forEach((block, row) => rowOf.set(block, row));
  // The lines after the operation, each with the scene's line it is.
  const recs: LineRec[] = [];
  let pasted = 0;
  const pastedCount = kind === "paste" ? edit.blocks.slice(edit.first, edit.last + 1).reduce((sum, block) => sum + block.lines.length, 0) : 0;
  const pastedSpeakers = options.pastedSpeakers && options.pastedSpeakers.length === pastedCount ? options.pastedSpeakers : undefined;
  edit.blocks.forEach((block, row) => {
    const op = row >= edit.first && row <= edit.last;
    const same = rowOf.get(block);
    const source = op && edit.from ? edit.from[0] + (row - edit.first) : undefined;
    const copy = kind === "duplicate" && op;
    const original = same ?? source;
    block.lines.forEach((text, line) => {
      const originLine = original !== undefined ? beforeStarts[original]! + line : -1;
      const sourceBlock = original !== undefined ? before[original]! : block;
      const rec: LineRec = {
        text,
        eol: original !== undefined && sourceBlock.lines.length === block.lines.length ? endingOf(model, sourceBlock, line) : model.eol as StoryLineEnding,
        origin: copy ? -1 : originLine,
        op,
      };
      if (copy && originLine >= 0) rec.want = beforeShape.lines[originLine]?.speaker;
      if (kind === "paste" && op && same === undefined) {
        rec.want = pastedSpeakers ? pastedSpeakers[pasted] : undefined;
        pasted += 1;
      }
      recs.push(rec);
    });
  });
  if (kind === "paste" && !pastedSpeakers) {
    // Pasted text means what it says on its own: its lines keep the speakers they have there.
    const own = storyShape(parseStoryText(recs.filter((rec) => rec.op).map((rec) => rec.text).join("\n")).blocks).lines;
    let at = 0;
    for (const rec of recs) if (rec.op) rec.want = own[at++]?.speaker;
  }
  // An empty last line is a final line ending: write it as one.
  const layout = {...model};
  while (!layout.finalNewline && recs.length > 1 && recs.at(-1)!.text === "") {
    recs.pop();
    layout.finalNewline = true;
  }
  const wanted = (rec: LineRec): string | null | undefined => (rec.origin >= 0 ? beforeShape.lines[rec.origin]?.speaker : rec.want);
  const beforeText = textOf(model, before.flatMap((block, row) => block.lines.map((text, line) => ({
    text, eol: endingOf(model, block, line), origin: beforeStarts[row]! + line, op: false,
  }))));
  let firstFix: RowsRefusal | null = null;
  let joined: {speaker: string; count: number} | undefined;
  let after: StoryDocumentModel = reread(textOf(layout, recs));
  let shape = storyShape(after.blocks);

  for (let round = 0; ; round += 1) {
    if (round > recs.length + 4) return {refused: "speakerOthers"};
    let fixed = false;
    for (let j = 0; j < recs.length; j += 1) {
      const rec = recs[j]!;
      const want = wanted(rec);
      const now = shape.lines[j]?.speaker;
      if (rec.joined || want === undefined || now === undefined || want === now) continue;
      if (rec.op && now !== null) {
        // Dropped between two of a speaker's lines: it becomes theirs.
        let a = j;
        while (a > 0 && recs[a - 1]!.op) a -= 1;
        let b = j;
        while (b < recs.length - 1 && recs[b + 1]!.op) b += 1;
        if (a > 0 && b < recs.length - 1 && shape.lines[a - 1]?.speaker === now && shape.lines[b + 1]?.speaker === now) {
          let count = 0;
          for (let at = a; at <= b; at += 1) {
            if (shape.lines[at]?.speaker === now && wanted(recs[at]!) !== now) {
              recs[at]!.joined = true;
              count += 1;
            }
          }
          joined = {speaker: now, count: (joined?.count ?? 0) + count};
          fixed = true;
          break;
        }
      }
      if (now !== null) {
        // It reads as a speaker's line: a blank line before it ends their lines.
        if (j === 0 || recs[j - 1]!.text.trim() === "") return {refused: "speakerOthers"};
        recs.splice(j, 0, {text: "", eol: model.eol as StoryLineEnding, origin: -1, op: rec.op});
        firstFix ??= "speakerOthers";
        fixed = true;
        break;
      }
      // It reads as the narrator's but a speaker said it.
      if (!rec.op) return {refused: "speakerOthers"};
      const fact = shape.lines[j]!;
      const block = after.blocks[fact.row]!;
      const firstLine = shape.lines.findIndex((item) => item.row === fact.row);
      if (block.kind !== "narration" || firstLine !== j) return {refused: "speakerOthers"};
      rec.text = asDialogueLine(rec.text, want!);
      fixed = true;
      break;
    }
    if (!fixed) break;
    after = reread(textOf(layout, recs));
    shape = storyShape(after.blocks);
  }
  // A timed choice's default= follows its option.
  let clearedDefault = false;
  const newOf = new Map<number, number>();
  recs.forEach((rec, at) => {
    if (rec.origin >= 0) newOf.set(rec.origin, at);
  });
  const afterStarts = rowStarts(after.blocks);
  const beforeStructure = choiceStructure(before);
  const afterStructure = choiceStructure(after.blocks);
  let defaultsChanged = false;
  after.blocks.forEach((block, row) => {
    if (block.kind !== "choiceHead") return;
    const line = afterStarts[row]!;
    const origin = recs[line]?.origin ?? -1;
    if (origin < 0 || kind === "duplicate" && recs[line]!.op) return;
    const match = /(\sdefault=)(\d+)(?=[\s\]])/u.exec(recs[line]!.text);
    if (!match) return;
    const beforeRow = before.findIndex((_, at) => beforeStarts[at] === origin);
    const beforeOptions = beforeStructure.options.get(beforeRow) ?? [];
    const chosen = beforeOptions[Number(match[2]) - 1];
    if (chosen === undefined) return;
    const chosenLine = newOf.get(beforeStarts[chosen]!);
    const afterOptions = afterStructure.options.get(row) ?? [];
    const position = chosenLine === undefined ? -1 : afterOptions.findIndex((option) => afterStarts[option] === chosenLine);
    if (position < 0) {
      recs[line]!.text = recs[line]!.text.replace(/\sdefault=\d+(?=[\s\]])/u, "");
      clearedDefault = true;
      defaultsChanged = true;
    } else if (position + 1 !== Number(match[2])) {
      recs[line]!.text = recs[line]!.text.replace(/(\sdefault=)\d+(?=[\s\]])/u, `$1${position + 1}`);
      defaultsChanged = true;
    }
  });
  if (defaultsChanged) {
    after = reread(textOf(layout, recs));
    shape = storyShape(after.blocks);
  }
  // No new structural problem.
  const count = (list: StoryShape["problems"]) => {
    const map = new Map<GuardProblem, number>();
    for (const item of list) map.set(item.kind, (map.get(item.kind) ?? 0) + 1);
    return map;
  };
  const was = count(beforeShape.problems);
  for (const [problem, number] of count(shape.problems)) if (number > (was.get(problem) ?? 0)) return {refused: problem};
  // Lines the operation did not write keep their branch, block and subroutine; written ones keep their subroutine.
  const mapPath = (path: readonly number[]) => path.map((line) => newOf.get(line) ?? -2);
  for (let j = 0; j < recs.length; j += 1) {
    const rec = recs[j]!;
    if (rec.origin < 0) continue;
    const was = beforeShape.lines[rec.origin]!;
    const now = shape.lines[j]!;
    const owner = was.owner < 0 ? -1 : newOf.get(was.owner) ?? -2;
    if (owner !== now.owner) return {refused: rec.op ? "subroutineMove" : "contextOthers"};
    // A custom command's lines stay in it, and no line of the scene moves into one (cut and paste can).
    const macro = was.macro < 0 ? -1 : newOf.get(was.macro) ?? -2;
    if (kind === "move" && rec.op && macro !== now.macro) return {refused: "macroMove"};
    if (rec.op) continue;
    if (mapPath(was.branch).join() !== now.branch.join() || mapPath(was.blocks).join() !== now.blocks.join()) return {refused: "contextOthers"};
  }
  if (kind === "duplicate" && recs.some((rec) => rec.op && /^[ \t　]*\*/u.test(rec.text))) return {refused: "duplicateLabel"};
  const text = textOf(layout, recs);
  if (text === beforeText) return {refused: firstFix ?? "nothing"};
  const opLines = recs.flatMap((rec, at) => (rec.op && rec.text.trim() !== "" ? [at] : []));
  const allOp = recs.flatMap((rec, at) => (rec.op ? [at] : []));
  const range = opLines.length > 0 ? opLines : allOp;
  const moved = kind === "move" ? recs.flatMap((rec, at) => (rec.op && rec.origin >= 0 && rec.origin !== at ? [{from: rec.origin, to: at}] : [])) : [];
  const origins = recs.map((rec) => (rec.op && kind !== "move" ? -1 : rec.origin));
  return {
    text,
    lines: range.length > 0 ? [range[0]!, range.at(-1)!] : null,
    origins,
    ...(moved.length > 0 ? {moved} : {}),
    ...(joined && joined.count > 0 ? {joined} : {}),
    ...(clearedDefault ? {clearedDefault} : {}),
  };
}
