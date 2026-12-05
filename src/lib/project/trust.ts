import {toast} from "sonner";
import {create} from "zustand";
import {app, BridgeError, cli, project as bridgeProject, setCliGuard, type ProjectIdentity} from "@/lib/host/bridge";
import {platform} from "@/lib/host/native";
import {t} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {updateSettings} from "@/lib/settings";
import type {Settings} from "@/lib/settings-update";
import {useProject, type Diagnostic, type ProjectState} from "./store";

// Checking, playing, building or drawing a project's screens runs that
// project's code (its screens and scripts, native libraries, possibly its
// own engine) with access to the author's files. A project opens
// "restricted" until the author trusts it: editing, browsing and reading
// all work; nothing of the CLI runs (bridge/trust.ts refuses with
// `untrusted`). There is no "this project has no code" shortcut: every
// project not created by this Studio and not trusted before is asked about.
//
// The answer is kept in the settings file (`projectTrust`), one entry per
// trusted project, keyed by the folder's real path and identity on disk, so
// a different project later placed at the same path is asked about again.
// A project the Studio created itself is trusted; projects already in the
// recent list when this version first ran were trusted once (`migrateTrust`).
//
// Trusting a project that carries its own engine asks a second, smaller
// question: run it with that engine or with the Studio's. The action that
// asked for trust (Play, Check, a build) continues once it is given.

export type ProjectEngine = "project" | "bundled";

export interface TrustEntry {
  root: string;
  realRoot: string;
  id: string;
  engine: ProjectEngine;
  /** When the author answered (ms). */
  at: number;
}

/** Answers kept at most; the oldest go first. */
export const maxTrustEntries = 300;

function rootKey(root: string): string {
  const normal = root.replaceAll("\\", "/").replace(/\/+$/u, "");
  return platform === "windows" ? normal.toLowerCase() : normal;
}

export function trustEntries(settings: Settings): TrustEntry[] {
  const list = Array.isArray(settings.projectTrust) ? settings.projectTrust as Partial<TrustEntry>[] : [];
  return list.filter((entry): entry is TrustEntry =>
    typeof entry?.root === "string" && typeof entry.realRoot === "string" && typeof entry.id === "string"
    && (entry.engine === "project" || entry.engine === "bundled") && typeof entry.at === "number");
}

/** `settings` with `entry` trusted (replacing any entry for the same real folder). */
export function withTrusted(settings: Settings, entry: TrustEntry): Settings {
  const kept = trustEntries(settings).filter((item) => rootKey(item.realRoot) !== rootKey(entry.realRoot));
  return {...settings, projectTrust: [entry, ...kept].slice(0, maxTrustEntries)};
}

/** `settings` without the entry for `root` (its path or its real path). */
export function withoutTrust(settings: Settings, root: string): Settings {
  const key = rootKey(root);
  return {...settings, projectTrust: trustEntries(settings).filter((item) => rootKey(item.root) !== key && rootKey(item.realRoot) !== key)};
}

function entryFor(root: string, identity: ProjectIdentity, engine: ProjectEngine, now = Date.now()): TrustEntry {
  return {root: root.replaceAll("\\", "/"), realRoot: identity.realRoot, id: identity.id, engine, at: now};
}

/** The trusted projects, newest first. */
export async function readTrust(): Promise<TrustEntry[]> {
  return trustEntries(await app.readSettings());
}

/** Whether the open project's code may run. */
export function codeRuns(): boolean {
  return useProject.getState().codeTrust === "trusted";
}

// Paused, not failed ----------------------------------------------------------------
// While a project is not trusted, everything that needs its code (checks,
// the engine CLI, drawing code screens) is paused. A screen that loads such
// a thing when it opens shows the calm paused state with "Trust this
// project", never an error, and nothing it found before (another session's
// counts, a check in flight) shows as current. These decide it, in one place.

type CodeTrust = ProjectState["codeTrust"];

/** Whether checks of a project in this trust state are paused: open, and not trusted (restricted, or the question showing). */
export function checksPaused(codeTrust: CodeTrust): boolean {
  return codeTrust === "restricted" || codeTrust === "ask";
}

/** Whether `error` (or one it wraps) is the refusal to run a project's code before it is trusted (code `untrusted`). */
export function isUntrustedError(error: unknown): boolean {
  for (let at: unknown = error, depth = 0; at && typeof at === "object" && depth < 8; at = (at as {cause?: unknown}).cause, depth += 1) {
    if ((at as {code?: unknown}).code === "untrusted") return true;
  }
  return false;
}

/**
 * How a load that needs the project's code ended when it did not succeed:
 * "paused" when the project is not trusted (or the bridge refused for that
 * reason) - a calm state, never an error - else "failed".
 */
export function loadOutcome(codeTrust: CodeTrust, error?: unknown): "paused" | "failed" {
  return checksPaused(codeTrust) || isUntrustedError(error) ? "paused" : "failed";
}

/** Whether the open project is `root` (any open project without one) and its checks are paused now. */
export function pausedFor(root?: string | null): boolean {
  const state = useProject.getState();
  return state.root !== null && (root == null || root === state.root) && checksPaused(state.codeTrust);
}

const noDiagnostics: readonly Diagnostic[] = Object.freeze([]);

/** The problems views may show: none while checks are paused (what is there is from before, or from a check that no longer counts). */
export function shownDiagnostics(state: Pick<ProjectState, "diagnostics"> & Partial<Pick<ProjectState, "codeTrust">>): readonly Diagnostic[] {
  return checksPaused(state.codeTrust ?? null) ? noDiagnostics : state.diagnostics;
}

export type CodeLoad<T> = {paused: true} | {paused: false; value: T};

/**
 * Runs a load a screen starts by itself (on open, on a refresh) that needs
 * `root`'s code. While `root` is the open project and not trusted, nothing is
 * sent and the answer is `{paused: true}`; a refusal for that reason is paused
 * too. Any other failure is thrown, as before. Never shows a toast.
 */
export async function loadWithCode<T>(root: string, load: () => Promise<T>): Promise<CodeLoad<T>> {
  if (pausedFor(root)) return {paused: true};
  try {
    return {paused: false, value: await load()};
  } catch (error) {
    if (isUntrustedError(error) || pausedFor(root)) return {paused: true};
    throw error;
  }
}

// The second question (which engine a trusted project with its own uses),
// and the action that asked for trust, to continue once it is given.
// `trusting`: trust was given and is being written; the engine question may follow (first-run prompts wait).
export const useTrustUi = create<{engineQuestion: string | null; trusting: boolean}>(() => ({engineQuestion: null, trusting: false}));
let pending: {root: string; run: () => void} | null = null;

function continuePending(root: string) {
  const action = pending;
  pending = null;
  if (action && action.root === root && codeRuns()) action.run();
}

async function afterTrustChange(root: string) {
  if (useProject.getState().root !== root) return;
  const [info, located] = await Promise.all([
    bridgeProject.trustState(root).catch(() => null),
    cli.locate(root).catch(() => null),
  ]);
  if (useProject.getState().root !== root) return;
  const trusted = info?.state === "trusted";
  useProject.setState({
    codeTrust: trusted ? "trusted" : "restricted",
    projectEngine: info?.engine ?? null,
    cliSource: located?.source ?? null,
    // Checks are paused now: what they found while it was trusted is not current any more.
    ...(trusted ? {} : {diagnostics: [], validation: {state: "idle" as const, at: null, valid: null}}),
  });
  if (codeRuns()) void useProject.getState().validate();
}

/**
 * Trusts `root` as it is on disk now. A project that carries its own engine
 * then asks which engine to use (unless `engine` says so already); the
 * action that asked for trust continues after that.
 */
export async function trustProject(root: string, engine?: ProjectEngine): Promise<void> {
  useTrustUi.setState({trusting: true});
  try {
    const info = await bridgeProject.trustState(root);
    if (!info.identity) throw new Error(`${root} cannot be trusted: the folder was not found, or its disk keeps no creation time`);
    await updateSettings((settings) => withTrusted(settings, entryFor(root, info.identity!, engine ?? "bundled")));
    await afterTrustChange(root);
    if (!engine && info.ownCli && useProject.getState().root === root) {
      // Set before `trusting` clears: no first-run prompt slips into the gap before the engine question.
      useTrustUi.setState({engineQuestion: root});
      return;
    }
    continuePending(root);
  } finally {
    useTrustUi.setState({trusting: false});
  }
}

/** Which engine a trusted project runs with; the action that asked for trust then continues. */
export async function chooseEngine(root: string, engine: ProjectEngine): Promise<void> {
  useTrustUi.setState({engineQuestion: null});
  await updateSettings((settings) => {
    const entry = trustEntries(settings).find((item) => rootKey(item.root) === rootKey(root) || rootKey(item.realRoot) === rootKey(root));
    return entry ? withTrusted(settings, {...entry, engine, at: Date.now()}) : settings;
  });
  await afterTrustChange(root);
  continuePending(root);
}

/** Takes the trust back: the next open asks again (and the open project becomes restricted). */
export async function revokeTrust(root: string): Promise<void> {
  await updateSettings((settings) => withoutTrust(settings, root));
  await afterTrustChange(root);
}

/** The open project stays restricted for this session; the next open asks again. */
export function restrictProject() {
  pending = null;
  if (useProject.getState().codeTrust === "ask") useProject.setState({codeTrust: "restricted"});
}

/** Asks about the open project again (the status bar's "Trust…", a blocked action's button). */
export function askTrust() {
  const state = useProject.getState();
  if (state.root && (state.codeTrust === "restricted" || state.codeTrust === "ask")) useProject.setState({codeTrust: "ask"});
}

/**
 * Trusts a project this Studio just created: only a folder the create run
 * made itself (one that was there before is asked about like any other).
 */
export async function trustCreated(processId: string | null, folder: string): Promise<boolean> {
  if (!processId) return false;
  const identity = await bridgeProject.createdIdentity(processId).catch(() => null);
  if (!identity) return false;
  // Its engine came from this Studio's own packages.
  return updateSettings((settings) => withTrusted(settings, entryFor(folder, identity, "project"))).then(() => true, () => false);
}

/**
 * Trusts a project restored from a backup this Studio wrote of a project that
 * was trusted then (the bridge matched the zip's hash to its record), with
 * the engine it was trusted with (bridge/backup.ts). Anything else is asked
 * about like any project from elsewhere.
 */
export async function trustRestored(root: string, identity: ProjectIdentity | null, trust: {engine: ProjectEngine} | null): Promise<boolean> {
  if (!identity || !trust) return false;
  return updateSettings((settings) => withTrusted(settings, entryFor(root, identity, trust.engine))).then(() => true, () => false);
}

/** Recent entries written by this version are marked: they were opened with the trust question, and are never migrated. */
export const recentMark = 2;

/**
 * Before this version a project ran its code when it opened. The projects in
 * the recent list then were run by the author already: they are trusted
 * once, as they were (with their own engine when they have one), but only
 * a folder made no later than it was last opened (a folder replaced since is
 * another project), and only entries from before this version. The flag and
 * the entries are written together: if that write fails, nothing is trusted.
 */
export async function migrateTrust(): Promise<void> {
  let settings: Settings;
  try {
    settings = await app.readSettings();
  } catch {
    return;
  }
  if (settings.trustMigrated === 1) return;
  const recent = Array.isArray(settings.recentProjects) ? settings.recentProjects as {root?: unknown; opened?: unknown; v?: unknown}[] : [];
  const entries: TrustEntry[] = [];
  for (const item of recent) {
    if (typeof item?.root !== "string" || typeof item.opened !== "number" || item.v === recentMark) continue;
    const info = await bridgeProject.trustState(item.root).catch(() => null);
    if (!info?.identity || info.identity.created > item.opened) continue;
    entries.push(entryFor(item.root, info.identity, info.ownCli ? "project" : "bundled"));
  }
  await updateSettings((current) => {
    let next: Settings = {...current, trustMigrated: 1};
    for (const entry of entries.reverse()) next = withTrusted(next, entry);
    return next;
  }).catch(() => undefined);
}

// Blocked actions ------------------------------------------------------------------

/** The one line a blocked action shows, with the button that trusts the project. */
export function showRestricted() {
  return toast(t(appBasics, "restricted.notice"), {
    id: "untrusted",
    duration: 8000,
    action: {label: t(appBasics, "restricted.trust"), onClick: () => askTrust()},
  });
}

/**
 * True when the open project's code may run. Otherwise one line says so
 * (with "Trust this project"), `then` waits to run once the author trusts
 * the project, and the answer is false. Call it for an action the author
 * took, not on a refresh: the line shows once per call.
 */
export function requireTrust(then?: () => void): boolean {
  const {root} = useProject.getState();
  if (!root || codeRuns()) return true;
  pending = then ? {root, run: then} : null;
  showRestricted();
  return false;
}

// No CLI call leaves the page for the open project while it is not trusted: it fails at once, calmly, in the author's language.
setCliGuard((projectRoot) => {
  const {root, codeTrust} = useProject.getState();
  if (projectRoot && root && projectRoot === root && codeTrust !== "trusted") {
    throw new BridgeError("untrusted", t(appBasics, "restricted.notice"));
  }
});
