import {BridgeError, call, fs} from "@/lib/host/bridge";

// Typed client for bridge/methods-assets.ts. Each call falls back to the core
// fs.* methods (one file at a time) when the bridge has not loaded the asset
// methods yet, so the workspace keeps working before a bridge restart.

export interface ProbeResult {
  path: string;
  size: number;
  mtime: number;
  width?: number;
  height?: number;
  alpha?: boolean;
  /** Seconds. */
  duration?: number;
  sampleRate?: number;
  channels?: number;
  family?: string;
  fullName?: string;
  error?: string;
}

export interface ScannedFile {
  path: string;
  rel: string;
  size: number;
  mtime: number;
}

let assetMethods: boolean | null = null;

function unavailable(error: unknown): boolean {
  if (error instanceof BridgeError && (error.code === "unknown-method" || error.code === "http-404")) {
    assetMethods = false;
    return true;
  }
  return false;
}

async function tryCall<T>(method: string, params: unknown): Promise<T | undefined> {
  if (assetMethods === false) return undefined;
  try {
    const result = await call<T>(method, params);
    assetMethods = true;
    return result;
  } catch (error) {
    if (unavailable(error)) return undefined;
    throw error;
  }
}

/** Whether the bridge has the batch asset methods (null until first use). */
export function hasAssetMethods(): boolean | null {
  return assetMethods;
}

export async function probe(paths: string[]): Promise<ProbeResult[] | undefined> {
  if (paths.length === 0) return [];
  return tryCall<ProbeResult[]>("assets.probe", {paths});
}

/** A music file's own loop points (bridge/audio-loop.ts): sample frames at `sampleRate`, end exclusive. */
export interface LoopTags {
  sampleRate?: number;
  start?: number;
  end?: number;
  source: "comments" | "smpl" | null;
  format: "ogg" | "opus" | "flac" | "wav" | "other";
}

export async function loopTags(path: string): Promise<LoopTags | undefined> {
  return tryCall<LoopTags>("assets.loopPoints", {path});
}

export async function scanSources(sources: string[]): Promise<{files: ScannedFile[]; truncated: boolean}> {
  const result = await tryCall<{files: ScannedFile[]; truncated: boolean}>("assets.scan", {sources});
  if (result) return result;
  const files: ScannedFile[] = [];
  for (const source of sources) {
    const info = await fs.stat(source);
    if (!info.exists) continue;
    const parent = source.replace(/\/[^/]*$/u, "");
    if (info.kind === "directory") {
      const listed = await fs.list(source, {recursive: true});
      for (const entry of listed) {
        if (entry.kind !== "file" || entry.name.startsWith(".") || entry.name === "Thumbs.db" || entry.name === "desktop.ini") continue;
        files.push({path: entry.path, rel: entry.path.slice(parent.length + 1), size: entry.size, mtime: entry.mtime});
      }
    } else files.push({path: source, rel: source.slice(parent.length + 1), size: info.size ?? 0, mtime: info.mtime ?? 0});
  }
  return {files, truncated: false};
}

export async function fingerprints(paths: string[]): Promise<Record<string, string | null> | undefined> {
  if (paths.length === 0) return {};
  return tryCall<Record<string, string | null>>("assets.fingerprint", {paths});
}

export interface TransferResult {
  from: string;
  path?: string;
  error?: string;
}

export async function copyMany(items: {from: string; to: string}[]): Promise<TransferResult[]> {
  const result = await tryCall<TransferResult[]>("assets.copyMany", {items});
  if (result) return result;
  const out: TransferResult[] = [];
  for (const item of items) {
    try {
      out.push({from: item.from, path: (await fs.copy(item.from, item.to)).path});
    } catch (error) {
      out.push({from: item.from, error: (error as Error).message});
    }
  }
  return out;
}

export async function moveMany(items: {from: string; to: string}[]): Promise<TransferResult[]> {
  const result = await tryCall<TransferResult[]>("assets.moveMany", {items});
  if (result) return result;
  const out: TransferResult[] = [];
  for (const item of items) {
    try {
      out.push({from: item.from, path: (await fs.rename(item.from, item.to)).path});
    } catch (error) {
      out.push({from: item.from, error: (error as Error).message});
    }
  }
  return out;
}

export async function trashMany(paths: string[], projectRoot: string): Promise<{path: string; trashed?: string; error?: string}[]> {
  const result = await tryCall<{path: string; trashed?: string; error?: string}[]>("assets.trashMany", {paths, projectRoot});
  if (result) return result;
  const out: {path: string; trashed?: string; error?: string}[] = [];
  for (const path of paths) {
    try {
      out.push({path, trashed: (await fs.trash(path, projectRoot)).trashed});
    } catch (error) {
      out.push({path, error: (error as Error).message});
    }
  }
  return out;
}

export async function restoreMany(items: {trashed: string; original: string}[]): Promise<number> {
  let restored = 0;
  for (const item of items) {
    try {
      await fs.restore(item.trashed, item.original);
      restored += 1;
    } catch {
      // A file restored elsewhere (or re-created) stays where it is.
    }
  }
  return restored;
}
