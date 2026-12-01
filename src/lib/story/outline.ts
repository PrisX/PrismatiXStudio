import {readParam} from "./edit.ts";
import type {StoryBlock} from "./model.ts";

// A scene's outline: its labels, chapter titles and choices with the line each
// starts on. Built from the blocks it is given, so it does not depend on which
// scene the block editor has bound.

export interface OutlineItem {
  kind: "label" | "chapter" | "choice";
  title: string;
  /** 1-based line. */
  line: number;
}

/** The outline, and the 0-based first line of every block (as lineStarts gives them) to light the item at the cursor. */
export function outlineOf(blocks: readonly StoryBlock[]): {items: OutlineItem[]; starts: number[]} {
  const items: OutlineItem[] = [];
  const starts: number[] = [];
  let start = 0;
  for (const block of blocks) {
    starts.push(start);
    const line = start + 1;
    if (block.kind === "label") items.push({kind: "label", title: block.name, line});
    else if (block.kind === "command" && block.name === "chapter") items.push({kind: "chapter", title: readParam(block, "title") ?? "", line});
    else if (block.kind === "choice") {
      const texts = block.items.filter((item) => item.option).map((item) => item.option!.text);
      items.push({kind: "choice", title: texts.join(" / "), line});
    }
    start += block.lines.length;
  }
  starts.push(start);
  return {items, starts};
}
