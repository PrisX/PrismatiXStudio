import {useProject} from "@/lib/project/store";

// Per-document undo for text documents edited in the Studio. Each entry is the
// text before a change; consecutive changes with the same group key (typing in
// one line) merge into one step while they keep coming within `mergeMs`.

export interface HistoryEntry<S = unknown> {
  text: string;
  /** Editor state to restore with the text (selection, scroll...). */
  state?: S;
  group?: string;
  at: number;
}

interface Stack {
  undo: HistoryEntry[];
  redo: HistoryEntry[];
}

const stacks = new Map<string, Stack>();
const limit = 300;
const mergeMs = 1200;
let listeners = new Set<() => void>();

function stack(path: string): Stack {
  let value = stacks.get(path);
  if (!value) {
    value = {undo: [], redo: []};
    stacks.set(path, value);
  }
  return value;
}

function notify() {
  for (const listener of listeners) listener();
}

export function subscribeHistory(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Records `before` as the state to return to, merging with the last entry when grouped. */
export function recordChange<S>(path: string, before: string, options: {group?: string; state?: S} = {}) {
  const value = stack(path);
  const now = Date.now();
  const last = value.undo[value.undo.length - 1];
  if (options.group && last && last.group === options.group && now - last.at < mergeMs) {
    last.at = now;
  } else {
    value.undo.push({text: before, state: options.state, group: options.group, at: now});
    if (value.undo.length > limit) value.undo.shift();
  }
  value.redo = [];
  notify();
}

/** Ends the current merge group, so the next change starts a new step. */
export function breakGroup(path: string) {
  const last = stack(path).undo.at(-1);
  if (last) last.group = undefined;
}

export function canUndo(path: string | null | undefined): boolean {
  return !!path && (stacks.get(path)?.undo.length ?? 0) > 0;
}

export function canRedo(path: string | null | undefined): boolean {
  return !!path && (stacks.get(path)?.redo.length ?? 0) > 0;
}

/** Steps back; returns the entry that was restored (its text is now the document's). */
export function undo<S>(path: string, current: string, state?: S): HistoryEntry<S> | null {
  const value = stack(path);
  const entry = value.undo.pop();
  if (!entry) return null;
  value.redo.push({text: current, state, at: Date.now()});
  useProject.getState().setText(path, entry.text);
  notify();
  return entry as HistoryEntry<S>;
}

export function redo<S>(path: string, current: string, state?: S): HistoryEntry<S> | null {
  const value = stack(path);
  const entry = value.redo.pop();
  if (!entry) return null;
  value.undo.push({text: current, state, at: Date.now()});
  useProject.getState().setText(path, entry.text);
  notify();
  return entry as HistoryEntry<S>;
}

/** Writes a document and records the change for undo. */
export function writeWithHistory<S>(path: string, next: string, options: {group?: string; state?: S} = {}): boolean {
  const current = useProject.getState().documents[path]?.text;
  if (current === undefined || current === next) return false;
  recordChange(path, current, options);
  useProject.getState().setText(path, next);
  return true;
}

export function clearHistory() {
  stacks.clear();
  notify();
}

// Vite HMR keeps module state; reset listeners when this module reloads.
if (import.meta.hot) import.meta.hot.dispose(() => (listeners = new Set()));
