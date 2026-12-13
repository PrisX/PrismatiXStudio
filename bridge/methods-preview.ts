import {existsSync, realpathSync} from "node:fs";
import {readFile, stat} from "node:fs/promises";
import path from "node:path";
import {fileAccess} from "./access.ts";
import {checkPreviewContract} from "./sdk-preview-compatibility.ts";
import {methods as core, toPosix, type BridgeContext} from "./methods.ts";
import {subscribeWatchFeed, watchedRoots} from "./watch-feed.ts";

// The engine view: the engine's own WASM Preview (PrismatiXPreviewWasm)
// drawing the project in the page, for the Story stage, the Play panel and
// the Screens editor.
//
// preview.runtime {projectRoot} -> the prismatix-preview.{mjs,wasm} built from
//   the engine this project uses, or why there is none (missing, another
//   engine line, other protocol). The engine's rule decides
//   (checkPreviewContract, copied from the Authoring SDK by
//   scripts/sync-sdk-schema.mjs): the same major.minor line draws, a patch or
//   prerelease apart included. Looked for in PRISMATIX_PREVIEW_DIR, then the
//   engine checkout's build output (out/build/wasm-preview/PrismatiXEngine,
//   then out/package/wasm-preview), then the engine bundled with the
//   Studio (<resources>/engine/preview, scripts/bundle-engine.mjs --preview).
// preview.build {projectRoot} -> the compiled game the Preview loads:
//   `prismatix build --artifact-only --provisional-ids --placeholder-images`
//   into <project>/.prismatix/studio-preview,
//   rebuilt only after a project file changed (the bridge's watch feed).

type Handler = (params: never, context: BridgeContext) => unknown;
type Locate = (params: {projectRoot?: string}, context: BridgeContext) =>
  Promise<{cli: string | null; source: "project" | "engine" | null; engineRoot?: string}>;
type AppInfo = (params: unknown, context: BridgeContext) => Promise<{engineRoot: string | null}>;
type Exec = (params: {projectRoot: string; cwd: string; args: string[]; timeoutMs: number}, context: BridgeContext) =>
  Promise<{code: number | null; stdout: string; stderr: string}>;

const studioRoot = path.resolve(import.meta.dirname, "..");
/** What this Studio's preview client speaks (src/lib/preview/protocol.ts). */
const protocolVersion = 1;
const schemaRevision = 1;

function requireAbsolute(value: unknown, name: string): string {
  if (typeof value !== "string" || !path.isAbsolute(value)) throw Object.assign(new Error(`${name} must be an absolute path`), {code: "bad-path"});
  return path.normalize(value);
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    const value = JSON.parse(await readFile(file, "utf8")) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

// Runtime ---------------------------------------------------------------------

export interface PreviewContract {
  /** Missing in a contract from an older or unknown build (PXPREVIEW-VERSION-004). */
  format?: string | null;
  schemaRevision: number;
  protocolVersion: number;
  engineVersion?: string;
  engineCommit?: string;
  emscriptenVersion?: string;
  surfaces?: string[];
  uiSampleDataVersion?: number;
}

export type RuntimeLookup =
  | {ok: true; dir: string; module: string; wasm: string; contract: PreviewContract; source: string; engineVersion: string | null; moduleBytes: number; wasmBytes: number; mtime: number}
  | {ok: false; reason: "missing"; engineVersion: string | null; searched: string[]}
  | {ok: false; reason: "version" | "protocol" | "surface" | "unknownBuild"; engineVersion: string | null; found: {dir: string; engineVersion: string | null; protocolVersion: number; schemaRevision: number}; searched: string[]};

/** The engine checkout a CLI belongs to: <engine>/packages/cli. */
function engineOfCli(cli: string): string | null {
  try {
    const directory = realpathSync(path.resolve(path.dirname(cli), "..", ".."));
    const engine = path.resolve(directory, "..", "..");
    return path.basename(path.dirname(directory)) === "packages" && existsSync(path.join(engine, "PrismatiXEngine")) ? engine : null;
  } catch {
    return null;
  }
}

async function cliVersion(cli: string): Promise<string | null> {
  const manifest = await readJson(path.resolve(path.dirname(cli), "..", "..", "package.json"));
  return typeof manifest?.version === "string" ? manifest.version : null;
}

/** Folders to look in, best first, with where each comes from. */
export function runtimeCandidates(input: {env?: string; engines: string[]; bundled: string}): {dir: string; source: string}[] {
  const found: {dir: string; source: string}[] = [];
  if (input.env) found.push({dir: input.env, source: "env"});
  for (const engine of input.engines) {
    // What was just built comes before an older packaged copy.
    found.push({dir: path.join(engine, "out", "build", "wasm-preview", "PrismatiXEngine"), source: "engine-build"});
    found.push({dir: path.join(engine, "out", "package", "wasm-preview"), source: "engine-package"});
  }
  found.push({dir: input.bundled, source: "bundled"});
  const seen = new Set<string>();
  return found.filter((item) => {
    const key = path.resolve(item.dir).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Whether a found Preview fits this Studio and project (the engine's rule); the first problem otherwise. */
export function contractProblem(contract: PreviewContract, engineVersion: string | null): "protocol" | "surface" | "version" | "unknownBuild" | null {
  const check = checkPreviewContract(contract, {protocolVersion, schemaRevision, surface: "memory", projectEngineVersion: engineVersion});
  if (check.compatible) return null;
  if (check.problem === "unknownBuild") return "unknownBuild";
  return check.problem === "format" || check.problem === "protocol" ? "protocol" : check.problem === "surface" ? "surface" : "version";
}

async function locateRuntime(params: {projectRoot: string}, context: BridgeContext): Promise<RuntimeLookup> {
  const root = requireAbsolute(params.projectRoot, "projectRoot");
  const located = await (core["cli.locate"] as unknown as Locate)({projectRoot: root}, context);
  const engineVersion = located.cli ? await cliVersion(located.cli) : null;
  const info = await (core["app.info"] as unknown as AppInfo)({}, context);
  const engines = [
    located.cli ? engineOfCli(located.cli) : null,
    located.engineRoot ?? null,
    info.engineRoot,
  ].filter((value): value is string => typeof value === "string");
  const candidates = runtimeCandidates({env: process.env.PRISMATIX_PREVIEW_DIR, engines, bundled: path.join(studioRoot, "engine", "preview")});
  let rejected: RuntimeLookup | null = null;
  for (const candidate of candidates) {
    const module = path.join(candidate.dir, "prismatix-preview.mjs");
    const wasm = path.join(candidate.dir, "prismatix-preview.wasm");
    const contract = await readJson(path.join(candidate.dir, "preview-contract.json")) as PreviewContract | null;
    if (!contract || !existsSync(module) || !existsSync(wasm)) continue;
    const problem = contractProblem(contract, engineVersion);
    if (problem) {
      rejected ??= {ok: false, reason: problem, engineVersion, searched: [],
        found: {dir: toPosix(candidate.dir), engineVersion: contract.engineVersion ?? null, protocolVersion: contract.protocolVersion, schemaRevision: contract.schemaRevision}};
      continue;
    }
    // PRISMATIX_PREVIEW_DIR is outside the folders /bridge/file serves by default.
    if (candidate.source === "env") fileAccess.allow(candidate.dir);
    const [moduleStat, wasmStat] = await Promise.all([stat(module), stat(wasm)]);
    return {ok: true, dir: toPosix(candidate.dir), module: toPosix(module), wasm: toPosix(wasm), contract, source: candidate.source,
      engineVersion, moduleBytes: moduleStat.size, wasmBytes: wasmStat.size, mtime: Math.max(moduleStat.mtimeMs, wasmStat.mtimeMs)};
  }
  const searched = candidates.map((item) => toPosix(item.dir));
  if (rejected) return {...rejected, searched};
  return {ok: false, reason: "missing", engineVersion, searched};
}

// Build -----------------------------------------------------------------------

export interface PreviewBuildFile {
  path: string;
  sha256: string;
  size: number;
}

export interface PreviewBuildDiagnostic {
  severity: string;
  code: string;
  message: string;
  path?: string;
  line?: number;
  hint?: string;
}

export interface PreviewBuild {
  ok: boolean;
  /** Absolute folder of the compiled game (forward slashes). */
  output: string;
  /** Project-relative paths inside `output`. */
  runtimeIr: string;
  sourceMap: string;
  files: PreviewBuildFile[];
  /** Changes with every successful build. */
  generation: number;
  diagnostics: PreviewBuildDiagnostic[];
  elapsedMs: number;
}

interface BuildState {
  /** Bumped by every project change the watch reports. */
  changes: number;
  /** `changes` when the last successful build started. */
  built: number;
  last: PreviewBuild | null;
  running: Promise<PreviewBuild> | null;
  generation: number;
}

/** A Preview of work in progress: temporary save IDs for unsynced lines, labelled stand-ins for pictures not drawn yet. */
export const previewFlags = ["--provisional-ids", "--placeholder-images"];

const builds = new Map<string, BuildState>();

/** A build's state: the Preview's, or the pseudo-localised one (`build --pseudo-localize`, its own folder). */
function stateOf(root: string, pseudo = false): BuildState {
  const key = `${path.resolve(root).toLowerCase()}${pseudo ? "#pseudo" : ""}`;
  let state = builds.get(key);
  if (!state) {
    state = {changes: 1, built: 0, last: null, running: null, generation: 0};
    builds.set(key, state);
  }
  return state;
}

subscribeWatchFeed({
  change(root, relative) {
    // The Studio's own output must not trigger another build of itself.
    if (relative?.startsWith(".prismatix")) return;
    stateOf(root).changes += 1;
    stateOf(root, true).changes += 1;
  },
  watching(root, on) {
    if (!on) for (const suffix of ["", "#pseudo"]) builds.delete(`${path.resolve(root).toLowerCase()}${suffix}`);
  },
});

/** NDJSON records of a CLI run, from both streams. */
export function parseRecords(text: string): Record<string, unknown>[] {
  const records: Record<string, unknown>[] = [];
  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const value = JSON.parse(trimmed) as unknown;
      if (value && typeof value === "object" && !Array.isArray(value)) records.push(value as Record<string, unknown>);
    } catch {
      // Not a record.
    }
  }
  return records;
}

/** Longest a Preview build may run; a build that never ends must not hold every later one. */
const buildTimeoutMs = 30 * 60_000;

async function outputFiles(output: string): Promise<PreviewBuildFile[]> {
  const listing = await readJson(path.join(output, ".prismatix-output.json"));
  const files = listing?.files && typeof listing.files === "object" ? listing.files as Record<string, unknown> : {};
  const entries = Object.entries(files).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "directory");
  return Promise.all(entries.map(async ([file, sha256]) => {
    let size = 0;
    try { size = (await stat(path.join(output, file))).size; } catch { /* listed but gone: size 0 */ }
    return {path: file, sha256, size};
  }));
}

async function build(root: string, context: BridgeContext, pseudo = false): Promise<PreviewBuild> {
  const state = stateOf(root, pseudo);
  const started = Date.now();
  const changes = state.changes;
  const output = path.join(root, ".prismatix", pseudo ? "studio-preview-pseudo" : "studio-preview");
  // Like every other CLI command: in a warm CLI worker when the CLI offers
  // its API, else in a `node cli.js` process (methods.ts cli.exec); a project
  // without a CLI fails with `no-cli`.
  // Pack, release and create-overlay refuse such an artifact (PXCLI1150, PXCLI1151); it is the Preview's own
  // folder, never Ship's (.prismatix/artifact).
  const run = await (core["cli.exec"] as unknown as Exec)(
    {projectRoot: root, cwd: root, args: ["build", root, "--artifact-only", ...previewFlags, ...(pseudo ? ["--pseudo-localize"] : []), "--output", output, "--json"], timeoutMs: buildTimeoutMs}, context);
  const records = [...parseRecords(run.stdout), ...parseRecords(run.stderr)];
  const result = records.find((record) => record.built === true);
  const diagnostics: PreviewBuildDiagnostic[] = records
    .filter((record) => record.event !== "progress" && typeof record.code === "string" && typeof record.message === "string" &&
      (record.severity === "error" || record.severity === "warning"))
    .map((record) => {
      // The CLI places a diagnostic with `span` ({path, start: {line}}); a record of the build itself has none.
      const span = record.span && typeof record.span === "object" ? record.span as {path?: unknown; start?: {line?: unknown}} : undefined;
      const where = typeof span?.path === "string" ? span.path : record.path;
      const line = typeof span?.start?.line === "number" ? span.start.line : undefined;
      return {
        severity: String(record.severity), code: String(record.code), message: String(record.message),
        ...(typeof where === "string" ? {path: where} : {}),
        ...(typeof line === "number" ? {line} : {}),
        // "Did you mean ..." and what to do next, as the SDK words it.
        ...(typeof record.hint === "string" && record.hint.trim() !== "" ? {hint: record.hint.trim()} : {}),
      };
    });
  if (run.code !== 0 || !result) {
    if (diagnostics.length === 0) diagnostics.push({severity: "error", code: "PXSTUDIO-PREVIEW-BUILD", message: (run.stderr.trim().split(/\r?\n/u).pop() ?? "") || `prismatix build exited (${run.code})`});
    return {...(state.last ?? {output: toPosix(output), runtimeIr: "", sourceMap: "", files: [], generation: state.generation}),
      ok: false, diagnostics, elapsedMs: Date.now() - started};
  }
  state.built = changes;
  state.generation += 1;
  const built: PreviewBuild = {
    ok: true,
    output: toPosix(typeof result.output === "string" ? result.output : output),
    runtimeIr: typeof result.runtimeIr === "string" ? result.runtimeIr : "Runtime/main.pxir",
    sourceMap: typeof result.sourceMap === "string" ? result.sourceMap : "Runtime/main.pxmap",
    files: await outputFiles(output),
    generation: state.generation,
    diagnostics,
    elapsedMs: Date.now() - started,
  };
  state.last = built;
  return built;
}

async function ensureBuild(params: {projectRoot: string; force?: boolean; pseudo?: boolean}, context: BridgeContext): Promise<PreviewBuild> {
  const root = requireAbsolute(params.projectRoot, "projectRoot");
  const pseudo = params.pseudo === true;
  const state = stateOf(root, pseudo);
  // One build at a time per project; a request during a build waits for it,
  // then builds again only if something changed meanwhile.
  while (state.running) {
    await state.running.catch(() => undefined);
  }
  // Without a watch on the project nothing says it is unchanged: build (the CLI's own cache keeps that quick).
  const watched = watchedRoots().some((item) => path.resolve(item).toLowerCase() === path.resolve(root).toLowerCase());
  if (!params.force && watched && state.last?.ok && state.built === state.changes) return {...state.last, elapsedMs: 0};
  const running = build(root, context, pseudo);
  state.running = running;
  try {
    return await running;
  } finally {
    if (state.running === running) state.running = null;
  }
}

export const methods: Record<string, Handler> = {
  "preview.runtime": locateRuntime as Handler,
  "preview.build": ensureBuild as Handler,
};
