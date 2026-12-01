// When a choice option the author is still filling in may be dropped. An
// option the Studio added (Enter after the last option, "Add option") starts
// with the placeholder text and no target; it is removed only when the author
// leaves the choice (focus moves to another row, Esc, or the keys walk out of
// the choice) and it still has no text, no target and no condition. The
// window losing focus (alt-tab), focus moving into the same choice's details
// panel, or into a menu, picker or popover never drops it. No React and no
// DOM: the editor describes where focus went and node tests run the decision.

import type {ChoiceItem, ChoiceOption} from "./model.ts";

/** Where focus went, as the editor reads it from the element that receives it. */
export interface FocusTarget {
  /** A menu, picker, popover or dialog (portalled floating UI). */
  overlay: boolean;
  /** The block-list row it is in, or null. */
  row: number | null;
  /** The Details panel (it shows the selected block). */
  details: boolean;
  /** The block list itself (it takes focus after a row is clicked). */
  surface: boolean;
}

export type FocusDestination = "window" | "same-choice" | "overlay" | "other-row" | "elsewhere";

/**
 * Where focus went when an option field lost it. `target` is null when no
 * element received focus (and no recent click says where the author went).
 */
export function focusDestination(input: {documentFocused: boolean; target: FocusTarget | null; choiceRow: number; selectedRow: number}): FocusDestination {
  const {documentFocused, target, choiceRow, selectedRow} = input;
  if (!documentFocused) return "window";
  if (!target) return "elsewhere";
  if (target.overlay) return "overlay";
  if (target.details) return "same-choice";
  if (target.row !== null) return target.row === choiceRow ? "same-choice" : "other-row";
  if (target.surface) return selectedRow === choiceRow ? "same-choice" : "other-row";
  return "elsewhere";
}

export type OptionExit =
  | {by: "key"; key: "escape" | "up" | "down" | "tab" | "backtab" | "enter"; leavesChoice: boolean}
  | {by: "focus"; to: FocusDestination};

/** No text of its own (empty or the placeholder the Studio wrote), no target, no condition. */
export function isUnwrittenOption(option: ChoiceOption, placeholders: readonly string[]): boolean {
  const text = option.text.trim();
  return (text === "" || placeholders.includes(text)) && option.target.trim() === "" && (option.condition ?? "").trim() === "";
}

/** Whether leaving an option this way drops it (a choice always keeps one option). */
export function dropsOption(exit: OptionExit, option: ChoiceOption, placeholders: readonly string[], optionCount: number): boolean {
  if (optionCount <= 1 || !isUnwrittenOption(option, placeholders)) return false;
  if (exit.by === "key") return exit.key === "escape" || exit.leavesChoice;
  return exit.to === "other-row";
}

/**
 * The choice's items without its unwritten options, once the author has left
 * it; null when there is nothing to remove. At least one option stays.
 */
export function withoutUnwritten(items: readonly ChoiceItem[], placeholders: readonly string[]): ChoiceItem[] | null {
  const options = items.filter((item) => item.option).length;
  let left = options;
  const kept = items.filter((item) => {
    if (!item.option || left <= 1 || !isUnwrittenOption(item.option, placeholders)) return true;
    left -= 1;
    return false;
  });
  return kept.length === items.length ? null : kept;
}
