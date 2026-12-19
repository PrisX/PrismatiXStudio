import {create} from "zustand";
import type {WorkspaceId} from "./workspace-tiers";

export type {WorkspaceId};

/** A place in the project another workspace asks to show. */
export interface Reveal {
  workspace: WorkspaceId;
  /** Absolute file path. */
  path?: string;
  line?: number;
  label?: string;
  /** Story: start editing the row there (a command opens its first setting, such as the image picker). */
  edit?: boolean;
  /** Workspace-specific item id (character alias, asset path, screen route...). */
  item?: string;
  /** Play's console: the entry to scroll to and mark (lib/play.ts showPlayConsole). */
  entry?: number;
  /** Screens: the element a finding names, for one without a TSX line (lib/screens/diagnostic-element.ts). */
  element?: {name?: string; index?: number};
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
