import {readFile} from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {isMainThread, parentPort} from "node:worker_threads";
import {checkStory, extractCommand, feedStoryChange, listPerformances, performanceUses, resetStoryCaches, setStoryFeed, type ExtractParams} from "./story-check.ts";

// The worker behind story-workers.ts: Story work that parses or compiles
// whole scenes with the Authoring SDK runs here, off the bridge's one thread,
// so image requests and every other call keep being answered meanwhile. It
// imports the SDK once; when the SDK is rebuilt the pool starts a new worker.

/** A move as the SDK takes it: line `from` is now `to`; with `lines`, that many lines moved as one block. */
export interface Move {
  from: number;
  to: number;
  lines?: number;
}

export interface SyncParams {
  projectRoot: string;
  path: string;
  /** Lines the editor moved (1-based: `from` in previousSource, `to` in the saved Story; a block as one entry with `lines`). */
  moves?: Move[];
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
  const requires = sdk.storyRequiresIdentityMap as (source: string) => boolean;
  const synchronize = sdk.synchronizeStoryIdentityMap as (source: string, value: unknown, options: object) => SyncResult;
  const serialize = sdk.serializeStoryIdentityMap as (map: unknown) => string;
  if (!requires(source)) return {status: "none"};
  const rel = path.relative(params.projectRoot, params.path).split(path.sep).join("/");
  const map = JSON.parse(mapText) as unknown;
  const moves = params.moves && params.previousSource !== undefined
    ? operationMoves(sdk, params.moves, params.previousSource, source, rel) : [];
  // The editor's moves keep moved lines that read alike as they were; when the engine cannot use them
  // (a sidecar out of step with the text before), it matches the lines on its own.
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
 * line's continuation and declarations are left out. A block stays one entry
 * when every operation in it lands on one of the same kind at its offset;
 * otherwise its lines are checked one by one.
 */
function operationMoves(sdk: Record<string, unknown>, moves: readonly Move[], previous: string, source: string, rel: string): Move[] {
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
    /** The operation lines of a block (offsets from its first line), or null when one does not land on its kind. */
    const pairsOf = (move: Move): [number, number][] | null => {
      const pairs: [number, number][] = [];
      for (let offset = 0; offset < Math.max(1, move.lines ?? 1); offset += 1) {
        const from = move.from + offset;
        const to = move.to + offset;
        const shape = before.get(from);
        if (shape === undefined) {
          if (after.has(to) && (move.lines ?? 1) > 1) return null;
          continue;
        }
        if (shape !== after.get(to) || usedFrom.has(from) || usedTo.has(to)) return null;
        pairs.push([from, to]);
      }
      return pairs.length > 0 ? pairs : null;
    };
    const take = (pairs: readonly [number, number][]) => {
      for (const [from, to] of pairs) {
        usedFrom.add(from);
        usedTo.add(to);
      }
    };
    const kept: Move[] = [];
    for (const move of moves) {
      const whole = pairsOf(move);
      if (whole) {
        take(whole);
        kept.push(move);
        continue;
      }
      for (let offset = 0; offset < (move.lines ?? 1); offset += 1) {
        const single = pairsOf({from: move.from + offset, to: move.to + offset});
        if (!single) continue;
        take(single);
        kept.push({from: move.from + offset, to: move.to + offset});
      }
    }
    return kept;
  } catch {
    return [];
  }
}

/** Save identities to find in a project's Stories (a save's line, the lines after it in an option). */
export interface LocateParams {
  projectRoot: string;
  /** The Stories (absolute paths) to look in. */
  paths: string[];
  /** Identities as a save writes them (with or without "source:" / "id:"). */
  ids: string[];
  /** Every dialogue and narration line instead (the voice recorded for a line is named by its ID). */
  allLines?: boolean;
}

/** Where each identity found is now: its Story and 1-based line, by the identity as asked. */
export type Located = Record<string, {path: string; line: number}>;

/**
 * Each identity's line in the Stories as they are on disk: the sidecar's
 * entries are the Story's operations in order, so entry i is operation i's
 * line. A Story whose sidecar is out of step with it is skipped (its lines
 * cannot be told), as is one without a sidecar.
 */
export async function locateIds(params: LocateParams, sdkPath: string): Promise<Located> {
  const sdk = await import(pathToFileURL(sdkPath).href) as Record<string, unknown>;
  const parse = sdk.parseStory as ((source: string, path: string) => {nodes: ParsedNode[]}) | undefined;
  if (!parse) return {};
  const bare = (id: string) => id.replace(/^(?:source|id):/u, "");
  const wanted = new Map(params.ids.map((id) => [bare(id), id] as const));
  const found: Located = {};
  for (const story of params.paths) {
    if (!params.allLines && wanted.size === Object.keys(found).length) break;
    const mapText = await readFile(`${story}.pxids.json`, "utf8").catch(() => null);
    let entries: {sourceId?: string; id?: string; kind?: string}[] = [];
    try { entries = (JSON.parse(mapText ?? "null") as {entries?: typeof entries} | null)?.entries ?? []; } catch { continue; }
    const hits = entries.flatMap((entry, index) => {
      if (params.allLines) return (entry.kind === "dialogue" || entry.kind === "narration") && (entry.sourceId ?? entry.id) ? [[index, bare(entry.sourceId ?? entry.id!)] as const] : [];
      const asked = wanted.get(entry.sourceId ?? "") ?? wanted.get(entry.id ?? "");
      return asked === undefined ? [] : [[index, asked] as const];
    });
    if (hits.length === 0) continue;
    const source = await readFile(story, "utf8").catch(() => null);
    if (source === null) continue;
    const rel = path.relative(params.projectRoot, story).split(path.sep).join("/");
    const nodes = parse(source, rel).nodes.filter((node) => node.kind !== "comment" && node.kind !== "speaker" &&
      !(node.kind === "command" && ["id", "choice.wait", "macro", "var"].includes(node.name ?? "")));
    if (nodes.length !== entries.length) continue;
    for (const [index, asked] of hits) {
      const line = nodes[index]?.span?.start?.line;
      if (typeof line === "number") found[asked] = {path: story, line};
    }
  }
  return found;
}

export type Job =
  | {id: number; kind: "check"; params: Parameters<typeof checkStory>[0]; sdkPath: string}
  | {id: number; kind: "sync"; params: SyncParams; sdkPath: string}
  | {id: number; kind: "locate"; params: LocateParams; sdkPath: string}
  | {id: number; kind: "extract"; params: ExtractParams; sdkPath: string}
  | {id: number; kind: "performances"; params: Parameters<typeof listPerformances>[0]; sdkPath: string}
  | {id: number; kind: "uses"; params: Parameters<typeof performanceUses>[0]; sdkPath: string};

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
      const result = job.kind === "check" ? await checkStory(job.params, job.sdkPath)
        : job.kind === "locate" ? await locateIds(job.params, job.sdkPath)
        : job.kind === "extract" ? await extractCommand(job.params, job.sdkPath)
        : job.kind === "performances" ? await listPerformances(job.params, job.sdkPath)
        : job.kind === "uses" ? await performanceUses(job.params, job.sdkPath) : await computeIdsSync(job.params, job.sdkPath);
      port.postMessage({id: job.id, result});
    } catch (error) {
      const failure = error as NodeJS.ErrnoException;
      port.postMessage({id: job.id, error: {message: failure.message, code: failure.code}});
    }
  });
  port.on("close", () => resetStoryCaches());
}
