import {create} from "zustand";
import type {LibraryCategory, MediaKind} from "@/lib/assets/classify";

// View state of the Assets workspace (what is shown, how, and what is
// selected). Kept in a module store so it survives switching workspaces.

export type HealthView = "unused" | "missing" | "conflicts" | "large";

export type Collection =
  | {type: "all"}
  | {type: "category"; category: LibraryCategory; group?: string}
  | {type: "folder"; rel: string}
  | {type: "tag"; tag: string}
  | {type: "catalog"}
  | {type: "health"; view: HealthView};

export type SortKey = "name" | "modified" | "size" | "type" | "usage" | "dimensions";

export type ViewMode = "grid" | "list";

/** Selection keys: absolute file paths, or `dir:` + project-relative folder. */
export const folderKey = (rel: string) => `dir:${rel}`;
export const isFolderKey = (key: string) => key.startsWith("dir:");
export const folderOfKey = (key: string) => key.slice(4);

interface AssetsUiState {
  collection: Collection;
  view: ViewMode;
  tileSize: number;
  query: string;
  kinds: MediaKind[];
  /** Extension asset types (qualified ids) the browser is filtered to. */
  types: string[];
  sort: {key: SortKey; dir: 1 | -1};
  flatten: boolean;
  showIncluded: boolean;
  selected: Set<string>;
  anchor: string | null;
  focus: string | null;
  expanded: Set<string>;
  /** Bumped to ask the browser to scroll `focus` into view. */
  scrollNonce: number;

  setCollection(collection: Collection): void;
  setView(view: ViewMode): void;
  setTileSize(size: number): void;
  setQuery(query: string): void;
  toggleKind(kind: MediaKind): void;
  toggleType(type: string): void;
  clearKinds(): void;
  setSort(key: SortKey): void;
  setFlatten(value: boolean): void;
  setShowIncluded(value: boolean): void;
  select(keys: string[], options?: {anchor?: string | null; focus?: string | null; scroll?: boolean}): void;
  toggleExpanded(rel: string, open?: boolean): void;
  expandTo(rel: string): void;
}

function stored<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(`prismatix.assets.${key}`);
    return value === null ? fallback : (JSON.parse(value) as T);
  } catch {
    return fallback;
  }
}

function store(key: string, value: unknown) {
  try {
    localStorage.setItem(`prismatix.assets.${key}`, JSON.stringify(value));
  } catch {
    // Preferences are a convenience.
  }
}

export const useAssetsUi = create<AssetsUiState>((set, get) => ({
  collection: {type: "all"},
  view: stored<ViewMode>("view", "grid"),
  tileSize: stored("tileSize", 148),
  query: "",
  kinds: [],
  types: [],
  sort: stored("sort", {key: "name", dir: 1}),
  flatten: false,
  showIncluded: false,
  selected: new Set(),
  anchor: null,
  focus: null,
  expanded: new Set(stored<string[]>("expanded", ["Assets"])),
  scrollNonce: 0,

  setCollection(collection) {
    set({collection, selected: new Set(), anchor: null, focus: null});
  },
  setView(view) {
    store("view", view);
    set({view, scrollNonce: get().scrollNonce + 1});
  },
  setTileSize(tileSize) {
    store("tileSize", tileSize);
    set({tileSize});
  },
  setQuery(query) {
    set({query});
  },
  toggleKind(kind) {
    const kinds = get().kinds.includes(kind) ? get().kinds.filter((item) => item !== kind) : [...get().kinds, kind];
    set({kinds});
  },
  toggleType(type) {
    const types = get().types.includes(type) ? get().types.filter((item) => item !== type) : [...get().types, type];
    set({types});
  },
  clearKinds() {
    set({kinds: [], types: []});
  },
  setSort(key) {
    const current = get().sort;
    const sort = {key, dir: current.key === key ? (current.dir === 1 ? -1 : 1) : (key === "modified" || key === "size" || key === "usage" ? -1 : 1)} as const;
    store("sort", sort);
    set({sort});
  },
  setFlatten(flatten) {
    set({flatten});
  },
  setShowIncluded(showIncluded) {
    set({showIncluded});
  },
  select(keys, options = {}) {
    const last = keys.at(-1) ?? null;
    set((state) => ({
      selected: new Set(keys),
      anchor: options.anchor !== undefined ? options.anchor : last,
      focus: options.focus !== undefined ? options.focus : last,
      scrollNonce: options.scroll ? state.scrollNonce + 1 : state.scrollNonce,
    }));
  },
  toggleExpanded(rel, open) {
    const expanded = new Set(get().expanded);
    const next = open ?? !expanded.has(rel);
    if (next) expanded.add(rel);
    else expanded.delete(rel);
    store("expanded", [...expanded]);
    set({expanded});
  },
  expandTo(rel) {
    const expanded = new Set(get().expanded);
    const parts = rel.split("/");
    for (let index = 1; index <= parts.length; index += 1) expanded.add(parts.slice(0, index).join("/"));
    store("expanded", [...expanded]);
    set({expanded});
  },
}));

export function sameCollection(a: Collection, b: Collection): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
