// Following and undoing one change in a text that has changed since: where
// each line of one version is in another (for the "changed by AI" marks),
// and reverting a change by its own lines only, refused when any of them, or
// the lines around them, were edited after it (the author's edit wins).

import {lineDiff} from "@/lib/project/text-diff";

const splitLines = (text: string) => text.split(/\r?\n/u);

/** For each 0-based line of `from`: its 0-based line in `to`, or -1 when it is not there (changed or removed). */
export function lineMap(from: string, to: string): Int32Array {
  const map = new Int32Array(splitLines(from).length).fill(-1);
  if (from === to) return map.map((_, index) => index);
  let newLine = 0;
  for (const line of lineDiff(from, to)) {
    if (line.kind === "same") {
      map[line.line - 1] = newLine;
      newLine += 1;
    } else if (line.kind === "added") newLine += 1;
  }
  return map;
}

interface Hunk {
  /** 0-based first line in `after` and how many lines it replaced there. */
  afterStart: number;
  afterCount: number;
  /** The lines `before` had in their place. */
  beforeLines: string[];
}

function hunksOf(before: string, after: string): Hunk[] {
  const hunks: Hunk[] = [];
  let afterLine = 0;
  let current: Hunk | null = null;
  for (const line of lineDiff(before, after)) {
    if (line.kind === "same") {
      if (current) hunks.push(current);
      current = null;
      afterLine += 1;
      continue;
    }
    current ??= {afterStart: afterLine, afterCount: 0, beforeLines: []};
    if (line.kind === "added") {
      current.afterCount += 1;
      afterLine += 1;
    } else current.beforeLines.push(line.text);
  }
  if (current) hunks.push(current);
  return hunks;
}

/**
 * `current` with the change `before` → `after` undone, or null when lines it
 * wrote (or the lines right around them) were changed since. Everything else
 * in `current` stays as it is.
 */
export function revertInto(before: string, after: string, current: string): string | null {
  if (current === after) return before;
  const hunks = hunksOf(before, after);
  if (hunks.length === 0) return current;
  const map = lineMap(after, current);
  const afterLines = splitLines(after);
  const lines = splitLines(current);
  const eol = /\r\n/u.test(current) ? "\r\n" : "\n";
  // From the bottom up, so the places above stay where they were.
  for (const hunk of [...hunks].reverse()) {
    const first = hunk.afterStart;
    const last = first + hunk.afterCount - 1;
    // The line before and after the hunk anchor it; each must still be there, next to the hunk.
    const above = first > 0 ? map[first - 1]! : -1;
    const below = last + 1 < afterLines.length ? map[last + 1]! : lines.length;
    if (first > 0 && above < 0) return null;
    if (last + 1 < afterLines.length && below < 0) return null;
    let at: number;
    if (hunk.afterCount > 0) {
      at = map[first]!;
      if (at < 0) return null;
      for (let index = 0; index < hunk.afterCount; index += 1) if (map[first + index] !== at + index) return null;
      if (first > 0 && above !== at - 1) return null;
      if (below !== at + hunk.afterCount) return null;
    } else {
      at = first > 0 ? above + 1 : 0;
      if (below !== at) return null;
    }
    lines.splice(at, hunk.afterCount, ...hunk.beforeLines);
  }
  return lines.join(eol);
}

/** The 0-based lines of `after` that the change `before` → `after` wrote. */
export function changedLines(before: string, after: string): number[] {
  const out: number[] = [];
  let afterLine = 0;
  for (const line of lineDiff(before, after)) {
    if (line.kind === "same") afterLine += 1;
    else if (line.kind === "added") {
      out.push(afterLine);
      afterLine += 1;
    }
  }
  return out;
}
