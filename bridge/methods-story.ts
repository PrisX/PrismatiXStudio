import {stat} from "node:fs/promises";
import {methods as core, writeAtomic, type BridgeContext} from "./methods.ts";
import {checkStoryInWorker, syncIdsInWorker} from "./story-workers.ts";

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

export const methods = {
  /** Live diagnostics for one scene's unsaved text (see story-check.ts). */
  "story.check": async (params: {projectRoot: string; path: string; text: string; revision?: number}, context: BridgeContext) => {
    return checkStoryInWorker(params, await sdkFor(params.projectRoot, context));
  },
  "story.syncIds": async (params: {projectRoot: string; path: string}, context: BridgeContext) => {
    const sidecar = `${params.path}.pxids.json`;
    const sdk = await sdkFor(params.projectRoot, context);
    // Taken before reading, so a write in between is seen next time.
    const before = sdk ? await identity(sdk, params.path, sidecar) : undefined;
    if (before !== undefined && inStep.get(params.path) === before) return {status: "unchanged" as const};
    if (before === undefined) {
      // A missing Story is an error; a Story without a map has nothing to sync.
      await stat(params.path);
      if (!(await stat(sidecar).then(() => true, () => false))) return {status: "none" as const};
    }
    if (!sdk) return {status: "no-sdk" as const};
    const outcome = await syncIdsInWorker({projectRoot: params.projectRoot, path: params.path}, sdk);
    switch (outcome.status) {
      case "no-map": return {status: "none" as const};
      case "no-sdk": return {status: "no-sdk" as const};
      case "failed": return {status: "failed" as const, diagnostics: outcome.diagnostics};
      case "none":
      case "unchanged":
        if (before !== undefined) inStep.set(params.path, before);
        return {status: outcome.status};
      case "write": {
        await writeAtomic(sidecar, outcome.next);
        const after = await identity(sdk, params.path, sidecar);
        if (after !== undefined) inStep.set(params.path, after);
        return {status: "updated" as const, added: outcome.added, removed: outcome.removed};
      }
    }
  },
};
