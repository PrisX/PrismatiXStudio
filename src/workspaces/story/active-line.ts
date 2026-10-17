import {create} from "zustand";

// The line being edited in place, as other panels see it: its selection (for
// the Inspector's text style controls) and a way to rewrite its text through
// the editor, so the open textarea, its caret and its pending commit stay in
// step with changes made from outside it.

export interface ActiveLine {
  index: number;
  sub?: number;
  text: string;
  start: number;
  end: number;
}

export const useActiveLine = create<{line: ActiveLine | null}>(() => ({line: null}));

export interface ActiveLineHandle {
  index: number;
  sub?: number;
  /** Rewrites the text and selection; committed at once as its own undo step (merged by `group`). */
  apply(transform: (state: {text: string; start: number; end: number}) => {text: string; start: number; end: number}, group?: string): void;
}

let handle: ActiveLineHandle | null = null;

export function setActiveLineHandle(next: ActiveLineHandle | null, owner?: ActiveLineHandle) {
  // An editor unmounting only clears its own handle (another may have taken over).
  if (next === null && owner !== undefined && handle !== owner) return;
  handle = next;
}

/** The open editor of line `index`/`sub`, if that line is being edited. */
export function activeLineHandle(index: number, sub: number | undefined): ActiveLineHandle | null {
  return handle && handle.index === index && (handle.sub ?? 0) === (sub ?? 0) ? handle : null;
}
