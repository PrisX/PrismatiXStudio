import {create} from "zustand";
import type {StagePosition} from "@/lib/story/staging";

// What the Cast workspace is looking at. This is view state only (which
// character, which tab); the characters themselves live in their files.

export type CastTab = "expressions" | "layers" | "variants" | "usage";
export type CastSort = "order" | "name" | "lines" | "expressions";
export type ThumbSize = "s" | "m" | "l";

export interface CastUi {
  /** Absolute path of the open character, or null for the overview. */
  selected: string | null;
  /** Expression index in the open character. */
  expression: number | null;
  /** Other expressions selected together with `expression` (Ctrl/Shift-click). */
  multi: number[];
  tab: CastTab;
  overviewView: "grid" | "list";
  sort: CastSort;
  thumb: ThumbSize;
  query: string;
  expressionQuery: string;
  /** Absolute path of the portrait open in the layer editor. */
  portrait: string | null;
  layer: number | null;
  hiddenLayers: number[];
  /** Where the mini stage shows the character (one of the nine positions). */
  stagePosition: StagePosition;
  stageBackground: string | undefined;
  /** Dialogs opened by commands. */
  newCharacterOpen: boolean;
  bulkOpen: boolean;
  set(partial: Partial<Omit<CastUi, "set" | "open" | "selectExpression">>): void;
  open(path: string | null, expression?: number | null): void;
  selectExpression(index: number | null, mode?: "replace" | "toggle" | "range"): void;
}

export const useCastUi = create<CastUi>((set, get) => ({
  selected: null,
  expression: null,
  multi: [],
  tab: "expressions",
  overviewView: "grid",
  sort: "order",
  thumb: "m",
  query: "",
  expressionQuery: "",
  portrait: null,
  layer: null,
  hiddenLayers: [],
  stagePosition: "center",
  stageBackground: undefined,
  newCharacterOpen: false,
  bulkOpen: false,
  set: (partial) => set(partial),
  open: (path, expression = null) => {
    if (get().selected === path) {
      set({expression, multi: []});
      return;
    }
    set({selected: path, expression, multi: [], portrait: null, layer: null, hiddenLayers: [], expressionQuery: ""});
  },
  selectExpression: (index, mode = "replace") => {
    const {expression, multi} = get();
    if (index === null) {
      set({expression: null, multi: []});
      return;
    }
    if (mode === "toggle" && expression !== null) {
      const all = new Set([expression, ...multi]);
      if (all.has(index)) all.delete(index);
      else all.add(index);
      const list = [...all];
      set({expression: list.includes(index) ? index : list[0] ?? null, multi: list.filter((item) => item !== (list.includes(index) ? index : list[0]))});
      return;
    }
    if (mode === "range" && expression !== null) {
      const [from, to] = expression < index ? [expression, index] : [index, expression];
      const range: number[] = [];
      for (let at = from; at <= to; at += 1) if (at !== index) range.push(at);
      set({expression: index, multi: range});
      return;
    }
    set({expression: index, multi: []});
  },
}));

export function selectedIndexes(ui: Pick<CastUi, "expression" | "multi">): number[] {
  return ui.expression === null ? [] : [...new Set([ui.expression, ...ui.multi])].sort((a, b) => a - b);
}
