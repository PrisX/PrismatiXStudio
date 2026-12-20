import {useClip} from "./clips/store";
import {useMotionUi} from "./state";
import {performanceEditor, usePerformanceEditor} from "./performances/store";
import {canRedoEdit, canUndoEdit, nextRedoLabel, nextUndoLabel, redoEdit, undoEdit, type EditHistoryHandle} from "@/lib/project/history";
import {useHistoryHandle} from "@/lib/project/history";

// Undo in Motion: in Clips, the open clip's own history first (keys, layers,
// drags), in Performances the open performance's (steps, names, times);
// then the workspace's, which records the effect and timeline editors and
// files made, copied or deleted here.

export const motionHistory = "motion";

export const clipEditor = {
  canUndo: () => useMotionUi.getState().section === "clips" && useClip.getState().doc !== null && useClip.getState().past.length > 0,
  canRedo: () => useMotionUi.getState().section === "clips" && useClip.getState().doc !== null && useClip.getState().future.length > 0,
  undo: () => {
    if (!clipEditor.canUndo()) return false;
    useClip.getState().undo();
    return true;
  },
  redo: () => {
    if (!clipEditor.canRedo()) return false;
    useClip.getState().redo();
    return true;
  },
};

/** The open clip's or performance's own history, whichever section is on screen. */
export const motionEditor = {
  canUndo: () => clipEditor.canUndo() || performanceEditor.canUndo(),
  canRedo: () => clipEditor.canRedo() || performanceEditor.canRedo(),
  undo: () => clipEditor.undo() || performanceEditor.undo(),
  redo: () => clipEditor.redo() || performanceEditor.redo(),
};

/** The Undo/Redo state for a Motion toolbar. */
export function useMotionHistory(): EditHistoryHandle {
  useHistoryHandle(motionHistory);
  useClip((state) => `${state.doc !== null}|${state.past.length}|${state.future.length}`);
  usePerformanceEditor((state) => `${state.doc !== null}|${state.history?.past.length ?? 0}|${state.history?.future.length ?? 0}`);
  useMotionUi((state) => state.section);
  const clipFirst = {undo: motionEditor.canUndo(), redo: motionEditor.canRedo()};
  return {
    canUndo: clipFirst.undo || canUndoEdit(motionHistory),
    canRedo: clipFirst.redo || canRedoEdit(motionHistory),
    undoLabel: clipFirst.undo ? null : nextUndoLabel(motionHistory),
    redoLabel: clipFirst.redo ? null : nextRedoLabel(motionHistory),
    undo: () => {
      if (!motionEditor.undo()) void undoEdit(motionHistory);
    },
    redo: () => {
      if (!motionEditor.redo()) void redoEdit(motionHistory);
    },
  };
}
