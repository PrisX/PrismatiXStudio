// One game build at a time per project. Every `prismatix run` of a project
// writes the same folders (.prismatix/run-artifact and .prismatix/run, under
// one output lock): a second run started while the first is still building,
// or while a run the Studio stopped is still ending, finds the output locked
// and fails ("Output is locked by another publication"). So a new `run` of a
// project waits until no other run of it is building or stopping. A run whose
// Player has started (its `run.player` start record) no longer holds the
// project: the engine lets `--reuse-only` and `--prepare` work beside an
// open game. Waiting is bounded (`runGate.waitMs`); past it the run starts
// anyway and the CLI says what holds the output.

import path from "node:path";

/** Tuning, exported so tests can shorten it. */
export const runGate = {
  waitMs: 120_000,
};

type Phase = "building" | "playing" | "stopping";

interface GatedRun {
  key: string;
  phase: Phase;
  partial: string;
}

const runs = new Map<string, GatedRun>();
const waiters = new Set<() => void>();

const keyOf = (root: string) => {
  const normal = path.resolve(root);
  return process.platform === "win32" ? normal.toLowerCase() : normal;
};

function changed() {
  for (const wake of [...waiters]) wake();
}

/** Whether `args` is a command the gate orders: any `run` (`play`) of a project. */
export function gatedCommand(args: readonly string[]): boolean {
  return args[0] === "run" || args[0] === "play";
}

/** Runs of `root` that still hold it (building, or stopped and not ended yet). */
export function holding(root: string): number {
  const key = keyOf(root);
  return [...runs.values()].filter((run) => run.key === key && run.phase !== "playing").length;
}

/**
 * Settles once no run of `root` is building or stopping, or after
 * `runGate.waitMs`; true when it had to wait.
 */
export async function waitForProject(root: string): Promise<boolean> {
  if (holding(root) === 0) return false;
  const deadline = Date.now() + runGate.waitMs;
  while (holding(root) > 0 && Date.now() < deadline) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(done, Math.max(0, deadline - Date.now()));
      function done() {
        clearTimeout(timer);
        waiters.delete(done);
        resolve();
      }
      waiters.add(done);
    });
  }
  return true;
}

/** A gated run of `root` started, as process `id`. */
export function runStarted(id: string, root: string) {
  runs.set(id, {key: keyOf(root), phase: "building", partial: ""});
}

const playerStart = /"event"\s*:\s*"run\.player"/u;
const startPhase = /"phase"\s*:\s*"start"/u;

/** Output of run `id`: its Player's start record frees the project. */
export function runOutput(id: string, chunk: string) {
  const run = runs.get(id);
  if (!run || run.phase !== "building") return;
  const text = run.partial + chunk;
  const lines = text.split(/\r?\n/u);
  run.partial = (lines.pop() ?? "").slice(-4096);
  if (lines.some((line) => playerStart.test(line) && startPhase.test(line))) {
    run.phase = "playing";
    run.partial = "";
    changed();
  }
}

/** Run `id` was told to stop: it holds the project until it has ended. */
export function runStopping(id: string) {
  const run = runs.get(id);
  if (!run) return;
  run.phase = "stopping";
  changed();
}

/** Run `id` ended. */
export function runEnded(id: string) {
  if (runs.delete(id)) changed();
}
