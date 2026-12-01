import {toast} from "sonner";
import {create} from "zustand";
import {app, BridgeError, cli, project as bridgeProject, setCliGuard, type ProjectIdentity} from "@/lib/host/bridge";
import {platform} from "@/lib/host/native";
import {t} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {updateSettings} from "@/lib/settings";
import type {Settings} from "@/lib/settings-update";
import {useProject} from "./store";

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

// The second question (which engine a trusted project with its own uses),
// and the action that asked for trust, to continue once it is given.
export const useTrustUi = create<{engineQuestion: string | null}>(() => ({engineQuestion: null}));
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
  useProject.setState({
    codeTrust: info?.state === "trusted" ? "trusted" : "restricted",
    projectEngine: info?.engine ?? null,
    cliSource: located?.source ?? null,
  });
  if (codeRuns()) void useProject.getState().validate();
}

/**
 * Trusts `root` as it is on disk now. A project that carries its own engine
 * then asks which engine to use (unless `engine` says so already); the
 * action that asked for trust continues after that.
 */
export async function trustProject(root: string, engine?: ProjectEngine): Promise<void> {
  const info = await bridgeProject.trustState(root);
  if (!info.identity) throw new Error(`${root} cannot be trusted: the folder was not found, or its disk keeps no creation time`);
  await updateSettings((settings) => withTrusted(settings, entryFor(root, info.identity!, engine ?? "bundled")));
  await afterTrustChange(root);
  if (!engine && info.ownCli && useProject.getState().root === root) {
    useTrustUi.setState({engineQuestion: root});
    return;
  }
  continuePending(root);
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
  toast(t(appBasics, "restricted.notice"), {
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
