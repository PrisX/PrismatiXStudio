import {realpathSync, statSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {Worker} from "node:worker_threads";
import type {CliWorkerData, FromWorker, ToWorker} from "./cli-worker.ts";
import {readText} from "./text-stream.ts";

// Runs CLI commands in long-lived worker threads (cli-worker.ts) instead of a
// new `node cli.js` per call, which pays about 350 ms of Node startup and
// module loading each time. A worker imports the located CLI's own
// `@prisx/prismatix-cli/api` (the project's pinned CLI, else the engine's, else the
// bundled one: methods.ts locateCli), so a command always runs with the code
// the process path would have run; the API never re-launches a pinned CLI.
//
// Worker or process? Decided per command line (runsInWorker):
//
//   command line                         runs in   why
//   -----------------------------------  --------  ---------------------------------------------
//   dev, dev --once                      process   starts the PreviewHost and watches the project
//                                                  until stopped: a worker that is terminated
//                                                  leaves the host running, and a process dies
//                                                  with everything it started
//   run (not --prepare or                process   starts the native Player and ties its life to
//   --reuse-only)                                  the process (PRISMATIX_EXIT_WITH_PROCESS is
//                                                  the pid, which a thread shares with the whole
//                                                  bridge); the Player log of a run without
//                                                  --json goes to the worker's stdout, not the
//                                                  command's output
//   test                                 process   starts the Player and waits for journeys the
//                                                  same way
//   publish                              process   publish web --serve serves until stopped, and
//                                                  ending the process ends the server with
//                                                  everything it started
//   run --dev --reuse-only               worker    reloads the game an earlier run (a process,
//                                                  which owns it) left open, through its
//                                                  development session, or exits with 3; it never
//                                                  starts a Player, so nothing outlives it
//   run --dev --prepare, every other     worker    short or I/O-bound work; stops through abort,
//   command (validate, ids, add, build,            which closes what the command started (pack,
//   pack, extension, eject, ...)                   package managers, transcoders)
//   any command, when the CLI's api      process   an api that cannot be imported (until the
//   failed to load, or the command line            CLI's files change)
//   is not `<command> ...`
//
// A worker belongs to one CLI. It is replaced when that CLI's files change
// (a rebuild of the engine, `pnpm install` repointing the project's pin: see
// identity), after `maxCommands` commands or when its heap is still large
// once collected (`maxHeapMb`), and it closes after sitting idle for `idleMs`
// (the next command starts a new one); it is replaced after a crash too, which
// fails the commands it was running. A worker that has just gone idle is asked
// for a full garbage collection after `collectMs` (when its last command left
// more than `collectAboveMb` in its heap): a large project's validate leaves
// hundreds of MB that V8 would otherwise keep for tens of seconds. Up to
// `maxWorkers` workers per CLI take commands (an idle one first; a busy one
// takes more, since commands overlap safely) and at most `maxCLIs` CLIs keep
// workers. A command that is told to stop is aborted (like Ctrl+C); if it
// has not finished after `stopGraceMs` the worker is terminated and replaced.

/** Tuning, exported so tests can shorten it. */
export const limits = {
  maxWorkers: 2,
  maxCLIs: 2,
  shareDepth: 3,
  maxCommands: 300,
  maxHeapMb: 768,
  /** Long enough for a working session's pauses; the first command after it starts a worker again. */
  idleMs: 90_000,
  collectMs: 1000,
  collectAboveMb: 64,
  stopGraceMs: 5000,
};

export interface CliTarget {
  /** The CLI's entry script (cli.js) as methods.ts locateCli found it. */
  cli: string;
  /** The Authoring SDK beside it, when found: part of the identity. */
  sdk?: string | null;
  /**
   * Whether the CLI may hand dev/run/test to the project's pinned engine
   * (node_modules/@prisx/prismatix-cli). Only a trusted project the author runs
   * with its own engine may; every other run gets PRISMATIX_NO_DELEGATE=1.
   */
  delegate?: boolean;
}

/** The environment of every CLI process and worker the bridge starts. */
export function cliEnvironment(delegate: boolean | undefined): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {...process.env, FORCE_COLOR: "0", NO_COLOR: "1"};
  if (delegate) delete env.PRISMATIX_NO_DELEGATE;
  else env.PRISMATIX_NO_DELEGATE = "1";
  return env;
}

export type CliOutcome =
  | {kind: "exit"; code: number}
  /** The command did not stop when told to: its worker was terminated. */
  | {kind: "killed"}
  /** This CLI cannot run commands in a worker (the api would not load): run a process. */
  | {kind: "unavailable"; reason: string};

export interface CliJob {
  /** Settles when the command is over; rejects with a CliWorkerError when its worker was lost. */
  done: Promise<CliOutcome>;
  /** Asks the command to stop, like Ctrl+C; the worker is terminated if it does not. */
  abort(): void;
}

export class CliWorkerError extends Error {
  readonly code = "cli-worker-lost";
}

const programsInProcess = new Set(["dev", "run", "test", "publish"]);

/** The table in the comment above. */
export function runsInWorker(args: readonly string[]): boolean {
  const command = args[0];
  if (command === undefined || command.startsWith("-")) return false;
  if (command === "run") return args.includes("--prepare") || args.includes("--reuse-only");
  return !programsInProcess.has(command);
}

/** The CLI's api.js (@prisx/prismatix-cli/api), beside its entry. */
export function apiOf(cli: string): string {
  return path.join(path.dirname(cli), "api.js");
}

function fileKey(file: string): string {
  try {
    const info = statSync(file);
    return `${info.mtimeMs}:${info.size}:${info.ino}`;
  } catch {
    return "-";
  }
}

/**
 * What a worker's imported code was: where the api really is (pnpm installs
 * and file: links move it), its time and size, the build stamp every
 * `pnpm build` of the engine writes (tsc may leave a file alone, the stamp
 * is always rewritten), the CLI's package.json, and the same for the SDK.
 */
function identity(api: string, sdk: string | null | undefined): string {
  const dist = path.dirname(api);
  const sdkDist = sdk ? path.dirname(sdk) : null;
  return [
    realpathSync(api),
    fileKey(api),
    fileKey(path.join(dist, "cli", "main.js")),
    fileKey(path.join(dist, ".prismatix-source-stamp.json")),
    fileKey(path.join(dist, "..", "..", "package.json")),
    sdk ? fileKey(sdk) : "",
    sdkDist ? fileKey(path.join(sdkDist, ".prismatix-source-stamp.json")) : "",
  ].join("|");
}

interface Job {
  id: number;
  args: string[];
  onOutput(stream: "stdout" | "stderr", text: string): void;
  resolve(outcome: CliOutcome): void;
  reject(error: Error): void;
  graceTimer?: NodeJS.Timeout;
}

let jobCounter = 0;

class Slot {
  readonly worker: Worker;
  readonly jobs = new Map<number, Job>();
  private commands = 0;
  private retiring = false;
  private ready = false;
  closed = false;
  private idleTimer: NodeJS.Timeout | undefined;
  private collectTimer: NodeJS.Timeout | undefined;
  /** Heap in use after the last command (garbage included). */
  private heapUsed = 0;

  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
    const data: CliWorkerData = {api: pathToFileURL(pool.api).href};
    this.worker = new Worker(new URL("./cli-worker.ts", import.meta.url), {
      workerData: data,
      env: cliEnvironment(pool.delegate),
      // A command's own text arrives as messages. Whatever else a worker
      // writes must not reach the bridge's stdout (the shell reads its first line).
      stdout: true,
      stderr: true,
      resourceLimits: {maxOldGenerationSizeMb: 2048},
    });
    this.worker.stdout.resume();
    // Passed on as text: the shell reads the bridge's stderr line by line as
    // UTF-8, and a byte that is not would end its reading.
    readText(this.worker.stderr, (text) => process.stderr.write(text));
    this.worker.on("message", (message: FromWorker) => this.message(message));
    this.worker.on("error", (error) => this.lost(error as Error));
    this.worker.on("exit", (code) => this.lost(new Error(`exit code ${code}`)));
    this.worker.unref();
    this.armIdle();
  }

  get busy() {
    return this.jobs.size > 0;
  }

  /** The worker has imported the CLI. */
  get loaded() {
    return this.ready;
  }

  get usable() {
    return !this.closed && !this.retiring;
  }

  private message(message: FromWorker) {
    if (message.kind === "ready") {
      this.ready = true;
    } else if (message.kind === "load-failed") {
      this.pool.broken = this.pool.current;
      this.pool.brokenReason = message.message;
      this.close();
      for (const job of this.drain()) job.resolve({kind: "unavailable", reason: message.message});
    } else if (message.kind === "collected") {
      this.heapUsed = message.heapUsed;
      // What is left after a collection is what the CLI keeps: too much, start afresh.
      if (message.heapUsed > limits.maxHeapMb * 1024 * 1024) this.retire();
    } else if (message.kind === "output") {
      this.jobs.get(message.id)?.onOutput(message.stream, message.text);
    } else {
      const job = this.jobs.get(message.id);
      if (!job) return;
      if (message.kind === "failed") job.onOutput("stderr", `${message.message}\n`);
      this.heapUsed = message.heapUsed;
      this.commands += 1;
      if (this.commands >= limits.maxCommands) this.retiring = true;
      this.finish(job, {kind: "exit", code: message.kind === "done" ? message.exitCode : 1});
    }
  }

  private finish(job: Job, outcome: CliOutcome) {
    clearTimeout(job.graceTimer);
    this.jobs.delete(job.id);
    job.resolve(outcome);
    if (this.jobs.size > 0) return;
    this.worker.unref();
    if (this.retiring) this.close();
    else {
      this.armIdle();
      this.armCollect();
    }
  }

  private armIdle() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.close(), limits.idleMs);
    this.idleTimer.unref();
  }

  /** Once idle for `collectMs`, the garbage of the last commands goes back. */
  private armCollect() {
    clearTimeout(this.collectTimer);
    if (this.heapUsed <= Math.min(limits.collectAboveMb, limits.maxHeapMb) * 1024 * 1024) return;
    this.collectTimer = setTimeout(() => {
      if (!this.closed && !this.busy) this.worker.postMessage({kind: "collect"} satisfies ToWorker);
    }, limits.collectMs);
    this.collectTimer.unref();
  }

  private drain(): Job[] {
    const all = [...this.jobs.values()];
    this.jobs.clear();
    for (const job of all) clearTimeout(job.graceTimer);
    return all;
  }

  /** The worker ended without being told to. */
  private lost(error: Error) {
    if (this.closed) return;
    this.close();
    const jobs = this.drain();
    if (!this.ready) {
      // Never got as far as importing the api: do not try this CLI again until it changes.
      this.pool.broken = this.pool.current;
      this.pool.brokenReason = error.message;
      for (const job of jobs) job.resolve({kind: "unavailable", reason: error.message});
      return;
    }
    for (const job of jobs)
      job.reject(new CliWorkerError(`The PrismatiX CLI worker stopped unexpectedly (${error.message}) while running "${job.args[0] ?? ""}"`));
  }

  /** No new commands; closes once the running ones finish. */
  retire() {
    this.retiring = true;
    if (!this.busy) this.close();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.idleTimer);
    clearTimeout(this.collectTimer);
    this.pool.slots.delete(this);
    this.worker.terminate().catch(() => undefined);
  }

  start(args: string[], cwd: string, onOutput: Job["onOutput"]): CliJob {
    clearTimeout(this.idleTimer);
    clearTimeout(this.collectTimer);
    this.worker.ref();
    const id = ++jobCounter;
    let job!: Job;
    const done = new Promise<CliOutcome>((resolve, reject) => {
      job = {id, args, onOutput, resolve, reject};
    });
    this.jobs.set(id, job);
    this.worker.postMessage({kind: "run", id, args, cwd} satisfies ToWorker);
    return {done, abort: () => this.abort(job)};
  }

  private abort(job: Job) {
    if (this.closed || !this.jobs.has(job.id) || job.graceTimer) return;
    this.worker.postMessage({kind: "abort", id: job.id} satisfies ToWorker);
    job.graceTimer = setTimeout(() => this.terminateFor(job), limits.stopGraceMs);
  }

  /** The command ignored the stop request: replace the worker. */
  private terminateFor(stuck: Job) {
    if (this.closed || !this.jobs.has(stuck.id)) return;
    this.close();
    for (const job of this.drain()) {
      if (job === stuck) job.resolve({kind: "killed"});
      else job.reject(new CliWorkerError(`The PrismatiX CLI worker was restarted to stop another command while running "${job.args[0] ?? ""}"`));
    }
  }

  /** Stop requests to everything running, then close (the bridge is exiting). */
  async shutdown(graceMs: number) {
    for (const job of this.jobs.values()) this.worker.postMessage({kind: "abort", id: job.id} satisfies ToWorker);
    const deadline = Date.now() + graceMs;
    while (this.busy && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
    this.closed = true;
    clearTimeout(this.idleTimer);
    clearTimeout(this.collectTimer);
    for (const job of this.drain()) job.reject(new CliWorkerError("The Studio bridge is shutting down"));
    await this.worker.terminate().catch(() => undefined);
  }
}

class Pool {
  readonly slots = new Set<Slot>();
  /** The identity the slots were started with. */
  current: string;
  /** The identity whose api would not load, with the reason. */
  broken: string | null = null;
  brokenReason = "";

  readonly api: string;
  /** Whether this CLI's workers may hand commands to a project's pinned engine (CliTarget.delegate). */
  delegate: boolean;

  constructor(api: string, current: string, delegate: boolean) {
    this.api = api;
    this.current = current;
    this.delegate = delegate;
  }

  /**
   * A worker for the next command. One that has loaded the CLI takes it while
   * it runs fewer than `shareDepth` (loading takes longer than a quick
   * command); when every worker has a command another starts, for the ones to
   * come, up to the cap.
   */
  pick(): Slot {
    const usable = [...this.slots].filter((slot) => slot.usable);
    if (usable.length < limits.maxWorkers && usable.every((slot) => slot.busy)) {
      const slot = new Slot(this);
      this.slots.add(slot);
      usable.push(slot);
    }
    const byLoad = (a: Slot, b: Slot) => a.jobs.size - b.jobs.size;
    const loaded = usable.filter((slot) => slot.loaded).sort(byLoad)[0];
    if (loaded && loaded.jobs.size < limits.shareDepth) return loaded;
    return usable.sort(byLoad)[0]!;
  }
}

const pools = new Map<string, Pool>();

const poolKey = (api: string) => (process.platform === "win32" ? api.toLowerCase() : api);

/** The pool of this CLI's api, started afresh when its files changed since the workers started; null when no worker can serve it. */
function poolFor(target: CliTarget): Pool | null {
  const api = apiOf(target.cli);
  let real: string;
  let now: string;
  try {
    real = realpathSync(api);
    // Whether it may delegate is part of the identity: a change starts new workers.
    now = `${identity(api, target.sdk)}|${target.delegate ? "delegate" : "own"}`;
  } catch {
    return null;
  }
  const key = poolKey(real);
  let pool = pools.get(key);
  if (pool) {
    // Most recently used last.
    pools.delete(key);
    pools.set(key, pool);
    if (pool.current !== now) {
      // Imported modules never reload: new commands go to new workers.
      for (const slot of [...pool.slots]) slot.retire();
      pool.current = now;
      pool.delegate = !!target.delegate;
      pool.broken = null;
    }
  } else {
    while (pools.size >= limits.maxCLIs) {
      const [oldest, idle] = pools.entries().next().value!;
      pools.delete(oldest);
      for (const slot of [...idle.slots]) slot.retire();
    }
    pool = new Pool(real, now, !!target.delegate);
    pools.set(key, pool);
  }
  return pool.broken === now ? null : pool;
}

/**
 * Starts a command in a worker of this CLI. Null when it has to be a process:
 * the command line is one that starts native programs (runsInWorker), or the
 * CLI's api failed to import. A job can still finish
 * "unavailable" (the api failed to import just now): run a process then.
 */
export function startCliJob(
  target: CliTarget,
  args: string[],
  cwd: string,
  onOutput: (stream: "stdout" | "stderr", text: string) => void,
): CliJob | null {
  if (!runsInWorker(args)) return null;
  const pool = poolFor(target);
  if (!pool) return null;
  return pool.pick().start(args, cwd, onOutput);
}

/** Starts a worker for this CLI ahead of its first command (a project was opened). */
export function warmCliWorker(target: CliTarget) {
  const pool = poolFor(target);
  if (pool && ![...pool.slots].some((slot) => slot.usable)) pool.pick();
}

/** Stops every worker (tests, benchmarks, the bridge exiting); running commands are asked to stop first. */
export async function stopCliWorkers(graceMs = 1000) {
  const slots = [...pools.values()].flatMap((pool) => [...pool.slots]);
  pools.clear();
  await Promise.all(slots.map((slot) => slot.shutdown(graceMs)));
}

/** For tests: how many workers there are, per CLI api (real path). */
export function workerCount(): number {
  return [...pools.values()].reduce((total, pool) => total + pool.slots.size, 0);
}

/** For tests and measurements: each worker's heap (bytes in use, bytes committed). */
export async function workerHeaps(): Promise<{used: number; total: number}[]> {
  const slots = [...pools.values()].flatMap((pool) => [...pool.slots]);
  const heaps = await Promise.all(slots.map((slot) => slot.worker.getHeapStatistics().catch(() => null)));
  return heaps.filter((heap) => heap !== null).map((heap) => ({used: heap.used_heap_size, total: heap.total_heap_size}));
}
