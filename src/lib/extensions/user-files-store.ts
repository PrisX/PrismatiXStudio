import * as React from "react";
import {create} from "zustand";
import {app, fs, on} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {
  acceptsDigest, checkUserFiles, environmentFolders, hostNativePlatform, joinPath, sha256Hex, supplyDestination, userFileProblems,
  userFileRequirements, type NativePlatform, type UserFileCheck, type UserFileHost,
} from "./user-files";

// The open project's user-supplied native files (user-files.ts finds them as
// the CLI does) for every registered extension, kept fresh as NativeUserFiles/
// and manifests change. Playing and building ask `ensureUserFiles` first: a
// missing file opens a dialog that can supply it, instead of a failed pack.

/** Why Studio asks: Play runs this computer's platform, Ship the ones it builds. */
export type UserFilesPurpose = "play" | "ship";

interface Gate {
  purpose: UserFilesPurpose;
  platforms: string[];
  resolve(proceed: boolean): void;
}

interface UserFilesState {
  /** The project the checks are for. */
  root: string | null;
  /** Null until the first check (or when it could not run). */
  checks: UserFileCheck[] | null;
  /** This computer's native platform. */
  host: NativePlatform | null;
  /** PRISMATIX_NATIVE_USER_FILES's folders, resolved. */
  folders: string[];
  error: string | null;
  /** The dialog a build or Play opened, waiting for an answer. */
  gate: Gate | null;
  refresh(): Promise<UserFileCheck[] | null>;
  answer(proceed: boolean): void;
}

let generation = 0;
/** SHA-256s by path, size and mtime: a file is hashed again only when it changed. */
const digests = new Map<string, string>();

async function environment(): Promise<{host: NativePlatform | null; folders: string[]}> {
  const info = await app.info();
  return {host: hostNativePlatform(info.platform, info.arch), folders: info.nativeUserFiles ?? []};
}

function bridgeHost(): UserFileHost {
  const stats = new Map<string, {size?: number; mtime?: number}>();
  return {
    async isFile(path) {
      const info = await fs.stat(path);
      if (info.kind === "file") stats.set(path, info);
      return info.kind === "file";
    },
    async sha256(path) {
      const info = stats.get(path);
      const key = `${path}\0${info?.size}\0${info?.mtime}`;
      const known = digests.get(key);
      if (known) return known;
      const digest = await sha256Hex(await fs.readBytes(path));
      digests.set(key, digest);
      return digest;
    },
  };
}

export const useUserFiles = create<UserFilesState>((set, get) => ({
  root: null,
  checks: null,
  host: null,
  folders: [],
  error: null,
  gate: null,

  async refresh() {
    const {root, manifest} = useProject.getState();
    const current = ++generation;
    if (!root) {
      set({root: null, checks: null, error: null});
      return null;
    }
    if (get().root !== root) set({root, checks: null, error: null});
    try {
      const {host, folders: entries} = await environment();
      const folders = environmentFolders(root, entries);
      // The registered extensions are the ones a build packs, read from disk as the CLI reads them.
      const rels = (manifest?.extensions ?? []).filter((rel): rel is string => typeof rel === "string");
      const texts = rels.length > 0 ? await fs.readMany(rels.map((rel) => joinPath(root, rel))) : {};
      const requirements = rels.flatMap((rel) => {
        const text = texts[joinPath(root, rel)];
        if (!text) return [];
        try {
          return userFileRequirements(rel, JSON.parse(text));
        } catch {
          return [];
        }
      });
      const checks = await checkUserFiles(root, requirements, folders, bridgeHost());
      if (current === generation) set({root, checks, host, folders, error: null});
      return checks;
    } catch (error) {
      if (current === generation) set({error: (error as Error).message});
      return null;
    }
  },

  answer(proceed) {
    const gate = get().gate;
    set({gate: null});
    gate?.resolve(proceed);
  },
}));

/** The checks for the open project, refreshed when it or its registered extensions change. */
export function useUserFileChecks(): {checks: UserFileCheck[]; host: NativePlatform | null; loaded: boolean} {
  const root = useProject((state) => state.root);
  const extensions = useProject((state) => state.manifest?.extensions);
  React.useEffect(() => {
    void useUserFiles.getState().refresh();
  }, [root, extensions]);
  const checks = useUserFiles((state) => (state.root === root ? state.checks : null));
  const host = useUserFiles((state) => state.host);
  return {checks: checks ?? empty, host, loaded: checks !== null};
}

const empty: UserFileCheck[] = [];

// A file added to (or removed from) NativeUserFiles/, or a manifest edited
// outside Studio, changes what is found.
let pending: ReturnType<typeof setTimeout> | undefined;
on<{root: string; path: string}>("fs.change", (change) => {
  const state = useUserFiles.getState();
  if (state.root === null || change.root !== state.root) return;
  if (!change.path.includes("/NativeUserFiles/") && !change.path.endsWith("/NativeUserFiles") && !change.path.endsWith(".pxextension")) return;
  clearTimeout(pending);
  pending = setTimeout(() => void useUserFiles.getState().refresh(), 250);
});

/**
 * Before packing for `platforms` ("host": this computer's): true when every
 * registered extension has its files for them. Otherwise opens the dialog and
 * resolves with the author's answer (true once the files are supplied and
 * they continue). A check that cannot run lets the CLI decide.
 */
export async function ensureUserFiles(platforms: readonly string[] | "host", purpose: UserFilesPurpose): Promise<boolean> {
  const checks = await useUserFiles.getState().refresh();
  if (!checks) return true;
  const host = useUserFiles.getState().host;
  const wanted = platforms === "host" ? (host ? [host] : []) : [...platforms];
  if (userFileProblems(checks, wanted).length === 0) return true;
  return new Promise<boolean>((resolve) => {
    // One question at a time: a newer request replaces (cancels) an older one.
    useUserFiles.getState().gate?.resolve(false);
    useUserFiles.setState({gate: {purpose, platforms: wanted, resolve}});
  });
}

/** Why a file was not taken. */
export class UserFileRefused extends Error {
  readonly reason: "sha256" | "blocked";
  /** The picked file's SHA-256 ("sha256"), or the environment file found first ("blocked"). */
  readonly detail: string;
  constructor(reason: "sha256" | "blocked", detail: string) {
    super(reason === "sha256" ? `SHA-256 ${detail} is not accepted` : `${detail} is found first`);
    this.reason = reason;
    this.detail = detail;
  }
}

/**
 * Puts a file the author picked where packing finds it: checked against the
 * manifest's `sha256s` first, then copied (on disk, or uploaded in a browser
 * session) under the required name. A project file it replaces goes to the
 * project trash. Returns where it landed.
 */
export async function supplyUserFile(check: UserFileCheck, source: {path: string} | {file: File}): Promise<string> {
  const root = useProject.getState().root;
  if (!root) throw new Error("No project is open");
  const destination = supplyDestination(root, check);
  if ("blockedBy" in destination) throw new UserFileRefused("blocked", destination.blockedBy);
  if (check.sha256s) {
    const bytes = "file" in source ? await source.file.arrayBuffer() : await fs.readBytes(source.path);
    const digest = await sha256Hex(bytes);
    if (!acceptsDigest(check, digest)) throw new UserFileRefused("sha256", digest);
  }
  const target = destination.path;
  if ("path" in source && source.path.toLowerCase() === target.toLowerCase()) {
    await useUserFiles.getState().refresh();
    return target;
  }
  if ((await fs.stat(target)).exists) await fs.trash(target, root);
  if ("file" in source) {
    await fs.writeBytes(target, source.file);
  } else {
    await fs.mkdir(target.slice(0, target.lastIndexOf("/")));
    await fs.copy(source.path, target);
  }
  await useUserFiles.getState().refresh();
  return target;
}
