// The Story workspace's layout decisions, kept free of React so node tests run
// them: which size class a workspace width is, which side panels show by
// default in it (and what the author chose instead), which rows the block
// list never selects, which line a scene opens at, and whether a row has
// settings worth a Details panel.

import {labelTitleOf} from "./new-label.ts";
import type {StoryBlock} from "./model.ts";

/** compact: one column, everything else an overlay; regular: stage column on the right; wide: the scene list pinned too. */
export type SizeClass = "compact" | "regular" | "wide";

export const compactBelow = 1100;
export const wideFrom = 1600;

export function sizeClass(width: number): SizeClass {
  if (width > 0 && width < compactBelow) return "compact";
  return width >= wideFrom ? "wide" : "regular";
}

/** The right column's width: about 400px at a 1280 window, a little more on a large one. */
export function rightColumnWidth(workspace: number): number {
  return Math.round(Math.max(360, Math.min(440, workspace * 0.33)));
}

// The floating stage (compact) ------------------------------------------------------------

/** The floating stage thumbnail's width (CSS px; it does not grow with the interface size). */
export const floatingStageWidth = 216;
/** Its margin from the column's edge, and the gap it keeps from the writing column. */
export const floatingStageInset = 12;
/** A row's chrome around the text at 100 %: line number, speaker column, padding (measured). */
export const rowChromeWidth = 172;
/** The text size at 100 % (1rem) and the narrowest writing column the stage may leave, in characters. */
export const rowTextPx = 16;
export const minimumColumnChars = 28;

export interface StageDock {
  /** side: beside the writing column, which keeps out of its strip; top: a small strip above the column. */
  place: "side" | "top";
  /** The space the writing column leaves on its right (side), in CSS px. */
  reserve: number;
}

/**
 * Where the compact floating stage goes so that it never covers the line being
 * written: beside the column while the column keeps about 28 full-width
 * characters, else docked above it. `columnWidth` in CSS px; `scale` the interface size.
 */
export function floatingStageDock(columnWidth: number, scale: number): StageDock {
  const reserve = floatingStageWidth + 2 * floatingStageInset;
  const needed = (rowChromeWidth + minimumColumnChars * rowTextPx) * scale;
  return columnWidth - reserve >= needed ? {place: "side", reserve} : {place: "top", reserve: 0};
}

export interface PanelChoice {
  /** The scene list pinned open as a panel (else a rail that opens it as an overlay). */
  nav: Partial<Record<SizeClass, boolean>>;
  /** The right column (stage + details); on a compact window, the floating stage thumbnail. */
  right: Partial<Record<SizeClass, boolean>>;
}

export const panelsKey = "prismatix.story.layout";

export function readPanelChoice(raw: string | null): PanelChoice {
  const empty: PanelChoice = {nav: {}, right: {}};
  if (!raw) return empty;
  try {
    const value = JSON.parse(raw) as Partial<PanelChoice>;
    const pick = (record: unknown) => {
      const out: Partial<Record<SizeClass, boolean>> = {};
      if (record && typeof record === "object") {
        for (const key of ["compact", "regular", "wide"] as const) {
          const item = (record as Record<string, unknown>)[key];
          if (typeof item === "boolean") out[key] = item;
        }
      }
      return out;
    };
    return {nav: pick(value.nav), right: pick(value.right)};
  } catch {
    return empty;
  }
}

/** Pinned only on a wide workspace unless the author chose otherwise for this size class. */
export function navPinned(choice: PanelChoice, size: SizeClass): boolean {
  if (size === "compact") return false;
  return choice.nav[size] ?? size === "wide";
}

/** The right column (or, compact, the stage thumbnail) shows unless the author hid it for this size class. */
export function rightShown(choice: PanelChoice, size: SizeClass): boolean {
  return choice.right[size] ?? true;
}

export function withChoice(choice: PanelChoice, panel: keyof PanelChoice, size: SizeClass, value: boolean): PanelChoice {
  return {...choice, [panel]: {...choice[panel], [size]: value}};
}

// Rows the block list shows but never selects -------------------------------------------

/**
 * The save identity marker line, as the engine reads it: a line whose trimmed
 * text is exactly this, anywhere in the file (Authoring SDK
 * src/story-external-identity.ts lines 8-11: `storyIdentityMapMarker` and
 * `storyRequiresIdentityMap`, `line.trim() === storyIdentityMapMarker`).
 */
export const idsMarkerLine = "; @prismatix-ids";

function isExactMarker(block: StoryBlock | undefined): boolean {
  return block?.kind === "comment" && block.lines.length === 1 && block.lines[0]!.trim() === idsMarkerLine;
}

const markerAt = new WeakMap<readonly StoryBlock[], number>();

/** The block the engine reads as the save marker (the first exact marker line), or -1. */
export function idsMarkerIndex(blocks: readonly StoryBlock[]): number {
  let found = markerAt.get(blocks);
  if (found === undefined) {
    found = blocks.findIndex(isExactMarker);
    markerAt.set(blocks, found);
  }
  return found;
}

/**
 * The save identity marker (`; @prismatix-ids`): kept in the file, a mark in
 * the gutter. With the scene's blocks, only the first exact one is (a second
 * one is a stray: see isStrayIdsMarker).
 */
export function isIdsMarker(block: StoryBlock | undefined, blocks?: readonly StoryBlock[]): boolean {
  if (!isExactMarker(block)) return false;
  return !blocks || blocks[idsMarkerIndex(blocks)] === block;
}

/**
 * A comment that looks like the save marker but is not the one the engine
 * reads (a second copy, or `; @prismatix-ids` with more on the line): shown
 * as an ordinary comment with a gentle note and a one-click remove.
 */
export function isStrayIdsMarker(block: StoryBlock | undefined, blocks: readonly StoryBlock[]): boolean {
  return block?.kind === "comment" && /^@prismatix-ids\b/iu.test(block.text) && !isIdsMarker(block, blocks);
}

/**
 * The engine template's English developer comment under the marker. The engine
 * template should drop it; until then the block list hides that exact sentence
 * (text mode still shows it).
 */
const templateComments = [/^Edit dialogue, save, and watch Preview update\. The SDK keeps stable save IDs beside this file\.?$/u];

export function isTemplateComment(block: StoryBlock | undefined): boolean {
  return block?.kind === "comment" && templateComments.some((pattern) => pattern.test(block.text.trim()));
}

/** A row drawn without being a row: the marker (a gutter mark) and template comments (hidden). */
export function isPassiveRow(block: StoryBlock | undefined, blocks?: readonly StoryBlock[]): boolean {
  return isIdsMarker(block, blocks) || isTemplateComment(block) || labelTitleOf(block) !== null;
}

/** The nearest selectable block from `index` in `direction` (then the other way); -1 when none. */
export function selectableNear(blocks: readonly StoryBlock[], index: number, direction: 1 | -1 = 1): number {
  if (blocks.length === 0) return -1;
  const start = Math.max(0, Math.min(index, blocks.length - 1));
  for (let at = start; at >= 0 && at < blocks.length; at += direction) if (!isPassiveRow(blocks[at], blocks)) return at;
  for (let at = start; at >= 0 && at < blocks.length; at -= direction) if (!isPassiveRow(blocks[at], blocks)) return at;
  return -1;
}

// Where a scene opens ---------------------------------------------------------------------

export function isWrittenLine(block: StoryBlock | undefined): boolean {
  return !!block && (block.kind === "dialogue" || block.kind === "speaker" || (block.kind === "narration" && !block.lines[0]!.trim().startsWith("@")));
}

/**
 * The block a scene opens at: the block holding the line the author last worked
 * on (1-based, when it still exists), else the first dialogue line, else the
 * first written line, else the first selectable row.
 */
/** The block that holds a 1-based source line. */
export function blockOfLine(starts: readonly number[], line: number): number {
  let found = 0;
  for (let at = 0; at < starts.length; at += 1) {
    if ((starts[at] ?? 0) + 1 <= line) found = at;
    else break;
  }
  return found;
}

function opensAt(blocks: readonly StoryBlock[], index: number): boolean {
  return index >= 0 && index < blocks.length && !isPassiveRow(blocks[index], blocks) && blocks[index]!.kind !== "blank";
}

/** What anchors a remembered line: the `[id …]` right above it (its stable identity), its text, and which of the equal lines it is. */
export function placeAnchor(blocks: readonly StoryBlock[], index: number): {id?: string; text?: string; nth?: number} {
  const block = blocks[index];
  if (!block) return {};
  const text = block.lines[0]?.trim() || undefined;
  let at = index - 1;
  while (at >= 0 && (blocks[at]!.kind === "blank" || blocks[at]!.kind === "comment")) at -= 1;
  const above = blocks[at];
  const id = above?.kind === "command" && above.name === "id" ? above.args[0]?.raw : undefined;
  const nth = text ? blocks.slice(0, index).filter((other) => other.lines[0]?.trim() === text).length : undefined;
  return {...(id ? {id} : {}), ...(text ? {text, nth} : {})};
}

/**
 * The block a remembered place is now at, after edits made elsewhere: the line
 * with the same `[id …]`, else the line with the same text (the one nearest
 * where it was, when the text repeats), else the line at the same number; null
 * when none of these is a line to open at.
 */
export function resolvePlace(blocks: readonly StoryBlock[], starts: readonly number[], saved: Pick<SavedPlace, "line" | "id" | "text" | "nth">): number | null {
  if (blocks.length === 0) return null;
  if (saved.id) {
    const anchor = blocks.findIndex((block) => block.kind === "command" && block.name === "id" && block.args[0]?.raw === saved.id);
    if (anchor >= 0) {
      let at = anchor + 1;
      while (at < blocks.length && (blocks[at]!.kind === "blank" || blocks[at]!.kind === "comment")) at += 1;
      if (opensAt(blocks, at)) return at;
    }
  }
  if (saved.text) {
    const same = blocks.flatMap((block, at) => (block.lines[0]?.trim() === saved.text && opensAt(blocks, at) ? [at] : []));
    // The same one of several equal lines (the 2nd "我說。" stays the 2nd when lines are added above)…
    if (saved.nth !== undefined && same[saved.nth] !== undefined) return same[saved.nth]!;
    // …else the one nearest where it was.
    let best = -1;
    for (const at of same) {
      const distance = Math.abs((starts[at] ?? 0) + 1 - saved.line);
      if (best < 0 || distance < Math.abs((starts[best] ?? 0) + 1 - saved.line)) best = at;
    }
    if (best >= 0) return best;
  }
  if (saved.line > 0) {
    const found = Math.min(blockOfLine(starts, saved.line), blocks.length - 1);
    if (opensAt(blocks, found)) return found;
  }
  return null;
}

/** `saved`: the remembered place (or just its 1-based line). */
export function initialBlock(blocks: readonly StoryBlock[], starts: readonly number[], saved: SavedPlace | number | null): number {
  if (blocks.length === 0) return 0;
  const place = typeof saved === "number" ? {line: saved} : saved;
  if (place && place.line > 0) {
    const found = resolvePlace(blocks, starts, place);
    if (found !== null) return found;
  }
  const dialogue = blocks.findIndex((block) => block.kind === "dialogue" || block.kind === "speaker");
  if (dialogue >= 0) return dialogue;
  const written = blocks.findIndex(isWrittenLine);
  if (written >= 0) return written;
  return Math.max(0, selectableNear(blocks, 0));
}

export interface SavedPlace {
  /** The focused line (1-based source line). */
  line: number;
  /** The first line in view (1-based), so the scroll comes back even where row heights are still estimates. */
  top: number;
  /** The `[id …]` anchor right above the focused line, when it has one. */
  id?: string;
  /** The focused line's text, to find it again after the file was edited elsewhere. */
  text?: string;
  /** Which of the lines with that text it was (0: the first). */
  nth?: number;
}

export function placeKey(path: string): string {
  return `prismatix.story.place:${path.toLowerCase()}`;
}

export function readPlace(raw: string | null): SavedPlace | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<SavedPlace>;
    if (typeof value.line !== "number" || !Number.isFinite(value.line) || value.line < 1) return null;
    const top = typeof value.top === "number" && Number.isFinite(value.top) && value.top >= 1 ? Math.floor(value.top) : Math.floor(value.line);
    const text = typeof value.text === "string" && value.text ? value.text : undefined;
    const id = typeof value.id === "string" && value.id ? value.id : undefined;
    const nth = typeof value.nth === "number" && Number.isInteger(value.nth) && value.nth >= 0 ? value.nth : undefined;
    return {line: Math.floor(value.line), top, ...(id ? {id} : {}), ...(text ? {text} : {}), ...(text && nth !== undefined ? {nth} : {})};
  } catch {
    return null;
  }
}

// Details ---------------------------------------------------------------------------------------

/** Whether the selected row has settings for the Details panel (else the right column is only the stage). */
export function hasDetails(block: StoryBlock | undefined, multi: boolean): boolean {
  if (!block || multi) return false;
  switch (block.kind) {
    case "blank":
    case "comment":
      return false;
    default:
      return true;
  }
}
