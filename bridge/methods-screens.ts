// Screens: compiles a project's TSX screen to its canonical PrismatiX UI
// document with the project's own toolchain (the TypeScript and Authoring SDK
// its CLI uses), exactly as `prismatix validate` lowers it, so the Studio can
// draw and inspect any screen, including hand-written ones with code in them.
//
// screens.compile     {projectRoot, path, check?} -> {document, sources, diagnostics, ...}
// screens.compileMany {projectRoot, paths}        -> the same, by path
// screens.contract    {projectRoot}               -> Player data paths, lookup names, actions
//
// The work (screen-compile.ts) runs in a screen worker (screen-workers.ts):
// a screen is code, and one that never finishes is stopped there after a time
// limit and reported as a diagnostic instead of holding up the bridge.

import path from "node:path";
import {methods as core, type BridgeContext} from "./methods.ts";
import {assertProjectCodeAllowed} from "./trust.ts";
import type {LocatedCli, ScreenDiagnostic} from "./screen-compile.ts";
import {compileScreenInWorker, screenContractInWorker, ScreenTimeoutError} from "./screen-workers.ts";

export type {ScreenDiagnostic};

type Handler = (params: never, context: BridgeContext) => unknown;
type Locate = (params: {projectRoot?: string}, context: BridgeContext) => Promise<LocatedCli>;

interface CompileParams {
  projectRoot: string;
  path: string;
  check?: boolean;
  kind?: "scene" | "component";
}

async function located(projectRoot: string, context: BridgeContext): Promise<LocatedCli> {
  // A screen is the project's code: it is evaluated only for a trusted project (bridge/trust.ts).
  await assertProjectCodeAllowed(path.resolve(String(projectRoot)), {findProject: async () => null});
  const found = await (core["cli.locate"] as unknown as Locate)({projectRoot}, context);
  if (!found.cli || !found.source) throw Object.assign(new Error("No PrismatiX CLI was found for this project"), {code: "no-cli"});
  return {cli: found.cli, source: found.source};
}

async function compile(params: CompileParams, context: BridgeContext) {
  const started = Date.now();
  try {
    return await compileScreenInWorker(params, await located(params.projectRoot, context));
  } catch (error) {
    if (!(error instanceof ScreenTimeoutError)) throw error;
    const file = path.normalize(String(params.path));
    const diagnostic: ScreenDiagnostic = {
      severity: "error", code: "PXSTUDIOUI1003", message: `${error.message} (a loop that never ends?)`,
      path: path.relative(String(params.projectRoot), file).replaceAll("\\", "/"),
    };
    return {path: file.replaceAll("\\", "/"), document: null, sources: {}, diagnostics: [diagnostic], elapsedMs: Date.now() - started};
  }
}

export const methods: Record<string, Handler> = {
  "screens.compile": compile as Handler,
  "screens.compileMany": (async (params: {projectRoot: string; paths: string[]}, context: BridgeContext) => {
    const results: Record<string, unknown> = {};
    for (const item of params.paths) {
      try {
        results[item] = await compile({projectRoot: params.projectRoot, path: item}, context);
      } catch (error) {
        if ((error as {code?: unknown}).code === "untrusted") throw error;
        results[item] = {path: item, document: null, sources: {}, diagnostics: [{severity: "error", code: "PXSTUDIOUI1002", message: (error as Error).message}]};
      }
    }
    return results;
  }) as Handler,
  "screens.contract": (async (params: {projectRoot: string}, context: BridgeContext) =>
    screenContractInWorker(params, await located(params.projectRoot, context))) as Handler,
};
