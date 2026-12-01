import {fs} from "@/lib/host/bridge";
import type {StudioPermission} from "@/lib/extensions/manifest";
import {assertWritable, resolveProjectPath, StudioCallError} from "./paths.ts";

export {assertWritable, resolveProjectPath, StudioCallError};

// What an extension's Studio side may ask of the host: project files, by
// project-relative path, within the permissions its manifest declares. The
// sandboxed frame never talks to the bridge itself; every call lands here.

const needs: Record<string, StudioPermission> = {
  "project.readFile": "project.read",
  "project.readText": "project.read",
  "project.list": "project.read",
  "project.writeFile": "project.write",
};

export interface CallResult {
  value: unknown;
  transfer?: Transferable[];
}

/** Whether `path` is inside `root` on disk, links followed (the bridge's fs.within). */
export type WithinCheck = (path: string, root: string) => Promise<boolean>;

const bridgeWithin: WithinCheck = async (path, root) => (await fs.within(path, root)).inside;

/**
 * Refuses a path that leaves the project on disk: a folder the project ships
 * as a link or junction (`Assets/cfg -> ~/.prismatix-studio`) looks inside
 * by name only. A file still to be written is judged by its nearest folder
 * that exists.
 */
export async function assertInsideOnDisk(root: string, path: string, within: WithinCheck = bridgeWithin,
  exists: (path: string) => Promise<boolean> = async (target) => (await fs.stat(target).catch(() => ({exists: false}))).exists) {
  let probe = path;
  while (!(await exists(probe))) {
    const parent = probe.slice(0, probe.lastIndexOf("/"));
    if (!parent || parent === probe || parent.length < root.length) break;
    probe = parent;
  }
  if (!(await within(probe, root))) throw new StudioCallError(`"${path.slice(root.length + 1) || "."}" leads outside the project`);
}

export interface HostOptions {
  afterWrite?: (path: string) => void;
  /** The manifest's registered extension manifests (project-relative): their folders are not writable. */
  extensions?: readonly string[];
  /** Tests replace the disk checks. */
  within?: WithinCheck;
  exists?: (path: string) => Promise<boolean>;
}

/** Runs one call from a Studio side after checking its permission and paths. */
export async function hostCall(root: string, permissions: readonly string[], method: string, params: unknown,
  options: HostOptions = {}): Promise<CallResult> {
  const permission = needs[method];
  if (!permission) throw new StudioCallError(`Studio has no call named ${method}`);
  if (!permissions.includes(permission))
    throw new StudioCallError(`${method} needs the "${permission}" permission, which this extension's manifest does not declare (studio.permissions)`);
  const record = (params !== null && typeof params === "object" ? params : {}) as Record<string, unknown>;
  const base = root.replaceAll("\\", "/").replace(/\/+$/u, "");
  const within = options.within ?? bridgeWithin;
  const exists = options.exists ?? (async (path: string) => (await fs.stat(path).catch(() => ({exists: false}))).exists);
  const onDisk = (path: string) => assertInsideOnDisk(base, path, within, exists);
  switch (method) {
    case "project.readText": {
      const path = resolveProjectPath(root, record.path);
      await onDisk(path);
      return {value: await fs.read(path).catch(() => Promise.reject(new StudioCallError(`Could not read ${record.path}`)))};
    }
    case "project.readFile": {
      const path = resolveProjectPath(root, record.path);
      await onDisk(path);
      const bytes = await fs.readBytes(path).catch(() => Promise.reject(new StudioCallError(`Could not read ${record.path}`)));
      return {value: bytes, transfer: [bytes]};
    }
    case "project.list": {
      const path = resolveProjectPath(root, record.path ?? "", {allowRoot: true});
      await onDisk(path);
      const entries = await fs.list(path).catch(() => Promise.reject(new StudioCallError(`Could not list ${record.path || "the project"}`)));
      return {value: entries.map((entry) => ({name: entry.name, path: entry.path.slice(base.length + 1), kind: entry.kind, size: entry.size}))};
    }
    case "project.writeFile": {
      const path = resolveProjectPath(root, record.path);
      assertWritable(record.path as string, options.extensions ?? []);
      await onDisk(path);
      if (typeof record.text === "string") await fs.write(path, record.text);
      else if (record.bytes instanceof ArrayBuffer) await fs.writeBytes(path, record.bytes);
      else throw new StudioCallError("writeFile takes a string, an ArrayBuffer or a typed array");
      options.afterWrite?.(path);
      return {value: null};
    }
  }
  throw new StudioCallError(`Studio has no call named ${method}`);
}
