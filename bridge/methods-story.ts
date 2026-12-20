import {stat} from "node:fs/promises";
import path from "node:path";
import {methods as core, writeAtomic, type BridgeContext} from "./methods.ts";
import {checkStoryInWorker, extractCommandInWorker, listPerformancesInWorker, locateIdsInWorker, performanceUsesInWorker, syncIdsInWorker} from "./story-workers.ts";
import {feedChange} from "./watch-feed.ts";

// Story methods: keep a Story's save-identity sidecar (<story>.pxids.json)
// in step with the text the author just saved, so Play and Ship never stop
// on an out-of-date map; check the scene being written as it changes. The
// SDK work for both runs in a worker (story-workers.ts).

type Locate = (params: {projectRoot?: string}, context: BridgeContext) => Promise<{sdk: string | null}>;

/**
 * Scenes already in step, by path: their Story and sidecar as they were then
 * (size and time) and the SDK that checked them. Play syncs every scene of
 * the project first; a large game has hundreds, and parsing each again
 * before every Play cost over a second when none had changed.
 */
const inStep = new Map<string, string>();

/**
 * The SDK for a project, looked up again after a moment: Play syncs every
 * scene in a row, and each lookup reads the settings and probes folders.
 */
const located = new Map<string, {at: number; sdk: Promise<string | null>}>();
const locateFor = 2000;

function sdkFor(projectRoot: string, context: BridgeContext): Promise<string | null> {
  const hit = located.get(projectRoot);
  if (hit && Date.now() - hit.at < locateFor) return hit.sdk;
  const sdk = (core["cli.locate"] as unknown as Locate)({projectRoot}, context).then((result) => result.sdk);
  sdk.catch(() => located.delete(projectRoot));
  located.set(projectRoot, {at: Date.now(), sdk});
  return sdk;
}

async function identity(sdk: string, story: string, sidecar: string): Promise<string | undefined> {
  try {
    const [source, map] = await Promise.all([stat(story), stat(sidecar)]);
    return [sdk, source.size, source.mtimeMs, map.size, map.mtimeMs].join(":");
  } catch { return undefined; }
}

/** Lines the editor moved since the last save (1-based; a block as one entry with `lines`), with the text the sidecar was written for. */
type Carried = {moves: {from: number; to: number; lines?: number}[]; previousSource: string};

function carriedOf(params: {moves?: unknown; previousSource?: unknown}): Carried | undefined {
  if (!Array.isArray(params.moves) || params.moves.length === 0 || typeof params.previousSource !== "string") return undefined;
  const moves = params.moves.flatMap((move): {from: number; to: number; lines?: number}[] => {
    const {from, to, lines} = (move ?? {}) as {from?: unknown; to?: unknown; lines?: unknown};
    if (!Number.isInteger(from) || !Number.isInteger(to)) return [];
    return [{from: from as number, to: to as number, ...(Number.isInteger(lines) && (lines as number) > 1 ? {lines: lines as number} : {})}];
  });
  return moves.length > 0 ? {moves, previousSource: params.previousSource} : undefined;
}

async function syncIds(projectRoot: string, story: string, sdk: string | null, carried?: Carried) {
  const sidecar = `${story}.pxids.json`;
  // Taken before reading, so a write in between is seen next time.
  const before = sdk ? await identity(sdk, story, sidecar) : undefined;
  if (before !== undefined && inStep.get(story) === before) return {status: "unchanged" as const};
  if (before === undefined) {
    // A missing Story is an error; a Story without a map has nothing to sync.
    await stat(story);
    if (!(await stat(sidecar).then(() => true, () => false))) return {status: "none" as const};
  }
  if (!sdk) return {status: "no-sdk" as const};
  const outcome = await syncIdsInWorker({projectRoot, path: story, ...(carried ?? {})}, sdk);
  switch (outcome.status) {
    case "no-map": return {status: "none" as const};
    case "no-sdk": return {status: "no-sdk" as const};
    case "failed": return {status: "failed" as const, diagnostics: outcome.diagnostics};
    case "none":
    case "unchanged":
      if (before !== undefined) inStep.set(story, before);
      return {status: outcome.status};
    case "write": {
      await writeAtomic(sidecar, outcome.next);
      // The Studio checks the scene again right after this answer; the worker
      // must not trust its stamp of the old map until the watch reports it.
      feedChange(projectRoot, path.relative(projectRoot, sidecar).split(path.sep).join("/"));
      const after = await identity(sdk, story, sidecar);
      if (after !== undefined) inStep.set(story, after);
      return {status: "updated" as const, added: outcome.added, removed: outcome.removed};
    }
  }
}

export const methods = {
  /** Live diagnostics for one scene's unsaved text (see story-check.ts). */
  "story.check": async (params: {projectRoot: string; path: string; text: string; revision?: number}, context: BridgeContext) => {
    return checkStoryInWorker(params, await sdkFor(params.projectRoot, context));
  },
  /**
   * Selected lines of a Story's unsaved text as a command of the author's
   * own: the SDK's proposal (typed parameters, the definition, the call), or
   * why not and what to select instead.
   */
  "story.extractCommand": async (params: {projectRoot: string; path: string; text: string; startLine: number; endLine: number; name: string; description?: string; revision?: number}, context: BridgeContext) => {
    if (typeof params.text !== "string" || typeof params.name !== "string" || !Number.isInteger(params.startLine) || !Number.isInteger(params.endLine))
      throw Object.assign(new Error("text, name, startLine and endLine are required"), {code: "bad-params"});
    return extractCommandInWorker({projectRoot: params.projectRoot, path: params.path, text: params.text, startLine: params.startLine, endLine: params.endLine,
      name: params.name, ...(typeof params.description === "string" ? {description: params.description} : {}),
      ...(typeof params.revision === "number" ? {revision: params.revision} : {})}, await sdkFor(params.projectRoot, context));
  },
  /** The stock performances and the project's .pxperform files, with what is wrong in those files (engine 3072e160). */
  "story.performances": async (params: {projectRoot: string; revision?: number}, context: BridgeContext) =>
    listPerformancesInWorker({projectRoot: params.projectRoot, ...(typeof params.revision === "number" ? {revision: params.revision} : {})},
      await sdkFor(params.projectRoot, context)),
  /** Every [perform name] of a performance in the given Story texts, by the SDK's findStoryPerformanceUses (engine rc.5): renaming a performance renames them. */
  "story.performanceUses": async (params: {projectRoot: string; files: Record<string, string>; name: string}, context: BridgeContext) => {
    if (typeof params.name !== "string" || typeof params.files !== "object" || params.files === null || Array.isArray(params.files)
      || Object.values(params.files).some((text) => typeof text !== "string"))
      throw Object.assign(new Error("files (path to text) and name are required"), {code: "bad-params"});
    return performanceUsesInWorker({files: params.files, name: params.name}, await sdkFor(params.projectRoot, context));
  },
  /** Where save identities are now: a save's line, or where it goes on when that line is gone (the Play workspace's save viewer). */
  "story.locateIds": async (params: {projectRoot: string; paths: string[]; ids: string[]}, context: BridgeContext) => {
    if (!Array.isArray(params.paths) || !Array.isArray(params.ids)) throw Object.assign(new Error("paths and ids must be lists"), {code: "bad-params"});
    const sdk = await sdkFor(params.projectRoot, context);
    if (!sdk || params.ids.length === 0) return {};
    return locateIdsInWorker({projectRoot: params.projectRoot, paths: params.paths.filter((item) => typeof item === "string"),
      ids: params.ids.filter((item) => typeof item === "string").slice(0, 512)}, sdk);
  },
  /** Every dialogue and narration line's ID in one Story on disk (`{id: {path, line}}`): the Story editor plays a line's voice by it. */
  "story.lineIds": async (params: {projectRoot: string; path: string}, context: BridgeContext) => {
    if (typeof params.path !== "string") throw Object.assign(new Error("path must be a Story file"), {code: "bad-params"});
    const sdk = await sdkFor(params.projectRoot, context);
    if (!sdk) return {};
    return locateIdsInWorker({projectRoot: params.projectRoot, paths: [params.path], ids: [], allLines: true}, sdk);
  },
  "story.syncIds": async (params: {projectRoot: string; path: string; moves?: unknown; previousSource?: unknown}, context: BridgeContext) =>
    syncIds(params.projectRoot, params.path, await sdkFor(params.projectRoot, context), carriedOf(params)),
  /**
   * story.syncIds for many Stories in one call (Play syncs every scene first),
   * answered by path. A Story that fails answers {status: "error", code,
   * message} and does not stop the others.
   */
  "story.syncIdsMany": async (params: {projectRoot: string; paths: string[]}, context: BridgeContext) => {
    if (!Array.isArray(params.paths)) throw Object.assign(new Error("paths must be a list of Story paths"), {code: "bad-params"});
    const sdk = await sdkFor(params.projectRoot, context);
    const results: Record<string, Awaited<ReturnType<typeof syncIds>> | {status: "error"; code: string; message: string}> = {};
    // The worker runs them one at a time; queuing them all at once keeps it busy.
    await Promise.all([...new Set(params.paths)].map(async (story) => {
      try {
        results[story] = await syncIds(params.projectRoot, story, sdk);
      } catch (error) {
        const failure = error as NodeJS.ErrnoException;
        results[story] = {status: "error", code: failure.code ?? "failed", message: failure.message};
      }
    }));
    return results;
  },
};
