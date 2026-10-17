import {create} from "zustand";
import type {RouteMode} from "@/lib/flow/graph";
import type {Point} from "@/lib/flow/layout";
import type {ConnectionKind} from "@/lib/flow/story-edit";

// Flow's view state, shared by the canvas, the outline and the side panel.
// None of it is project data: positions live in .prismatix-studio/flow.json,
// everything else resets with the session.

export type Selection =
  | {type: "scene"; id: string}
  | {type: "edge"; id: string}
  | {type: "chapter"; id: string}
  | {type: "label"; id: string};

/**
 * Waiting for a click on the canvas: the scene (or label) to connect to, or
 * the new target of an edge. Esc or a click on the empty canvas cancels.
 */
export type Picking =
  | {kind: "connect"; connection: ConnectionKind; source: string}
  | {kind: "retarget"; edgeId: string};

export type SideTab = "inspector" | "variables" | "endings" | "problems";

export type FlowDialog =
  | {
    kind: "newScene"; chapterId?: string | null; after?: string | null; id?: string;
    /** Where the new scene goes on the canvas. */
    at?: Point;
    /** Jump to it from here (a connection dropped on the empty canvas). */
    connectFrom?: {sceneId: string; section?: string | null};
  }
  | {kind: "newChapter"}
  | {kind: "split"; sceneId: string; label: string}
  | {kind: "deleteEdge"; edgeId: string}
  | {kind: "deleteScene"; sceneId: string}
  | {kind: "deleteScenes"; sceneIds: string[]}
  | {kind: "createIndex"};

interface FlowUiState {
  /** What the inspector shows (with several nodes selected: the one clicked last). */
  selection: Selection | null;
  /** Every scene (or label, without a story index) selected on the canvas. */
  group: ReadonlySet<string>;
  /** The scene or chapter whose title is being edited on the canvas (F2). */
  renaming: {type: "scene" | "chapter"; id: string} | null;
  picking: Picking | null;
  /** Scenes copied with Ctrl+C; Ctrl+V places copies of them. */
  clipboard: string[];
  /** Canvas positions for scenes about to appear (new, duplicated, pasted). */
  placements: ReadonlyMap<string, Point>;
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
  /** Several scenes or labels at once; `primary` is the one the inspector shows. */
  selectNodes(type: "scene" | "label", ids: Iterable<string>, primary?: string | null): void;
  rename(target: {type: "scene" | "chapter"; id: string} | null): void;
  pick(picking: Picking | null): void;
  place(placements: ReadonlyMap<string, Point>): void;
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
  group: new Set(),
  renaming: null,
  picking: null,
  clipboard: [],
  placements: new Map(),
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

  select: (selection) => set({
    selection,
    group: selection && (selection.type === "scene" || selection.type === "label") ? new Set([selection.id]) : new Set(),
  }),
  selectNodes: (type, ids, primary) => set((state) => {
    const group = new Set(ids);
    const keep = state.selection && state.selection.type === type && group.has(state.selection.id) ? state.selection.id : null;
    const id = primary && group.has(primary) ? primary : keep ?? group.values().next().value ?? null;
    // An edge or a chapter stays selected when no node is.
    const selection = id ? {type, id} : state.selection?.type === "scene" || state.selection?.type === "label" ? null : state.selection;
    return {group, selection};
  }),
  rename: (renaming) => set({renaming}),
  pick: (picking) => set({picking}),
  place: (placements) => set((state) => ({placements: new Map([...state.placements, ...placements])})),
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
