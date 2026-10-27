import {create} from "zustand";
import type {Point} from "@/lib/gameflow/model";

// Screen flow's view state, shared by the canvas and the inspector. None of it
// is project data: positions live in .prismatix-studio/gameflow.json.

export type Selection = {type: "node"; id: string} | {type: "edge"; id: string};

/** Waiting for a click on a node: the new destination of an edge (or of a row with no edge yet). */
export interface Picking {
  source: string;
  handle: string;
}

export interface NewScreenRequest {
  /** Where the node goes on the canvas. */
  at?: Point;
  /** Point this row at the new screen (a connection dropped on the empty canvas). */
  connect?: {source: string; handle: string; label: string};
  splash?: boolean;
  route?: string;
  starter?: "menu" | "overlay" | "splash" | "blank";
}

interface GameflowUiState {
  selection: Selection | null;
  picking: Picking | null;
  /** Positions for nodes about to appear (a new screen placed by hand). */
  placements: ReadonlyMap<string, Point>;
  panelOpen: boolean;
  newScreen: NewScreenRequest | null;
  focus: {id: string; nonce: number} | null;
  canvas: {fit(): void; autoLayout(): void; zoomIn(): void; zoomOut(): void} | null;

  select(selection: Selection | null): void;
  pick(picking: Picking | null): void;
  place(id: string, point: Point): void;
  forget(id: string): void;
  setPanelOpen(open: boolean): void;
  openNewScreen(request: NewScreenRequest | null): void;
  focusNode(id: string): void;
}

export const useGameflowUi = create<GameflowUiState>((set) => ({
  selection: null,
  picking: null,
  placements: new Map(),
  panelOpen: true,
  newScreen: null,
  focus: null,
  canvas: null,

  select: (selection) => set({selection}),
  pick: (picking) => set({picking}),
  place: (id, point) => set((state) => ({placements: new Map([...state.placements, [id, point]])})),
  forget: (id) => set((state) => {
    const placements = new Map(state.placements);
    placements.delete(id);
    return {placements};
  }),
  setPanelOpen: (panelOpen) => set({panelOpen}),
  openNewScreen: (newScreen) => set({newScreen}),
  focusNode: (id) => set({focus: {id, nonce: Date.now() + Math.random()}}),
}));
