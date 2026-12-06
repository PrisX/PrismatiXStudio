// Trust: a project is code as much as content. Checking, playing, building
// or drawing its screens runs its TSX/JS, its extension scripts, its native
// libraries and possibly its own engine (node_modules/@prisx/prismatix-cli), with
// full access to the computer. None of that runs until the author trusted
// the project. There is no "this project holds no code" shortcut: any folder
// can make the engine run code (a manifest pointing into node_modules, a
// native library, a hidden folder), so every project not created by this
// Studio is asked about once.
//
// The answer lives in the Studio settings (`projectTrust`, written by the
// UI's updateSettings): one entry per trusted project, keyed by the folder's
// real path and its identity on disk (creation time and file id), so a
// different project later placed at the same path is asked about again. A
// folder without a creation time has no identity and is never trusted.
//
// Every bridge method that runs project code checks here
// (`assertProjectCodeAllowed`): cli.run / cli.exec (but `create`), screens.*.
// It refuses with the code `untrusted`. Reading and writing files is not code.

import {readFile, realpath, stat} from "node:fs/promises";
import {existsSync} from "node:fs";
import {homedir, platform} from "node:os";
import path from "node:path";

const isWindows = platform() === "win32";

/** The settings folder; PRISMATIX_STUDIO_SETTINGS_DIR moves it (tests keep theirs apart from the real ones). */
export function settingsDirectory(): string {
  return process.env.PRISMATIX_STUDIO_SETTINGS_DIR || path.join(homedir(), ".prismatix-studio");
}

export function settingsFilePath(): string {
  return path.join(settingsDirectory(), "settings.json");
}

export type ProjectEngineChoice = "project" | "bundled";

export interface TrustEntry {
  root: string;
  realRoot: string;
  id: string;
  engine?: ProjectEngineChoice;
  at?: number;
}

export interface ProjectIdentity {
  realRoot: string;
  /** Creation time and file id of the folder: another folder at the same path differs. */
  id: string;
  /** When the folder was made (ms). */
  created: number;
}

const toPosix = (value: string) => value.replaceAll("\\", "/");
const key = (value: string) => (isWindows ? toPosix(value).toLowerCase() : toPosix(value));
const sameRoot = (a: string, b: string) => key(a).replace(/\/+$/u, "") === key(b).replace(/\/+$/u, "");

/**
 * The folder's identity, or null: it is missing, it is not a folder, or the
 * file system keeps no creation time (then nothing tells a replaced folder
 * from the old one, so it is never trusted and asked about every time).
 */
export async function projectIdentity(root: string): Promise<ProjectIdentity | null> {
  try {
    const realRoot = await realpath(root);
    return identityOf(realRoot, await stat(realRoot, {bigint: true}));
  } catch {
    return null;
  }
}

/** The identity of a folder from its stat; null for a file, or without a creation time. */
export function identityOf(realRoot: string, info: {isDirectory(): boolean; birthtimeMs: bigint; ino: bigint}): ProjectIdentity | null {
  if (!info.isDirectory() || info.birthtimeMs <= 0n) return null;
  return {realRoot: toPosix(realRoot), id: `${info.birthtimeMs}:${info.ino}`, created: Number(info.birthtimeMs)};
}

async function readSettings(): Promise<Record<string, unknown>> {
  try {
    return JSON.parse(await readFile(settingsFilePath(), "utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** The trusted entry for this folder as it is on disk now, or null. */
export function matchingEntry(settings: Record<string, unknown>, identity: ProjectIdentity): TrustEntry | null {
  const entries = Array.isArray(settings.projectTrust) ? settings.projectTrust as Partial<TrustEntry>[] : [];
  for (const entry of entries) {
    if (typeof entry?.realRoot !== "string" || typeof entry.id !== "string") continue;
    if (sameRoot(entry.realRoot, identity.realRoot) && entry.id === identity.id) return entry as TrustEntry;
  }
  return null;
}

/** The project's own CLI, when it has one. */
export function projectCliPath(projectRoot: string): string | null {
  const local = path.join(projectRoot, "node_modules", "@prisx", "prismatix-cli", "dist", "src", "cli.js");
  return existsSync(local) ? local : null;
}

export interface ProjectTrustInfo {
  state: "trusted" | "untrusted";
  /** The project carries its own engine. */
  ownCli: boolean;
  /** The engine the author chose for a trusted project (its own, or the Studio's). */
  engine: ProjectEngineChoice | null;
  /** Null when the folder is missing or has no creation time (it cannot be trusted). */
  identity: ProjectIdentity | null;
}

/** Whether the author trusted `root` as it is on disk now. Read afresh every time (the settings decide). */
export async function projectTrustInfo(root: string): Promise<ProjectTrustInfo> {
  const [identity, settings] = await Promise.all([projectIdentity(root), readSettings()]);
  const ownCli = projectCliPath(root) !== null;
  const entry = identity ? matchingEntry(settings, identity) : null;
  if (entry) return {state: "trusted", ownCli, engine: entry.engine === "project" ? "project" : "bundled", identity};
  return {state: "untrusted", ownCli, engine: null, identity};
}

export class UntrustedError extends Error {
  code = "untrusted";
  constructor(message: string) {
    super(message);
    this.name = "UntrustedError";
  }
}

/** Whether `file` (real path, posix) is `root` or below it. */
function inside(file: string, root: string): boolean {
  const a = key(file).replace(/\/+$/u, "");
  const b = key(root).replace(/\/+$/u, "");
  return a === b || a.startsWith(`${b}/`);
}

/** The real path of `target`, or of its nearest existing parent with the rest appended (a path to be made). */
async function realPathOf(target: string): Promise<string> {
  let current = path.resolve(target);
  const rest: string[] = [];
  for (;;) {
    try {
      return toPosix(path.join(await realpath(current), ...rest));
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return toPosix(path.resolve(target));
      rest.unshift(path.basename(current));
      current = parent;
    }
  }
}

/** Every absolute path a command names: positional ones and flag values (`--project <p>`, `--output=<p>`). */
export function pathsIn(args: readonly string[]): string[] {
  const paths: string[] = [];
  for (const arg of args.slice(1)) {
    const value = arg.startsWith("--") && arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : arg;
    if (path.isAbsolute(value)) paths.push(value);
  }
  return paths;
}

/**
 * The one check before anything runs project code.
 *
 * With `projectRoot`: the folder must have an identity and be trusted, and
 * the working folder and every path the command names must not belong to
 * another project (a path in no project, such as a save file or an output
 * folder elsewhere, is fine), so a trusted project cannot be named while
 * another folder is run. Without one: a command run in, or naming, a
 * project counts as that project.
 */
export async function assertProjectCodeAllowed(
  projectRoot: string | undefined,
  options: {cwd?: string; args?: readonly string[]; findProject: (from: string) => Promise<string | null>},
): Promise<{root: string; info: ProjectTrustInfo} | null> {
  const named = [...(options.cwd ? [options.cwd] : []), ...pathsIn(options.args ?? [])];
  let root = projectRoot;
  if (!root) {
    for (const target of named) {
      const found = await options.findProject(target);
      if (found) {
        root = found;
        break;
      }
    }
    if (!root) return null;
  }
  const info = await projectTrustInfo(root);
  if (!info.identity) throw new UntrustedError(`${toPosix(root)} is not a project folder this Studio can trust`);
  if (info.state !== "trusted") throw new UntrustedError(`${toPosix(root)} runs its code only once the project is trusted`);
  const realRoot = info.identity.realRoot;
  for (const target of named) {
    const real = await realPathOf(target);
    if (inside(real, realRoot)) continue;
    const owner = await options.findProject(target);
    if (owner) throw new UntrustedError(`${toPosix(target)} belongs to another project than ${toPosix(root)}`);
  }
  // `--project` names the project the command acts on: it must be this one.
  const index = (options.args ?? []).indexOf("--project");
  const named2 = index >= 0 ? options.args![index + 1] : undefined;
  if (named2 !== undefined && !inside(await realPathOf(named2), realRoot)) {
    throw new UntrustedError(`--project ${toPosix(named2)} is not the trusted project ${toPosix(root)}`);
  }
  return {root, info};
}
