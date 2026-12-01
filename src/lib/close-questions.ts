import {create} from "zustand";
import type {WorkKind} from "@/lib/running-work";

// The one "close anyway?" question on screen (components/shell/SaveGuard.tsx
// draws it): edits that could not be saved, or work that closing would stop.
// Closing the window, closing the project and opening another all ask
// through here. Only one question shows at a time: a new one settles the one
// before it as "no" (stay), so no caller waits forever and no flag stays set.

export type CloseQuestion = {question: "unsaved"; unsaved: number} | {question: "running"; running: WorkKind[]};

interface CloseAskState {
  question: "unsaved" | "running";
  unsaved: number;
  running: WorkKind[];
  /** Saves before leaving are running (the notice at the bottom). */
  saving: boolean;
  /** Answers the question on screen; null when none is. */
  answer: ((close: boolean) => void) | null;
}

export const useCloseAsk = create<CloseAskState>(() => ({question: "unsaved", unsaved: 0, running: [], saving: false, answer: null}));

/** How many places can draw the question (0 while the app is replaced by its crash screen). */
let surfaces = 0;

export function questionSurfaceMounted(): () => void {
  surfaces += 1;
  return () => {
    surfaces -= 1;
    // Gone mid-question (the app crashed): the question counts as "stay".
    if (surfaces === 0) useCloseAsk.getState().answer?.(false);
  };
}

/**
 * Shows `question` and resolves the author's answer (true: go ahead). A
 * question already on screen is settled as "no" first. With nothing on
 * screen to ask, resolves `fallback`.
 */
export function askClose(question: CloseQuestion, fallback = true): Promise<boolean> {
  if (surfaces === 0) return Promise.resolve(fallback);
  useCloseAsk.getState().answer?.(false);
  return new Promise((resolve) => {
    const answer = (close: boolean) => {
      if (useCloseAsk.getState().answer === answer) useCloseAsk.setState({answer: null});
      resolve(close);
    };
    useCloseAsk.setState({...question, answer} as Partial<CloseAskState>);
  });
}
