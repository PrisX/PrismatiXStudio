import {decodeValue, encodeValue, formatArgs} from "./args";
import {readParam, unknownArgs} from "./edit";
import {dialogueLines, indentOfLine, speakerTextRanges} from "./editor-ops";
import type {CommandBlock, DialogueBlock, StoryArg, StoryBlock} from "./model";
import {withChanges} from "./parse";
import {positionName} from "./staging";

// A dialogue line's `@alias[...]` options (expression, position, act, voice,
// face) read and written one at a time, the block-form lines that cannot carry
// them split out into one-line dialogue, and `[show]` / `[act]` lines folded
// into the dialogue they precede when the compiled operations stay the same.
//
// What "the same" means comes from the Authoring SDK (compileStory): a line's
// options compile to `showCharacter` (expression and/or position, through the
// same showArguments as `[show alias expr pos]`), then `actorAction` (the same
// actionArguments as `[act alias preset]` without size/time/loop/ease), then
// the dialogue. The show persists on stage exactly like a `[show]` line would.

/** `direction`: `@kei[direction=off]`, the line leaves automatic direction's focus where it is (engine 923dc056). */
export type LineOptionKind = "expression" | "position" | "act" | "voice" | "face" | "direction";

/** Bare words a line reads as its position: the engine's nine (far-left … offstage-right) and the spellings it answers with "did you mean". */
const positionWords = new Set(["centre", "1", "2", "3"]);

export function isPositionWord(value: string | undefined): boolean {
  return value !== undefined && (positionWords.has(value.toLowerCase()) || positionName(value) !== undefined);
}

/** Where an option of `kind` sits in `options` (bare words: expression or position; the rest by name). */
export function optionIndex(options: readonly StoryArg[], kind: LineOptionKind | string): number {
  if (kind === "expression") {
    const named = options.findIndex((option) => option.name === "expression");
    return named >= 0 ? named : options.findIndex((option) => !option.name && !isPositionWord(decodeValue(option.raw)));
  }
  if (kind === "position") {
    const named = options.findIndex((option) => option.name === "position");
    return named >= 0 ? named : options.findIndex((option) => !option.name && isPositionWord(decodeValue(option.raw)));
  }
  return options.findIndex((option) => option.name === kind);
}

export function readOption(options: readonly StoryArg[] | null, kind: LineOptionKind | string): string | undefined {
  if (!options) return undefined;
  const at = optionIndex(options, kind);
  return at >= 0 ? decodeValue(options[at]!.raw) : undefined;
}

/** New options with `kind` set to `value` (removed when empty); null when none remain. */
export function withOption(options: readonly StoryArg[] | null, kind: LineOptionKind | string, value: string | undefined): StoryArg[] | null {
  const next = (options ?? []).map((option) => ({...option}));
  const at = optionIndex(next, kind);
  if (value === undefined || value === "") {
    if (at >= 0) next.splice(at, 1);
  } else {
    // A bare word is read as a position when it is one (and as name=value
    // when it holds "="), so such an expression is written by name.
    const bare = kind === "position" || (kind === "expression" && !isPositionWord(value) && !value.includes("="));
    const option: StoryArg = bare ? {raw: encodeValue(value)} : {name: kind, raw: encodeValue(value)};
    if (at >= 0) next[at] = option;
    else if (kind === "expression") next.unshift(option);
    else if (kind === "position") {
      const firstNamed = next.findIndex((item) => item.name !== undefined);
      next.splice(firstNamed < 0 ? next.length : firstNamed, 0, option);
    } else next.push(option);
  }
  return next.length > 0 ? next : null;
}

// Lines that cannot carry options --------------------------------------------------------

/**
 * Rewrites one line of a speaker block (or narration spoken in a block's scope)
 * as `@speaker[options] text`, since a block's lines cannot carry options.
 * The block's other lines keep their speaker: lines before stay under the
 * original `@speaker`, and a new `@speaker` line re-opens the block after the
 * split line when anything below still belongs to it (`reopen`).
 * Returns the replacement lines and the offset of the dialogue line in them.
 */
export function splitOutLine(block: StoryBlock, sub: number | undefined, speaker: string, options: StoryArg[] | null, reopen: boolean): {lines: string[]; offset: number} | null {
  const head = options && options.length > 0 ? `[${formatArgs(options)}]` : "";
  if (block.kind === "narration") {
    const indent = indentOfLine(block.lines[0]);
    const line = dialogueLines(speaker, block.text, indent, head);
    return {lines: [...line, ...(reopen ? [`${indent}@${speaker}`] : [])], offset: 0};
  }
  if (block.kind !== "speaker") return null;
  const ranges = speakerTextRanges(block);
  const at = sub ?? 0;
  const range = ranges[at];
  if (!range) return null;
  const indent = indentOfLine(block.lines[range.start]);
  const before = at > 0 ? block.lines.slice(0, range.start) : [];
  const after = block.lines.slice(range.end + 1);
  const line = dialogueLines(speaker, block.texts[at] ?? "", indent, head);
  const tail = after.length > 0 ? [`${indentOfLine(block.lines[0])}@${speaker}`, ...after] : reopen ? [`${indentOfLine(block.lines[0])}@${speaker}`] : [];
  return {lines: [...before, ...line, ...tail], offset: before.length};
}

/** Whether narration below `index` (before the next empty line) is still spoken by `speaker`'s open block. */
export function scopeContinues(blocks: readonly StoryBlock[], index: number, speakerOf: ReadonlyMap<string, string | null>, speaker: string): boolean {
  for (let at = index + 1; at < blocks.length; at += 1) {
    const block = blocks[at]!;
    if (block.kind === "blank" || block.kind === "dialogue" || block.kind === "speaker" || block.kind === "choiceHead" || block.kind === "option" || block.kind === "choiceEnd" || block.kind === "macro" || block.kind === "credits") return false;
    if (block.kind === "narration") return speakerOf.get(block.id) === speaker;
  }
  return false;
}

// Folding [show] / [act] into the dialogue below -------------------------------------------

export type MergeBlocked =
  | "showExtras" // [show] with x/y/scale/rotate/transition/asset...
  | "showBare" // [show alias] with neither expression nor position
  | "actExtras" // [act] with size/time/loop/ease/image
  | "lineHasShow" // the line already changes expression or position
  | "lineHasAct" // the line already plays an action
  | "order" // [act] first, the line's own expression after it
  | "notCharacter"; // a quoted or unregistered speaker cannot take options

export interface MergePlan {
  /** The dialogue block. */
  index: number;
  /** Indexes of the `[show]` and `[act]` blocks folded in (ascending). */
  sources: number[];
  /** The dialogue's options after the merge. */
  options: StoryArg[];
}

export type MergeCheck =
  | {ok: true; plan: MergePlan}
  | {ok: false; reason: MergeBlocked; sources: number[]};

/** Resolves a speaker or `[show]` alias to its registered character's alias (undefined: none). */
export type CharacterResolver = (name: string) => string | undefined;

const showNamed = new Set(["character", "expression", "position"]);
const actNamed = new Set(["character", "preset"]);

function sameCharacter(block: CommandBlock, character: string, resolve: CharacterResolver): boolean {
  const alias = readParam(block, "character");
  return alias !== undefined && resolve(decodeValue(alias)) === character;
}

/** `[show]` that compiles to the same showCharacter as a line's expression/position options. */
function showFits(block: CommandBlock): "ok" | "showExtras" | "showBare" {
  if (block.args.some((arg) => arg.name !== undefined && !showNamed.has(arg.name)) || unknownArgs(block).length > 0) return "showExtras";
  return readParam(block, "expression") === undefined && readParam(block, "position") === undefined ? "showBare" : "ok";
}

/** `[act]` that compiles to the same actorAction as `act=` on a line. */
function actFits(block: CommandBlock): boolean {
  return !block.args.some((arg) => arg.name !== undefined && !actNamed.has(arg.name)) && unknownArgs(block).length === 0 &&
    readParam(block, "preset") !== undefined;
}

/**
 * Whether the `[show]` / `[act]` lines right above dialogue `index` can become
 * its options with the game behaving exactly the same. Null when there is
 * nothing of this speaker's to fold in.
 */
export function checkMerge(blocks: readonly StoryBlock[], index: number, resolve: CharacterResolver): MergeCheck | null {
  const line = blocks[index];
  if (line?.kind !== "dialogue") return null;
  const literal = line.speaker.startsWith("\"");
  const character = literal ? undefined : resolve(line.speaker);
  const command = (at: number, name: string): CommandBlock | undefined => {
    const block = blocks[at];
    return block?.kind === "command" && block.name === name ? block : undefined;
  };
  // Candidates: [show]? [act]? directly above, both for this speaker.
  const above = blocks[index - 1];
  if (above?.kind !== "command" || (above.name !== "show" && above.name !== "act")) return null;
  if (character === undefined) {
    // Only offer (and explain) when the line above is about a character of this name.
    const alias = readParam(above, "character");
    if (alias === undefined || decodeValue(alias) !== line.speaker.replace(/^"|"$/gu, "")) return null;
    return {ok: false, reason: "notCharacter", sources: [index - 1]};
  }
  let show: CommandBlock | undefined;
  let act: CommandBlock | undefined;
  let showAt = -1;
  let actAt = -1;
  const first = command(index - 1, "act") ?? command(index - 1, "show");
  if (!first || !sameCharacter(first, character, resolve)) return null;
  if (first.name === "act") {
    if (!actFits(first)) return {ok: false, reason: "actExtras", sources: [index - 1]};
    act = first;
    actAt = index - 1;
    const before = command(index - 2, "show");
    if (before && sameCharacter(before, character, resolve) && showFits(before) === "ok") {
      show = before;
      showAt = index - 2;
    }
  } else {
    const fits = showFits(first);
    if (fits !== "ok") return {ok: false, reason: fits, sources: [index - 1]};
    show = first;
    showAt = index - 1;
  }
  const options = line.options ?? [];
  const lineShows = optionIndex(options, "expression") >= 0 || optionIndex(options, "position") >= 0;
  const lineActs = optionIndex(options, "act") >= 0;
  const sources = [showAt, actAt].filter((at) => at >= 0);
  // Two shows (or two actions) cannot become one; an [act] above a line that
  // changes expression would swap their order (options show first, then act).
  if (show && lineShows) return {ok: false, reason: "lineHasShow", sources};
  if (act && lineActs) return {ok: false, reason: "lineHasAct", sources};
  if (act && !show && lineShows) return {ok: false, reason: "order", sources};
  let next: StoryArg[] | null = options.map((option) => ({...option}));
  if (show) {
    const expression = readParam(show, "expression");
    const position = readParam(show, "position");
    if (expression !== undefined) next = withOption(next, "expression", expression);
    if (position !== undefined) next = withOption(next, "position", position);
  }
  if (act) next = withOption(next, "act", readParam(act, "preset"));
  return {ok: true, plan: {index, sources, options: next ?? []}};
}

/** Applies merge plans (non-overlapping) to the block list. */
export function applyMerges(blocks: readonly StoryBlock[], plans: readonly MergePlan[]): StoryBlock[] {
  const next = blocks.slice();
  for (const plan of [...plans].sort((a, b) => b.index - a.index)) {
    const line = next[plan.index];
    if (line?.kind !== "dialogue") continue;
    const merged = withChanges(line as DialogueBlock, {options: plan.options.length > 0 ? plan.options : null});
    const first = Math.min(...plan.sources);
    next.splice(first, plan.index - first + 1, merged);
  }
  return next;
}

/** Every equivalent merge in the scene, and the lines that look mergeable but are not. */
export function scanMerges(blocks: readonly StoryBlock[], resolve: CharacterResolver): {plans: MergePlan[]; blocked: {index: number; reason: MergeBlocked}[]} {
  const plans: MergePlan[] = [];
  const blocked: {index: number; reason: MergeBlocked}[] = [];
  blocks.forEach((block, index) => {
    if (block.kind !== "dialogue") return;
    const check = checkMerge(blocks, index, resolve);
    if (!check) return;
    if (check.ok) plans.push(check.plan);
    else blocked.push({index, reason: check.reason});
  });
  return {plans, blocked};
}

/** The dialogue a `[show]` / `[act]` at `index` would fold into, if it is one of its sources. */
export function mergeTargetOf(blocks: readonly StoryBlock[], index: number, resolve: CharacterResolver): MergeCheck | null {
  for (const offset of [1, 2]) {
    const check = checkMerge(blocks, index + offset, resolve);
    if (check && check.ok && check.plan.sources.includes(index)) return check;
    if (check && !check.ok && check.sources.includes(index)) return check;
  }
  return null;
}
