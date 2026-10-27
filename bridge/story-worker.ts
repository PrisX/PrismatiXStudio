import {readFile} from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {isMainThread, parentPort} from "node:worker_threads";
import {checkStory, feedStoryChange, resetStoryCaches, setStoryFeed} from "./story-check.ts";

// The worker behind story-workers.ts: Story work that parses or compiles
// whole scenes with the Authoring SDK runs here, off the bridge's one thread,
// so image requests and every other call keep being answered meanwhile. It
// imports the SDK once; when the SDK is rebuilt the pool starts a new worker.

export interface SyncParams {
  projectRoot: string;
  path: string;
}

export type SyncOutcome =
  | {status: "no-sdk" | "no-map"}
  /** The Story asks for no map, or the map already matches: nothing to write. */
  | {status: "none" | "unchanged"}
  | {status: "failed"; diagnostics: {code?: string; message?: string}[]}
  | {status: "write"; next: string; added: number; removed: number};

interface SyncResult {
  valid: boolean;
  map?: unknown;
  added: number;
  removed: readonly string[];
  diagnostics: readonly {code?: string; message?: string}[];
}

/** The renewed save-identity map of a saved Story (the caller writes it). */
export async function computeIdsSync(params: SyncParams, sdkPath: string): Promise<SyncOutcome> {
  const sidecar = `${params.path}.pxids.json`;
  const [source, mapText] = await Promise.all([
    readFile(params.path, "utf8"),
    readFile(sidecar, "utf8").catch(() => null),
  ]);
  if (mapText === null) return {status: "no-map"};
  const sdk = await import(pathToFileURL(sdkPath).href) as Record<string, unknown>;
  const requires = sdk.storyRequiresIdentityMap as ((source: string) => boolean) | undefined;
  const synchronize = sdk.synchronizeStoryIdentityMap as ((source: string, value: unknown, options: object) => SyncResult) | undefined;
  const serialize = sdk.serializeStoryIdentityMap as ((map: unknown) => string) | undefined;
  if (!requires || !synchronize || !serialize) return {status: "no-sdk"};
  if (!requires(source)) return {status: "none"};
  const rel = path.relative(params.projectRoot, params.path).split(path.sep).join("/");
  const result = synchronize(source, JSON.parse(mapText), {path: rel, renew: true});
  if (!result.valid || !result.map) return {status: "failed", diagnostics: result.diagnostics.map(({code, message}) => ({code, message}))};
  const next = serialize(result.map);
  if (next === mapText) return {status: "unchanged"};
  return {status: "write", next, added: result.added, removed: result.removed.length};
}

export type Job =
  | {id: number; kind: "check"; params: Parameters<typeof checkStory>[0]; sdkPath: string}
  | {id: number; kind: "sync"; params: SyncParams; sdkPath: string};

/** What the bridge tells the worker about the project files it watches (watch-feed.ts). */
export type WorkerMessage =
  | {kind: "feed-watching"; root: string; on: boolean}
  | {kind: "feed-change"; root: string; relative: string | null};

if (!isMainThread && parentPort) {
  const port = parentPort;
  port.on("message", async (job: Job | WorkerMessage) => {
    if (job.kind === "feed-watching") return setStoryFeed(job.root, job.on);
    if (job.kind === "feed-change") return feedStoryChange(job.root, job.relative);
    try {
      const result = job.kind === "check" ? await checkStory(job.params, job.sdkPath) : await computeIdsSync(job.params, job.sdkPath);
      port.postMessage({id: job.id, result});
    } catch (error) {
      const failure = error as NodeJS.ErrnoException;
      port.postMessage({id: job.id, error: {message: failure.message, code: failure.code}});
    }
  });
  port.on("close", () => resetStoryCaches());
}
