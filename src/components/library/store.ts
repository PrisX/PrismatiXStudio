import {create} from "zustand";
import type {Category} from "@/lib/library/catalog";
import type {StyleId} from "@/lib/library/styles";

// Whether the preset library is open, and where it opens. Kept apart from
// the dialog so any part of the Studio can open it without loading it.

export interface OpenLibraryOptions {
  /** The category to show first (all categories when absent). */
  category?: Category | null;
  /** Only this style. */
  style?: StyleId | null;
  /** Text typed into the search. */
  query?: string;
  /** Edit history the additions are recorded in (default: the item's own workspace). */
  scope?: string;
}

interface LibraryState {
  open: boolean;
  category: Category | null;
  style: StyleId | null;
  query: string;
  scope: string | undefined;
  /** Bumped on every openLibrary call, so the dialog resets its selection. */
  nonce: number;
  show(options?: OpenLibraryOptions): void;
  close(): void;
  setCategory(category: Category | null): void;
  setStyle(style: StyleId | null): void;
  setQuery(query: string): void;
}

export const useLibrary = create<LibraryState>((set) => ({
  open: false,
  category: null,
  style: null,
  query: "",
  scope: undefined,
  nonce: 0,
  show: (options = {}) => set((state) => ({
    open: true, category: options.category ?? null, style: options.style ?? null, query: options.query ?? "", scope: options.scope, nonce: state.nonce + 1,
  })),
  close: () => set({open: false}),
  setCategory: (category) => set({category}),
  setStyle: (style) => set({style}),
  setQuery: (query) => set({query}),
}));

/**
 * Opens the preset library (範本庫). Call it from anywhere: a toolbar
 * button, a menu, a command. In Screens, `openLibrary({category: "pieces"})`
 * starts at the UI parts, which insert into the screen being edited.
 */
export function openLibrary(options: OpenLibraryOptions = {}) {
  useLibrary.getState().show(options);
}
