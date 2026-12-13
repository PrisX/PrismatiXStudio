import {readParam} from "./edit.ts";
import type {StoryBlock} from "./model.ts";

// 換表情 (change expression) is no command of its own in the engine: it is
// `[show 角色 表情]` with no position, written for a character already on
// stage, which keeps its slot, offset and scale (story-reference.md, "In
// `[show alias ...]`"). The insert menu offers it by that name, and a row
// written that way reads as 換表情 again. `[face]` would only work for
// layered portraits, so it is not used here. No React: node tests run it.

/** The parameters 換表情 asks for, in order: who, then which face. */
export const expressionChangeStops = ["character", "expression"] as const;

/** Parameters of `[show]` that place the character afresh or change more than its face. */
const placing = ["position", "x", "y", "scale", "rotate", "z", "flip", "asset"];

/**
 * Whether the `[show]` at `index` only changes the expression of a character
 * already on stage: it names a character and an expression, nothing that
 * places it, and the nearest `[show]` or `[hide]` of that character above it
 * is a `[show]`.
 */
export function isExpressionChange(blocks: readonly StoryBlock[], index: number): boolean {
  const block = blocks[index];
  if (block?.kind !== "command" || block.name !== "show") return false;
  const alias = readParam(block, "character");
  if (!alias || !readParam(block, "expression")) return false;
  if (placing.some((name) => readParam(block, name) !== undefined)) return false;
  for (let row = index - 1; row >= 0; row -= 1) {
    const above = blocks[row];
    if (above?.kind !== "command") continue;
    if (above.name === "show" && readParam(above, "character") === alias) return true;
    if (above.name === "hide") {
      const who = readParam(above, "character");
      if (who === alias || who === "all") return false;
    }
  }
  return false;
}
