// What every engine view of a project shares: the WASM Preview module (found
// by the bridge, checked against this Studio and the project's engine, then
// compiled once and handed to each worker) and the compiled game it loads
// (`prismatix build --artifact-only`, rebuilt after edits).

import {call, fileUrl, fs} from "@/lib/host/bridge";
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
  runtimeIr: string;
  sourceMap: string;
}

const games = new Map<string, {generation: number; game: Promise<LoadedGame>}>();
const building = new Map<string, Promise<LoadedGame | null>>();

/**
 * The project's compiled game, built again when something changed since the
 * last build. A failed build keeps the last good game (with the failure's
 * diagnostics); null when there has never been one.
 */
export function loadGame(root: string): Promise<LoadedGame | null> {
  const running = building.get(root);
  if (running) return running;
  const pending = (async () => {
    const build = await call<PreviewBuild>("preview.build", {projectRoot: root});
    if (!build.runtimeIr) return null;
    const cached = games.get(root);
    if (cached && cached.generation === build.generation) {
      const game = await cached.game;
      return {...game, build};
    }
    const game = Promise.all([fs.read(`${build.output}/${build.runtimeIr}`), fs.read(`${build.output}/${build.sourceMap}`)])
      .then(([runtimeIr, sourceMap]) => ({build, runtimeIr, sourceMap}));
    games.set(root, {generation: build.generation, game});
    game.catch(() => games.delete(root));
    return game;
  })();
  building.set(root, pending);
  void pending.finally(() => building.delete(root)).catch(() => undefined);
  return pending;
}

/** The files the host puts under /project, each fetched by its content hash (cached for good). */
export function gameFiles(game: LoadedGame) {
  return game.build.files.map((file) => ({path: file.path, sha256: file.sha256, url: absoluteUrl(fileUrl(`${game.build.output}/${file.path}`, file.sha256))}));
}

/** Workers resolve relative URLs against their own script: make bridge URLs absolute. */
function absoluteUrl(url: string): string {
  return new URL(url, window.location.href).href;
}
