import {create} from "zustand";
import {cli, on, type CliRecord} from "@/lib/host/bridge";
import {LineSplitter} from "@/lib/play/console";
import {requireEngine} from "@/lib/engine-missing";
import {requireTrust} from "@/lib/project/trust";
import {useProject} from "@/lib/project/store";

// Long CLI commands (build, pack, release, test, patches) run as tasks: the
// process streams its output through the bridge, every NDJSON line becomes a
// record (progress, diagnostics, the final result), and the task stays in
// this store while the author moves between workspaces.

export interface TaskLine {
  stream: "stdout" | "stderr" | "studio";
  text: string;
  at: number;
  record?: CliRecord;
}

export interface TaskProgress {
  phase: string;
  current?: number;
  total?: number;
  bytes?: number;
  message: string;
  done?: boolean;
}

export type TaskStatus = "running" | "success" | "failed" | "cancelled";

export interface Task {
  key: string;
  args: string[];
  processId: string | null;
  status: TaskStatus;
  startedAt: number;
  endedAt: number | null;
  exitCode: number | null;
  lines: TaskLine[];
  /** Errors and warnings, in order. */
  diagnostics: CliRecord[];
  progress: TaskProgress | null;
  /** The last JSON object that is not progress or a diagnostic (`{"released":true,...}`). */
  result: Record<string, unknown> | null;
  /** All of stdout, for commands that print pretty JSON (`ids`). */
  stdout: string;
  error: string | null;
  /** The step the run said it entered, and when (a `create` run: "template", then "install"). */
  phase?: {name: string; at: number};
}

interface TaskState {
  tasks: Record<string, Task>;
  /** Starts `prismatix <args>`; resolves when it exits. */
  run(key: string, args: string[], options?: {projectRoot?: string; cwd?: string}): Promise<Task>;
  cancel(key: string): Promise<void>;
  clear(key: string): void;
}

const maxLines = 6000;
const maxStdout = 4 * 1024 * 1024;
const splitter = new LineSplitter();
const byProcess = new Map<string, string>();
const waiting = new Map<string, (task: Task) => void>();
/** Tasks whose process exited before `cli.run` answered (very short commands). */
const finishedEarly = new Map<string, Task>();

function isProgress(record: CliRecord): boolean {
  return record.event === "progress";
}

/** The JSON object printed last on stdout, also when it spans several lines. */
export function trailingJson(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    const value = JSON.parse(trimmed) as unknown;
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // Several values or text around them.
  }
  const lines = trimmed.split(/\r?\n/u);
  for (let start = lines.length - 1; start >= 0; start -= 1) {
    if (!lines[start]!.startsWith("{")) continue;
    try {
      const value = JSON.parse(lines.slice(start).join("\n")) as unknown;
      if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
    } catch {
      // Keep looking further up.
    }
  }
  return null;
}

function absorb(task: Task, stream: "stdout" | "stderr", lines: string[]): Task {
  if (lines.length === 0) return task;
  const next: Task = {...task, lines: task.lines.slice(), diagnostics: task.diagnostics.slice()};
  const now = Date.now();
  for (const text of lines) {
    if (text.trim() === "") continue;
    let record: CliRecord | undefined;
    const trimmed = text.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        record = JSON.parse(trimmed) as CliRecord;
      } catch {
        record = undefined;
      }
    }
    next.lines.push({stream, text, at: now, record});
    if (!record) continue;
    // A warning sent among the progress records (publish web's size warnings) is a warning, not the step.
    if (isProgress(record) && record.severity !== "warning" && record.severity !== "error") {
      next.progress = {
        phase: String(record.phase ?? ""), current: record.current as number | undefined, total: record.total as number | undefined,
        bytes: record.bytes as number | undefined, message: String(record.message ?? ""), done: record.done as boolean | undefined,
      };
    } else if (record.severity === "error" || record.severity === "warning") next.diagnostics.push(record);
    else if (!record.severity && !record.protocolVersion && !("event" in record)) next.result = record as Record<string, unknown>;
  }
  if (next.lines.length > maxLines) next.lines = next.lines.slice(next.lines.length - maxLines);
  return next;
}

export const useTasks = create<TaskState>((set, get) => ({
  tasks: {},

  async run(key, args, options = {}) {
    // The open project's code may not run yet (it is not trusted), or it has no engine: one line or the dialog says so, and nothing runs.
    if (options.projectRoot && options.projectRoot === useProject.getState().root && (!requireTrust(() => void get().run(key, args, options)) || !await requireEngine())) {
      return {
        key, args, processId: null, status: "cancelled", startedAt: Date.now(), endedAt: Date.now(), exitCode: null,
        lines: [], diagnostics: [], progress: null, result: null, stdout: "", error: null,
      };
    }
    const existing = get().tasks[key];
    if (existing?.status === "running") await get().cancel(key);
    const task: Task = {
      key, args, processId: null, status: "running", startedAt: Date.now(), endedAt: null, exitCode: null,
      lines: [{stream: "studio", text: `$ prismatix ${args.join(" ")}`, at: Date.now()}],
      diagnostics: [], progress: null, result: null, stdout: "", error: null,
    };
    set((state) => ({tasks: {...state.tasks, [key]: task}}));
    try {
      const {id} = await cli.run(args, {projectRoot: options.projectRoot, cwd: options.cwd, label: `task:${key}`});
      const early = finishedEarly.get(id);
      if (early) {
        finishedEarly.delete(id);
        return early;
      }
      if (!byProcess.has(id)) {
        byProcess.set(id, key);
        set((state) => ({tasks: {...state.tasks, [key]: {...state.tasks[key]!, processId: id}}}));
      }
      // Cancelled before the process was known: cancel() had nothing to stop yet.
      if (get().tasks[key]?.status === "cancelled") void cli.kill(id).catch(() => undefined);
      return await new Promise<Task>((resolve) => waiting.set(id, resolve));
    } catch (error) {
      const failed: Task = {...get().tasks[key]!, status: "failed", endedAt: Date.now(), error: (error as Error).message};
      set((state) => ({tasks: {...state.tasks, [key]: failed}}));
      return failed;
    }
  },

  async cancel(key) {
    const task = get().tasks[key];
    if (!task || task.status !== "running") return;
    set((state) => ({tasks: {...state.tasks, [key]: {...task, status: "cancelled"}}}));
    if (task.processId) await cli.kill(task.processId).catch(() => undefined);
  },

  clear(key) {
    set((state) => {
      const tasks = {...state.tasks};
      delete tasks[key];
      return {tasks};
    });
  },
}));

// The start event names the task, so output that arrives before `cli.run`
// answers is not lost.
on<{id: string; label?: string}>("proc.start", (event) => {
  if (!event.label?.startsWith("task:")) return;
  const key = event.label.slice(5);
  const task = useTasks.getState().tasks[key];
  if (!task || task.status !== "running" || task.processId) return;
  byProcess.set(event.id, key);
  useTasks.setState((state) => ({tasks: {...state.tasks, [key]: {...task, processId: event.id}}}));
});

on<{id: string; stream: "stdout" | "stderr"; chunk: string}>("proc.output", (event) => {
  const key = byProcess.get(event.id);
  if (!key) return;
  const lines = splitter.push(`${event.id}:${event.stream}`, event.chunk);
  useTasks.setState((state) => {
    const task = state.tasks[key];
    if (!task || task.processId !== event.id) return state;
    const updated = absorb(task, event.stream, lines);
    if (event.stream === "stdout" && updated.stdout.length < maxStdout) updated.stdout = task.stdout + event.chunk;
    return {tasks: {...state.tasks, [key]: updated}};
  });
});

on<{id: string; phase: string; at: number}>("proc.phase", (event) => {
  const key = byProcess.get(event.id);
  if (!key) return;
  useTasks.setState((state) => {
    const task = state.tasks[key];
    if (!task || task.processId !== event.id) return state;
    return {tasks: {...state.tasks, [key]: {...task, phase: {name: event.phase, at: event.at}}}};
  });
});

on<{id: string; code: number | null}>("proc.exit", (event) => {
  const key = byProcess.get(event.id);
  if (!key) return;
  byProcess.delete(event.id);
  let finished: Task | undefined;
  useTasks.setState((state) => {
    const task = state.tasks[key];
    if (!task || task.processId !== event.id) return state;
    let updated = absorb(task, "stdout", splitter.flush(`${event.id}:stdout`));
    updated = absorb(updated, "stderr", splitter.flush(`${event.id}:stderr`));
    const result = updated.result ?? trailingJson(updated.stdout);
    finished = {
      ...updated,
      result,
      processId: null,
      exitCode: event.code,
      endedAt: Date.now(),
      status: task.status === "cancelled" ? "cancelled" : event.code === 0 ? "success" : "failed",
    };
    return {tasks: {...state.tasks, [key]: finished}};
  });
  const resolve = waiting.get(event.id);
  waiting.delete(event.id);
  if (resolve && finished) resolve(finished);
  else if (finished) finishedEarly.set(event.id, finished);
});

/** Runs a short CLI command to completion and returns its JSON result. */
export async function execJson(args: string[], projectRoot?: string, timeoutMs = 300_000) {
  const result = await cli.exec(args, {projectRoot, timeoutMs});
  const value = trailingJson(result.stdout);
  const diagnostics = result.records.filter((record) => record.severity === "error" || record.severity === "warning");
  return {code: result.code, value, diagnostics, stdout: result.stdout, stderr: result.stderr};
}

export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function formatElapsed(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
}
