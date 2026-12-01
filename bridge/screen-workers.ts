import {Worker} from "node:worker_threads";
import type {ScreenJob, ScreenReply} from "./screen-worker.ts";

// Runs screen compiles and contract reads in a worker thread (screen-worker.ts)
// so a screen's own code never runs on the bridge's thread: a screen that
// loops forever used to hold up every call. Jobs run one at a time in order.
// A job that has not answered after its time limit is a screen that will not
// finish: the worker is ended (the only way to stop a loop), the job fails
// with `screen-timeout`, and the next job starts a fresh worker. A worker
// that has had no job for `idleMs` ends too, and with it the toolchains it
// had loaded; the next job loads them again (about a second).

/** Tuning, exported so tests can shorten it. */
export const screenLimits = {
  /** Longest a compile may take, loading the toolchain included. */
  timeoutMs: 20_000,
  /** The same with the type check (`check`), which reads the whole program. */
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

/** Compiles one screen in the worker (screen-compile.ts compileScreen). */
export function compileScreenInWorker<T>(params: Extract<ScreenJob, {kind: "compile"}>["params"], located: ScreenJob["located"]): Promise<T> {
  return run<T>({kind: "compile", params, located}, params.check ? screenLimits.checkTimeoutMs : screenLimits.timeoutMs);
}

/** A project's screen contract, read in the worker (screen-compile.ts screenContract). */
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
