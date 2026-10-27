import {create} from "zustand";
import {useNav, type WorkspaceId} from "@/lib/nav";
import {useWorkspaceMode} from "@/lib/workspace-mode";
import {inMode} from "@/lib/workspace-tiers";

// Help surfaces: the keyboard cheatsheet and the guided tour. The tour walks
// the workspaces in pipeline order, spotlighting one part of the window per
// step; steps whose target is not on screen are skipped, and so are the
// workspaces the Simple mode hides.

export interface TourStep {
  /** Message keys are `tour.<id>.title` and `tour.<id>.body`. */
  id: "welcome" | "rail" | "story" | "flow" | "cast" | "assets" | "screens" | "gameflow" | "motion" | "play" | "ship" | "palette" | "validation" | "help";
  /** `[data-tour="…"]` to spotlight; none centres the card. */
  target?: string;
  /** Workspace to show first. */
  workspace?: WorkspaceId;
  /** Where the card sits: beside the target, or inside it (large areas). */
  placement?: "right" | "bottom" | "inside";
}

export const tourSteps: TourStep[] = [
  {id: "welcome"},
  {id: "rail", target: "rail", placement: "right"},
  {id: "story", workspace: "story", target: "workspace", placement: "inside"},
  {id: "flow", workspace: "flow", target: "workspace", placement: "inside"},
  {id: "cast", workspace: "cast", target: "workspace", placement: "inside"},
  {id: "assets", workspace: "assets", target: "workspace", placement: "inside"},
  {id: "screens", workspace: "screens", target: "workspace", placement: "inside"},
  {id: "gameflow", workspace: "gameflow", target: "workspace", placement: "inside"},
  {id: "motion", workspace: "motion", target: "workspace", placement: "inside"},
  {id: "play", target: "play", placement: "bottom"},
  {id: "ship", workspace: "ship", target: "workspace", placement: "inside"},
  {id: "palette", target: "palette", placement: "bottom"},
  {id: "validation", target: "validation", placement: "bottom"},
  {id: "help", target: "help", placement: "bottom"},
];

const seenKey = "prismatix.tour";

export function tourOffered(): boolean {
  try {
    return localStorage.getItem(seenKey) !== null;
  } catch {
    return true;
  }
}

export function markTourOffered() {
  try {
    localStorage.setItem(seenKey, "offered");
  } catch {
    // Offered again next time; harmless.
  }
}

interface HelpState {
  cheatsheetOpen: boolean;
  /** The steps of the tour that is running: tourSteps minus the workspaces the mode hides. */
  steps: TourStep[];
  /** Index into `steps` while the tour runs. */
  step: number | null;
  /** Workspace to return to when the tour ends. */
  returnTo: WorkspaceId | null;
  setCheatsheetOpen(open: boolean): void;
  startTour(): void;
  goTo(step: number): void;
  endTour(): void;
}

export const useHelp = create<HelpState>((set, get) => ({
  cheatsheetOpen: false,
  steps: tourSteps,
  step: null,
  returnTo: null,
  setCheatsheetOpen(open) {
    set({cheatsheetOpen: open});
  },
  startTour() {
    markTourOffered();
    useNav.getState().setPaletteOpen(false);
    const mode = useWorkspaceMode.getState().mode;
    set({
      cheatsheetOpen: false,
      steps: tourSteps.filter((step) => !step.workspace || inMode(step.workspace, mode)),
      step: 0,
      returnTo: useNav.getState().workspace,
    });
  },
  goTo(step) {
    if (step < 0) return;
    if (step >= get().steps.length) {
      get().endTour();
      return;
    }
    const workspace = get().steps[step]!.workspace;
    if (workspace && useNav.getState().workspace !== workspace) useNav.getState().go(workspace);
    set({step});
  },
  endTour() {
    const {returnTo} = get();
    if (returnTo && useNav.getState().workspace !== returnTo) useNav.getState().go(returnTo);
    set({step: null, returnTo: null});
  },
}));
