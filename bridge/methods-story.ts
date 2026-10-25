import {readFile, stat} from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {methods as core, writeAtomic, type BridgeContext} from "./methods.ts";
import {checkStory} from "./story-check.ts";

// Story methods: keep a Story's save-identity sidecar (<story>.pxids.json)
// in step with the text the author just saved, so Play and Ship never stop
// on an out-of-date map; check the scene being written as it changes.

type Locate = (params: {projectRoot?: string}, context: BridgeContext) => Promise<{sdk: string | null}>;

interface SyncResult {
  valid: boolean;
  map?: unknown;
  added: number;
  removed: readonly string[];
  diagnostics: readonly {code?: string; message?: string}[];
}

/**
 * Scenes already in step, by path: their Story and sidecar as they were then
 * (size and time) and the SDK that checked them. Play syncs every scene of
 * the project first; a large game has hundreds, and parsing each again
 * before every Play cost over a second when none had changed.
 */
const inStep = new Map<string, string>();

async function identity(sdk: string, story: string, sidecar: string): Promise<string | undefined> {
  try {
    const [source, map] = await Promise.all([stat(story), stat(sidecar)]);
    return [sdk, source.size, source.mtimeMs, map.size, map.mtimeMs].join(":");
  } catch { return undefined; }
}

export const methods = {
  /** Live diagnostics for one scene's unsaved text (see story-check.ts). */
  "story.check": async (params: {projectRoot: string; path: string; text: string; revision?: number}, context: BridgeContext) => {
    const located = await (core["cli.locate"] as unknown as Locate)({projectRoot: params.projectRoot}, context);
    return checkStory(params, located.sdk);
  },
  "story.syncIds": async (params: {projectRoot: string; path: string}, context: BridgeContext) => {
    const sidecar = `${params.path}.pxids.json`;
    const located = await (core["cli.locate"] as unknown as Locate)({projectRoot: params.projectRoot}, context);
    // Taken before reading, so a write in between is seen next time.
    const before = located.sdk ? await identity(located.sdk, params.path, sidecar) : undefined;
    if (before !== undefined && inStep.get(params.path) === before) return {status: "unchanged" as const};
    const [source, mapText] = await Promise.all([
      readFile(params.path, "utf8"),
      readFile(sidecar, "utf8").catch(() => null),
    ]);
    if (mapText === null) return {status: "none" as const};
    if (!located.sdk) return {status: "no-sdk" as const};
    const sdk = await import(pathToFileURL(located.sdk).href) as Record<string, unknown>;
    const requires = sdk.storyRequiresIdentityMap as ((source: string) => boolean) | undefined;
    const synchronize = sdk.synchronizeStoryIdentityMap as ((source: string, value: unknown, options: object) => SyncResult) | undefined;
    const serialize = sdk.serializeStoryIdentityMap as ((map: unknown) => string) | undefined;
    if (!requires || !synchronize || !serialize) return {status: "no-sdk" as const};
    if (!requires(source)) {
      if (before !== undefined) inStep.set(params.path, before);
      return {status: "none" as const};
    }
    const rel = path.relative(params.projectRoot, params.path).split(path.sep).join("/");
    const result = synchronize(source, JSON.parse(mapText), {path: rel, renew: true});
    if (!result.valid || !result.map)
      return {status: "failed" as const, diagnostics: result.diagnostics.map(({code, message}) => ({code, message}))};
    const next = serialize(result.map);
    if (next === mapText) {
      if (before !== undefined) inStep.set(params.path, before);
      return {status: "unchanged" as const};
    }
    await writeAtomic(sidecar, next);
    const after = await identity(located.sdk, params.path, sidecar);
    if (after !== undefined) inStep.set(params.path, after);
    return {status: "updated" as const, added: result.added, removed: result.removed.length};
  },
};
