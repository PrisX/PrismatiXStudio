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
  /** Lines the editor moved (1-based: `from` in previousSource, `to` in the saved Story). */
  moves?: {from: number; to: number}[];
  /** The Story the sidecar was written for. */
  previousSource?: string;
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
  const map = JSON.parse(mapText) as unknown;
  const moves = params.moves && params.previousSource !== undefined
    ? operationMoves(sdk, params.moves, params.previousSource, source, rel) : [];
  // The editor's moves keep moved lines that read alike as they were; when the engine cannot use them
  // (an older SDK, or a sidecar out of step with the text before), it matches the lines on its own.
  let result = moves.length > 0 ? synchronize(source, map, {path: rel, renew: true, moves, previousSource: params.previousSource}) : undefined;
  if (!result || !result.valid) result = synchronize(source, map, {path: rel, renew: true});
  if (!result.valid || !result.map) return {status: "failed", diagnostics: result.diagnostics.map(({code, message}) => ({code, message}))};
  const next = serialize(result.map);
  if (next === mapText) return {status: "unchanged"};
  return {status: "write", next, added: result.added, removed: result.removed.length};
}

interface ParsedNode {kind: string; name?: string; span?: {start?: {line?: number}}}

/**
 * The moves that name an operation on both sides with the same kind (the
 * engine refuses the whole list otherwise): blank lines, comments, a prose
 * line's continuation and declarations are left out.
 */
function operationMoves(sdk: Record<string, unknown>, moves: readonly {from: number; to: number}[], previous: string, source: string, rel: string) {
  const parse = sdk.parseStory as ((source: string, path: string) => {nodes: ParsedNode[]}) | undefined;
  if (!parse) return [];
  const starts = (text: string) => {
    const shapes = new Map<number, string>();
    for (const node of parse(text, rel).nodes) {
      if (node.kind === "comment" || node.kind === "speaker") continue;
      if (node.kind === "command" && ["id", "choice.wait", "macro", "var"].includes(node.name ?? "")) continue;
      const line = node.span?.start?.line;
      if (typeof line === "number") shapes.set(line, `${node.kind}:${node.kind === "command" ? node.name ?? "" : ""}`);
    }
    return shapes;
  };
  try {
    const before = starts(previous);
    const after = starts(source);
    const usedFrom = new Set<number>();
    const usedTo = new Set<number>();
    return moves.filter((move) => {
      const shape = before.get(move.from);
      if (shape === undefined || shape !== after.get(move.to) || usedFrom.has(move.from) || usedTo.has(move.to)) return false;
      usedFrom.add(move.from);
      usedTo.add(move.to);
      return true;
    });
  } catch {
    return [];
  }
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
