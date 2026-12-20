import {create} from "zustand";
import {call} from "@/lib/host/bridge";
import {t} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {useProject} from "@/lib/project/store";
import {codeRuns, isUntrustedError} from "@/lib/project/trust";
import type {CanonicalDocument} from "./canonical.ts";
import {fallbackPlayerActions, type PlayerActionSpec} from "./actions.ts";
import type {JsonValue} from "./model.ts";

// Typed wrappers for bridge/methods-screens.ts.

export interface ScreenDiagnostic {
  severity: "error" | "warning" | "information";
  code: string;
  message: string;
  details?: string;
  /** The engine's advice, when it gives some. */
  hint?: string;
  path?: string;
  line?: number;
  column?: number;
  node?: number;
}

export interface CompiledScreen {
  path: string;
  document: CanonicalDocument | null;
  /** Canonical node index -> authored JSX location. */
  sources: Record<number, {path: string; line: number; column: number}>;
  diagnostics: ScreenDiagnostic[];
  seeds?: string[];
  documentIdentity?: {id?: string; stableId?: string};
  elapsedMs: number;
  toolchain?: {source: "project" | "engine"; sdk: string; version: string | null; typescript: string};
}

export interface ScreenContract {
  dataPaths: string[];
  authorDataPaths: string[];
  /** What the project's extensions publish for screens (manifest `uiData`), by path. */
  extensionData?: Record<string, {type: string; fields?: string[]; description?: string; descriptions?: Record<string, string>; extension: string; manifest: string}>;
  localeStrings: string[];
  strings: Record<string, string>;
  inputActions: string[];
  lookupNames: string[];
  lookupPrefixes: string[];
  playerActions: Record<string, PlayerActionSpec>;
  options: Record<string, {default?: number; min?: number; max?: number; choices?: number[]; binds?: string}>;
  version: string | null;
}

/**
 * A screen is the project's code: until the open project is trusted it is not
 * compiled (the bridge would refuse anyway). It shows one line saying so, and
 * the toast with "Trust this project" (lib/project/trust.ts).
 */
function mayRun(projectRoot: string): boolean {
  // Drawing a screen is not an action the author took: no line here (the status bar says the project is restricted).
  return useProject.getState().root !== projectRoot || codeRuns();
}

const restrictedCode = "PXSTUDIOTRUST";

function restricted(path: string): CompiledScreen {
  return {path, document: null, sources: {}, diagnostics: [{severity: "information", code: restrictedCode, message: t(appBasics, "restricted.screen")}], elapsedMs: 0};
}

/** Whether a compiled screen is the stand-in for one not drawn until the project is trusted (paused, not a failure). */
export function isRestrictedScreen(result: Pick<CompiledScreen, "diagnostics"> | null | undefined): boolean {
  return result?.diagnostics.some((item) => item.code === restrictedCode) ?? false;
}

export const screensApi = {
  compile: (projectRoot: string, path: string, options: {check?: boolean} = {}) =>
    mayRun(projectRoot) ? call<CompiledScreen>("screens.compile", {projectRoot, path, ...options}) : Promise.resolve(restricted(path)),
  compileMany: (projectRoot: string, paths: string[]) =>
    mayRun(projectRoot)
      ? call<Record<string, CompiledScreen>>("screens.compileMany", {projectRoot, paths})
      : Promise.resolve(Object.fromEntries(paths.map((path) => [path, restricted(path)]))),
  /** The stock Player's own screen for a route (its .pxui beside the Runtime), or null. */
  builtin: (projectRoot: string, route: string) => call<{document: unknown}>("screens.builtin", {projectRoot, route}).then((result) => result.document).catch(() => null),
  contract: (projectRoot: string) => (mayRun(projectRoot) ? call<ScreenContract>("screens.contract", {projectRoot}) : Promise.resolve(emptyContract)),
};

const emptyContract: ScreenContract = {
  dataPaths: [], authorDataPaths: [], localeStrings: [], strings: {}, inputActions: [], lookupNames: [], lookupPrefixes: [],
  playerActions: fallbackPlayerActions, options: {}, version: null,
};

interface ContractState {
  root: string | null;
  contract: ScreenContract;
  loading: boolean;
  error: string | null;
  load(root: string, force?: boolean): Promise<void>;
}

export const useScreenContract = create<ContractState>((set, get) => ({
  root: null,
  contract: emptyContract,
  loading: false,
  error: null,
  async load(root, force) {
    if (!force && get().root === root && !get().error) return;
    set({root, loading: true});
    try {
      const contract = await screensApi.contract(root);
      set({contract: {...emptyContract, ...contract, playerActions: Object.keys(contract.playerActions ?? {}).length ? contract.playerActions : fallbackPlayerActions}, loading: false, error: null});
    } catch (error) {
      // Refused because the project is not trusted: paused, the contract stays the Studio's own.
      if (isUntrustedError(error)) set({contract: emptyContract, loading: false, error: null});
      else set({loading: false, error: (error as Error).message});
    }
  },
}));

// Compiled screens, for drawing hand-written screens and list thumbnails.
// Keyed by path; refreshed when the project's revision moves past `revision`.
interface CompiledState {
  entries: Record<string, {result: CompiledScreen | null; error?: string; revision: number; loading: boolean}>;
  compile(root: string, path: string, revision: number, force?: boolean): Promise<CompiledScreen | null>;
}

const inflight = new Map<string, Promise<CompiledScreen | null>>();

export const useCompiledScreens = create<CompiledState>((set, get) => ({
  entries: {},
  async compile(root, path, revision, force) {
    const current = get().entries[path];
    if (!force && current && current.revision >= revision && !current.loading) return current.result;
    const key = `${path}@${revision}`;
    const pending = inflight.get(key);
    if (pending) return pending;
    set((state) => ({entries: {...state.entries, [path]: {result: current?.result ?? null, revision: current?.revision ?? -1, loading: true}}}));
    const promise = screensApi.compile(root, path)
      .then((result) => {
        set((state) => ({entries: {...state.entries, [path]: {result, revision, loading: false}}}));
        return result;
      })
      .catch((error: Error) => {
        // Refused because the project is not trusted (it changed meanwhile): the paused stand-in, not an error.
        if (isUntrustedError(error)) {
          const paused = restricted(path);
          set((state) => ({entries: {...state.entries, [path]: {result: paused, revision, loading: false}}}));
          return paused;
        }
        set((state) => ({entries: {...state.entries, [path]: {result: null, error: error.message, revision, loading: false}}}));
        return null;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, promise);
    return promise;
  },
}));

export function uiDataOf(settings: Record<string, unknown> | undefined): Record<string, JsonValue> {
  const value = settings?.["player.uiData"];
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, JsonValue> : {};
}

// Trusting the project (or taking it back) draws its screens afresh.
useProject.subscribe((state, previous) => {
  if (state.codeTrust === previous.codeTrust || state.root !== previous.root) return;
  useCompiledScreens.setState({entries: {}});
  useScreenContract.setState({root: null, contract: emptyContract, error: null});
});
