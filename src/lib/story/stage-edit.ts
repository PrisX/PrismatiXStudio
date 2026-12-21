import {decodeValue, encodeValue, formatArgs} from "./args.ts";
import {commandSpec} from "./catalog.ts";
import {readParam, writeParam} from "./edit.ts";
import {storyShape} from "./edit-guard.ts";
import {indentOfLine, lineStarts, rawBlock, serializeBlocks} from "./editor-ops.ts";
import {rowsLeadingTo} from "./flat.ts";
import {readOption, withOption} from "./line-options.ts";
import {expandCall} from "./macros.ts";
import type {CommandBlock, StoryBlock, StoryDocumentModel} from "./model.ts";
import {parseStoryText, withChanges} from "./parse.ts";
import {positionName} from "./staging.ts";

// Working on the Story stage directly (workspaces/story/stage-drag.tsx): a
// gesture on the stage at the selected line becomes one edit of the Story
// text. Moving a character writes the position on the line that placed it
// (its [show], [move] or the dialogue line that brought it on); a character
// dragged off, dropped on, given another face, a camera framed or a
// background changed "from here" is a new line where the selected line
// shows it (before a line of text, after a command). Each edit is checked:
// no line changes who says it, the choice branch or block it is in, a timed
// choice's settings, or adds a structural problem; otherwise it is refused,
// as is a value the Story computes (a macro's parameter) or a character a
// custom command placed, with the line to open instead. No React: node tests
// run it.

export type StageRefusal = "macro" | "computed" | "structure" | "noRow" | "here" | "lineOffset";

export type StageEdit =
  | {ok: true; text: string; /** The row to select afterwards (in the new text): the selected line, or the new line when it comes after it. */ row: number;
    /** The 1-based line the edit wrote (in the new text). */ line: number}
  | {ok: false; reason: StageRefusal; /** The row to open for it, if there is one (in the current text). */ row?: number; line?: number};

/** Matches a name written on a line to the character it means (an alias or a display name), as the stage does. */
export type SameCharacter = (written: string, alias: string) => boolean;

const sameAlias: SameCharacter = (written, alias) => written === alias;

/** A value the Story works out (a macro's `%parameter`, a `{variable}`), not one written here. */
const computed = (value: string | undefined) => value !== undefined && /[%{]/u.test(value);

/** The row's first line, 1-based, in `model`'s text. */
const lineOf = (blocks: readonly StoryBlock[], row: number) => (lineStarts(blocks)[row] ?? 0) + 1;

/** The rows the story runs through to `index`, nearest first, `index` included. */
function pathBack(blocks: readonly StoryBlock[], index: number): number[] {
  return [...rowsLeadingTo(blocks, index), index].reverse();
}

function isText(block: StoryBlock | undefined): boolean {
  return block?.kind === "dialogue" || block?.kind === "speaker" || block?.kind === "narration";
}

/** A row that brings `alias` on stage or places it, and how. */
interface Placing {
  row: number;
  kind: "show" | "move" | "line" | "macro";
}

/** The nearest row on the way to `index` that placed `alias` (a macro call that shows or moves it counts, to be refused). */
export function placingRow(blocks: readonly StoryBlock[], index: number, alias: string, same: SameCharacter = sameAlias): Placing | null {
  for (const row of pathBack(blocks, index)) {
    const block = blocks[row];
    if (!block) continue;
    if (block.kind === "command") {
      if (block.name === "show" || block.name === "move") {
        const character = readParam(block, "character");
        if (character !== undefined && same(decodeValue(character), alias)) return {row, kind: block.name};
        continue;
      }
      if (block.name === "hide") {
        const character = readParam(block, "character");
        if (character === "all" || (character !== undefined && same(decodeValue(character), alias))) return null;
        continue;
      }
      const spec = commandSpec(block.name);
      const expanded = spec?.macro ? expandCall(block, spec) : null;
      if (expanded?.some((inner) => inner.kind === "command" && (inner.name === "show" || inner.name === "move" || inner.name === "hide") &&
        same(decodeValue(readParam(inner, "character") ?? ""), alias))) return {row, kind: "macro"};
      continue;
    }
    // `@kei[smile left] …`: a line that shows its speaker (with a position, or the first time).
    if (block.kind === "dialogue" && same(block.speaker, alias) && (readOption(block.options, "position") !== undefined || readOption(block.options, "expression") !== undefined)) {
      if (readOption(block.options, "position") !== undefined) return {row, kind: "line"};
      // An expression alone: it placed the character only if nothing before did.
      const earlier = placingRow(blocks, rowsLeadingTo(blocks, row).at(-1) ?? -1, alias, same);
      if (earlier === null) return {row, kind: "line"};
      return earlier;
    }
  }
  return null;
}

/**
 * Writes `blocks` as the document's text: `line` is the line the edit wrote
 * and `keep` the line to select afterwards (0-based, in the new text).
 */
function done(model: StoryDocumentModel, before: readonly StoryBlock[], next: readonly StoryBlock[], line: number, keep = line): StageEdit {
  const text = serializeBlocks(model, next);
  const parsed = parseStoryText(text).blocks;
  if (!keepsStory(before, parsed)) return {ok: false, reason: "structure"};
  const starts = lineStarts(parsed);
  let row = starts.findIndex((start, at) => start <= keep && keep < start + (parsed[at]?.lines.length ?? 1));
  if (row < 0) row = Math.max(0, parsed.length - 1);
  return {ok: true, text, row, line: line + 1};
}

/**
 * Whether an edit kept the story: every displayed line says what it said,
 * by the same speaker, in the same choice branch and block; timed choices
 * keep their settings; no structural problem was added.
 */
export function keepsStory(before: readonly StoryBlock[], after: readonly StoryBlock[]): boolean {
  const facts = (blocks: readonly StoryBlock[]) => {
    const shape = storyShape(blocks);
    const lines = blocks.flatMap((block) => block.lines);
    // What a line says: a dialogue line's text (its options are staging, which a gesture may change), else the line.
    const text = (at: number, row: number) => {
      const block = blocks[row];
      return block?.kind === "dialogue" ? block.text : lines[at]?.trim();
    };
    const said = shape.lines.flatMap((fact, at) => fact.speaker === undefined ? [] : [JSON.stringify([
      text(at, fact.row), fact.speaker, fact.branch.map((option) => lines[option]?.trim()), fact.blocks.map((opener) => lines[opener]?.trim()),
    ])]);
    const choices = blocks.filter((block) => block.kind === "choiceHead" || block.kind === "option").map((block) => block.lines[0]?.trim());
    return {said, choices, problems: shape.problems.length};
  };
  const a = facts(before);
  const b = facts(after);
  return JSON.stringify(a.said) === JSON.stringify(b.said) && JSON.stringify(a.choices) === JSON.stringify(b.choices) && b.problems <= a.problems;
}

/** Where a new line goes so the selected line shows it: before a line of text, else after the selected row (never inside a choice's head). */
function insertionAt(blocks: readonly StoryBlock[], index: number): number | null {
  const block = blocks[index];
  if (!block) return blocks.length;
  if (block.kind === "choiceHead") return index;
  if (isText(block)) return index;
  return index + 1;
}

/** A new command line at the place the selected line shows it, indented like its neighbour. */
function insertLine(model: StoryDocumentModel, index: number, line: string): StageEdit {
  const blocks = model.blocks;
  const at = insertionAt(blocks, index);
  if (at === null) return {ok: false, reason: "here"};
  // Indented like the selected line (under an option, as its lines are); the layout means nothing to the engine.
  const selected = blocks[index];
  const indent = selected?.kind === "option" && at > index ? `${indentOfLine(selected.lines[0])}  ` : indentOfLine(selected?.lines[0]);
  const next = blocks.slice();
  next.splice(at, 0, rawBlock([`${indent}${line}`]));
  const written = lineStarts(blocks)[at] ?? blocks.flatMap((block) => block.lines).length;
  // Before the selected line: it stays selected (a line lower) and shows the change; after it: the new line is selected.
  return done(model, blocks, next, written, at <= index ? (lineStarts(blocks)[index] ?? 0) + 1 : written);
}

/** Another version of one row (of the same number of lines); the selected line stays selected. */
function replaceRow(model: StoryDocumentModel, row: number, block: StoryBlock, index: number): StageEdit {
  const next = model.blocks.slice();
  next[row] = block;
  const starts = lineStarts(model.blocks);
  const shift = row < index ? block.lines.length - model.blocks[row]!.lines.length : 0;
  return done(model, model.blocks, next, starts[row] ?? 0, (starts[index] ?? 0) + shift);
}

const command = (name: string, args: string) => `[${name}${args ? ` ${args}` : ""}]`;

// Gestures ---------------------------------------------------------------------------------------

/**
 * A character dragged to `position` (one of the engine's named positions),
 * or placed freely at `offset` pixels from it (Alt): written on the row that
 * placed it. A dialogue line takes a position but no offset.
 */
export function placeCharacter(model: StoryDocumentModel, index: number, alias: string, position: string,
  offset: {x: number; y: number} | null, same: SameCharacter = sameAlias): StageEdit {
  const blocks = model.blocks;
  const placing = placingRow(blocks, index, alias, same);
  if (!placing) return {ok: false, reason: "noRow"};
  const line = lineOf(blocks, placing.row);
  if (placing.kind === "macro") return {ok: false, reason: "macro", row: placing.row, line};
  const block = blocks[placing.row]!;
  if (placing.kind === "line" && block.kind === "dialogue") {
    if (computed(readOption(block.options, "position"))) return {ok: false, reason: "computed", row: placing.row, line};
    if (offset && (offset.x !== 0 || offset.y !== 0)) return {ok: false, reason: "lineOffset", row: placing.row, line};
    return replaceRow(model, placing.row, withChanges(block, {options: withOption(block.options, "position", position)}), index);
  }
  const commandBlock = block as CommandBlock;
  if (["position", "x", "y"].some((param) => computed(readParam(commandBlock, param)))) return {ok: false, reason: "computed", row: placing.row, line};
  let next: CommandBlock = withChanges(commandBlock, {args: writeParam(commandBlock, "position", position)});
  // A snapped position is a fresh placement: no leftover offset; a free one keeps the offset it was given.
  next = withChanges(next, {args: writeParam(next, "x", offset && offset.x !== 0 ? String(Math.round(offset.x)) : undefined)});
  next = withChanges(next, {args: writeParam(next, "y", offset && offset.y !== 0 ? String(Math.round(offset.y)) : undefined)});
  return replaceRow(model, placing.row, next, index);
}

/** A character dragged off the stage: `[hide alias]` where the selected line shows it gone. */
export function removeCharacter(model: StoryDocumentModel, index: number, alias: string): StageEdit {
  return insertLine(model, index, command("hide", encodeValue(alias)));
}

/** A character dropped on the stage: placed there when it is on already, else `[show alias position]` (arranged with the others without one). */
export function showCharacter(model: StoryDocumentModel, index: number, alias: string, position: string | undefined, onStage: boolean,
  same: SameCharacter = sameAlias): StageEdit {
  if (onStage) return position ? placeCharacter(model, index, alias, position, null, same) : {ok: false, reason: "noRow"};
  return insertLine(model, index, command("show", [encodeValue(alias), ...(position && positionName(position) ? [position] : [])].join(" ")));
}

/**
 * Another face for a character: on the selected line when it is that
 * character's dialogue line, a [show] or [face] of it; else a `[face]` line
 * where the selected line shows it.
 */
export function setExpression(model: StoryDocumentModel, index: number, alias: string, expression: string, same: SameCharacter = sameAlias): StageEdit {
  const block = model.blocks[index];
  if (block?.kind === "dialogue" && same(block.speaker, alias)) {
    return replaceRow(model, index, withChanges(block, {options: withOption(block.options, "expression", expression)}), index);
  }
  if (block?.kind === "command" && (block.name === "show" || block.name === "face") && same(decodeValue(readParam(block, "character") ?? ""), alias)) {
    const param = block.name === "show" ? "expression" : "face";
    if (computed(readParam(block, param))) return {ok: false, reason: "computed", row: index, line: lineOf(model.blocks, index)};
    return replaceRow(model, index, withChanges(block, {args: writeParam(block, param, expression)}), index);
  }
  return insertLine(model, index, command("face", `${encodeValue(alias)} ${encodeValue(expression)}`));
}

/** A `[camera]` that frames a shot by its values (x, y, zoom ...), as the stage's frame tool writes it: no move, no preset. */
function framesShot(block: CommandBlock): boolean {
  if (readParam(block, "move") !== undefined || readParam(block, "value") !== undefined) return false;
  return ["x", "y", "zoom", "rotate"].some((param) => readParam(block, param) !== undefined);
}

/**
 * The `[camera]` framing the shot at `index`, or -1. Only the nearest
 * `[camera]` on the way there counts, and only when it is a framed shot: a
 * move, a preset or `[camera reset]` is direction the author wrote, which
 * 回到自動 must not take away (taking a `[camera reset]` away would bring the
 * move before it back, the opposite of going back to automatic).
 */
export function cameraRow(blocks: readonly StoryBlock[], index: number): number {
  const row = pathBack(blocks, index).find((item) => blocks[item]?.kind === "command" && (blocks[item] as CommandBlock).name === "camera");
  return row !== undefined && framesShot(blocks[row] as CommandBlock) ? row : -1;
}

const round = (value: number, places: number) => String(Number(value.toFixed(places)));

/**
 * A framed shot: written on the selected `[camera]` line, or the one just
 * before the selected line of text, else a new `[camera]` line there. All
 * three values are written: the engine keeps a value left out.
 */
export function frameCamera(model: StoryDocumentModel, index: number, camera: {x: number; y: number; zoom: number}): StageEdit {
  const blocks = model.blocks;
  const values = {x: round(camera.x, 0), y: round(camera.y, 0), zoom: round(camera.zoom, 2)};
  const own = blocks[index]?.kind === "command" && (blocks[index] as CommandBlock).name === "camera" ? index
    : isText(blocks[index]) && blocks[index - 1]?.kind === "command" && (blocks[index - 1] as CommandBlock).name === "camera" ? index - 1 : -1;
  if (own >= 0) {
    let block = blocks[own] as CommandBlock;
    if (["x", "y", "zoom", "value"].some((param) => computed(readParam(block, param)))) return {ok: false, reason: "computed", row: own, line: lineOf(blocks, own)};
    for (const [param, value] of Object.entries(values)) block = withChanges(block, {args: writeParam(block, param, value)});
    return replaceRow(model, own, block, index);
  }
  return insertLine(model, index, command("camera", formatArgs(Object.entries(values).map(([name, raw]) => ({name, raw})))));
}

/** "回到自動": the `[camera]` that frames the shot at `index` goes, so automatic direction's camera comes back. */
export function resetCamera(model: StoryDocumentModel, index: number): StageEdit {
  const blocks = model.blocks;
  const row = cameraRow(blocks, index);
  if (row < 0) return {ok: false, reason: "noRow"};
  const next = blocks.slice();
  next.splice(row, 1);
  // The selected line stays selected (a line higher when the camera line was above it).
  const selected = lineStarts(blocks)[row === index ? Math.min(index + 1, blocks.length - 1) : index] ?? 0;
  return done(model, blocks, next, Math.max(0, selected - (row <= index ? blocks[row]!.lines.length : 0)));
}

/** The `[bg]` that shows the background at `index`, or -1 (none, or a custom command shows it). */
export function backgroundRow(blocks: readonly StoryBlock[], index: number): {row: number; macro: boolean} | null {
  for (const row of pathBack(blocks, index)) {
    const block = blocks[row];
    if (block?.kind !== "command") continue;
    if (block.name === "bg") return {row, macro: false};
    const spec = commandSpec(block.name);
    if (spec?.macro && expandCall(block, spec)?.some((inner) => inner.kind === "command" && inner.name === "bg")) return {row, macro: true};
  }
  return null;
}

/** Another background: the `[bg]` that shows it now gets the picture ("replace"), or a new `[bg]` from the selected line on ("here"). */
export function setBackground(model: StoryDocumentModel, index: number, asset: string, mode: "replace" | "here"): StageEdit {
  const blocks = model.blocks;
  if (mode === "replace") {
    const found = backgroundRow(blocks, index);
    if (found) {
      const line = lineOf(blocks, found.row);
      if (found.macro) return {ok: false, reason: "macro", row: found.row, line};
      const block = blocks[found.row] as CommandBlock;
      if (computed(readParam(block, "asset"))) return {ok: false, reason: "computed", row: found.row, line};
      return replaceRow(model, found.row, withChanges(block, {args: writeParam(block, "asset", asset)}), index);
    }
  }
  return insertLine(model, index, command("bg", encodeValue(asset)));
}
