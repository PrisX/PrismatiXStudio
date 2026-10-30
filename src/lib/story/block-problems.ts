import type {Diagnostic} from "@/lib/project/store";
import {blockAtLine} from "./editor-ops";

// Which blocks of a Story have problems, for the block editor's rows and its
// toolbar. Rebuilt whenever the text or the problems change, it hands back
// the previous lists (and the previous map) where they hold the same problem
// objects: a row that shows the same problems as before gets the same array,
// so it does not render again.

/** One file's problems by block index; `previous` is the last result, reused where equal. */
export function problemsByBlock(
  diagnostics: readonly Diagnostic[],
  path: string,
  starts: readonly number[],
  previous: ReadonlyMap<number, Diagnostic[]> | null = null,
): Map<number, Diagnostic[]> {
  const map = new Map<number, Diagnostic[]>();
  const normalized = path.toLowerCase();
  for (const diagnostic of diagnostics) {
    if (!diagnostic.file || diagnostic.file.toLowerCase() !== normalized || !diagnostic.line) continue;
    const index = blockAtLine(starts, diagnostic.line - 1);
    if (index < 0) continue;
    const list = map.get(index);
    if (list) list.push(diagnostic);
    else map.set(index, [diagnostic]);
  }
  if (!previous) return map;
  let same = previous.size === map.size;
  for (const [index, list] of map) {
    const old = previous.get(index);
    if (old && old.length === list.length && old.every((item, at) => item === list[at])) map.set(index, old);
    else same = false;
  }
  return same ? (previous as Map<number, Diagnostic[]>) : map;
}
