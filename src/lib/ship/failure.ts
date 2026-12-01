import {create} from "zustand";
import {useTasks} from "./tasks";
import {deriveStages, stages, type StageId} from "./pipeline";

// Whether the last export (Ship) failed: the title bar's problem pill says so
// instead of "no problems" until a later run of that step succeeds or the
// project closes.

export const useShipFailure = create<{failed: boolean; stage: StageId | null; set(failed: boolean, stage?: StageId | null): void}>((set) => ({
  failed: false,
  stage: null,
  set: (failed, stage = null) => set({failed, stage: failed ? stage : null}),
}));

/** The first failed export step, from the tasks (null when none failed). */
export function failedStage(tasks: Parameters<typeof deriveStages>[0]): StageId | null {
  const views = deriveStages(tasks);
  return stages.find((stage) => views[stage].status === "failed") ?? null;
}

useTasks.subscribe((state, previous) => {
  if (state.tasks === previous.tasks) return;
  const stage = failedStage(state.tasks);
  const current = useShipFailure.getState();
  if ((stage !== null) !== current.failed || stage !== current.stage) useShipFailure.getState().set(stage !== null, stage);
});
