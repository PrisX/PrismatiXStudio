import {create} from "zustand";

export type WorkspaceId =
  | "story"
  | "flow"
  | "cast"
  | "assets"
  | "screens"
  | "gameflow"
  | "motion"
  | "play"
  | "ship"
  | "extensions"
  | "project";

/** A place in the project another workspace asks to show. */
export interface Reveal {
  workspace: WorkspaceId;
  /** Absolute file path. */
  path?: string;
  line?: number;
  label?: string;
  /** Workspace-specific item id (character alias, asset path, screen route...). */
  item?: string;
  /** Changes on every request, so the same target can be revealed twice. */
  nonce: number;
}

interface NavState {
  workspace: WorkspaceId;
  reveal: Reveal | null;
  paletteOpen: boolean;
  go(workspace: WorkspaceId): void;
  show(target: Omit<Reveal, "nonce">): void;
  setPaletteOpen(open: boolean): void;
}

export const useNav = create<NavState>((set) => ({
  workspace: "story",
  reveal: null,
  paletteOpen: false,
  go: (workspace) => set({workspace}),
  show: (target) => set({workspace: target.workspace, reveal: {...target, nonce: Date.now() + Math.random()}}),
  setPaletteOpen: (paletteOpen) => set({paletteOpen}),
}));
