import {existsSync, readdirSync, statSync, watch, type FSWatcher} from "node:fs";
import path from "node:path";
import {Worker} from "node:worker_threads";
import type {CheckResult, ExtractParams, ExtractResult, PerformanceUsesResult, PerformancesResult} from "./story-check.ts";
import type {Job, Located, LocateParams, SyncOutcome, SyncParams, WorkerMessage} from "./story-worker.ts";
import {subscribeWatchFeed, watchedRoots} from "./watch-feed.ts";

// Runs Story checks and identity syncs in a worker thread (story-worker.ts),
// one per Authoring SDK, so the bridge's own thread only queues them. Jobs
// run one at a time in order; a check that is still waiting when a newer
// check of the same scene arrives is answered "superseded" and never runs.
// The SDK's folder is watched: after a rebuild the next job starts a fresh
// worker, which imports the new SDK (a module, once imported, never reloads).
// The workers keep no watch of the project's files: the bridge's own watch is
// forwarded to them (watch-feed.ts), a new worker first told which projects
// are watched.
//
// A worker that has had no job for `storyLimits.idleMs` ends, and its caches
// (the project model, every other scene's labels and declarations) with it:
// they cost the bridge memory for as long as it runs, and the next check
// starts a worker again and pays one cold check (about half a second on a
// 300-scene project) to rebuild them.

type CheckParams = {projectRoot: string; path: string; text: string; revision?: number};
export type StoryCheckResult = CheckResult | (Omit<CheckResult, "status"> & {status: "superseded"});

interface Pending {
  job: Job;
  /** Checks of one scene share a key; a newer one replaces a waiting older one. */
  key?: string;
  resolve(value: unknown): void;
  reject(error: Error): void;
}

/** A file's identity: the same inode, size and modification time means the same content. */
function identity(file: string): string | null {
  try {
    const stats = statSync(file, {bigint: true});
    return `${stats.ino}:${stats.size}:${stats.mtimeNs}`;
  } catch {
    return null;
  }
}

function isFolder(file: string): boolean {
  try {
    return statSync(file).isDirectory();
  } catch {
    return false;
  }
}

/** Why each worker started, oldest first (tests). */
const workerStarts: string[] = [];

const superseded: StoryCheckResult = {status: "superseded", diagnostics: [], variables: [], ms: 0};
const maxPools = 2;

/** Tuning, exported so tests can shorten it. */
export const storyLimits = {
  idleMs: 90_000,
};

class Pool {
  private worker: Worker | null = null;
  private queue: Pending[] = [];
  private running: Pending | null = null;
  private stale = false;
  private idleTimer: NodeJS.Timeout | undefined;
  private watcher: FSWatcher | null = null;
  /** Without a folder watch: the SDK entry's time when the worker started. */
  private startedWith = 0;
  /** With a folder watch: each SDK file's identity (inode, size, time) when the worker started. */
  private loaded = new Map<string, string>();
  /** Why the next worker starts (tests). */
  private reason = "first job";
  closed = false;
  readonly sdkPath: string;

  constructor(sdkPath: string) {
    this.sdkPath = sdkPath;
    try {
      const folder = path.dirname(sdkPath);
      this.watcher = watch(folder, {recursive: true, persistent: false}, (_event, file) => {
        if (this.stale || !this.worker) return;
        // Only a file that differs from what the worker imported makes it
        // stale. macOS (FSEvents) also reports files written shortly before
        // the watch began, changes to a file's attributes alone, and the
        // watched folder itself under its own name.
        const name = file === null ? "" : String(file);
        const reported = path.join(folder, name);
        const changed = name === path.basename(folder) && !existsSync(reported) ? folder : reported;
        // A folder's own event: the files in it report their changes themselves.
        // Without a name nothing says what changed, so the worker is renewed.
        if (file !== null && (isFolder(changed) || (this.loaded.has(changed) && identity(changed) === this.loaded.get(changed)))) return;
        this.stale = true;
        this.reason = `the SDK changed (${file ?? "?"})`;
      });
      this.watcher.on("error", () => {
        this.watcher?.close();
        this.watcher = null;
      });
    } catch {
      this.watcher = null;
    }
  }

  /** The SDK folder's files as the worker about to start will import them. */
  private snapshot() {
    this.loaded.clear();
    const folder = path.dirname(this.sdkPath);
    let names: string[] = [];
    try {
      names = readdirSync(folder, {recursive: true, encoding: "utf8"});
    } catch {
      return;
    }
    // A file left out is treated as changed when it is reported.
    for (const name of names.slice(0, 5000)) {
      const file = path.join(folder, name);
      const found = identity(file);
      if (found !== null) this.loaded.set(file, found);
    }
  }

  private sdkTime(): number {
    try {
      return statSync(this.sdkPath).mtimeMs;
    } catch {
      return 0;
    }
  }

  private start(): Worker {
    this.worker?.terminate().catch(() => undefined);
    this.stale = false;
    workerStarts.push(this.reason);
    if (workerStarts.length > 20) workerStarts.shift();
    this.reason = "the worker was gone";
    if (this.watcher) this.snapshot();
    this.startedWith = this.watcher ? 0 : this.sdkTime();
    const worker = new Worker(new URL("./story-worker.ts", import.meta.url));
    worker.on("message", (message: {id: number; result?: unknown; error?: {message: string; code?: string}}) => {
      const done = this.running;
      if (!done || done.job.id !== message.id) return;
      this.running = null;
      if (message.error) done.reject(Object.assign(new Error(message.error.message), {code: message.error.code}));
      else done.resolve(message.result);
      this.pump();
    });
    const lost = (error: Error) => {
      if (this.worker !== worker) return;
      this.worker = null;
      this.reason = `the worker stopped (${error.message})`;
      const done = this.running;
      this.running = null;
      done?.reject(error);
      this.pump();
    };
    worker.on("error", lost);
    worker.on("exit", (code) => lost(new Error(`Story worker stopped (${code})`)));
    worker.unref();
    this.worker = worker;
    for (const root of watchedRoots()) worker.postMessage({kind: "feed-watching", root, on: true} satisfies WorkerMessage);
    return worker;
  }

  /** Passes the bridge's file watch on to the worker, which has no watch of the project of its own. */
  forward(message: WorkerMessage) {
    this.worker?.postMessage(message);
  }

  /** Ends an idle worker after `storyLimits.idleMs`; the next job starts another. */
  private armIdle() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      const worker = this.worker;
      if (!worker || this.running || this.queue.length > 0) return;
      this.worker = null;
      this.reason = "the worker was idle";
      void worker.terminate().catch(() => undefined);
    }, storyLimits.idleMs);
    this.idleTimer.unref();
  }

  /** Whether a worker is running now (tests). */
  get alive() {
    return this.worker !== null;
  }

  run<T>(job: Job, key?: string): Promise<T> {
    if (this.closed) return Promise.reject(new Error("Story worker closed"));
    return new Promise<T>((resolve, reject) => {
      if (key !== undefined) {
        const waiting = this.queue.findIndex((item) => item.key === key);
        if (waiting >= 0) this.queue.splice(waiting, 1)[0]!.resolve(superseded);
      }
      this.queue.push({job, key, resolve: resolve as (value: unknown) => void, reject});
      this.pump();
    });
  }

  private pump() {
    if (this.running) return;
    const next = this.queue.shift();
    if (!next) {
      // Idle: the worker must not keep a script (a test, a benchmark) alive.
      this.worker?.unref();
      if (this.worker) this.armIdle();
      return;
    }
    clearTimeout(this.idleTimer);
    const sdkChanged = this.stale || (!this.watcher && this.worker !== null && this.sdkTime() !== this.startedWith);
    if (sdkChanged && !this.stale) this.reason = "the SDK changed";
    const worker = this.worker && !sdkChanged ? this.worker : this.start();
    worker.ref();
    this.running = next;
    worker.postMessage(next.job);
  }

  async close() {
    this.closed = true;
    clearTimeout(this.idleTimer);
    this.watcher?.close();
    for (const item of this.queue.splice(0)) item.reject(new Error("Story worker closed"));
    const worker = this.worker;
    this.worker = null;
    this.running?.reject(new Error("Story worker closed"));
    this.running = null;
    await worker?.terminate();
  }
}

const pools = new Map<string, Pool>();
let jobs = 0;

subscribeWatchFeed({
  change: (root, relative) => {
    for (const item of pools.values()) item.forward({kind: "feed-change", root, relative});
  },
  watching: (root, on) => {
    for (const item of pools.values()) item.forward({kind: "feed-watching", root, on});
  },
});

function pool(sdkPath: string): Pool {
  let found = pools.get(sdkPath);
  if (found) {
    // Most recently used last.
    pools.delete(sdkPath);
    pools.set(sdkPath, found);
    return found;
  }
  while (pools.size >= maxPools) {
    const [oldest, idle] = pools.entries().next().value!;
    pools.delete(oldest);
    void idle.close();
  }
  found = new Pool(sdkPath);
  pools.set(sdkPath, found);
  return found;
}

const sceneKey = (params: CheckParams) => {
  const file = path.resolve(params.path);
  return process.platform === "win32" ? file.toLowerCase() : file;
};

/** Live diagnostics for one scene's unsaved text (story-check.ts), in the worker. */
export function checkStoryInWorker(params: CheckParams, sdkPath: string | null): Promise<StoryCheckResult> {
  if (!sdkPath) return Promise.resolve({status: "no-sdk", diagnostics: [], variables: [], ms: 0});
  return pool(sdkPath).run<StoryCheckResult>({id: ++jobs, kind: "check", params, sdkPath}, sceneKey(params));
}

/** A saved Story's renewed identity map (story-worker.ts), in the worker. */
export function syncIdsInWorker(params: SyncParams, sdkPath: string): Promise<SyncOutcome> {
  return pool(sdkPath).run<SyncOutcome>({id: ++jobs, kind: "sync", params, sdkPath});
}

/** Where save identities are in the Stories on disk (story-worker.ts locateIds), in the worker. */
export function locateIdsInWorker(params: LocateParams, sdkPath: string): Promise<Located> {
  return pool(sdkPath).run<Located>({id: ++jobs, kind: "locate", params, sdkPath});
}

/** Selected lines as a command of the author's own (story-check.ts extractCommand), in the worker. */
export function extractCommandInWorker(params: ExtractParams, sdkPath: string | null): Promise<ExtractResult> {
  if (!sdkPath) return Promise.resolve({status: "no-sdk", diagnostics: []});
  return pool(sdkPath).run<ExtractResult>({id: ++jobs, kind: "extract", params, sdkPath});
}

/** The stock and project performances (story-check.ts listPerformances). */
export function listPerformancesInWorker(params: {projectRoot: string; revision?: number}, sdkPath: string | null): Promise<PerformancesResult> {
  if (!sdkPath) return Promise.resolve({status: "no-sdk"});
  return pool(sdkPath).run<PerformancesResult>({id: ++jobs, kind: "performances", params, sdkPath});
}

/** Every [perform name] of a performance in the given Story texts (story-check.ts performanceUses), in the worker. */
export function performanceUsesInWorker(params: {files: Record<string, string>; name: string}, sdkPath: string | null): Promise<PerformanceUsesResult> {
  if (!sdkPath) return Promise.resolve({status: "no-sdk"});
  return pool(sdkPath).run<PerformanceUsesResult>({id: ++jobs, kind: "uses", params, sdkPath});
}

/** Stops every worker (tests, benchmarks). */
export async function stopStoryWorkers() {
  const all = [...pools.values()];
  pools.clear();
  await Promise.all(all.map((item) => item.close()));
}

/** How many Story workers are running (tests). */
export function storyWorkerCount(): number {
  return [...pools.values()].filter((item) => item.alive).length;
}

/** Why each Story worker started, oldest first (tests). */
export function storyWorkerStarts(): readonly string[] {
  return workerStarts;
}
