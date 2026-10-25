import {create} from "zustand";
import {fs} from "@/lib/host/bridge";
import {useLocale} from "@/lib/i18n";
import {useProject} from "@/lib/project/store";
import type {StudioContributions, StudioPermission} from "@/lib/extensions/manifest";
import {globMatcher} from "@/lib/extensions/patterns";
import {decide, readConsent, writeConsent, type ConsentMap} from "./consent";
import {SandboxFrame, type ImportSource, type Locale, type OptionItem, type Registrations, type Theme} from "./sandbox";

// The Studio sides of the open project's extensions: which ones may run
// (Studio version, the user's consent), one headless sandbox per loaded
// extension for parameter options, and the state the Extensions workspace
// shows. Nothing an extension does can throw into Studio: load failures and
// later errors are recorded on its entry here.

export interface StudioSideInfo {
  /** Contributions are qualified with it: the package id (`owen/live2d`) or the manifest id. */
  id: string;
  manifestId: string;
  version: string;
  /** Project-relative manifest path. */
  rel: string;
  manifestPath: string;
  /** Absolute path of `studio.entry`; null when the manifest's path is unusable. */
  entryPath: string | null;
  /** Bumps when the entry file changes, so the side reloads. */
  entryStamp: number;
  requiredStudioVersion: string;
  compatible: boolean;
  permissions: StudioPermission[];
  contributes: StudioContributions;
  /** Installed from a .pxext (listed in the lock). */
  installed: boolean;
  /** Has a game side too. */
  game: boolean;
}

export type SideStatus = "asking" | "loading" | "loaded" | "notAllowed" | "incompatible" | "error";

export interface StudioSideState extends StudioSideInfo {
  status: SideStatus;
  /** Why it failed to load, or the last error it threw after loading. */
  error?: string;
  registered?: Registrations;
}

interface HostState {
  root: string | null;
  sides: Record<string, StudioSideState>;
  consent: ConsentMap | null;
  /** Extensions waiting for the user's answer, oldest first. */
  asking: string[];
}

export const useStudioHost = create<HostState>(() => ({root: null, sides: {}, consent: null, asking: []}));

export const studioVersion: string = __STUDIO_VERSION__;

interface Runtime {
  key: string;
  frame: SandboxFrame;
  source: string;
}

const runtimes = new Map<string, Runtime>();
/** The runtime key last started per side: a side that failed is not retried until it changes or is reloaded. */
const attempted = new Map<string, string>();
/** Prompts closed without an answer this session: not asked again until the switch is turned on. */
const dismissed = new Set<string>();
let hidden: HTMLElement | null = null;

function hiddenContainer(): HTMLElement {
  if (hidden?.isConnected) return hidden;
  hidden = document.createElement("div");
  hidden.setAttribute("aria-hidden", "true");
  hidden.dataset.studioExtensions = "";
  Object.assign(hidden.style, {position: "fixed", width: "0", height: "0", overflow: "hidden", visibility: "hidden", pointerEvents: "none"});
  document.body.appendChild(hidden);
  return hidden;
}

export function currentTheme(): Theme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export function currentLocale(): Locale {
  return useLocale.getState().locale;
}

function runtimeKey(info: StudioSideInfo): string {
  return `${info.entryPath}|${info.entryStamp}|${[...info.permissions].sort().join(",")}`;
}

function patch(id: string, change: Partial<StudioSideState>) {
  useStudioHost.setState((state) => {
    const current = state.sides[id];
    if (!current) return state;
    const next = {...current, ...change};
    for (const key of Object.keys(change) as (keyof StudioSideState)[]) if (change[key] === undefined) delete next[key];
    return {sides: {...state.sides, [id]: next}};
  });
}

function stop(id: string) {
  runtimes.get(id)?.frame.dispose();
  runtimes.delete(id);
}

let refreshTimer: ReturnType<typeof setTimeout> | undefined;
function refreshSoon() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => void useProject.getState().refreshFiles(), 300);
}

async function start(info: StudioSideInfo, key: string) {
  const root = useStudioHost.getState().root;
  if (!root || !info.entryPath) return;
  stop(info.id);
  patch(info.id, {status: "loading", error: undefined, registered: undefined});
  let source: string;
  try {
    source = await fs.read(info.entryPath);
  } catch {
    patch(info.id, {status: "error", error: `Cannot read ${info.entryPath.slice(root.length + 1)}`});
    return;
  }
  // Something else started or stopped it while the file was read.
  if (useStudioHost.getState().sides[info.id]?.status !== "loading" || runtimes.has(info.id)) return;
  const frame = new SandboxFrame({
    root,
    permissions: info.permissions,
    source,
    container: hiddenContainer(),
    title: `${info.id} (Studio side)`,
    locale: currentLocale(),
    theme: currentTheme(),
    onError: (message) => patch(info.id, {error: message}),
    afterWrite: refreshSoon,
  });
  runtimes.set(info.id, {key, frame, source});
  try {
    const registered = await frame.ready;
    if (runtimes.get(info.id)?.frame === frame) patch(info.id, {status: "loaded", registered, error: undefined});
  } catch (error) {
    if (runtimes.get(info.id)?.frame !== frame) return;
    runtimes.delete(info.id);
    frame.dispose();
    patch(info.id, {status: "error", error: (error as Error).message});
  }
}

/** Brings one side in line with its manifest and the user's answer. */
function settle(info: StudioSideInfo) {
  const state = useStudioHost.getState();
  const current = state.sides[info.id];
  if (!info.compatible) {
    stop(info.id);
    attempted.delete(info.id);
    if (current?.status !== "incompatible") patch(info.id, {status: "incompatible", error: undefined, registered: undefined});
    return;
  }
  if (!info.entryPath) {
    stop(info.id);
    patch(info.id, {status: "error", error: "studio.entry must be a .js file inside the extension's folder", registered: undefined});
    return;
  }
  if (state.consent === null) return;
  const decision = decide(state.consent[info.id], info.permissions);
  if (decision === "declined") {
    stop(info.id);
    attempted.delete(info.id);
    if (current?.status !== "notAllowed") patch(info.id, {status: "notAllowed", error: undefined, registered: undefined});
    return;
  }
  if (decision === "ask") {
    stop(info.id);
    attempted.delete(info.id);
    if (current?.status !== "asking") patch(info.id, {status: "asking", error: undefined, registered: undefined});
    if (!state.asking.includes(info.id) && !dismissed.has(info.id)) useStudioHost.setState({asking: [...state.asking, info.id]});
    return;
  }
  const key = runtimeKey(info);
  if (attempted.get(info.id) === key) return;
  attempted.set(info.id, key);
  void start(info, key);
}

/** The project's Studio sides changed (manifests, files, lock); called by StudioExtensionsHost. */
export function syncSides(root: string, infos: readonly StudioSideInfo[]) {
  const state = useStudioHost.getState();
  if (state.root !== root) {
    resetHost();
    useStudioHost.setState({root});
  }
  const ids = new Set(infos.map((info) => info.id));
  const sides = {...useStudioHost.getState().sides};
  let changed = false;
  for (const id of Object.keys(sides)) {
    if (ids.has(id)) continue;
    stop(id);
    attempted.delete(id);
    delete sides[id];
    changed = true;
  }
  for (const info of infos) {
    const current = sides[info.id];
    const same = current && JSON.stringify({...current, status: undefined, error: undefined, registered: undefined}) ===
      JSON.stringify({...info, status: undefined, error: undefined, registered: undefined});
    if (!same) {
      sides[info.id] = {...info, status: current?.status ?? "loading", ...(current?.error ? {error: current.error} : {}),
        ...(current?.registered ? {registered: current.registered} : {})};
      changed = true;
    }
  }
  const asking = useStudioHost.getState().asking.filter((id) => ids.has(id));
  if (changed || asking.length !== useStudioHost.getState().asking.length) useStudioHost.setState({sides, asking});
  for (const info of infos) settle(info);
}

export async function loadConsent() {
  const consent = await readConsent();
  useStudioHost.setState({consent});
}

/** The user's answer to the consent prompt (or the workspace switch). */
/** The prompt was closed without an answer: it stays unloaded and is asked again next session. */
export function dismiss(id: string) {
  dismissed.add(id);
  useStudioHost.setState((state) => ({asking: state.asking.filter((item) => item !== id)}));
}

export async function answer(id: string, allow: boolean) {
  const side = useStudioHost.getState().sides[id];
  useStudioHost.setState((state) => ({asking: state.asking.filter((item) => item !== id)}));
  if (!side) return;
  const consent = await writeConsent(id, allow ? {allowed: [...side.permissions]} : {declined: [...side.permissions]});
  useStudioHost.setState({consent});
  settle(side);
}

/** The workspace switch: on asks for consent again, off remembers it as declined. */
export function setEnabled(id: string, on: boolean) {
  const side = useStudioHost.getState().sides[id];
  if (!side) return;
  if (!on) {
    void answer(id, false);
    return;
  }
  stop(id);
  dismissed.delete(id);
  patch(id, {status: "asking", error: undefined});
  useStudioHost.setState((state) => ({asking: state.asking.includes(id) ? state.asking : [...state.asking, id]}));
}

export function reload(id: string) {
  const side = useStudioHost.getState().sides[id];
  if (!side) return;
  stop(id);
  attempted.delete(id);
  patch(id, {status: "loading", error: undefined, registered: undefined});
  settle(side);
}

export function resetHost() {
  for (const id of [...runtimes.keys()]) stop(id);
  attempted.clear();
  dismissed.clear();
  useStudioHost.setState({root: null, sides: {}, asking: []});
}

/** The loaded entry text, for an inspector's own frame. */
export function loadedSource(id: string): string | null {
  return useStudioHost.getState().sides[id]?.status === "loaded" ? runtimes.get(id)?.source ?? null : null;
}

export function recordError(id: string, message: string) {
  patch(id, {error: message});
}

/** `owen/live2d:motions` -> extension and contribution ids. */
export function splitQualified(qualified: string): {extension: string; id: string} | null {
  const at = qualified.lastIndexOf(":");
  return at > 0 && at < qualified.length - 1 ? {extension: qualified.slice(0, at), id: qualified.slice(at + 1)} : null;
}

/**
 * The side a provider's extension part names: its package id, or, like the
 * engine's own check, `<owner>/<name>` for an extension not installed from a
 * package whose manifest id is `name` (an author's source copy names its
 * providers the way the published package will).
 */
export function providerSide(extension: string, sides = useStudioHost.getState().sides): StudioSideState | undefined {
  if (sides[extension]) return sides[extension];
  const name = extension.slice(extension.lastIndexOf("/") + 1);
  return extension.includes("/") ? Object.values(sides).find((side) => !side.installed && side.manifestId === name) : undefined;
}

/** Options from a `parameterOptions` provider; rejects when its extension is not loaded or the provider fails. */
export async function provideOptions(qualified: string, parameters: Record<string, unknown>): Promise<OptionItem[]> {
  const parts = splitQualified(qualified);
  if (!parts) throw new Error(`"${qualified}" is not <extension>:<id>`);
  const side = providerSide(parts.extension);
  if (!side) throw new Error(`No extension "${parts.extension}" with a Studio side is registered`);
  const runtime = runtimes.get(side.id);
  if (!runtime || (side.status !== "loaded" && side.status !== "loading")) throw new Error(`The Studio side of ${side.id} is not loaded`);
  try {
    return await runtime.frame.invoke(parts.id, parameters, currentLocale());
  } catch (error) {
    recordError(side.id, `${qualified}: ${(error as Error).message}`);
    throw error;
  }
}

// Asset types -------------------------------------------------------------------------

export interface ContributedAssetType {
  /** `<extension id>:<asset type id>`. */
  qualifiedId: string;
  extensionId: string;
  id: string;
  displayName: string;
  description?: string;
  match(name: string): boolean;
}

/**
 * Asset types of every compatible Studio side. Classifying files runs no
 * extension code, so it does not wait for consent.
 */
export function contributedAssetTypes(sides: Record<string, StudioSideState>): ContributedAssetType[] {
  const result: ContributedAssetType[] = [];
  for (const side of Object.values(sides)) {
    if (!side.compatible) continue;
    for (const type of side.contributes.assetTypes ?? []) {
      if (typeof type?.id !== "string" || !Array.isArray(type.patterns)) continue;
      const matchers = type.patterns.filter((pattern): pattern is string => typeof pattern === "string" && pattern.length > 0).map(globMatcher);
      if (matchers.length === 0) continue;
      result.push({
        qualifiedId: `${side.id}:${type.id}`,
        extensionId: side.id,
        id: type.id,
        displayName: typeof type.displayName === "string" && type.displayName ? type.displayName : type.id,
        ...(typeof type.description === "string" ? {description: type.description} : {}),
        match: (name) => matchers.some((matcher) => matcher(name)),
      });
    }
  }
  return result.sort((a, b) => a.qualifiedId.localeCompare(b.qualifiedId));
}

let typesCache: {signature: string; types: ContributedAssetType[]} | null = null;

/** The same array until a side's asset types (or compatibility) change, so the library is not rebuilt for status changes. */
export function useContributedAssetTypes(): ContributedAssetType[] {
  return useStudioHost((state) => {
    const signature = JSON.stringify(Object.values(state.sides).map((side) => [side.id, side.compatible, side.contributes.assetTypes ?? null]));
    if (typesCache?.signature !== signature) typesCache = {signature, types: contributedAssetTypes(state.sides)};
    return typesCache.types;
  });
}

// Importers ---------------------------------------------------------------------------

export interface ContributedImporter {
  /** `<extension id>:<importer id>`. */
  qualifiedId: string;
  extensionId: string;
  id: string;
  displayName: string;
  description?: string;
  pick: "directory" | "files";
  accept?: string[];
}

/** Importers of every compatible Studio side; listing them runs no extension code. */
export function contributedImporters(sides: Record<string, StudioSideState>): ContributedImporter[] {
  const result: ContributedImporter[] = [];
  for (const side of Object.values(sides)) {
    if (!side.compatible) continue;
    for (const importer of side.contributes.importers ?? []) {
      if (typeof importer?.id !== "string" || (importer.pick !== "directory" && importer.pick !== "files")) continue;
      result.push({
        qualifiedId: `${side.id}:${importer.id}`,
        extensionId: side.id,
        id: importer.id,
        displayName: typeof importer.displayName === "string" && importer.displayName ? importer.displayName : importer.id,
        ...(typeof importer.description === "string" ? {description: importer.description} : {}),
        pick: importer.pick,
        ...(Array.isArray(importer.accept) ? {accept: importer.accept.filter((item): item is string => typeof item === "string")} : {}),
      });
    }
  }
  return result.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

let importersCache: {signature: string; importers: ContributedImporter[]} | null = null;

export function useContributedImporters(): ContributedImporter[] {
  return useStudioHost((state) => {
    const signature = JSON.stringify(Object.values(state.sides).map((side) => [side.id, side.compatible, side.contributes.importers ?? null]));
    if (importersCache?.signature !== signature) importersCache = {signature, importers: contributedImporters(state.sides)};
    return importersCache.importers;
  });
}

/** Why an importer cannot run now: its side is waiting for the user's consent, was declined, or failed. */
export class ImporterUnavailable extends Error {
  constructor(readonly extensionId: string, readonly status: SideStatus | "missing") {
    super(`The Studio side of ${extensionId} is ${status}`);
  }
}

/** The importer's plan for what the user picked (unchecked: see importers.ts). */
export async function planImport(qualified: string, source: ImportSource): Promise<unknown> {
  const parts = splitQualified(qualified);
  if (!parts) throw new Error(`"${qualified}" is not <extension>:<id>`);
  const side = useStudioHost.getState().sides[parts.extension];
  if (!side) throw new ImporterUnavailable(parts.extension, "missing");
  const runtime = runtimes.get(side.id);
  if (!runtime || side.status !== "loaded") throw new ImporterUnavailable(side.id, side.status);
  if (side.registered && !side.registered.importers.includes(parts.id))
    throw new Error(`${side.id} did not register the importer "${parts.id}" (studio.importers.register)`);
  try {
    return await runtime.frame.planImport(parts.id, source, currentLocale());
  } catch (error) {
    recordError(side.id, `${qualified}: ${(error as Error).message}`);
    throw error;
  }
}
