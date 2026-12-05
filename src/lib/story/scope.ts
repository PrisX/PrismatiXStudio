import {parseStoryArgs} from "./sdk/story-syntax.js";
import {decodeValue} from "./args.ts";
import {isGeneratedLabel} from "./analyze.ts";
import {readParam} from "./edit.ts";
import type {StoryBlock} from "./model.ts";
import {choiceStructure} from "./flat.ts";

// Where a name is in reach, by position in a scene, the way the compiler
// decides it (docs/story-reference.md, "Subroutines" and "Lists and tables"):
//
// - A label with `name=default` pairs is a subroutine, and so is one a
//   `[call]` in the scene names, or one whose lines hold a `[local]` or a
//   `[return value]`. Its lines run from the label to its first `[return]`
//   outside an `[if]`, a loop and an option's lines; labels before that are
//   inside it.
// - A subroutine's parameters and `[local]`s are in reach only inside it
//   (a `[local]` from its line on); a `[for x in L]` loop's `x` only inside
//   the loop.
// - A subroutine is entered only by `[call]` and left only by `[return]`; a
//   `[for]` loop is not jumped into. So a jump or an option inside one goes
//   only to labels inside the same one, and one outside never to a label
//   inside one.
//
// The pickers offer only what these rules allow, so the problems they would
// report afterwards cannot be made with them.

export interface LabelParam {
  name: string;
  /** The default as written (quotes included). */
  raw: string;
}

/** A label line's name and its parameters (`*値段 品物="" 個数=1`). */
export function labelHead(written: string): {name: string; params: LabelParam[]} {
  const trimmed = written.trim();
  const space = trimmed.search(/\s/u);
  if (space < 0) return {name: trimmed, params: []};
  const params = parseStoryArgs(trimmed.slice(space + 1))
    .filter((arg): arg is {name: string; raw: string} => typeof arg.name === "string" && arg.name.length > 0)
    .map((arg) => ({name: arg.name, raw: arg.raw}));
  return {name: trimmed.slice(0, space), params};
}

/** A label line written from a name and parameters. */
export function labelLine(name: string, params: readonly LabelParam[]): string {
  return `*${[name, ...params.map((param) => `${param.name}=${param.raw === "" ? '""' : param.raw}`)].join(" ")}`;
}

export interface Subroutine {
  /** The label's row. */
  row: number;
  name: string;
  params: LabelParam[];
  /** Rows after the label that belong to it, up to and including its closing `[return]` (or the scene's end). */
  end: number;
  /** It gives a value back (`[return value]`). */
  returns: boolean;
}

export interface Loop {
  /** The `[for]` row. */
  row: number;
  /** The matching `[endfor]` row (or the scene's end). */
  end: number;
  variable: string;
  list: string;
}

const isCommand = (block: StoryBlock | undefined, name: string): block is Extract<StoryBlock, {kind: "command"}> =>
  block?.kind === "command" && block.name === name;

/** A `[call]`'s label, when it calls one in this scene. */
export function callTarget(block: StoryBlock): string | undefined {
  if (block.kind !== "command" || block.name !== "call") return undefined;
  if (block.args.some((arg) => arg.name === "scene")) return undefined;
  const target = readParam(block, "target");
  return target ? decodeValue(target) : undefined;
}

export interface CallParts {
  target: string;
  /** Another scene's label (`scene=id`). */
  scene?: string;
  /** The arguments by name, values as written. */
  args: LabelParam[];
  /** The variable the result goes to (`-> name`). */
  result?: string;
}

/** A `[call]` line's parts: `[call 値段 品物="剣" 個数=2 -> 値段]`. */
export function readCall(args: readonly {name?: string; raw: string}[]): CallParts {
  const parts: CallParts = {target: "", args: []};
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at]!;
    if (!arg.name && arg.raw === "->") {
      parts.result = args[at + 1]?.raw;
      at += 1;
    } else if (!arg.name && !parts.target) parts.target = decodeValue(arg.raw);
    // `個数=所持金 / 250`: a calculation with spaces goes on until the next name= or ->.
    else if (!arg.name && parts.args.length > 0) parts.args[parts.args.length - 1]!.raw += ` ${arg.raw}`;
    else if (arg.name === "scene") parts.scene = decodeValue(arg.raw);
    else if (arg.name === "target" || arg.name === "goto") parts.target = decodeValue(arg.raw);
    else if (arg.name) parts.args.push({name: arg.name, raw: arg.raw});
  }
  return parts;
}

/** The arguments of a `[call]` line written from its parts (empty arguments left out). */
export function writeCall(parts: CallParts): {name?: string; raw: string}[] {
  return [
    {raw: parts.target},
    ...(parts.scene ? [{name: "scene", raw: parts.scene}] : []),
    ...parts.args.filter((arg) => arg.raw.trim() !== "").map((arg) => ({name: arg.name, raw: arg.raw})),
    ...(parts.result ? [{raw: "->"}, {raw: parts.result}] : []),
  ];
}

/** Where each `[for]` loop runs. */
export function forLoops(blocks: readonly StoryBlock[]): Loop[] {
  const loops: Loop[] = [];
  const open: number[] = [];
  blocks.forEach((block, row) => {
    if (isCommand(block, "for")) open.push(row);
    else if (isCommand(block, "endfor")) {
      const start = open.pop();
      if (start !== undefined) loops.push({row: start, end: row, ...loopNames(blocks[start]!)});
    }
  });
  for (const start of open) loops.push({row: start, end: blocks.length - 1, ...loopNames(blocks[start]!)});
  return loops.sort((a, b) => a.row - b.row);
}

function loopNames(block: StoryBlock): {variable: string; list: string} {
  if (block.kind !== "command") return {variable: "", list: ""};
  const words = block.args.filter((arg) => !arg.name).map((arg) => arg.raw);
  const at = words.indexOf("in");
  return at > 0 ? {variable: words[at - 1]!, list: words.slice(at + 1).join(" ")} : {variable: words[0] ?? "", list: ""};
}

/** Every subroutine of the scene, in order. */
export function subroutines(blocks: readonly StoryBlock[]): Subroutine[] {
  const called = new Set<string>();
  for (const block of blocks) {
    const target = callTarget(block);
    if (target) called.add(target);
  }
  const found: Subroutine[] = [];
  for (let row = 0; row < blocks.length; row += 1) {
    const block = blocks[row]!;
    if (block.kind !== "label" || isGeneratedLabel(block.name)) continue;
    const head = labelHead(block.name);
    // A label without parameters that no [call] names is one when its own lines (to the next label) hold a [local] or [return value].
    let own = false;
    for (let at = row + 1; at < blocks.length && blocks[at]!.kind !== "label"; at += 1) {
      const item = blocks[at]!;
      if (item.kind === "command" && (item.name === "local" || (item.name === "return" && item.args.length > 0))) own = true;
    }
    if (head.params.length === 0 && !called.has(head.name) && !own) continue;
    // Its lines: to the first [return] outside an [if], a loop and an option's lines (one there runs only when the option is picked).
    let depth = 0;
    let end = blocks.length - 1;
    let returns = false;
    const branches = choiceStructure(blocks).owner;
    for (let at = row + 1; at < blocks.length; at += 1) {
      const item = blocks[at]!;
      if (item.kind !== "command") continue;
      if ((branches[at] ?? -1) >= 0) {
        if (item.name === "return" && item.args.length > 0) returns = true;
        continue;
      }
      if (item.name === "if" || item.name === "while" || item.name === "for") depth += 1;
      else if (item.name === "endif" || item.name === "endwhile" || item.name === "endfor") depth = Math.max(0, depth - 1);
      else if (item.name === "return") {
        if (item.args.length > 0) returns = true;
        if (depth === 0) {
          end = at;
          break;
        }
      }
    }
    found.push({row, name: head.name, params: head.params, end, returns});
    // Labels before its [return] are inside it.
    row = end;
  }
  return found;
}

/** The subroutine `row` is in (its label row counts), if any. */
export function subroutineAt(blocks: readonly StoryBlock[], row: number, all: readonly Subroutine[] = subroutines(blocks)): Subroutine | undefined {
  return all.find((sub) => row >= sub.row && row <= sub.end);
}

export interface ScopeName {
  name: string;
  kind: "param" | "local" | "loop";
  /** The default or starting value as written, for a parameter or local. */
  raw?: string;
  /** For a loop variable: the list it walks. */
  list?: string;
}

/**
 * The names a line at `row` may read besides the game's variables: the
 * parameters and earlier `[local]`s of the subroutine it is in, and the
 * variables of the `[for]` loops around it (innermost last).
 */
export function namesInScope(blocks: readonly StoryBlock[], row: number): ScopeName[] {
  const names: ScopeName[] = [];
  const sub = subroutineAt(blocks, row);
  if (sub && row > sub.row) {
    for (const param of sub.params) names.push({name: param.name, kind: "param", raw: param.raw});
    for (let at = sub.row + 1; at < row; at += 1) {
      const block = blocks[at]!;
      if (!isCommand(block, "local")) continue;
      for (const arg of block.args) if (arg.name && arg.name !== "type") names.push({name: arg.name, kind: "local", raw: arg.raw});
    }
  }
  for (const loop of forLoops(blocks)) {
    if (row > loop.row && row < loop.end && loop.variable) names.push({name: loop.variable, kind: "loop", list: loop.list});
  }
  return names;
}

/**
 * Whether a jump or option at `from` may go to the label at row `to` in the
 * same scene: not into a subroutine or a `[for]` loop it is not in, not out
 * of the subroutine it is in, never to a generated label.
 */
export function labelReachable(blocks: readonly StoryBlock[], from: number, to: number,
  cache: {subs?: Subroutine[]; loops?: Loop[]} = {}): boolean {
  const target = blocks[to];
  if (target?.kind !== "label" || isGeneratedLabel(target.name)) return false;
  const subs = cache.subs ??= subroutines(blocks);
  const loops = cache.loops ??= forLoops(blocks);
  const here = subroutineAt(blocks, from, subs);
  const there = subroutineAt(blocks, to, subs);
  if (here !== there) return false;
  // Its own label is how a subroutine is entered: only [call] goes there.
  if (there && to === there.row) return false;
  return loops.every((loop) => !(to > loop.row && to < loop.end) || (from > loop.row && from < loop.end));
}

/** The labels a jump or option at `from` may go to, by row. */
export function reachableLabelRows(blocks: readonly StoryBlock[], from: number): number[] {
  const cache = {};
  const rows: number[] = [];
  blocks.forEach((block, row) => {
    if (block.kind === "label" && labelReachable(blocks, from, row, cache)) rows.push(row);
  });
  return rows;
}

/** Whether a jump or option at `from` may leave for another scene (not from inside a subroutine). */
export function mayLeaveScene(blocks: readonly StoryBlock[], from: number): boolean {
  return subroutineAt(blocks, from) === undefined;
}
