import {create} from "zustand";
import type {RouteMode} from "@/lib/flow/graph";

// Flow's view state, shared by the canvas, the outline and the side panel.
// None of it is project data: positions live in .prismatix-studio/flow.json,
// everything else resets with the session.

export type Selection =
  | {type: "scene"; id: string}
  | {type: "edge"; id: string}
  | {type: "chapter"; id: string}
  | {type: "label"; id: string};

export type SideTab = "inspector" | "variables" | "endings" | "problems";

export type FlowDialog =
  | {kind: "newScene"; chapterId?: string | null; after?: string | null; id?: string}
  | {kind: "newChapter"}
  | {kind: "split"; sceneId: string; label: string}
  | {kind: "deleteEdge"; edgeId: string}
  | {kind: "deleteScene"; sceneId: string}
  | {kind: "createIndex"};

interface FlowUiState {
  selection: Selection | null;
  route: RouteMode;
  showLabels: boolean;
  expanded: Set<string>;
  search: string;
  character: string | null;
  variable: string | null;
  tab: SideTab;
  outlineOpen: boolean;
  panelOpen: boolean;
  dialog: FlowDialog | null;
  /** The canvas centres on this node when it changes. */
  focus: {id: string; nonce: number} | null;
  /** The canvas runs these on request (set by the canvas when mounted). */
  canvas: {fit(): void; autoLayout(): void; zoomIn(): void; zoomOut(): void} | null;
  searchFocus: number;

  select(selection: Selection | null): void;
  setRoute(route: RouteMode): void;
  toggleLabels(): void;
  toggleExpanded(id: string): void;
  setSearch(search: string): void;
  setCharacter(character: string | null): void;
  setVariable(variable: string | null): void;
  setTab(tab: SideTab): void;
  setOutlineOpen(open: boolean): void;
  setPanelOpen(open: boolean): void;
  openDialog(dialog: FlowDialog | null): void;
  focusNode(id: string): void;
  requestSearch(): void;
}

export const useFlowUi = create<FlowUiState>((set) => ({
  selection: null,
  route: "off",
  showLabels: false,
  expanded: new Set(),
  search: "",
  character: null,
  variable: null,
  tab: "inspector",
  outlineOpen: true,
  panelOpen: true,
  dialog: null,
  focus: null,
  canvas: null,
  searchFocus: 0,

  select: (selection) => set({selection}),
  setRoute: (route) => set({route}),
  toggleLabels: () => set((state) => ({showLabels: !state.showLabels, expanded: new Set()})),
  toggleExpanded: (id) => set((state) => {
    const expanded = new Set(state.expanded);
    if (expanded.has(id)) expanded.delete(id);
    else expanded.add(id);
    return {expanded};
  }),
  setSearch: (search) => set({search}),
  setCharacter: (character) => set({character}),
  setVariable: (variable) => set({variable}),
  setTab: (tab) => set({tab}),
  setOutlineOpen: (outlineOpen) => set({outlineOpen}),
  setPanelOpen: (panelOpen) => set({panelOpen}),
  openDialog: (dialog) => set({dialog}),
  focusNode: (id) => set({focus: {id, nonce: Date.now() + Math.random()}}),
  requestSearch: () => set((state) => ({searchFocus: state.searchFocus + 1})),
}));

/** A scene node is shown with its label rows. */
export function isExpanded(state: {showLabels: boolean; expanded: Set<string>}, id: string): boolean {
  return state.showLabels ? !state.expanded.has(id) : state.expanded.has(id);
}
