import {create} from "zustand";
import {t} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {isTauri} from "@/lib/host/native";
import {basename, useProject} from "@/lib/project/store";
import {taskKind, type WorkKind} from "@/lib/running-work";
import {useTasks, type Task} from "@/lib/ship/tasks";

// Long work in the background: CLI tasks (build, pack, release…) and asset
// imports. What finished stays in a short history (Recent tasks in the
// status bar), across project switches; the latest run of each task alone
// lives in lib/ship/tasks.ts and is cleared with its project. While work
// runs the taskbar (Windows) or Dock (macOS) shows its progress, and work
// that ends while the window is in the background says so with a system
// notification.

export type ActivityKind = WorkKind | "import";
export type Outcome = "success" | "failed" | "cancelled";

export interface FinishedWork {
  id: string;
  kind: ActivityKind;
  outcome: Outcome;
  startedAt: number;
  endedAt: number;
  /** The project it ran for. */
  project: string | null;
  /** The command, for tasks (`prismatix build …`). */
  detail?: string;
}

interface Running {
  kind: ActivityKind;
  startedAt: number;
  /** 0..1, or null when unknown. */
  progress: number | null;
}

export const maxHistory = 20;
/** Work shorter than this does not notify; the author has barely looked away. */
export const notifyAfterMs = 4000;

export const useActivity = create<{history: FinishedWork[]; running: Record<string, Running>}>(() => ({history: [], running: {}}));

/** The tasks that just finished: running in `before`, finished (or gone with a result) in `after`. */
export function finishedTasks(before: Record<string, Task>, after: Record<string, Task>): Task[] {
  return Object.values(after).filter((task) => task.status !== "running" && before[task.key]?.status === "running" && task.endedAt !== null);
}

/** The taskbar's state for what is running: nothing, a share done, or busy without a share. */
export function overallProgress(running: readonly {progress: number | null}[]): {status: "none" | "normal" | "indeterminate"; progress?: number} {
  if (running.length === 0) return {status: "none"};
  if (running.some((item) => item.progress === null)) return {status: "indeterminate"};
  const share = running.reduce((sum, item) => sum + (item.progress ?? 0), 0) / running.length;
  return {status: "normal", progress: Math.max(0, Math.min(100, Math.round(share * 100)))};
}

/** Whether finished work earns a system notification. */
export function shouldNotify(work: Pick<FinishedWork, "startedAt" | "endedAt" | "kind">, focused: boolean): boolean {
  return !focused && work.endedAt - work.startedAt >= notifyAfterMs && work.kind !== "task";
}

function projectName(): string | null {
  const {root, manifest} = useProject.getState();
  return root ? manifest?.name ?? basename(root) : null;
}

function record(work: FinishedWork) {
  useActivity.setState((state) => ({history: [work, ...state.history].slice(0, maxHistory)}));
  const focused = typeof document === "undefined" ? true : document.hasFocus() && document.visibilityState === "visible";
  if (shouldNotify(work, focused)) void notify(work);
}

export function workLabel(kind: ActivityKind): string {
  return t(appBasics, `work.${kind}` as "work.build");
}

async function notify(work: FinishedWork) {
  const title = t(appBasics, `notice.${work.outcome}`, {task: workLabel(work.kind)});
  const body = work.project ?? "";
  if (isTauri()) {
    const {invoke} = await import("@tauri-apps/api/core");
    await invoke("notify", {title, body}).catch(() => undefined);
    const {getCurrentWindow} = await import("@tauri-apps/api/window");
    // Flashes the taskbar button (Windows) or bounces the Dock icon once (macOS).
    await getCurrentWindow().requestUserAttention(2).catch(() => undefined);
    return;
  }
  if (typeof Notification === "undefined") return;
  if (Notification.permission === "default") await Notification.requestPermission().catch(() => undefined);
  if (Notification.permission === "granted") new Notification(title, {body});
}

// Imports and other work the page runs itself ---------------------------------------

let counter = 0;

/** Starts tracking work; returns its id for `progressWork` and `endWork`. */
export function beginWork(kind: ActivityKind): string {
  const id = `work-${++counter}`;
  useActivity.setState((state) => ({running: {...state.running, [id]: {kind, startedAt: Date.now(), progress: 0}}}));
  return id;
}

export function progressWork(id: string, progress: number | null) {
  useActivity.setState((state) => {
    const work = state.running[id];
    return work ? {running: {...state.running, [id]: {...work, progress}}} : state;
  });
}

export function endWork(id: string, outcome: Outcome) {
  const work = useActivity.getState().running[id];
  if (!work) return;
  useActivity.setState((state) => {
    const running = {...state.running};
    delete running[id];
    return {running};
  });
  record({id, kind: work.kind, outcome, startedAt: work.startedAt, endedAt: Date.now(), project: projectName()});
}

// CLI tasks ----------------------------------------------------------------------------

let installed = false;

/** Follows the CLI tasks and the taskbar for the page's life (App mounts it once). */
export function followActivity(): () => void {
  if (installed) return () => undefined;
  installed = true;
  // The project each task ran for: opening another cancels what runs, after the switch.
  const projects = new Map<string, string | null>();
  const stopTasks = useTasks.subscribe((state, previous) => {
    for (const task of Object.values(state.tasks)) {
      const id = `${task.key}@${task.startedAt}`;
      if (task.status === "running" && !projects.has(id)) projects.set(id, projectName());
    }
    for (const task of finishedTasks(previous.tasks, state.tasks)) {
      const id = `${task.key}@${task.startedAt}`;
      record({
        id, kind: taskKind(task.args), outcome: task.status === "success" ? "success" : task.status === "cancelled" ? "cancelled" : "failed",
        startedAt: task.startedAt, endedAt: task.endedAt ?? Date.now(), project: projects.get(id) ?? projectName(), detail: `prismatix ${task.args.join(" ")}`,
      });
      projects.delete(id);
    }
  });
  let last = "";
  const update = () => {
    const tasks = Object.values(useTasks.getState().tasks).filter((task) => task.status === "running")
      .map((task) => ({progress: task.progress?.total ? (task.progress.current ?? 0) / task.progress.total : null}));
    const own = Object.values(useActivity.getState().running);
    const state = overallProgress([...tasks, ...own]);
    const key = `${state.status}:${state.progress ?? ""}`;
    if (key === last) return;
    last = key;
    void showTaskbarProgress(state);
  };
  const stopProgress = useTasks.subscribe(update);
  const stopOwn = useActivity.subscribe(update);
  return () => {
    installed = false;
    stopTasks();
    stopProgress();
    stopOwn();
  };
}

async function showTaskbarProgress(state: ReturnType<typeof overallProgress>) {
  if (!isTauri()) return;
  const {getCurrentWindow, ProgressBarStatus} = await import("@tauri-apps/api/window");
  const status = state.status === "none" ? ProgressBarStatus.None : state.status === "indeterminate" ? ProgressBarStatus.Indeterminate : ProgressBarStatus.Normal;
  await getCurrentWindow().setProgressBar({status, progress: state.progress}).catch(() => undefined);
}
