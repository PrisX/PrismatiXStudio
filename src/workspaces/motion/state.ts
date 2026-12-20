import {create} from "zustand";

// Which part of the Motion workspace is on screen. Kept outside the
// component so switching workspaces and back returns to the same place.

export type MotionSection = "clips" | "actions" | "transitions" | "effects" | "timelines" | "performances";
export type ActionsTab = "act" | "move" | "show";
export type TransitionsTab = "transition" | "flash" | "shake" | "tone" | "camera";

interface MotionUiState {
  section: MotionSection;
  actionsTab: ActionsTab;
  transitionsTab: TransitionsTab;
  /** Absolute paths of the open file per file-backed section. */
  clip: string | null;
  effect: string | null;
  timeline: string | null;
  /** The performance on screen in Performances: `stock:name`, `file:Story/…pxperform`, or `name:impact` (a project one by that name, else the stock one). */
  performance: string | null;
  /** A section asked (from the sidebar) to show its "new file" dialog. */
  creating: MotionSection | null;
  setCreating(section: MotionSection | null): void;
  setSection(section: MotionSection): void;
  setActionsTab(tab: ActionsTab): void;
  setTransitionsTab(tab: TransitionsTab): void;
  openClip(path: string | null): void;
  openEffect(path: string | null): void;
  openTimeline(path: string | null): void;
  openPerformance(key: string | null): void;
}

export const useMotionUi = create<MotionUiState>((set) => ({
  section: "clips",
  actionsTab: "act",
  transitionsTab: "transition",
  clip: null,
  effect: null,
  timeline: null,
  performance: null,
  creating: null,
  setCreating: (creating) => set({creating}),
  setSection: (section) => set({section}),
  setActionsTab: (actionsTab) => set({actionsTab, section: "actions"}),
  setTransitionsTab: (transitionsTab) => set({transitionsTab, section: "transitions"}),
  openClip: (clip) => set({clip, section: "clips"}),
  openEffect: (effect) => set({effect, section: "effects"}),
  openTimeline: (timeline) => set({timeline, section: "timelines"}),
  openPerformance: (performance) => set({performance, section: "performances"}),
}));
