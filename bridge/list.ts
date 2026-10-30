import {readdir, stat} from "node:fs/promises";
import path from "node:path";
import {isTemporaryPath} from "./atomic.ts";
import {ignoredNames, skippedAtRoot} from "./watch-feed.ts";

// fs.list: a folder's entries, recursively when asked, each with its size and
// time. Every entry needs a stat, and a project has thousands: they run
// concurrently (a bounded number at once) instead of one after another, and
// sibling folders are walked at the same time. The order is the one the
// sequential walk gave: each folder's entries in readdir order, a folder's
// contents right after it.

export interface ListEntry {
  path: string;
  name: string;
  kind: "file" | "directory";
  size: number;
  mtime: number;
}

/** File system calls in flight at once (stats and readdirs), well below what a process may open. */
export const listConcurrency = 48;

function toPosix(value: string) {
  return value.replaceAll("\\", "/");
}

function limiter(limit: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else active += 1;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
}

export async function listDirectory(root: string, recursive: boolean, depth: number, includeHidden: boolean, concurrency = listConcurrency): Promise<ListEntry[]> {
  const run = limiter(Math.max(1, concurrency));
  async function walk(directory: string, level: number): Promise<ListEntry[]> {
    let entries;
    try {
      entries = await run(() => readdir(directory, {withFileTypes: true}));
    } catch {
      return [];
    }
    const kept = entries.filter((entry) => {
      if (ignoredNames.has(entry.name) || isTemporaryPath(entry.name)) return false;
      if (!includeHidden && entry.name.startsWith(".") && entry.name !== ".prismatix-studio") return false;
      // Build output and the Studio trash are not project content.
      if (level === 0 && entry.isDirectory() && skippedAtRoot.has(entry.name)) return false;
      if (entry.name === "trash" && path.basename(directory) === ".prismatix-studio") return false;
      return true;
    });
    const groups = await Promise.all(kept.map(async (entry): Promise<ListEntry[]> => {
      const full = path.join(directory, entry.name);
      const kind = entry.isDirectory() ? "directory" : "file";
      let info;
      try {
        info = await run(() => stat(full));
      } catch {
        // Gone (or unreadable) since the folder was read: left out, as is what was inside it.
        return [];
      }
      const item: ListEntry = {path: toPosix(full), name: entry.name, kind, size: info.size, mtime: info.mtimeMs};
      if (kind === "directory" && recursive && level < depth) return [item, ...await walk(full, level + 1)];
      return [item];
    }));
    return groups.flat();
  }
  return walk(root, 0);
}
