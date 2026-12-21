// What every engine view of a project shares: the WASM Preview module (found
// by the bridge, checked against this Studio and the project's engine, then
// compiled once and handed to each worker) and the compiled game it loads
// (`prismatix build --artifact-only`, rebuilt after edits).

import {call, fileUrl, fs} from "@/lib/host/bridge";
import {engineReadsFile} from "./story.ts";
import {contractNotice, contractProblem, lookupProblem, type PreviewContract, type RuntimeLookup, type VersionNotice, type VersionProblem} from "./version.ts";

export class PreviewUnavailable extends Error {
  readonly problem: VersionProblem;
  constructor(problem: VersionProblem) {
    super(`WASM Preview unavailable: ${problem.kind}`);
    this.problem = problem;
  }
}

export interface LoadedRuntime {
  moduleText: string;
  wasm: WebAssembly.Module;
  contract: PreviewContract;
  source: string;
  dir: string;
  /** The project's engine (its CLI's version), when it has a CLI. */
  engineVersion: string | null;
  /** What the version rule says of a preview that draws (another patch of the same line, a version that cannot be read). */
  notice: VersionNotice | null;
  /** Milliseconds to fetch and compile it (0 when it was already loaded). */
  ms: number;
}

// Compiled modules by the files' path and version, for the life of the page:
// every engine view after the first (another workspace's, the same one
// mounted again, another project on the same engine) reuses the compiled
// module instead of fetching and compiling 18 MB again.
const runtimes = new Map<string, Promise<LoadedRuntime>>();

/** Drops the compiled modules this page holds (as a new launch starts without them; for tests). */
export function forgetRuntimes() {
  runtimes.clear();
}

/** How modules were compiled so far, and how many came from the copy kept across launches (Studio diagnostics and tests). */
export const compileStats = {streamed: 0, buffered: 0, kept: 0};

// Across launches. The bridge listens on another port with another token
// every launch, so the browser's HTTP cache (and the compiled code Chromium
// keeps beside a streamed response) never sees the same module URL twice.
// The module's bytes are therefore also kept in Cache Storage under a key
// made of the files' version alone, and compiled from there while they are
// read (Chromium may keep compiled code beside such an entry too, sparing the
// compile as well as the fetch). A compiled module itself cannot be stored:
// Chromium's IndexedDB no longer takes one.
const storeName = "prismatix-preview-modules";

/** The key the module's bytes are kept under: its path and version, never the bridge's address. */
export function moduleCacheKey(lookup: {wasm: string; wasmBytes: number; mtime: number}): string {
  const base = typeof location !== "undefined" && /^https?:$/u.test(location.protocol) ? location.origin : "https://studio.prismatix.invalid";
  return `${base}/__prismatix-preview/${encodeURIComponent(lookup.wasm)}?v=${lookup.wasmBytes.toString(36)}-${Math.floor(lookup.mtime).toString(36)}`;
}

async function moduleStore(): Promise<Cache | null> {
  try {
    return typeof caches === "undefined" ? null : await caches.open(storeName);
  } catch {
    // No Cache Storage here (an insecure context, storage turned off): compile from the bridge each launch.
    return null;
  }
}

/** Compiles the kept copy of this version, or the bridge's (keeping a copy, and dropping older versions of the same file). */
async function compileModule(lookup: Extract<RuntimeLookup, {ok: true}>, version: string): Promise<WebAssembly.Module> {
  const store = await moduleStore();
  const key = moduleCacheKey(lookup);
  if (store) {
    const kept = await store.match(key).catch(() => undefined);
    if (kept) {
      try {
        const wasm = await compileResponse(kept);
        compileStats.kept += 1;
        return wasm;
      } catch {
        // A damaged copy: forget it and take the bridge's.
        await store.delete(key).catch(() => false);
      }
    }
  }
  const response = await fetch(fileUrl(lookup.wasm, version));
  if (store && response.ok) {
    const prefix = key.slice(0, key.indexOf("?"));
    void store.put(key, response.clone())
      .then(() => store.keys())
      .then((requests) => Promise.all(requests.filter((request) => request.url.startsWith(`${prefix}?`) && request.url !== key).map((request) => store.delete(request))))
      .catch(() => undefined);
  }
  return compileResponse(response);
}

/**
 * Compiles the module from a fetched response (the bridge serves it as
 * application/wasm): while it downloads where the web view can (the compiled
 * code is then also eligible for its own code cache), from the whole file in
 * a web view without streaming compilation.
 */
export async function compileResponse(response: Response): Promise<WebAssembly.Module> {
  if (!response.ok) throw new Error(`prismatix-preview.wasm: ${response.status}`);
  if (typeof WebAssembly.compileStreaming === "function") {
    compileStats.streamed += 1;
    return WebAssembly.compileStreaming(response);
  }
  compileStats.buffered += 1;
  return WebAssembly.compile(await response.arrayBuffer());
}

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
      // The module compiles while it is read, beside the glue and the contract.
      const compiling = compileModule(lookup, version);
      compiling.catch(() => undefined);
      const [moduleText, contractText] = await Promise.all([
        fetch(fileUrl(lookup.module, version)).then((response) => response.ok ? response.text() : Promise.reject(new Error(`prismatix-preview.mjs: ${response.status}`))),
        fs.read(`${lookup.dir}/preview-contract.json`),
      ]);
      // The files may have been rebuilt since the bridge looked: check what was loaded.
      const contract = JSON.parse(contractText) as PreviewContract;
      const changed = contractProblem(contract, lookup.engineVersion, lookup.dir);
      if (changed) throw new PreviewUnavailable(changed);
      const wasm = await compiling;
      return {moduleText, wasm, contract, source: lookup.source, dir: lookup.dir, engineVersion: lookup.engineVersion,
        notice: contractNotice(contract, lookup.engineVersion), ms: performance.now() - started};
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
  /** `hint`: what to do about it ("Did you mean ..."), as the SDK words it. */
  diagnostics: {severity: string; code: string; message: string; path?: string; line?: number; hint?: string}[];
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
/** A failed build whose only problem is the bridge's own "the build stopped" (no problem in the project). */
export function stoppedWithoutProblems(build: Pick<PreviewBuild, "ok" | "diagnostics">): boolean {
  return !build.ok && build.diagnostics.length > 0 && build.diagnostics.every((item) => item.code === "PXSTUDIO-PREVIEW-BUILD");
}

export function loadGame(root: string, pseudo = false): Promise<LoadedGame | null> {
  // The pseudo-localised game (lib/preview/pseudo.ts) is a build of its own.
  const key = pseudo ? `${root}#pseudo` : root;
  const running = building.get(key);
  if (running) return running;
  const pending = (async () => {
    for (let attempt = 0; ; attempt += 1) {
      const build = await call<PreviewBuild>("preview.build", {projectRoot: root, ...(pseudo ? {pseudo} : {})});
      if (build.runtimeIr) return {build};
      // A build that stopped without a word about the project (its CLI worker ran out of memory or
      // crashed) says nothing about the game: build once more before showing "did not compile".
      if (attempt > 0 || !stoppedWithoutProblems(build)) return null;
    }
  })();
  building.set(key, pending);
  void pending.finally(() => building.delete(key)).catch(() => undefined);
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
