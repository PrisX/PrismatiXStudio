import {fs} from "@/lib/host/bridge";
import type {StudioPermission} from "@/lib/extensions/manifest";

// What an extension's Studio side may ask of the host: project files, by
// project-relative path, within the permissions its manifest declares. The
// sandboxed frame never talks to the bridge itself; every call lands here.

export class StudioCallError extends Error {}

/**
 * The absolute path inside `root` that a project-relative path names. Absolute
 * paths, drive letters, backslashes, `..` and anything resolving outside the
 * project are rejected; `""` is the root itself only where `allowRoot`.
 */
export function resolveProjectPath(root: string, path: unknown, options: {allowRoot?: boolean} = {}): string {
  if (typeof path !== "string") throw new StudioCallError("A project path must be a string");
  if (path.length > 4096 || path.includes("\0")) throw new StudioCallError(`"${path.slice(0, 64)}" is not a project path`);
  if (path.includes("\\")) throw new StudioCallError(`"${path}" uses backslashes; project paths use /`);
  if (path.startsWith("/") || /^[A-Za-z]:/u.test(path) || path.includes(":")) throw new StudioCallError(`"${path}" is not project-relative`);
  const segments = path.split("/").filter((segment) => segment !== "" && segment !== ".");
  if (segments.some((segment) => segment === "..")) throw new StudioCallError(`"${path}" leaves the project (..)`);
  const base = root.replaceAll("\\", "/").replace(/\/+$/u, "");
  if (segments.length === 0) {
    if (options.allowRoot) return base;
    throw new StudioCallError("A file path is required");
  }
  const absolute = `${base}/${segments.join("/")}`;
  if (!absolute.startsWith(`${base}/`)) throw new StudioCallError(`"${path}" is outside the project`);
  return absolute;
}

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

/** Runs one call from a Studio side after checking its permission and paths. */
export async function hostCall(root: string, permissions: readonly string[], method: string, params: unknown,
  afterWrite?: (path: string) => void): Promise<CallResult> {
  const permission = needs[method];
  if (!permission) throw new StudioCallError(`Studio has no call named ${method}`);
  if (!permissions.includes(permission))
    throw new StudioCallError(`${method} needs the "${permission}" permission, which this extension's manifest does not declare (studio.permissions)`);
  const record = (params !== null && typeof params === "object" ? params : {}) as Record<string, unknown>;
  switch (method) {
    case "project.readText": {
      const path = resolveProjectPath(root, record.path);
      return {value: await fs.read(path).catch(() => Promise.reject(new StudioCallError(`Could not read ${record.path}`)))};
    }
    case "project.readFile": {
      const path = resolveProjectPath(root, record.path);
      const bytes = await fs.readBytes(path).catch(() => Promise.reject(new StudioCallError(`Could not read ${record.path}`)));
      return {value: bytes, transfer: [bytes]};
    }
    case "project.list": {
      const path = resolveProjectPath(root, record.path ?? "", {allowRoot: true});
      const base = root.replaceAll("\\", "/").replace(/\/+$/u, "");
      const entries = await fs.list(path).catch(() => Promise.reject(new StudioCallError(`Could not list ${record.path || "the project"}`)));
      return {value: entries.map((entry) => ({name: entry.name, path: entry.path.slice(base.length + 1), kind: entry.kind, size: entry.size}))};
    }
    case "project.writeFile": {
      const path = resolveProjectPath(root, record.path);
      if (typeof record.text === "string") await fs.write(path, record.text);
      else if (record.bytes instanceof ArrayBuffer) await fs.writeBytes(path, record.bytes);
      else throw new StudioCallError("writeFile takes a string, an ArrayBuffer or a typed array");
      afterWrite?.(path);
      return {value: null};
    }
  }
  throw new StudioCallError(`Studio has no call named ${method}`);
}
