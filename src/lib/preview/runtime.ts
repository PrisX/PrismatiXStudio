// What every engine view of a project shares: the WASM Preview module (found
// by the bridge, checked against this Studio and the project's engine, then
// compiled once and handed to each worker) and the compiled game it loads
// (`prismatix build --artifact-only`, rebuilt after edits).

import {call, fileUrl, fs} from "@/lib/host/bridge";
import {engineReadsFile} from "./story.ts";
import {contractProblem, lookupProblem, type PreviewContract, type RuntimeLookup, type VersionProblem} from "./version.ts";

export class PreviewUnavailable extends Error {
  constructor(readonly problem: VersionProblem) {
    super(`WASM Preview unavailable: ${problem.kind}`);
  }
}

export interface LoadedRuntime {
  moduleText: string;
  wasm: WebAssembly.Module;
  contract: PreviewContract;
  source: string;
  dir: string;
  /** Milliseconds to fetch and compile it (0 when it was already loaded). */
  ms: number;
}

const runtimes = new Map<string, Promise<LoadedRuntime>>();

/** The Preview module for a project, loaded once per version of its files. */
export async function loadRuntime(root: string): Promise<LoadedRuntime> {
  const lookup = await call<RuntimeLookup>("preview.runtime", {projectRoot: root});
  const problem = lookupProblem(lookup);
  if (problem || !lookup.ok) throw new PreviewUnavailable(problem ?? {kind: "missing", searched: []});
  const key = `${lookup.module}|${lookup.mtime}`;
  let pending = runtimes.get(key);
  if (!pending) {
    pending = (async () => {
      const started = performance.now();
      const version = String(Math.floor(lookup.mtime));
      const [moduleText, bytes, contractText] = await Promise.all([
        fetch(fileUrl(lookup.module, version)).then((response) => response.ok ? response.text() : Promise.reject(new Error(`prismatix-preview.mjs: ${response.status}`))),
        fetch(fileUrl(lookup.wasm, version)).then((response) => response.ok ? response.arrayBuffer() : Promise.reject(new Error(`prismatix-preview.wasm: ${response.status}`))),
        fs.read(`${lookup.dir}/preview-contract.json`),
      ]);
      // The files may have been rebuilt since the bridge looked: check what was loaded.
      const contract = JSON.parse(contractText) as PreviewContract;
      const changed = contractProblem(contract, lookup.engineVersion, lookup.dir);
      if (changed) throw new PreviewUnavailable(changed);
      const wasm = await WebAssembly.compile(bytes);
      return {moduleText, wasm, contract, source: lookup.source, dir: lookup.dir, ms: performance.now() - started};
    })();
    runtimes.set(key, pending);
    pending.catch(() => runtimes.delete(key));
    // Forget other versions of the same files.
    for (const other of runtimes.keys()) if (other !== key && other.startsWith(`${lookup.module}|`)) runtimes.delete(other);
    return pending;
  }
  return {...await pending, ms: 0};
}

// The compiled game --------------------------------------------------------------

export interface PreviewBuild {
  ok: boolean;
  output: string;
  runtimeIr: string;
  sourceMap: string;
  files: {path: string; sha256: string; size: number}[];
  generation: number;
  diagnostics: {severity: string; code: string; message: string; path?: string; line?: number}[];
  elapsedMs: number;
}

export interface LoadedGame {
  build: PreviewBuild;
}

const building = new Map<string, Promise<LoadedGame | null>>();

/**
 * The project's compiled game, built again when something changed since the
 * last build. A failed build keeps the last good game (with the failure's
 * diagnostics); null when there has never been one. Only where its files
 * are: the engine host fetches them (the page never holds the Runtime IR).
 */
export function loadGame(root: string): Promise<LoadedGame | null> {
  const running = building.get(root);
  if (running) return running;
  const pending = (async () => {
    const build = await call<PreviewBuild>("preview.build", {projectRoot: root});
    return build.runtimeIr ? {build} : null;
  })();
  building.set(root, pending);
  void pending.finally(() => building.delete(root)).catch(() => undefined);
  return pending;
}

/** The files the host puts under /project (those the engine reads), each fetched by its content hash (cached for good). */
export function gameFiles(game: LoadedGame) {
  return game.build.files.filter((file) => engineReadsFile(file.path)).map((file) => buildFile(game, file.path, file.sha256));
}

/** The compiled story: its Runtime IR and source map, for the host to fetch. */
export function storyFiles(game: LoadedGame) {
  const sha = (path: string) => game.build.files.find((file) => file.path === path)?.sha256 ?? String(game.build.generation);
  return {
    runtimeIr: buildFile(game, game.build.runtimeIr, sha(game.build.runtimeIr)),
    sourceMap: buildFile(game, game.build.sourceMap, sha(game.build.sourceMap)),
  };
}

function buildFile(game: LoadedGame, path: string, sha256: string) {
  return {path, sha256, url: absoluteUrl(fileUrl(`${game.build.output}/${path}`, sha256))};
}

/** Workers resolve relative URLs against their own script: make bridge URLs absolute. */
function absoluteUrl(url: string): string {
  return new URL(url, window.location.href).href;
}
