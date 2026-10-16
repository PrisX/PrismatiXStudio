import {create} from "zustand";
import {findPattern} from "@/lib/story/editor-ops";
import {settle, useEditor} from "./controller";

// Find and replace: the query is shared by the find bar, the block rows (which
// highlight matches) and the all-scenes results list.

interface FindState {
  open: boolean;
  scope: "scene" | "all";
  showReplace: boolean;
  query: string;
  replacement: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
  /** Index of the current match in this scene. */
  active: number;
  focusNonce: number;
}

export const useFind = create<FindState>(() => ({
  open: false,
  scope: "scene",
  showReplace: false,
  query: "",
  replacement: "",
  caseSensitive: false,
  wholeWord: false,
  regex: false,
  active: 0,
  focusNonce: 0,
}));

/** Source mode opens CodeMirror's own search panel instead of the find bar. */
let sourceSearch: ((replace: boolean) => void) | null = null;
export function setSourceSearch(handler: ((replace: boolean) => void) | null) {
  sourceSearch = handler;
}

export function openFind(options: {scope?: "scene" | "all"; replace?: boolean} = {}) {
  const scope = options.scope ?? "scene";
  if (scope === "scene" && useEditor.getState().mode === "source" && sourceSearch) {
    sourceSearch(options.replace ?? false);
    return;
  }
  settle();
  const selected = window.getSelection()?.toString().trim();
  useFind.setState((state) => ({
    open: true,
    scope,
    showReplace: options.replace ?? state.showReplace,
    query: selected && !selected.includes("\n") && selected.length < 80 ? selected : state.query,
    focusNonce: state.focusNonce + 1,
  }));
}

export function closeFind() {
  useFind.setState({open: false});
}

export function useHighlight(): RegExp | null {
  return useFind((state) => {
    if (!state.open || !state.query) return null;
    return cachedPattern(state.query, state.caseSensitive, state.wholeWord, state.regex);
  });
}

let patternCache: {key: string; value: RegExp | null} | null = null;
function cachedPattern(query: string, caseSensitive: boolean, wholeWord: boolean, regex: boolean): RegExp | null {
  const key = `${query}|${caseSensitive}|${wholeWord}|${regex}`;
  if (patternCache?.key === key) return patternCache.value;
  const value = findPattern(query, {caseSensitive, wholeWord, regex});
  patternCache = {key, value};
  return value;
}
