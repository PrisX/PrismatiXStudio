import {create} from "zustand";
import {hudStatePaths, type HudState} from "./hud-states.ts";
import type {JsonValue, StudioDocument, StudioNode} from "./model.ts";

// The open screen's editing state: the layout document with its undo
// history, the selection, and canvas preferences. Files on disk stay the
// truth: the workspace writes .studio.json and the generated .tsx after each
// committed change, and reloads the document when the file changes outside.

export interface CanvasSettings {
  grid: number;
  showGrid: boolean;
  snapGrid: boolean;
  snapObjects: boolean;
  rulers: boolean;
  /** design: every node, bindings as {placeholders}; data: sample Player data. */
  preview: "design" | "data";
  /** checker | dark | light | an absolute image path from the project. */
  background: string;
  /** Show hover or pressed styling on the hovered button. */
  interaction: "none" | "hover" | "pressed" | "disabled";
  /** Outline every node, not just the hovered one. */
  outlines: boolean;
}

const settingsKey = "prismatix.screens.canvas";

/** The author's choice of sample data (lib/screens/mock.ts SampleOptions, before the project fills it in). */
export interface SampleChoice {
  /** A project locale; unset: the project's default language. */
  language?: string;
  names: "short" | "long";
  choices: 2 | 3 | 4;
  /** Save slots and gallery items show the project's pictures. */
  pictures: boolean;
  /** Story variables shown at a value of the author's (by name) instead of their starting value. */
  variables?: Record<string, JsonValue>;
}

function initialSettings(): CanvasSettings {
  const fallback: CanvasSettings = {grid: 8, showGrid: false, snapGrid: false, snapObjects: true, rulers: true, preview: "design", background: "checker", interaction: "none", outlines: false};
  try {
    const stored = JSON.parse(localStorage.getItem(settingsKey) ?? "null") as Partial<CanvasSettings> | null;
    return {...fallback, ...stored, background: stored?.background && !stored.background.includes("/") ? stored.background : "checker"};
  } catch {
    return fallback;
  }
}

const historyLimit = 200;

export interface EditorState {
  /** Absolute path of the screen's source file. */
  path: string | null;
  doc: StudioDocument | null;
  /** False for hand-written screens shown from their compiled tree. */
  editable: boolean;
  past: StudioDocument[];
  future: StudioDocument[];
  /** Bumped on every committed change; the workspace saves when it moves. */
  revision: number;
  selection: string[];
  hover: string | null;
  /** The group the canvas has entered (double-click); clicks select its children. */
  scope: string | null;
  settings: CanvasSettings;
  /** Per-path overrides of the preview data. */
  mockOverrides: Record<string, JsonValue>;
  /** How the sample data is filled in (for the session): language, name length, options, save pictures. */
  sample: SampleChoice;
  /** The HUD state previewed on each screen (by path), for the session. */
  hudStates: Record<string, HudState>;
  /** The canvas shows where a click goes. */
  clickView: boolean;
  /**
   * Focus mode: work on one top-level layer. Everything outside it is dimmed
   * and out of reach; `previous` is the HUD state to go back to.
   */
  focus: {id: string; previous: HudState | null} | null;
  /** What made the last change to the document (a band warning follows edits, not undo). */
  cause: "edit" | "undo" | "redo" | "external" | "load";
  gesture: StudioDocument | null;
  coalesce: {key: string; at: number} | null;

  load(path: string, doc: StudioDocument | null, editable: boolean): void;
  /** The file changed outside: take it as a new history step. */
  external(doc: StudioDocument): void;
  update(change: (doc: StudioDocument) => StudioDocument, options?: {coalesce?: string; select?: string[]}): void;
  begin(): void;
  live(change: (doc: StudioDocument) => StudioDocument): void;
  end(): void;
  cancel(): void;
  undo(): void;
  redo(): void;
  select(ids: string[], mode?: "replace" | "add" | "toggle"): void;
  /** What to select when the screen at `path` opens next (a control just added to a place). */
  selectOnOpen(path: string, ids: string[]): void;
  setHover(id: string | null): void;
  setScope(id: string | null): void;
  setSettings(patch: Partial<CanvasSettings>): void;
  setMock(path: string, value: JsonValue | undefined): void;
  setSample(patch: Partial<SampleChoice>): void;
  /** Previews `state` on the screen at `path`; the state's data replaces overrides of it. */
  setHudState(path: string, state: HudState): void;
  setClickView(on: boolean): void;
  setFocus(focus: EditorState["focus"]): void;
  close(): void;
}

function existing(doc: StudioDocument, ids: string[]): string[] {
  const all = new Set<string>();
  const visit = (nodes: StudioNode[]) => {
    for (const node of nodes) {
      all.add(node.id);
      visit(node.children);
    }
  };
  visit(doc.nodes);
  return ids.filter((id) => all.has(id));
}

let pendingSelection: {path: string; ids: string[]} | null = null;

export const useScreenEditor = create<EditorState>((set, get) => ({
  path: null,
  doc: null,
  editable: false,
  past: [],
  future: [],
  revision: 0,
  selection: [],
  hover: null,
  scope: null,
  settings: initialSettings(),
  mockOverrides: {},
  sample: {names: "short", choices: 3, pictures: true},
  hudStates: {},
  clickView: false,
  focus: null,
  cause: "load",
  gesture: null,
  coalesce: null,

  load(path, doc, editable) {
    const same = get().path === path;
    const focus = get().focus;
    const pending = pendingSelection?.path === path && doc ? existing(doc, pendingSelection.ids) : null;
    if (doc && pendingSelection?.path === path) pendingSelection = null;
    set({
      path, doc, editable, past: same ? get().past : [], future: same ? get().future : [], gesture: null, coalesce: null,
      selection: pending ?? (same && doc ? existing(doc, get().selection) : []), scope: same && focus ? focus.id : null, hover: null,
      focus: same ? focus : null, cause: "load",
    });
  },

  selectOnOpen(path, ids) {
    pendingSelection = {path, ids};
  },

  external(doc) {
    const current = get().doc;
    set({
      doc, past: current ? [...get().past, current].slice(-historyLimit) : get().past, future: [],
      selection: existing(doc, get().selection), cause: "external",
    });
  },

  update(change, options) {
    const current = get().doc;
    if (!current || !get().editable) return;
    const next = change(current);
    if (next === current) {
      if (options?.select) set({selection: options.select});
      return;
    }
    const now = Date.now();
    const coalesce = get().coalesce;
    const merge = options?.coalesce && coalesce?.key === options.coalesce && now - coalesce.at < 800;
    set((state) => ({
      doc: next,
      past: merge ? state.past : [...state.past, current].slice(-historyLimit),
      future: [],
      revision: state.revision + 1,
      cause: "edit",
      coalesce: options?.coalesce ? {key: options.coalesce, at: now} : null,
      ...(options?.select ? {selection: options.select} : {selection: existing(next, state.selection)}),
    }));
  },

  begin() {
    const doc = get().doc;
    if (doc && get().editable) set({gesture: doc, coalesce: null});
  },

  live(change) {
    const {doc, gesture} = get();
    if (!doc || !gesture) return;
    set({doc: change(gesture)});
  },

  end() {
    const {doc, gesture} = get();
    if (!gesture || !doc) return;
    if (doc === gesture) {
      set({gesture: null});
      return;
    }
    set((state) => ({gesture: null, past: [...state.past, gesture].slice(-historyLimit), future: [], revision: state.revision + 1, cause: "edit"}));
  },

  cancel() {
    const gesture = get().gesture;
    if (gesture) set({doc: gesture, gesture: null});
  },

  undo() {
    const {past, doc} = get();
    if (!doc || past.length === 0 || !get().editable) return;
    const previous = past[past.length - 1]!;
    set((state) => ({doc: previous, past: past.slice(0, -1), future: [doc, ...state.future], revision: state.revision + 1, selection: existing(previous, state.selection), coalesce: null, cause: "undo"}));
  },

  redo() {
    const {future, doc} = get();
    if (!doc || future.length === 0 || !get().editable) return;
    const next = future[0]!;
    set((state) => ({doc: next, future: future.slice(1), past: [...state.past, doc], revision: state.revision + 1, selection: existing(next, state.selection), coalesce: null, cause: "redo"}));
  },

  select(ids, mode = "replace") {
    const current = get().selection;
    if (mode === "replace") set({selection: ids});
    else if (mode === "add") set({selection: [...new Set([...current, ...ids])]});
    else {
      const next = new Set(current);
      for (const id of ids) {
        if (next.has(id)) next.delete(id);
        else next.add(id);
      }
      set({selection: [...next]});
    }
  },

  setHover: (hover) => {
    if (get().hover !== hover) set({hover});
  },
  // In focus mode the focused layer is the outermost group the canvas works in.
  setScope: (scope) => set({scope: scope ?? get().focus?.id ?? null}),

  setSettings(patch) {
    const settings = {...get().settings, ...patch};
    set({settings});
    try {
      localStorage.setItem(settingsKey, JSON.stringify({...settings, background: settings.background.includes("/") ? "checker" : settings.background}));
    } catch {
      // Preferences are a convenience.
    }
  },

  setMock(path, value) {
    const next = {...get().mockOverrides};
    if (value === undefined) delete next[path];
    else next[path] = value;
    set({mockOverrides: next});
  },

  setSample: (patch) => set({sample: {...get().sample, ...patch}}),

  setHudState(path, state) {
    const overrides = {...get().mockOverrides};
    for (const key of hudStatePaths) delete overrides[key];
    set({hudStates: {...get().hudStates, [path]: state}, mockOverrides: overrides});
  },

  setClickView: (clickView) => set({clickView}),
  setFocus: (focus) => set({focus, scope: focus?.id ?? null}),

  close: () => set({path: null, doc: null, editable: false, past: [], future: [], selection: [], hover: null, scope: null, focus: null, gesture: null}),
}));

// The clipboard holds node trees; pasting gives them new ids.
let clipboard: StudioNode[] = [];
export const screenClipboard = {
  get: () => clipboard,
  set: (nodes: StudioNode[]) => {
    clipboard = structuredClone(nodes);
    try {
      void navigator.clipboard?.writeText(JSON.stringify({format: "PrismatiXStudioNodes", nodes}));
    } catch {
      // The system clipboard is optional; the in-app one still works.
    }
  },
};
