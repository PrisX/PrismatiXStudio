import {useEffect, useRef, useSyncExternalStore} from "react";
import {Redo2, Undo2} from "lucide-react";
import {toast} from "sonner";
import {shortcutKeys, useRegisterCommands} from "@/lib/commands";
import {fs} from "@/lib/host/bridge";
import {t, useLocale} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {clearStoryEdits} from "@/lib/story/format";
import {StepStack, TextStack, type TextChange} from "./history-store";
import type {RecentEdit} from "./undo-elsewhere";
import {basename, missingFiles, onDocumentWrite, onExternalChange, useProject} from "./store";

// Undo for everything the Studio writes. Two kinds of history live here:
//
// - Text history per document (Story): each entry is the text before a
//   change; consecutive changes with the same group key merge while they
//   keep coming within `mergeMs`.
// - Edit history per workspace: each step is what one user action changed,
//   the before/after text of every document it wrote plus file operations
//   (trash, move, import) with their own undo. While a workspace is on screen
//   every document write is recorded into its history; `historyStep` groups
//   the writes of one action, and single-file writes merge while the author
//   keeps typing or dragging.
//
// Undo writes the text back through the project store, so autosave puts it on
// disk. A step whose files changed since (another workspace, an outside
// editor) is refused rather than overwriting that change.
//
// The stacks keep only their newest entry's texts whole; older texts are
// stored as splices against the next newer one (history-store.ts).

const limit = 300;
const mergeMs = 1200;
let listeners = new Set<() => void>();
let version = 0;

function notify() {
  version += 1;
  for (const listener of listeners) listener();
}

export function subscribeHistory(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Text history per document -----------------------------------------------------------

export interface HistoryEntry<S = unknown> {
  text: string;
  /** Editor state to restore with the text (selection, scroll...). */
  state?: S;
  group?: string;
  at: number;
}

interface Stack {
  undo: TextStack<HistoryEntry>;
  redo: TextStack<HistoryEntry>;
}

const stacks = new Map<string, Stack>();

function stack(path: string): Stack {
  let value = stacks.get(path);
  if (!value) {
    value = {undo: new TextStack(), redo: new TextStack()};
    stacks.set(path, value);
  }
  return value;
}

/**
 * A group that merges however long apart its changes come: an AI
 * assistant's request (lib/mcp/changes.ts) is one step per file until
 * another change comes between.
 */
export const lastingGroupPrefix = "ai:";

/** Records `before` as the state to return to, merging with the last entry when grouped. */
export function recordChange<S>(path: string, before: string, options: {group?: string; state?: S} = {}) {
  const value = stack(path);
  const now = Date.now();
  const last = value.undo.last();
  const lasting = options.group?.startsWith(lastingGroupPrefix) ?? false;
  if (options.group && last && last.group === options.group && (lasting || now - last.at < mergeMs)) {
    last.at = now;
  } else {
    value.undo.push({text: before, state: options.state, group: options.group, at: now});
    if (value.undo.length > limit) value.undo.shift();
  }
  value.redo.clear();
  notify();
}

/** Ends the current merge group, so the next change starts a new step. */
export function breakGroup(path: string) {
  const last = stack(path).undo.last();
  if (last) last.group = undefined;
}

export function canUndo(path: string | null | undefined): boolean {
  return !!path && (stacks.get(path)?.undo.length ?? 0) > 0;
}

export function canRedo(path: string | null | undefined): boolean {
  return !!path && (stacks.get(path)?.redo.length ?? 0) > 0;
}

/**
 * When the text Undo would restore was recorded (0: nothing to undo), so an
 * editor with both kinds of history can undo whichever came last.
 */
export function textUndoAt(path: string | null | undefined): number {
  return path ? stacks.get(path)?.undo.last()?.at ?? 0 : 0;
}

/** Steps back; returns the entry that was restored (its text is now the document's). */
export function undo<S>(path: string, current: string, state?: S): HistoryEntry<S> | null {
  const value = stack(path);
  const entry = value.undo.pop();
  if (!entry) return null;
  value.redo.push({text: current, state, at: Date.now()});
  useProject.getState().setText(path, entry.text, {history: false});
  notify();
  return entry as HistoryEntry<S>;
}

export function redo<S>(path: string, current: string, state?: S): HistoryEntry<S> | null {
  const value = stack(path);
  const entry = value.redo.pop();
  if (!entry) return null;
  value.undo.push({text: current, state, at: Date.now()});
  useProject.getState().setText(path, entry.text, {history: false});
  notify();
  return entry as HistoryEntry<S>;
}

/** Writes a document and records the change for undo. */
export function writeWithHistory<S>(path: string, next: string, options: {group?: string; state?: S} = {}): boolean {
  const current = useProject.getState().documents[path]?.text;
  if (current === undefined || current === next) return false;
  recordChange(path, current, options);
  useProject.getState().setText(path, next, {history: false});
  return true;
}

export function clearHistory() {
  stacks.clear();
  scopes.clear();
  notify();
}

// Edit history per workspace -----------------------------------------------------------

/** A change to files the store does not hold as text (trash, move, copy, import). */
export interface FileAction {
  undo(): Promise<unknown> | void;
  redo(): Promise<unknown> | void;
}

export interface EditStep {
  label: string;
  texts: Map<string, TextChange>;
  actions: FileAction[];
  at: number;
  /** Recorded from a lone write: later writes to the same file join it until it is sealed. */
  open: boolean;
}

interface ScopeStack {
  undo: StepStack<EditStep>;
  redo: StepStack<EditStep>;
}

const scopes = new Map<string, ScopeStack>();
const activeScopes: string[] = [];
const describers = new Map<string, (path: string) => string | undefined>();
let transaction: {scope: string; step: EditStep; depth: number} | null = null;
/** Writes made while undoing or redoing are not recorded. */
let applying = 0;
/** Writes inside `untracked` are not recorded (an action records the whole operation). */
let untrackedDepth = 0;
let pointerDown = false;

function scopeStack(scope: string): ScopeStack {
  let value = scopes.get(scope);
  if (!value) {
    value = {undo: new StepStack(), redo: new StepStack()};
    scopes.set(scope, value);
  }
  return value;
}

function activeScope(): string | null {
  return activeScopes.at(-1) ?? null;
}

function describe(scope: string, path: string): string {
  const named = describers.get(scope)?.(path);
  if (named) return named;
  return path === useProject.getState().manifestPath ? t(messages, "history.settings") : basename(path);
}

function push(scope: string, step: EditStep) {
  const value = scopeStack(scope);
  value.undo.push(step);
  if (value.undo.length > limit) value.undo.shift();
  value.redo.clear();
  notify();
}

/** The last step stops absorbing writes: the next change is a step of its own. */
function seal() {
  for (const value of scopes.values()) {
    const last = value.undo.last();
    if (last) last.open = false;
  }
}

function addText(step: EditStep, path: string, before: string | null, after: string | null) {
  const existing = step.texts.get(path);
  if (existing) existing.after = after;
  else step.texts.set(path, {before, after});
}

function record(path: string, before: string | undefined, after: string) {
  const scope = transaction?.scope ?? activeScope();
  if (!scope) return;
  // A document never loaded is new when it is known to be missing, or when it
  // is neither listed nor hidden (the file list leaves out dot folders).
  const known = missingFiles.delete(path) || !(useProject.getState().files.some((file) => file.path === path) || path.includes("/."));
  const previous = before ?? (known ? null : undefined);
  if (previous === undefined) return;
  if (transaction) {
    addText(transaction.step, path, previous, after);
    return;
  }
  const value = scopeStack(scope);
  const last = value.undo.last();
  const now = Date.now();
  if (last?.open && last.texts.size === 1 && last.actions.length === 0 && last.texts.has(path) && (pointerDown || now - last.at < mergeMs)) {
    last.texts.get(path)!.after = after;
    last.at = now;
    value.redo.clear();
    notify();
    return;
  }
  push(scope, {label: describe(scope, path), texts: new Map([[path, {before: previous, after}]]), actions: [], at: now, open: true});
}

onDocumentWrite((path, before, after, options) => {
  if (applying > 0 || untrackedDepth > 0 || options.history === false) return;
  record(path, before, after);
});

// A document reloaded from disk: its old texts no longer apply.
onExternalChange((path) => {
  if (stacks.delete(path)) notify();
});

useProject.subscribe((state, previous) => {
  if (state.root !== previous.root) {
    clearHistory();
    clearStoryEdits();
  }
});

if (typeof window !== "undefined") {
  // A new gesture or another field starts a new step; holding the pointer keeps one.
  window.addEventListener("pointerdown", () => {
    pointerDown = true;
    seal();
  }, true);
  window.addEventListener("pointerup", () => (pointerDown = false), true);
  window.addEventListener("pointercancel", () => (pointerDown = false), true);
  window.addEventListener("focusin", seal, true);
}

/**
 * Runs one user action as one undo step: every document it writes, plus the
 * file actions it adds with `addFileAction`. Nested steps join the outer one.
 */
export async function historyStep<T>(scope: string, label: string, run: () => Promise<T> | T): Promise<T> {
  if (transaction) {
    transaction.depth += 1;
    try {
      return await run();
    } finally {
      transaction.depth -= 1;
    }
  }
  seal();
  const step: EditStep = {label, texts: new Map(), actions: [], at: Date.now(), open: false};
  transaction = {scope, step, depth: 0};
  try {
    return await run();
  } finally {
    transaction = null;
    for (const [path, change] of step.texts) if (change.before === change.after) step.texts.delete(path);
    if (step.texts.size > 0 || step.actions.length > 0) push(scope, step);
  }
}

/** Adds a file operation to the step being recorded (or records it as a step of its own). */
export function addFileAction(action: FileAction, fallback?: {scope: string; label: string}) {
  if (transaction) transaction.step.actions.push(action);
  else if (fallback) {
    seal();
    push(fallback.scope, {label: fallback.label, texts: new Map(), actions: [action], at: Date.now(), open: false});
  }
}

/** Runs `run` without recording its writes (an action passed to `addFileAction` covers them). */
export async function untracked<T>(run: () => Promise<T>): Promise<T> {
  untrackedDepth += 1;
  try {
    return await run();
  } finally {
    untrackedDepth -= 1;
  }
}

/**
 * Records a file the step changed outside the store (the CLI, a direct
 * write): `before` is its text read beforehand, null when it did not exist.
 * The store is brought up to date with the file on disk.
 */
export async function recordDiskChange(path: string, before: string | null) {
  const after = await fs.read(path).catch(() => null);
  const store = useProject.getState();
  const document = store.documents[path];
  if (after === null) store.forget(path);
  else if (!document) await store.loadText(path).catch(() => undefined);
  else if (document.text !== after) useProject.setState((state) => ({documents: {...state.documents, [path]: {...document, text: after, saved: after}}}));
  if (transaction && before !== after) addText(transaction.step, path, before, after);
}

/** The text of a file as the store or the disk has it now; null when it does not exist. */
export async function currentText(path: string): Promise<string | null> {
  const loaded = useProject.getState().documents[path]?.text;
  if (loaded !== undefined) return loaded;
  return fs.read(path).catch(() => null);
}

function textNow(path: string): string | null {
  return useProject.getState().documents[path]?.text ?? null;
}

async function writeTexts(step: EditStep, side: "before" | "after") {
  const store = useProject.getState();
  const root = store.root;
  for (const [path, change] of step.texts) {
    const text = change[side];
    if (text !== null) {
      store.setText(path, text, {immediate: true});
      continue;
    }
    // The step created this file: it goes to the project trash.
    store.forget(path);
    if (root && (await fs.stat(path).catch(() => null))?.exists) await fs.trash(path, root);
  }
}

/** Workspaces that confirm undo and redo with a toast. */
const toastScopes = new Set<string>();

function announce(scope: string, kind: "undone" | "redone", step: EditStep) {
  if (!toastScopes.has(scope)) return;
  toast(t(messages, kind === "undone" ? "history.undone" : "history.redone", {label: step.label}), {id: "edit-history", duration: 2500});
}

async function travel(scope: string, direction: "undo" | "redo"): Promise<boolean> {
  const value = scopes.get(scope);
  const from = direction === "undo" ? value?.undo : value?.redo;
  const step = from?.pop();
  if (!value || !step) return false;
  seal();
  const expected = direction === "undo" ? "after" : "before";
  const changed = [...step.texts].find(([path, change]) => textNow(path) !== change[expected]);
  if (changed) {
    // Edited since (elsewhere, or outside the Studio): leave that edit alone.
    notify();
    toast.error(t(messages, "history.conflict", {label: step.label, file: basename(changed[0])}), {id: "edit-history"});
    return false;
  }
  applying += 1;
  try {
    if (direction === "undo") {
      await writeTexts(step, "before");
      for (const action of [...step.actions].reverse()) await action.undo();
    } else {
      for (const action of step.actions) await action.redo();
      await writeTexts(step, "after");
    }
  } catch (error) {
    notify();
    toast.error(t(messages, "history.failed", {label: step.label, message: error instanceof Error ? error.message : String(error)}), {id: "edit-history"});
    return false;
  } finally {
    applying -= 1;
  }
  (direction === "undo" ? value.redo : value.undo).push(step);
  // Files came or went: list them again (and re-read the manifest, index and characters).
  if (step.actions.length > 0 || [...step.texts.values()].some((change) => change.before === null || change.after === null))
    await useProject.getState().reload();
  notify();
  announce(scope, direction === "undo" ? "undone" : "redone", step);
  return true;
}

export function undoEdit(scope: string): Promise<boolean> {
  return travel(scope, "undo");
}

export function redoEdit(scope: string): Promise<boolean> {
  return travel(scope, "redo");
}

export function canUndoEdit(scope: string): boolean {
  return (scopes.get(scope)?.undo.length ?? 0) > 0;
}

export function canRedoEdit(scope: string): boolean {
  return (scopes.get(scope)?.redo.length ?? 0) > 0;
}

/** When the step Undo would undo next was recorded (0: none). */
export function undoStepAt(scope: string): number {
  return scopes.get(scope)?.undo.last()?.at ?? 0;
}

/**
 * The change Undo would undo next in each history, for pointing someone to a
 * change made in another workspace (undo-hint.ts). A Story's text histories
 * are per file: each is listed under "story" with its path.
 */
export function recentEdits(): RecentEdit[] {
  const edits: RecentEdit[] = [];
  for (const [scope, value] of scopes) {
    const last = value.undo.last();
    if (last) edits.push({scope, label: last.label, at: last.at});
  }
  for (const [path, value] of stacks) {
    const last = value.undo.last();
    if (last) edits.push({scope: "story", label: basename(path), at: last.at, path});
  }
  return edits;
}

export function nextUndoLabel(scope: string): string | null {
  return scopes.get(scope)?.undo.last()?.label ?? null;
}

export function nextRedoLabel(scope: string): string | null {
  return scopes.get(scope)?.redo.last()?.label ?? null;
}

/** For a toast's Undo button: undoes the step only while it is still the latest. */
export function undoLatest(scope: string, label: string) {
  if (nextUndoLabel(scope) === label) void undoEdit(scope);
  else toast(t(messages, "history.useShortcut", {keys: shortcutKeys("mod+z").join("+")}), {id: "edit-history"});
}

/**
 * Makes `scope` the history that records document writes until the returned
 * function is called (`useEditHistory` does this while its component is
 * mounted). The innermost scope entered records.
 */
export function enterEditScope(scope: string, options: {toasts?: boolean; describe?: (path: string) => string | undefined} = {}): () => void {
  activeScopes.push(scope);
  if (options.toasts !== false) toastScopes.add(scope);
  else toastScopes.delete(scope);
  describers.set(scope, (path) => options.describe?.(path));
  return () => {
    const at = activeScopes.lastIndexOf(scope);
    if (at >= 0) activeScopes.splice(at, 1);
    seal();
  };
}

export interface EditHistoryOptions {
  /** Palette group of the commands. */
  group?: string;
  /** Names a step recorded from a lone write (defaults to the file name). */
  describe?: (path: string) => string | undefined;
  /** Confirm undo and redo with a toast naming the step (default true). */
  toasts?: boolean;
  /**
   * An editor with its own history (a clip, a screen layout) that Undo and
   * Redo try first; `undo`/`redo` return false to fall through to this one.
   */
  editor?: {canUndo(): boolean; canRedo(): boolean; undo(): boolean; redo(): boolean};
}

export interface EditHistoryHandle {
  canUndo: boolean;
  canRedo: boolean;
  /** What Undo would undo, for the button's tooltip. */
  undoLabel: string | null;
  redoLabel: string | null;
  undo(): void;
  redo(): void;
}

/**
 * Makes `scope` the history that records this workspace's writes while the
 * calling component is mounted, and binds Undo (mod+z) and Redo (mod+shift+z,
 * mod+y) to it. Text fields keep their own undo: these keys are not taken
 * while one has focus.
 */
export function useEditHistory(scope: string, options: EditHistoryOptions = {}): EditHistoryHandle {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const locale = useLocale((state) => state.locale);

  useEffect(
    () => enterEditScope(scope, {toasts: optionsRef.current.toasts, describe: (path) => optionsRef.current.describe?.(path)}),
    [scope],
  );

  useSyncExternalStore(subscribeHistory, () => version);
  const editor = () => optionsRef.current.editor;
  const ready = () => (editor()?.canUndo() ?? false) || canUndoEdit(scope);
  const readyRedo = () => (editor()?.canRedo() ?? false) || canRedoEdit(scope);
  const runUndo = () => {
    if (!editor()?.undo()) void undoEdit(scope);
  };
  const runRedo = () => {
    if (!editor()?.redo()) void redoEdit(scope);
  };

  useRegisterCommands(() => {
    const group = optionsRef.current.group;
    return [
      {id: `${scope}.history.undo`, title: t(messages, "history.undo"), icon: Undo2, group, shortcut: "mod+z", enabled: ready, run: runUndo},
      {id: `${scope}.history.redo`, title: t(messages, "history.redo"), icon: Redo2, group, shortcut: "mod+shift+z", enabled: readyRedo, run: runRedo},
      {id: `${scope}.history.redoAlt`, title: t(messages, "history.redo"), shortcut: "mod+y", hidden: true, enabled: readyRedo, run: runRedo},
    ];
  }, [scope, locale, options.group]);

  const editorFirst = editor();
  return {
    canUndo: ready(),
    canRedo: readyRedo(),
    undoLabel: editorFirst?.canUndo() ? null : nextUndoLabel(scope),
    redoLabel: editorFirst?.canRedo() ? null : nextRedoLabel(scope),
    undo: runUndo,
    redo: runRedo,
  };
}

/** The Undo/Redo state of a workspace history, for buttons away from where `useEditHistory` runs. */
export function useHistoryHandle(scope: string): EditHistoryHandle {
  useSyncExternalStore(subscribeHistory, () => version);
  return {
    canUndo: canUndoEdit(scope),
    canRedo: canRedoEdit(scope),
    undoLabel: nextUndoLabel(scope),
    redoLabel: nextRedoLabel(scope),
    undo: () => void undoEdit(scope),
    redo: () => void redoEdit(scope),
  };
}

// Vite HMR keeps module state; reset listeners when this module reloads.
if (import.meta.hot) import.meta.hot.dispose(() => (listeners = new Set()));
