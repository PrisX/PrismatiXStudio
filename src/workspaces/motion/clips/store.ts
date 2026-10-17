import {create} from "zustand";
import {useProject} from "@/lib/project/store";
import {durationSeconds, parseMotion, sameTime, serializeMotion, type MotionDoc, type MotionProperty} from "@/lib/motion/model";

// The open .pxmotion clip: the parsed document (the file text stays the
// truth; every commit writes it back through the project store), selection,
// playhead and an undo history.

export interface KeyRef {
  layer: string;
  property: MotionProperty;
  /** Authored time (seconds or ticks). */
  time: number;
}

export interface ClipboardKey {
  property: MotionProperty;
  layer: string;
  /** Authored offset from the earliest copied key. */
  offset: number;
  key: MotionDoc["tracks"][number]["keys"][number];
}

interface ClipState {
  path: string | null;
  doc: MotionDoc | null;
  parseError: string | null;
  /** Text last read or written, to tell our writes from outside edits. */
  text: string | null;
  past: MotionDoc[];
  future: MotionDoc[];
  lastGroup: string | null;
  lastCommitAt: number;
  selectedLayer: string | null;
  selectedKeys: KeyRef[];
  selectedMarker: string | null;
  expanded: Record<string, boolean>;
  /** The property row the author last touched; K keys it. */
  activeProperty: {layer: string; property: MotionProperty} | null;
  /** Playhead in clip seconds. */
  time: number;
  playing: boolean;
  speed: number;
  /** Preview loops even when the clip does not. */
  loopPreview: boolean;
  /** Timeline pixels per second. */
  zoom: number;
  snap: boolean;
  clipboard: ClipboardKey[];

  load(path: string, text: string): void;
  sync(text: string): void;
  close(): void;
  commit(next: MotionDoc, group?: string): void;
  undo(): void;
  redo(): void;
  setTime(seconds: number): void;
  setPlaying(playing: boolean): void;
  setSpeed(speed: number): void;
  selectLayer(id: string | null): void;
  setSelectedKeys(keys: KeyRef[]): void;
  selectMarker(id: string | null): void;
  toggleExpanded(id: string, value?: boolean): void;
  set(patch: Partial<Pick<ClipState, "zoom" | "snap" | "loopPreview" | "clipboard" | "activeProperty">>): void;
}

const historyLimit = 200;

export const useClip = create<ClipState>((set, get) => ({
  path: null,
  doc: null,
  parseError: null,
  text: null,
  past: [],
  future: [],
  lastGroup: null,
  lastCommitAt: 0,
  selectedLayer: null,
  selectedKeys: [],
  selectedMarker: null,
  expanded: {},
  activeProperty: null,
  time: 0,
  playing: false,
  speed: 1,
  loopPreview: true,
  zoom: 160,
  snap: true,
  clipboard: [],

  load(path, text) {
    const parsed = parseMotion(text);
    const same = get().path === path;
    set({
      path,
      doc: parsed.doc,
      parseError: parsed.error ?? null,
      text,
      past: same ? get().past : [],
      future: same ? get().future : [],
      lastGroup: null,
      ...(same ? {} : {
        selectedLayer: parsed.doc?.layers[0]?.id ?? null,
        selectedKeys: [],
        selectedMarker: null,
        expanded: parsed.doc?.layers[0] ? {[parsed.doc.layers[0].id]: true} : {},
        activeProperty: null,
        time: 0,
        playing: false,
      }),
    });
  },

  sync(text) {
    if (text === get().text) return;
    const parsed = parseMotion(text);
    const current = get().doc;
    set({
      text,
      doc: parsed.doc,
      parseError: parsed.error ?? null,
      ...(current && parsed.doc ? {past: [...get().past, current].slice(-historyLimit), future: []} : {}),
      lastGroup: null,
    });
  },

  close() {
    set({path: null, doc: null, text: null, parseError: null, past: [], future: [], playing: false, selectedKeys: [], selectedMarker: null});
  },

  commit(next, group) {
    const {doc, path, lastGroup, lastCommitAt} = get();
    if (!path || !doc) return;
    const now = Date.now();
    // A drag (its group names the gesture) stays one step however long it is held.
    const coalesce = group !== undefined && group === lastGroup && (now - lastCommitAt < 1500 || /drag-\d+$/u.test(group));
    const text = serializeMotion(next);
    set((state) => ({
      doc: next,
      text,
      past: coalesce ? state.past : [...state.past, doc].slice(-historyLimit),
      future: [],
      lastGroup: group ?? null,
      lastCommitAt: now,
      time: Math.min(state.time, durationSeconds(next)),
    }));
    useProject.getState().setText(path, text, {history: false});
  },

  undo() {
    const {past, doc, path} = get();
    const previous = past[past.length - 1];
    if (!previous || !doc || !path) return;
    const text = serializeMotion(previous);
    set((state) => ({doc: previous, text, past: state.past.slice(0, -1), future: [doc, ...state.future], lastGroup: null}));
    useProject.getState().setText(path, text, {history: false});
  },

  redo() {
    const {future, doc, path} = get();
    const next = future[0];
    if (!next || !doc || !path) return;
    const text = serializeMotion(next);
    set((state) => ({doc: next, text, past: [...state.past, doc], future: state.future.slice(1), lastGroup: null}));
    useProject.getState().setText(path, text, {history: false});
  },

  setTime(seconds) {
    const doc = get().doc;
    const limit = doc ? durationSeconds(doc) : 0;
    set({time: Math.min(limit, Math.max(0, Number.isFinite(seconds) ? seconds : 0))});
  },
  setPlaying(playing) {
    const {doc, time} = get();
    if (playing && doc && time >= durationSeconds(doc) - 1e-6 && get().speed > 0) set({time: 0});
    set({playing});
  },
  setSpeed(speed) {
    set({speed});
  },
  selectLayer(id) {
    set({selectedLayer: id});
  },
  setSelectedKeys(keys) {
    set({selectedKeys: keys, ...(keys.length > 0 ? {selectedMarker: null} : {})});
  },
  selectMarker(id) {
    set({selectedMarker: id, ...(id ? {selectedKeys: []} : {})});
  },
  toggleExpanded(id, value) {
    set((state) => ({expanded: {...state.expanded, [id]: value ?? !state.expanded[id]}}));
  },
  set(patch) {
    set(patch);
  },
}));

export function isKeySelected(selected: readonly KeyRef[], layer: string, property: MotionProperty, time: number): boolean {
  return selected.some((key) => key.layer === layer && key.property === property && sameTime(key.time, time));
}
