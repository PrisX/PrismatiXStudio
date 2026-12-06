// Removing `[id]` lines: "keep the save position the line already has"
// (PXSTORY1422) and "delete this marker" (PXSTORY1423) when the engine's
// `ids --write` cannot move an `[id]` line into the save ID file. Each
// removal is a block-mode delete of that one row, settled by the edit guard
// (lib/story/edit-guard.ts), so the line endings, the BOM and every other
// line's speaker, branch and block stay as they were.
// No React: node tests run it.

import {deleteUnits} from "./choice-edit.ts";
import {settleRowsEdit, type RowsRefusal} from "./edit-guard.ts";
import {parseStoryText} from "./parse.ts";

/** Why an `[id]` line could not be removed: the line is no `[id]` line (the file changed), or the guard refused. */
export type IdLineRefusal = "notIdLine" | RowsRefusal;

/** The row holding 1-based `line`, or -1. */
function rowAt(blocks: readonly {lines: readonly string[]}[], line: number): number {
  let start = 1;
  for (const [row, block] of blocks.entries()) {
    if (line < start + block.lines.length) return line >= start ? row : -1;
    start += block.lines.length;
  }
  return -1;
}

/**
 * The Story without its `[id]` lines at the 1-based `lines` (each one an
 * `[id …]` line alone on its row), or why it cannot be done. The lines are
 * removed bottom up, so each number is the line as the file has it now.
 */
export function removeIdLines(text: string, lines: readonly number[]): {text: string} | {refused: IdLineRefusal; line: number} {
  let current = text;
  for (const line of [...new Set(lines)].sort((a, b) => b - a)) {
    const model = parseStoryText(current);
    const row = rowAt(model.blocks, line);
    const block = model.blocks[row];
    if (!block || block.kind !== "command" || block.name !== "id" || block.lines.length !== 1) return {refused: "notIdLine", line};
    const edit = deleteUnits(model.blocks, row, row);
    if (!edit) return {refused: "nothing", line};
    const settled = settleRowsEdit(model, edit, "delete");
    if ("refused" in settled) return {refused: settled.refused, line};
    current = settled.text;
  }
  return {text: current};
}
