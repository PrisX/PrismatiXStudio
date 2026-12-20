// Screens: compiles a project's TSX screen to its canonical PrismatiX UI
// document with the project's own toolchain (the TypeScript and Authoring SDK
// its CLI uses), exactly as `prismatix validate` lowers it, so the Studio can
// draw and inspect any screen, including hand-written ones with code in them.
//
// screens.compile     {projectRoot, path, check?} -> {document, sources, diagnostics, ...}
// screens.compileMany {projectRoot, paths}        -> the same, by path
// screens.contract    {projectRoot}               -> Player data paths, lookup names, actions
// screens.builtin     {projectRoot, route}        -> {document}: the stock Player's own screen (a file, no code)
//
// A TSX screen is compiled by the engine's permission-limited path:
// `prismatix ui compile <file> --json --no-typecheck` through the warm CLI
// worker (methods.ts execCli: the CLI's runCommand), which evaluates the
// screen in a child Node process under the permission model, so a screen
// cannot touch files, start programs or load addons. Its report is mapped
// onto the Studio's compile result (screen-cli.ts). A screen that never
// finishes is stopped after a time limit and reported as a diagnostic. The
// type check (`check`, on request) is the same command with
// `--typecheck-only`: TypeScript reads the program and nothing runs. A
// canonical .pxui file holds no code: it is read as JSON. The trust gate
// stays in front of all of it.

import {readFile, stat} from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {execCli, methods as core, type BridgeContext} from "./methods.ts";
import {assertProjectCodeAllowed} from "./trust.ts";
import type {LocatedCli, ScreenDiagnostic} from "./screen-contract.ts";
import {screenContractInWorker, screenLimits} from "./screen-workers.ts";
import {readUiCompileReport, screenFromUiReport} from "./screen-cli.ts";

export type {ScreenDiagnostic};

type Handler = (params: never, context: BridgeContext) => unknown;
type Located = LocatedCli & {sdk?: string | null; delegate?: boolean};
type Locate = (params: {projectRoot?: string}, context: BridgeContext) => Promise<Located>;

interface CompileParams {
  projectRoot: string;
  path: string;
  check?: boolean;
  kind?: "scene" | "component";
}

async function locatedFull(projectRoot: string, context: BridgeContext): Promise<Located & {cli: string}> {
  // A screen is the project's code: it is evaluated only for a trusted project (bridge/trust.ts).
  await assertProjectCodeAllowed(path.resolve(String(projectRoot)), {findProject: async () => null});
  const found = await (core["cli.locate"] as unknown as Locate)({projectRoot}, context);
  if (!found.cli || !found.source) throw Object.assign(new Error("No PrismatiX CLI was found for this project"), {code: "no-cli"});
  return {...found, cli: found.cli};
}

async function located(projectRoot: string, context: BridgeContext): Promise<LocatedCli> {
  const found = await locatedFull(projectRoot, context);
  return {cli: found.cli, source: found.source};
}

function timedOut(params: CompileParams, seconds: number, started: number) {
  const file = path.normalize(String(params.path));
  const diagnostic: ScreenDiagnostic = {
    severity: "error", code: "PXSTUDIOUI1003", message: `The screen did not finish within ${seconds} s and was stopped (a loop that never ends?)`,
    path: path.relative(String(params.projectRoot), file).replaceAll("\\", "/"),
  };
  return {path: file.replaceAll("\\", "/"), document: null, sources: {}, diagnostics: [diagnostic], elapsedMs: Date.now() - started};
}

/**
 * Compiled screens by CLI, file and kind, with the size and time of every file
 * the compile read (the screen, what it imports, prismatix.json, the CLI): a
 * screen nothing changed in answers from here instead of starting the
 * engine's evaluator again (a child Node process, about half a second).
 */
const compiledCache = new Map<string, {stamp: string; result: NonNullable<Awaited<ReturnType<typeof compileFresh>>>}>();
const cacheLimit = 256;

/** The project files a compile read besides the screen (the CLI's `dependencies`). */
const dependenciesOf = (result: object): string[] => ("dependencies" in result && Array.isArray(result.dependencies) ? result.dependencies as string[] : []);

async function stampOf(files: readonly string[]): Promise<string | null> {
  const parts: string[] = [];
  for (const file of files) {
    try {
      const info = await stat(file);
      parts.push(`${file}:${info.size}:${info.mtimeMs}`);
    } catch {
      return null;
    }
  }
  return parts.join("|");
}

/** `prismatix ui compile` through the warm CLI worker, or its cached answer. */
async function compileWithCli(params: CompileParams, found: Located & {cli: string}, started: number) {
  const root = path.resolve(String(params.projectRoot));
  const file = path.resolve(String(params.path));
  const key = `${found.cli}\n${file}\n${params.kind ?? ""}`;
  const fixed = [file, path.join(root, "prismatix.json"), found.cli];
  const cached = compiledCache.get(key);
  if (cached) {
    const stamp = await stampOf([...fixed, ...dependenciesOf(cached.result).map((item) => path.resolve(root, item))]);
    if (stamp === cached.stamp) return {...cached.result, diagnostics: [...cached.result.diagnostics], elapsedMs: Date.now() - started};
  }
  // Stamped before the compile: a save during it is seen next time.
  const before = await stampOf(fixed);
  const result = await compileFresh(params, found, started, root, file);
  if (result && result.document && before !== null) {
    const deps = dependenciesOf(result).map((item) => path.resolve(root, item));
    const stamp = await stampOf([...fixed, ...deps]);
    if (stamp !== null && stamp.startsWith(before)) {
      compiledCache.delete(key);
      compiledCache.set(key, {stamp, result: {...result, diagnostics: [...result.diagnostics]}});
      if (compiledCache.size > cacheLimit) compiledCache.delete(compiledCache.keys().next().value!);
    }
  }
  return result;
}

/**
 * One `prismatix ui compile`: `--no-typecheck` to draw the screen (running
 * it), `--typecheck-only` for the type check on request (nothing runs).
 */
async function compileFresh(params: CompileParams, found: Located & {cli: string}, started: number, root: string, file: string, mode: "run" | "typecheck" = "run") {
  const args = ["ui", "compile", file, "--project", root, ...(params.kind ? ["--kind", params.kind] : []),
    mode === "run" ? "--no-typecheck" : "--typecheck-only", "--json"];
  const limit = mode === "run" ? screenLimits.timeoutMs : screenLimits.checkTimeoutMs;
  const run = await execCli({cli: found.cli, sdk: found.sdk ?? null, delegate: found.delegate}, args, root, limit);
  if (run.code === null) return timedOut(params, Math.round(limit / 1000), started);
  const report = readUiCompileReport(run.stdout);
  if (!report) {
    const message = `${run.stderr}\n${run.stdout}`.trim().split(/\r?\n/u).slice(-3).join("\n");
    return {path: file.replaceAll("\\", "/"), document: null, sources: {},
      diagnostics: [{severity: "error" as const, code: "PXCLI1700", message: "UI compile failed", details: message,
        path: path.relative(root, file).replaceAll("\\", "/")}], elapsedMs: Date.now() - started};
  }
  return {...screenFromUiReport(report, {root, file, elapsedMs: Date.now() - started}),
    toolchain: {source: found.source ?? "engine", sdk: (found.sdk ?? "").replaceAll("\\", "/"), version: null, typescript: "cli"}};
}

/** A canonical .pxui (or .pxuicomponent) file: already the document, no code to run. */
async function canonical(params: CompileParams, started: number) {
  const file = path.normalize(String(params.path));
  const where = path.relative(String(params.projectRoot), file).replaceAll("\\", "/");
  try {
    const document = JSON.parse(await readFile(file, "utf8")) as unknown;
    return {path: file.replaceAll("\\", "/"), document, sources: {}, diagnostics: [] as ScreenDiagnostic[], elapsedMs: Date.now() - started};
  } catch (error) {
    return {path: file.replaceAll("\\", "/"), document: null, sources: {}, elapsedMs: Date.now() - started,
      diagnostics: [{severity: "error", code: "PXSTUDIOUI1001", message: "The UI document is not valid JSON", details: String(error), path: where}] as ScreenDiagnostic[]};
  }
}

async function compile(params: CompileParams, context: BridgeContext) {
  const started = Date.now();
  const found = await locatedFull(params.projectRoot, context);
  if (!/\.(?:tsx|jsx)$/iu.test(String(params.path))) return canonical(params, started);
  const compiled = await compileWithCli(params, found, started);
  if (params.check) {
    // TypeScript's check of the same file, nothing run (on request only).
    const checked = await compileFresh(params, found, started, path.resolve(String(params.projectRoot)), path.resolve(String(params.path)), "typecheck");
    const seen = new Set(compiled.diagnostics.map((item) => `${item.code}|${item.line ?? ""}|${item.column ?? ""}|${item.message}`));
    compiled.diagnostics.unshift(...checked.diagnostics.filter((item) => !seen.has(`${item.code}|${item.line ?? ""}|${item.column ?? ""}|${item.message}`)));
  }
  return compiled;
}

/**
 * One of the stock Player's own screens (BuiltinUI/<route>.pxui beside the
 * Runtime the project's CLI finds, as `prismatix eject ui` reads it): the
 * places' cards draw a screen the project has not made its own. A file, no
 * code: null when the Runtime has none.
 */
const builtinRoutes = new Set(["title", "hud", "backlog", "save", "load", "gallery", "settings"]);
const builtinCache = new Map<string, unknown>();
async function builtinScreen(params: {projectRoot: string; route: string}, context: BridgeContext) {
  const route = String(params.route);
  if (!builtinRoutes.has(route)) return {document: null};
  const found = await (core["cli.locate"] as unknown as Locate)({projectRoot: params.projectRoot}, context);
  if (!found.cli) return {document: null};
  const key = `${found.cli}|${route}`;
  if (builtinCache.has(key)) return {document: builtinCache.get(key)};
  let document: unknown = null;
  try {
    const discovery = await import(pathToFileURL(path.join(path.dirname(found.cli), "runtime-discovery.js")).href) as {
      discoverRuntimeTool(tool: "player"): Promise<{path: string}>;
    };
    const base = path.dirname((await discovery.discoverRuntimeTool("player")).path);
    for (const folder of [path.join(base, "BuiltinUI"), path.join(base, "..", "share", "PrismatiX", "BuiltinUI"), path.join(base, "share", "PrismatiX", "BuiltinUI")]) {
      const text = await readFile(path.join(folder, `${route}.pxui`), "utf8").catch(() => null);
      if (text !== null) {
        document = JSON.parse(text) as unknown;
        break;
      }
    }
  } catch {
    // No Runtime beside this CLI, or one without its screens: the card says the place without a picture.
  }
  builtinCache.set(key, document);
  return {document};
}

export const methods: Record<string, Handler> = {
  "screens.compile": compile as Handler,
  "screens.builtin": builtinScreen as Handler,
  "screens.compileMany": (async (params: {projectRoot: string; paths: string[]}, context: BridgeContext) => {
    const results: Record<string, unknown> = {};
    // A few at a time: each compile that is not cached runs the engine's evaluator in a process of its own.
    const queue = [...params.paths];
    const one = async (item: string) => {
      try {
        results[item] = await compile({projectRoot: params.projectRoot, path: item}, context);
      } catch (error) {
        if ((error as {code?: unknown}).code === "untrusted") throw error;
        results[item] = {path: item, document: null, sources: {}, diagnostics: [{severity: "error", code: "PXSTUDIOUI1002", message: (error as Error).message}]};
      }
    };
    await Promise.all(Array.from({length: Math.min(3, queue.length)}, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await one(item);
    }));
    return Object.fromEntries(params.paths.filter((item) => item in results).map((item) => [item, results[item]]));
  }) as Handler,
  "screens.contract": (async (params: {projectRoot: string}, context: BridgeContext) =>
    screenContractInWorker(params, await located(params.projectRoot, context))) as Handler,
};
