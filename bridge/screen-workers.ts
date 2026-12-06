import {Worker} from "node:worker_threads";
import type {ScreenJob, ScreenReply} from "./screen-worker.ts";

// Reads a project's screen contract in a worker thread (screen-worker.ts) so
// the project's SDK never loads on the bridge's thread. Jobs run one at a
// time in order. A job that has not answered after its time limit is ended
// with the worker, fails with `screen-timeout`, and the next job starts a
// fresh worker. A worker that has had no job for `idleMs` ends too, and with
// it the SDKs it had loaded; the next job loads them again. The time limits
// also bound `prismatix ui compile` (methods-screens.ts).

/** Tuning, exported so tests can shorten it. */
export const screenLimits = {
  /** Longest a screen compile (or a contract read) may take. */
  timeoutMs: 20_000,
  /** The type check (`check`), which reads the whole program. */
  checkTimeoutMs: 60_000,
  idleMs: 90_000,
};

export class ScreenTimeoutError extends Error {
  readonly code = "screen-timeout";
  readonly limitMs: number;

  constructor(limitMs: number) {
    super(`The screen did not finish within ${Math.round(limitMs / 1000)} s and was stopped`);
    this.limitMs = limitMs;
  }
}

interface Pending {
  job: ScreenJob;
  limitMs: number;
  resolve(value: unknown): void;
  reject(error: Error): void;
}

let worker: Worker | null = null;
const queue: Pending[] = [];
let running: Pending | null = null;
let deadline: NodeJS.Timeout | undefined;
let idleTimer: NodeJS.Timeout | undefined;
let jobs = 0;

function start(): Worker {
  const next = new Worker(new URL("./screen-worker.ts", import.meta.url));
  next.on("message", (reply: ScreenReply) => {
    const done = running;
    if (next !== worker || !done || done.job.id !== reply.id) return;
    finish();
    if ("error" in reply) done.reject(Object.assign(new Error(reply.error.message), {code: reply.error.code}));
    else done.resolve(reply.result);
    pump();
  });
  const lost = (error: Error) => {
    if (next !== worker) return;
    worker = null;
    const done = running;
    finish();
    done?.reject(error);
    pump();
  };
  next.on("error", lost);
  next.on("exit", (code) => lost(new Error(`The screen worker stopped (${code})`)));
  next.unref();
  worker = next;
  return next;
}

function finish() {
  clearTimeout(deadline);
  deadline = undefined;
  running = null;
}

/** The running job is past its limit: end the worker, which is the only way to stop it. */
function expire(item: Pending) {
  if (running !== item) return;
  const stuck = worker;
  worker = null;
  finish();
  void stuck?.terminate().catch(() => undefined);
  item.reject(new ScreenTimeoutError(item.limitMs));
  pump();
}

function pump() {
  if (running) return;
  const next = queue.shift();
  if (!next) {
    // Idle: the worker must not keep a script (a test) alive.
    if (worker) {
      worker.unref();
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        const idle = worker;
        if (!idle || running || queue.length > 0) return;
        worker = null;
        void idle.terminate().catch(() => undefined);
      }, screenLimits.idleMs);
      idleTimer.unref();
    }
    return;
  }
  clearTimeout(idleTimer);
  const target = worker ?? start();
  target.ref();
  running = next;
  deadline = setTimeout(() => expire(next), next.limitMs);
  target.postMessage(next.job);
}

function run<T>(job: Omit<ScreenJob, "id">, limitMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    queue.push({job: {...job, id: ++jobs} as ScreenJob, limitMs, resolve: resolve as (value: unknown) => void, reject});
    pump();
  });
}

/** A project's screen contract, read in the worker (screen-contract.ts screenContract). */
export function screenContractInWorker<T>(params: {projectRoot: string}, located: ScreenJob["located"]): Promise<T> {
  return run<T>({kind: "contract", params, located}, screenLimits.timeoutMs);
}

/** Ends the worker and fails what is waiting (tests). */
export async function stopScreenWorkers() {
  clearTimeout(idleTimer);
  const current = running;
  const waiting = queue.splice(0);
  finish();
  const stopping = worker;
  worker = null;
  for (const item of [...(current ? [current] : []), ...waiting]) item.reject(new Error("The screen worker was stopped"));
  await stopping?.terminate().catch(() => undefined);
}

/** Whether a screen worker is running now (tests). */
export function screenWorkerAlive(): boolean {
  return worker !== null;
}
