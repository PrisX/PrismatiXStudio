import {create} from "zustand";
import {useProject} from "@/lib/project/store";
import {performanceDocument, readPerformanceDocument, serializePerformance, type Performance} from "@/lib/story/performances";
import {useMotionUi} from "../state";
import {commitEdit, redoEdit, undoEdit, type EditHistoryState} from "./model";

// The project performance open in the editor: the file's text stays the
// truth (every edit writes it back through the project store, which saves
// it, so the file list, the watchers and the Story's compile all see it),
// with the editor's own undo history, as the clip editor keeps one.

interface PerformanceEditorState {
  /** The file (absolute) and as prismatix.json lists it. */
  path: string | null;
  rel: string | null;
  doc: Performance | null;
  /** The file does not read as a performance (its problem says why). */
  unreadable: boolean;
  /** Text last read or written, to tell our writes from outside edits. */
  text: string | null;
  history: EditHistoryState<Performance> | null;
  selectedStep: number | null;
  load(path: string, rel: string, text: string): void;
  sync(text: string): void;
  close(): void;
  commit(next: Performance, group?: string): void;
  undo(): void;
  redo(): void;
  selectStep(index: number | null): void;
}

function write(path: string, doc: Performance): string {
  const text = serializePerformance(performanceDocument(doc));
  useProject.getState().setText(path, text, {history: false});
  return text;
}

const clampSelection = (index: number | null, doc: Performance | null) =>
  index === null || !doc || doc.steps.length === 0 ? null : Math.min(index, doc.steps.length - 1);

export const usePerformanceEditor = create<PerformanceEditorState>((set, get) => ({
  path: null,
  rel: null,
  doc: null,
  unreadable: false,
  text: null,
  history: null,
  selectedStep: null,

  load(path, rel, text) {
    const doc = readPerformanceDocument(text, rel);
    const same = get().path === path;
    set({
      path, rel, text, doc, unreadable: doc === null,
      history: doc ? (same && get().history ? {...get().history!, present: doc} : {present: doc, past: [], future: [], group: null, at: 0}) : null,
      selectedStep: same ? clampSelection(get().selectedStep, doc) : null,
    });
  },

  sync(text) {
    const {text: known, path, rel, history} = get();
    if (!path || text === known) return;
    const doc = readPerformanceDocument(text, rel ?? undefined);
    // Changed elsewhere: what it was becomes a step back.
    set({text, doc, unreadable: doc === null,
      history: doc ? (history ? {present: doc, past: [...history.past, history.present], future: [], group: null, at: 0} : {present: doc, past: [], future: [], group: null, at: 0}) : history,
      selectedStep: clampSelection(get().selectedStep, doc)});
  },

  close() {
    set({path: null, rel: null, doc: null, unreadable: false, text: null, history: null, selectedStep: null});
  },

  commit(next, group) {
    const {path, history} = get();
    if (!path || !history) return;
    const updated = commitEdit(history, next, group, Date.now());
    if (updated === history) return;
    set({doc: next, history: updated, text: write(path, next), selectedStep: clampSelection(get().selectedStep, next)});
  },

  undo() {
    const {path, history} = get();
    if (!path || !history || history.past.length === 0) return;
    const updated = undoEdit(history);
    set({doc: updated.present, history: updated, text: write(path, updated.present), selectedStep: clampSelection(get().selectedStep, updated.present)});
  },

  redo() {
    const {path, history} = get();
    if (!path || !history || history.future.length === 0) return;
    const updated = redoEdit(history);
    set({doc: updated.present, history: updated, text: write(path, updated.present), selectedStep: clampSelection(get().selectedStep, updated.present)});
  },

  selectStep(index) {
    set({selectedStep: index});
  },
}));

const onScreen = () => useMotionUi.getState().section === "performances" && usePerformanceEditor.getState().doc !== null;

/** Undo and Redo in Performances: the open performance's own steps first (the Motion history takes files made and removed). */
export const performanceEditor = {
  canUndo: () => onScreen() && (usePerformanceEditor.getState().history?.past.length ?? 0) > 0,
  canRedo: () => onScreen() && (usePerformanceEditor.getState().history?.future.length ?? 0) > 0,
  undo: () => {
    if (!performanceEditor.canUndo()) return false;
    usePerformanceEditor.getState().undo();
    return true;
  },
  redo: () => {
    if (!performanceEditor.canRedo()) return false;
    usePerformanceEditor.getState().redo();
    return true;
  },
};
