import {
  locateStoryParam, readStoryParam, storyAssignment, unknownStoryArgs, writeStoryAssignment, writeStoryParam,
} from "./sdk/story-syntax.js";
import {
  decodeStoryArgValue, encodeStoryArgValue,
} from "./sdk/story-syntax.js";
import {commandSpec, type CommandSpec, type ParamSpec} from "./catalog.ts";
import type {CommandBlock, StoryArg} from "./model.ts";
import {durationMs, isPositionWord, trackWords} from "./staging.ts";
import {isCameraMove} from "./camera-depth.ts";

// Reading and writing one argument of a command the way an author would: in
// place when it is already written, by name when it is new. The rules are the
// Authoring SDK's Story syntax; the Studio's catalog says where each
// parameter goes. Each parameter has one spelling; a word under another name
// is an unknown argument (kept and shown as written).

/** Where a parameter currently lives in `args`, if anywhere. */
export function locateParam(spec: CommandSpec, param: ParamSpec, args: readonly StoryArg[]): number {
  return locateStoryParam(spec, param, args);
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
  // By place only: the first word is the character, never `character=`, `expression=` or `position=`.
  const slots = positionalIndexes(args).slice(1);
  const word = (slot: number) => decodeStoryArgValue(args[slot]!.raw);
  let position = slots.find((slot) => isPositionWord(word(slot)));
  // In a custom command's lines, `[show %誰 smile %位置]`: a field after the expression is the position.
  const last = slots[slots.length - 1];
  if (position === undefined && slots.length >= 2 && last !== undefined && /^%[\p{ID_Start}_][\p{ID_Continue}]*$/u.test(word(last).trim())) position = last;
  if (which === "position") return position ?? -1;
  return slots.find((slot) => slot !== position && !isPositionWord(word(slot))) ?? -1;
}

/** Where `[transition]`'s style (or `[tone]`'s look, `[mask]`'s shape) or duration is written, or -1. */
function transitionSlot(args: readonly StoryArg[], which: string): number {
  const named = args.findIndex((arg) => arg.name === which);
  if (named >= 0) return named;
  for (const slot of positionalIndexes(args)) {
    const time = durationMs(args[slot]!.raw) !== undefined;
    if (which === "duration" ? time : !time) return slot;
  }
  return -1;
}

/**
 * `[camera push-in koharu 1s]` (engine 3072e160): the first word is a named
 * move (or else a preset); after a move, who it is about and how long in
 * either order. A time as the first word is how long (`[camera 300ms
 * zoom=1.2]`, engine rc.6), not a preset. Other arguments are by name. -2:
 * not one of these.
 */
function cameraSlot(args: readonly StoryArg[], which: string): number {
  if (which !== "move" && which !== "value" && which !== "target" && which !== "duration") return -2;
  const named = args.findIndex((arg) => arg.name === which);
  if (named >= 0) return named;
  const slots = positionalIndexes(args);
  const first = slots[0];
  const time = (slot: number) => durationMs(args[slot]!.raw) !== undefined;
  const byName = args.some((arg) => arg.name === "move" || arg.name === "value");
  const firstIsMove = first !== undefined && isCameraMove(decodeStoryArgValue(args[first]!.raw));
  const leadingTime = first !== undefined && !byName && !firstIsMove && time(first);
  if (which === "move") return firstIsMove && !args.some((arg) => arg.name === "move") ? first! : -1;
  if (which === "value") return first !== undefined && !firstIsMove && !leadingTime && !args.some((arg) => arg.name === "move") ? first : -1;
  if (leadingTime) return which === "duration" ? first! : -1;
  if (!firstIsMove) return -1;
  const after = slots.slice(1, 4);
  return (which === "duration" ? after.find(time) : after.find((slot) => !time(slot))) ?? -1;
}

/** `[depth koharu near 800ms]`: who, how far, how long; with `image=` the words start at how far. */
function depthSlot(args: readonly StoryArg[], which: string): number {
  const order = args.some((arg) => arg.name === "image" || arg.name === "target") ? ["value", "duration"] : ["target", "value", "duration"];
  if (!order.includes(which)) return which === "target" ? args.findIndex((arg) => arg.name === "target") : -2;
  const named = args.findIndex((arg) => arg.name === which);
  if (named >= 0) return named;
  // The words fill the places the names leave.
  const open = order.filter((name) => !args.some((arg) => arg.name === name));
  const at = open.indexOf(which);
  return positionalIndexes(args)[at] ?? -1;
}

const anyOrderSlot: Record<string, (args: readonly StoryArg[], which: string) => number> = {
  camera: cameraSlot,
  depth: depthSlot,
  show: (args, which) => (which === "expression" || which === "position" ? showSlot(args, which) : -2),
  transition: (args, which) => (which === "style" || which === "duration" ? transitionSlot(args, which) : -2),
  "transition.default": (args, which) => (which === "style" || which === "duration" ? transitionSlot(args, which) : -2),
  // [tone color=#FFB070 2s], [mask scope 1s] (engine 923dc056): an unnamed time is the duration, another word the look.
  tone: (args, which) => (which === "mode" || which === "duration" ? transitionSlot(args, which) : -2),
  mask: (args, which) => (which === "kind" || which === "duration" ? transitionSlot(args, which) : -2),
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
  if (block.name === "camera") {
    const move = cameraSlot(args, "move");
    if (paramName === "move" || paramName === "value") args.splice(0, 0, {raw});
    // Who and how long follow a move's name unnamed; without one they are named.
    else if (move >= 0 && args[move]!.name === undefined) args.splice(Math.max(move, cameraSlot(args, "target"), cameraSlot(args, "duration")) + 1, 0, {raw});
    else args.push({name: paramName, raw});
    return args;
  }
  if (block.name === "depth") {
    // In order after the words before it; a later word already there keeps its place after it.
    const order = args.some((arg) => arg.name === "image" || arg.name === "target") ? ["value", "duration"] : ["target", "value", "duration"];
    if (!order.includes(paramName)) {
      args.push({name: paramName, raw});
      return args;
    }
    const before = order.slice(0, order.indexOf(paramName)).map((name) => depthSlot(args, name)).filter((slot) => slot >= 0);
    const positionalBefore = before.filter((slot) => args[slot]!.name === undefined);
    // A word cannot follow a gap (how long with no how far yet): named then.
    const gap = order.slice(0, order.indexOf(paramName)).some((name) => depthSlot(args, name) === -1);
    if (gap) args.push({name: paramName, raw});
    else args.splice(positionalBefore.length > 0 ? Math.max(...positionalBefore) + 1 : slots[0] ?? args.length, 0, {raw});
    return args;
  }
  if (block.name === "show") {
    // After the character (and the other word), unnamed; with no character yet there is no place for it.
    if (slots.length === 0) return args;
    args.splice(slots[slots.length - 1]! + 1, 0, {raw});
    return args;
  }
  // [tone] and [mask] write a new time by name, as the SDK lists it.
  if ((block.name === "tone" || block.name === "mask") && paramName === "duration") return [...args, {name: "duration", raw}];
  // [transition]: the style first, the time after it.
  if (paramName !== "duration") args.splice(slots.length > 0 ? slots[0]! : 0, 0, {raw});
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

/**
 * `[caption 三年前 · 東京 style=subtitle]` (engine 923dc056): the unnamed words
 * are the caption, joined by a space; the named arguments keep their places.
 * Words a bare value cannot hold (`=`, `]`, a quote) are written by name, quoted
 * (`text="a = b"`: the Story syntax splits a quoted word at its `=`).
 */
const restText: Record<string, string> = {caption: "text", notice: "text"};

function readRestText(block: CommandBlock, paramName: string): string | undefined | null {
  if (restText[block.name] !== paramName) return null;
  const named = block.args.find((arg) => arg.name === paramName);
  if (named) return decodeStoryArgValue(named.raw);
  const words = block.args.filter((arg) => arg.name === undefined).map((arg) => decodeStoryArgValue(arg.raw));
  return words.length > 0 ? words.join(" ") : undefined;
}

function writeRestText(block: CommandBlock, paramName: string, value: string | undefined): StoryArg[] | null {
  if (restText[block.name] !== paramName) return null;
  const rest = block.args.filter((arg) => arg.name !== undefined && arg.name !== paramName).map((arg) => ({...arg}));
  const text = value?.trim() ?? "";
  if (text === "") return rest;
  const plain = !/[\]="'\\[]/u.test(text) && text.split(/\s+/u).every((word) => word !== "");
  return [...(plain ? text.split(/\s+/u).map((word) => ({raw: word})) : [{name: paramName, raw: encodeStoryArgValue(text)}]), ...rest];
}

export function readParam(block: CommandBlock, paramName: string): string | undefined {
  const rest = readRestText(block, paramName);
  if (rest !== null) return rest;
  const anyOrder = readAnyOrder(block, paramName);
  if (anyOrder !== null) return anyOrder;
  const collection = readCollectionParam(block, paramName);
  if (collection !== null) return collection;
  if (isWholeLineParam(block.name, paramName)) {
    const named = block.args.find((arg) => arg.name === paramName);
    if (named) return readStoryParam(block, paramName, undefined);
    return block.args.filter((arg) => !arg.name).map((arg) => arg.raw).join(" ") || undefined;
  }
  return readStoryParam(block, paramName, commandSpec(block.name));
}

/** Returns new args with `paramName` set to `value` (or removed when undefined). */
export function writeParam(block: CommandBlock, paramName: string, value: string | undefined): StoryArg[] {
  // A value written back as it reads keeps the line as the author wrote it (quotes, spacing).
  if (readParam(block, paramName) === value) return block.args.map((arg) => ({...arg}));
  // `-> name` stays the last thing on the line: the arguments are written before it.
  const arrow = resultArrow(block);
  if (arrow >= 0 && block.name !== "call") {
    const tail = block.args.slice(arrow).map((arg) => ({...arg}));
    return [...writeParam({...block, args: block.args.slice(0, arrow)}, paramName, value), ...tail];
  }
  const rest = writeRestText(block, paramName, value);
  if (rest !== null) return rest;
  const anyOrder = writeAnyOrder(block, paramName, value);
  if (anyOrder !== null) return anyOrder;
  const move = paramName === "position" ? writeMovePosition(block, value) : null;
  if (move !== null) return move;
  const collection = writeCollectionParam(block, paramName, value);
  if (collection !== null) return collection;
  if (isWholeLineParam(block.name, paramName)) return value === undefined || value.trim() === "" ? [] : [{raw: value.trim()}];
  return writeStoryParam(block, paramName, value, commandSpec(block.name));
}

/** Where `-> name` starts among a command's arguments (an extension command's result, a [call]'s), or -1. */
function resultArrow(block: CommandBlock): number {
  return block.args.findIndex((arg) => arg.name === undefined && arg.raw === "->");
}

/** The variable a command's result goes to: `[inv.present -> picked]` → picked. */
export function readResult(block: CommandBlock): string | undefined {
  const at = resultArrow(block);
  return at >= 0 ? block.args[at + 1]?.raw : undefined;
}

/** A command's arguments with its result going to `name` (`-> name` last), or nowhere. */
export function writeResult(block: CommandBlock, name: string | undefined): StoryArg[] {
  const at = resultArrow(block);
  const kept = (at >= 0 ? block.args.slice(0, at) : block.args).map((arg) => ({...arg}));
  return name ? [...kept, {raw: "->"}, {raw: name}] : kept;
}

/** Arguments the catalog does not describe (kept and shown as raw). */
export function unknownArgs(block: CommandBlock): StoryArg[] {
  if (wholeLine[block.name] !== undefined) return [];
  // An extension command's `-> name` is its result, shown as its own field.
  const arrow = resultArrow(block);
  if (arrow >= 0 && block.name !== "call" && commandSpec(block.name)?.result) block = {...block, args: block.args.slice(0, arrow)};
  // The caption's words are its text; a named argument it does not take is still unknown.
  if (restText[block.name] !== undefined) {
    const spec = commandSpec(block.name);
    return block.args.filter((arg) => arg.name !== undefined && arg.name !== restText[block.name] && !spec?.params.some((param) => param.name === arg.name));
  }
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
  return unknownStoryArgs(block, commandSpec(block.name));
}

/** `[set name=value]` and `[var name=default ...]` pairs. */
export const assignment = storyAssignment;

export const writeAssignment = writeStoryAssignment;

/**
 * The one argument a corrected line changes (a problem's fix: `[tone sunset]`
 * → `[tone evening]` changes mode to evening), or null when it is not one
 * argument of the same command. `removed` when the fix takes it out.
 */
export function changedParam(before: CommandBlock, after: CommandBlock): {param: string; value: string | undefined} | null {
  if (before.name !== after.name) return null;
  const spec = commandSpec(before.name);
  if (!spec) return null;
  const changed = spec.params.filter((param) => readParam(before, param.name) !== readParam(after, param.name));
  if (changed.length !== 1 || unknownArgs(before).length !== unknownArgs(after).length) return null;
  return {param: changed[0]!.name, value: readParam(after, changed[0]!.name)};
}
