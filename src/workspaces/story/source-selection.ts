// The lines selected in the source view (CodeMirror), for actions that work
// on a selection in either view ("存成自訂指令…"). The source editor keeps it
// current; the block view has its own selection (controller.ts).

let current: [number, number] | null = null;

/** 1-based, inclusive: the first and last line the source view's selection touches; null when no source view is open. */
export function sourceSelectionLines(): [number, number] | null {
  return current;
}

export function setSourceSelectionLines(lines: [number, number] | null) {
  current = lines;
}
