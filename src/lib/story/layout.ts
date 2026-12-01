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

/** The save identity marker comment (`; @prismatix-ids`): kept in the file, a mark in the gutter. */
export function isIdsMarker(block: StoryBlock | undefined): boolean {
  return block?.kind === "comment" && block.text.startsWith("@prismatix-ids");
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
export function isPassiveRow(block: StoryBlock | undefined): boolean {
  return isIdsMarker(block) || isTemplateComment(block) || labelTitleOf(block) !== null;
}

/** The nearest selectable block from `index` in `direction` (then the other way); -1 when none. */
export function selectableNear(blocks: readonly StoryBlock[], index: number, direction: 1 | -1 = 1): number {
  if (blocks.length === 0) return -1;
  const start = Math.max(0, Math.min(index, blocks.length - 1));
  for (let at = start; at >= 0 && at < blocks.length; at += direction) if (!isPassiveRow(blocks[at])) return at;
  for (let at = start; at >= 0 && at < blocks.length; at -= direction) if (!isPassiveRow(blocks[at])) return at;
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

export function initialBlock(blocks: readonly StoryBlock[], starts: readonly number[], savedLine: number | null): number {
  if (blocks.length === 0) return 0;
  if (savedLine !== null && savedLine > 0) {
    const found = Math.min(blockOfLine(starts, savedLine), blocks.length - 1);
    if (!isPassiveRow(blocks[found]) && blocks[found]!.kind !== "blank") return found;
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
    return {line: Math.floor(value.line), top};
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
