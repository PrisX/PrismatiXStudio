// Which files GET /bridge/file may serve. Its URLs end up in <img>, <audio>
// and @font-face sources, so they are limited to folders the Studio has a
// reason to show: open and recent projects, the Studio and engine folders,
// the bridge's temporary folder, and files or folders the user handed over
// (picked in a dialog or dropped on the window) during this session.

import path from "node:path";

function keyOf(value: string, platform: NodeJS.Platform): string {
  const paths = platform === "win32" ? path.win32 : path.posix;
  let resolved = paths.resolve(value);
  // A drive or filesystem root keeps its separator; anything else loses a trailing one.
  if (resolved.length > paths.parse(resolved).root.length) resolved = resolved.replace(/[\\/]+$/u, "");
  return platform === "win32" ? resolved.toLowerCase() : resolved;
}

/** `file` is `root` or somewhere below it (after resolving `..`), compared as the platform compares paths. */
export function isInside(file: string, root: string, platform: NodeJS.Platform = process.platform): boolean {
  const paths = platform === "win32" ? path.win32 : path.posix;
  if (!paths.isAbsolute(file) || !paths.isAbsolute(root)) return false;
  const fileKey = keyOf(file, platform);
  const rootKey = keyOf(root, platform);
  if (fileKey === rootKey) return true;
  const separator = platform === "win32" ? "\\" : "/";
  return fileKey.startsWith(rootKey.endsWith(separator) ? rootKey : rootKey + separator);
}

export class FileAccess {
  private readonly roots = new Map<string, string>();
  private readonly platform: NodeJS.Platform;

  constructor(platform: NodeJS.Platform = process.platform) {
    this.platform = platform;
  }

  /** Lets the files at and below each absolute path be served. */
  allow(...paths: (string | null | undefined)[]): void {
    for (const item of paths) {
      if (typeof item !== "string" || item === "") continue;
      if (!(this.platform === "win32" ? path.win32 : path.posix).isAbsolute(item)) continue;
      this.roots.set(keyOf(item, this.platform), item);
    }
  }

  allows(file: string, extraRoots: readonly string[] = []): boolean {
    for (const root of this.roots.values()) if (isInside(file, root, this.platform)) return true;
    return extraRoots.some((root) => isInside(file, root, this.platform));
  }

  get size(): number {
    return this.roots.size;
  }
}

/** The bridge's one list, filled by the methods that open projects and by `access.grant`. */
export const fileAccess = new FileAccess();
