import {
  locateStoryParam, readStoryParam, storyAssignment, unknownStoryArgs, writeStoryAssignment, writeStoryParam,
} from "./sdk/story-syntax.js";
import {
  decodeStoryArgValue, encodeStoryArgValue,
} from "./sdk/story-syntax.js";
import {commandSpec, type CommandSpec, type ParamSpec} from "./catalog.ts";
import type {CommandBlock, StoryArg} from "./model.ts";
import {durationMs, isPositionWord, trackWords} from "./staging.ts";

// Reading and writing one argument of a command the way an author would: in
// place when it is already written, by name when it is new. The rules are the
// Authoring SDK's Story syntax; the Studio's catalog says where each
// parameter goes.
//
// A parameter may also be written under an older name the engine still
// reads (`[act ... time=1s]` for duration=). Such a line reads as the current
// name and stays as written until that parameter is edited, which writes it
// in place under the current name. A parameter can be asked for by either name.

/** The catalog parameter `name` means: its own name or one of its older ones. */
function paramOf(spec: CommandSpec | undefined, name: string): ParamSpec | undefined {
  return spec?.params.find((param) => param.name === name) ?? spec?.params.find((param) => param.aliases?.includes(name));
}

/** The layout with `param` written as `alias=` (by name only). */
function underAlias(spec: CommandSpec, param: ParamSpec, alias: string): {layout: CommandSpec; param: ParamSpec} {
  const renamed: ParamSpec = {name: alias, kind: param.kind};
  return {layout: {...spec, params: spec.params.map((item) => (item === param ? renamed : item))}, param: renamed};
}

/** The older name `param` is written under in `args`, with where. */
function writtenAlias(spec: CommandSpec, param: ParamSpec, args: readonly StoryArg[]): {alias: string; at: number} | undefined {
  if (!param.aliases || locateStoryParam(spec, param, args) >= 0) return undefined;
  for (const alias of param.aliases) {
    const renamed = underAlias(spec, param, alias);
    const at = locateStoryParam(renamed.layout, renamed.param, args);
    if (at >= 0) return {alias, at};
  }
  return undefined;
}

/** Where a parameter currently lives in `args`, if anywhere (under an older name too). */
export function locateParam(spec: CommandSpec, param: ParamSpec, args: readonly StoryArg[]): number {
  const at = locateStoryParam(spec, param, args);
  return at >= 0 ? at : writtenAlias(spec, param, args)?.at ?? -1;
}

/**
 * Parameters that are the whole rest of the line, as the compiler reads
 * them: `[while count < 3]`, `[for item in bag]`, `[return price * 2]` (the
 * SDK's syntax does the same for `[if]`, `[elseif]` and `[chapter]`). Read
 * as every word joined, written back as written.
 */
const wholeLine: Record<string, string> = {while: "condition", for: "loop", return: "value"};

export function isWholeLineParam(command: string, paramName: string): boolean {
  return wholeLine[command] === paramName;
}

/**
 * List and table commands (engine e3233a78): after the list (and the key),
 * the rest of the line is one calculation, spaces and all
 * (`[list.add 所持品 a + 3]`, `[table.add 回數 "會話" n * 2]`); the key is one
 * word. Both are calculations: read and written as written (text keeps its
 * quotes, as the calculation field expects; lib/story/value.ts).
 */
const collectionParams: Record<string, {tail?: {name: string; at: number}; key?: number}> = {
  "list.add": {tail: {name: "value", at: 1}},
  "list.remove": {tail: {name: "value", at: 1}},
  "table.set": {tail: {name: "value", at: 2}, key: 1},
  "table.add": {tail: {name: "amount", at: 2}, key: 1},
  "table.remove": {key: 1},
};

/** Whether `paramName` of `command` is a list or table command's value: the rest of the line after the list (and key). */
export function isCollectionTail(command: string, paramName: string): boolean {
  return collectionParams[command]?.tail?.name === paramName;
}

/** The unnamed arguments' indexes in `args`, in order. */
const positionalIndexes = (args: readonly StoryArg[]) => args.flatMap((arg, index) => (arg.name === undefined ? [index] : []));

function readCollectionParam(block: CommandBlock, paramName: string): string | undefined | null {
  const layout = collectionParams[block.name];
  if (!layout) return null;
  const named = block.args.find((arg) => arg.name === paramName);
  const positions = positionalIndexes(block.args);
  if (layout.tail?.name === paramName) {
    if (named) return named.raw;
    const words = positions.slice(layout.tail.at).map((index) => block.args[index]!.raw);
    return words.length > 0 ? words.join(" ") : undefined;
  }
  if (layout.key !== undefined && paramName === "key") {
    if (named) return named.raw;
    const index = positions[layout.key];
    return index === undefined ? undefined : block.args[index]!.raw;
  }
  return null;
}

function writeCollectionParam(block: CommandBlock, paramName: string, value: string | undefined): StoryArg[] | null {
  const layout = collectionParams[block.name];
  if (!layout) return null;
  const isTail = layout.tail?.name === paramName;
  if (!isTail && !(layout.key !== undefined && paramName === "key")) return null;
  const args = block.args.map((arg) => ({...arg}));
  const written = value === undefined ? "" : value.trim();
  const named = args.findIndex((arg) => arg.name === paramName);
  if (named >= 0) {
    if (written === "") args.splice(named, 1);
    else args[named] = {name: paramName, raw: written};
    return args;
  }
  const positions = positionalIndexes(args);
  const at = isTail ? layout.tail!.at : layout.key!;
  if (positions.length < at) {
    // Earlier positional values are missing: name it (as the SDK does for a value written out of order).
    return written === "" ? args : [...args, {name: paramName, raw: written}];
  }
  const taken = isTail ? positions.slice(at) : positions.slice(at, at + 1);
  // A key cannot go while a value follows it unnamed (the SDK names the value instead).
  if (written === "" && !isTail && positions.length > at + 1) return null;
  // The words it replaces go; the new value stands where the first of them stood (or after the last positional value).
  const insertAt = taken.length > 0 ? taken[0]! : positions.at(-1)! + 1;
  const result: StoryArg[] = [];
  for (let index = 0; index <= args.length; index += 1) {
    if (index === insertAt && written !== "") result.push({raw: written});
    if (index < args.length && !taken.includes(index)) result.push(args[index]!);
  }
  return result;
}

// Staging (engine b873de50) ---------------------------------------------------------------
//
// `[show kei far-left happy]`: after the character, the unnamed words are
// the expression and the position in either order; a position is one of the
// nine names (the SDK's Story syntax still knows only left/center/right).
// `[transition fade 1s]` / `[transition 1s fade]`: the style and the time in
// either order. `[move kei far-right]`: the position is the second word.

/** Where `[show]`'s expression or position is written, or -1. */
function showSlot(args: readonly StoryArg[], which: "expression" | "position"): number {
  const named = args.findIndex((arg) => arg.name === which);
  if (named >= 0) return named;
  const slots = positionalIndexes(args);
  const start = args.some((arg) => arg.name === "character") ? 0 : 1;
  for (const slot of slots.slice(start)) {
    const position = isPositionWord(decodeStoryArgValue(args[slot]!.raw));
    if (which === "position" ? position : !position) return slot;
  }
  return -1;
}

/** Where `[transition]`'s style or duration is written, or -1. */
function transitionSlot(args: readonly StoryArg[], which: "style" | "duration"): number {
  const named = args.findIndex((arg) => arg.name === which);
  if (named >= 0) return named;
  for (const slot of positionalIndexes(args)) {
    const time = durationMs(args[slot]!.raw) !== undefined;
    if (which === "duration" ? time : !time) return slot;
  }
  return -1;
}

const anyOrderSlot: Record<string, (args: readonly StoryArg[], which: string) => number> = {
  show: (args, which) => (which === "expression" || which === "position" ? showSlot(args, which) : -2),
  transition: (args, which) => (which === "style" || which === "duration" ? transitionSlot(args, which) : -2),
  "transition.default": (args, which) => (which === "style" || which === "duration" ? transitionSlot(args, which) : -2),
};

function readAnyOrder(block: CommandBlock, paramName: string): string | undefined | null {
  const locate = anyOrderSlot[block.name];
  const at = locate ? locate(block.args, paramName) : -2;
  if (at === -2) return null;
  return at >= 0 ? decodeStoryArgValue(block.args[at]!.raw) : undefined;
}

function writeAnyOrder(block: CommandBlock, paramName: string, value: string | undefined): StoryArg[] | null {
  const locate = anyOrderSlot[block.name];
  const at = locate ? locate(block.args, paramName) : -2;
  if (at === -2) return null;
  const args = block.args.map((arg) => ({...arg}));
  if (value === undefined || value.trim() === "") {
    if (at >= 0) args.splice(at, 1);
    return args;
  }
  const raw = encodeStoryArgValue(value.trim());
  if (at >= 0) {
    args[at] = {...args[at]!, raw};
    return args;
  }
  const slots = positionalIndexes(args);
  if (block.name === "show") {
    // After the character (and the other word), unnamed.
    if (slots.length === 0 && !args.some((arg) => arg.name === "character")) return [...args, {name: paramName, raw}];
    args.splice(slots.length > 0 ? slots[slots.length - 1]! + 1 : 0, 0, {raw});
    return args;
  }
  // [transition]: the style first, the time after it.
  if (paramName === "style") args.splice(slots.length > 0 ? slots[0]! : 0, 0, {raw});
  else args.splice(slots.length > 0 ? slots[slots.length - 1]! + 1 : 0, 0, {raw});
  return args;
}

/**
 * `[move kei far-right]`: the position is only ever the second word, right
 * after the character (the engine reads no `position=`; one written so
 * becomes the word when the position is edited).
 */
function writeMovePosition(block: CommandBlock, value: string | undefined): StoryArg[] | null {
  if (block.name !== "move" || value === undefined || value.trim() === "") return null;
  const args = block.args.filter((arg) => arg.name !== "position").map((arg) => ({...arg}));
  const slots = positionalIndexes(args);
  const raw = encodeStoryArgValue(value.trim());
  if (slots.length === 0) return null;
  if (slots.length === 1) args.splice(slots[0]! + 1, 0, {raw});
  else args[slots[1]!] = {...args[slots[1]!]!, raw};
  return args;
}

export function readParam(block: CommandBlock, paramName: string): string | undefined {
  const anyOrder = readAnyOrder(block, paramName);
  if (anyOrder !== null) return anyOrder;
  const collection = readCollectionParam(block, paramName);
  if (collection !== null) return collection;
  if (isWholeLineParam(block.name, paramName)) {
    const named = block.args.find((arg) => arg.name === paramName);
    if (named) return readStoryParam(block, paramName, undefined);
    return block.args.filter((arg) => !arg.name).map((arg) => arg.raw).join(" ") || undefined;
  }
  const spec = commandSpec(block.name);
  const param = paramOf(spec, paramName);
  if (!spec || !param) return readStoryParam(block, paramName, spec);
  const value = readStoryParam(block, param.name, spec);
  if (value !== undefined) return value;
  const written = writtenAlias(spec, param, block.args);
  return written ? readStoryParam(block, written.alias, underAlias(spec, param, written.alias).layout) : undefined;
}

/** Returns new args with `paramName` set to `value` (or removed when undefined). */
export function writeParam(block: CommandBlock, paramName: string, value: string | undefined): StoryArg[] {
  // A value written back as it reads keeps the line as the author wrote it (quotes, an older name, spacing).
  if (readParam(block, paramName) === value) return block.args.map((arg) => ({...arg}));
  const anyOrder = writeAnyOrder(block, paramName, value);
  if (anyOrder !== null) return anyOrder;
  const move = paramName === "position" ? writeMovePosition(block, value) : null;
  if (move !== null) return move;
  const collection = writeCollectionParam(block, paramName, value);
  if (collection !== null) return collection;
  if (isWholeLineParam(block.name, paramName)) return value === undefined || value.trim() === "" ? [] : [{raw: value.trim()}];
  const spec = commandSpec(block.name);
  const param = paramOf(spec, paramName);
  if (!spec || !param) return writeStoryParam(block, paramName, value, spec);
  const written = writtenAlias(spec, param, block.args);
  if (!written) return writeStoryParam(block, param.name, value, spec);
  // Edited where it is, under the current name.
  const args = writeStoryParam(block, written.alias, value, underAlias(spec, param, written.alias).layout);
  return args.map((arg, index) => (index === written.at && arg.name === written.alias ? {...arg, name: param.name} : arg));
}

/** Arguments the catalog does not describe (kept and shown as raw); one written under an older name is described. */
export function unknownArgs(block: CommandBlock): StoryArg[] {
  if (wholeLine[block.name] !== undefined) return [];
  // `[bgm opening then theme]`: every track (and each `then`) is the music.
  if ((block.name === "bgm" || block.name === "bgm.queue") && trackWords(block.args).length > 1) {
    const first = positionalIndexes(block.args)[0];
    block = {...block, args: block.args.filter((arg, index) => arg.name !== undefined || index === first)};
  }
  // [show] and [transition] read their unnamed words in either order (above).
  if (anyOrderSlot[block.name]) {
    const spec = commandSpec(block.name);
    const claimed = new Set((spec?.params ?? []).map((param) => {
      const at = anyOrderSlot[block.name]!(block.args, param.name);
      return at >= -1 ? at : locateParam(spec!, param, block.args);
    }));
    return block.args.filter((_, index) => !claimed.has(index));
  }
  const tail = collectionParams[block.name]?.tail;
  // The words of a list or table command's calculation are its value, not unknown arguments.
  if (tail) block = {...block, args: block.args.filter((arg, index) => arg.name !== undefined || positionalIndexes(block.args).indexOf(index) <= tail.at)};
  const spec = commandSpec(block.name);
  const aliases = spec?.params.flatMap((param) => (param.aliases ?? []).map((alias): ParamSpec => ({name: alias, kind: param.kind}))) ?? [];
  return unknownStoryArgs(block, spec && aliases.length > 0 ? {...spec, params: [...spec.params, ...aliases]} : spec);
}

/** `[set name=value]` and `[var name=default ...]` pairs. */
export const assignment = storyAssignment;

export const writeAssignment = writeStoryAssignment;
