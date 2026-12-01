// A choice option the author is still filling in (src/lib/story/option-exit.ts):
// dropped only when the author leaves the choice with the option still
// without text, target and condition; never on alt-tab, focus moving into
// the same choice's details panel, or into a menu or picker.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {dropsOption, focusDestination, isUnwrittenOption, withoutUnwritten, type FocusTarget, type OptionExit} from "../../src/lib/story/option-exit.ts";

const placeholders = ["新選項", "New option"];
const fresh: {text: string; target: string; condition: string | null} = {text: "新選項", target: "", condition: null};
const target = (partial: Partial<FocusTarget>): FocusTarget => ({overlay: false, row: null, details: false, surface: false, ...partial});
const choiceRow = 7;

/** The decision for a blur that sent focus to `to` (the choice's row is 7). */
function onBlur(to: FocusTarget | null, option = fresh, documentFocused = true, selectedRow = choiceRow): boolean {
  const exit: OptionExit = {by: "focus", to: focusDestination({documentFocused, target: to, choiceRow, selectedRow})};
  return dropsOption(exit, option, placeholders, 3);
}

test("focus moving inside the choice, to its details panel, or to a menu or picker keeps the new option", () => {
  // The target picker in the details panel.
  assert.equal(onBlur(target({details: true})), false);
  // A Radix popover / menu portalled to <body>.
  assert.equal(onBlur(target({overlay: true})), false);
  // Another field of the same choice row.
  assert.equal(onBlur(target({row: choiceRow})), false);
  // The block list taking focus while the choice is still selected.
  assert.equal(onBlur(target({surface: true})), false);
  // The toolbar, the scene list: not "another row".
  assert.equal(onBlur(target({})), false);
  // Nothing took focus and no click says where.
  assert.equal(onBlur(null), false);
});

test("alt-tab keeps the option, with a condition typed or not", () => {
  assert.equal(focusDestination({documentFocused: false, target: null, choiceRow, selectedRow: choiceRow}), "window");
  assert.equal(onBlur(null, fresh, false), false);
  assert.equal(onBlur(target({row: 2}), fresh, false), false, "even when the element under focus is another row");
  assert.equal(onBlur(target({row: 2}), {...fresh, condition: "rain"}), false, "a condition is written content");
});

test("leaving the choice for another row drops the option only while it is still unwritten", () => {
  assert.equal(onBlur(target({row: 3})), true);
  assert.equal(onBlur(target({surface: true}), fresh, true, 3), true, "the list took focus after another row was selected");
  assert.equal(onBlur(target({row: 3}), {...fresh, target: "umbrella"}), false);
  assert.equal(onBlur(target({row: 3}), {...fresh, text: "撐傘"}), false);
  assert.equal(onBlur(target({row: 3}), {...fresh, condition: "flag"}), false);
});

test("keys: Esc and walking out of the choice drop it; walking to another option of the same choice does not", () => {
  const key = (k: "escape" | "up" | "down" | "tab" | "backtab", leavesChoice: boolean) =>
    dropsOption({by: "key", key: k, leavesChoice}, fresh, placeholders, 3);
  assert.equal(key("escape", false), true);
  assert.equal(key("down", true), true);
  assert.equal(key("tab", true), true);
  assert.equal(key("up", false), false);
  assert.equal(key("tab", false), false);
  assert.equal(key("backtab", false), false);
  // A choice keeps one option.
  assert.equal(dropsOption({by: "key", key: "escape", leavesChoice: true}, fresh, placeholders, 1), false);
});

test("unwritten: empty or the placeholder in either language, no target, no condition", () => {
  assert.equal(isUnwrittenOption({text: "New option", target: " ", condition: null}, placeholders), true);
  assert.equal(isUnwrittenOption({text: "", target: "", condition: ""}, placeholders), true);
  assert.equal(isUnwrittenOption({text: "New option", target: "", condition: "x"}, placeholders), false);
});

test("leaving the choice removes its unwritten options and keeps at least one", () => {
  const items = [
    {option: {text: "撐傘", target: "umbrella", condition: null}},
    {raw: "; note"},
    {option: fresh},
  ];
  assert.deepEqual(withoutUnwritten(items, placeholders), items.slice(0, 2));
  assert.equal(withoutUnwritten(items.slice(0, 2), placeholders), null);
  const onlyNew = [{option: fresh}, {option: {...fresh}}];
  assert.equal(withoutUnwritten(onlyNew, placeholders)!.length, 1);
});
