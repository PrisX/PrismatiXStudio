import {isTemporaryPath} from "./atomic.ts";

// One recursive watch per open project, owned by the bridge (fs.watch in
// methods.ts). The Story worker keeps file stamps that must be dropped the
// moment a file changes; instead of a second recursive watch of its own on
// Windows and macOS (or one inotify watch per folder on Linux), it is fed the
// bridge's raw events: `feedChange` for each one, `feedWatching` when a
// project's watch starts or stops. Anything the filter skips is not covered by
// the feed, and a reader of such a file stats it every time.

export const ignoredNames = new Set(["node_modules", ".git", ".DS_Store", "Thumbs.db"]);
/** Build output at the project root. */
export const skippedAtRoot = new Set(["dist", "out", "release"]);

/**
 * True for a project-relative path (slashes) the watch does not report: tool
 * folders, the game's build output at the root, the Studio's own state and
 * the temporary file of an atomic write (the rename that follows reports the
 * real change). Like the file listing, only `dist/` at the root is build
 * output: an extension's `Extensions/<name>/dist/studio.js` is a project file.
 */
export function isIgnoredWatchPath(relative: string): boolean {
  const parts = relative.split("/");
  if (parts.some((part) => ignoredNames.has(part) || part === ".prismatix" || part === ".prismatix-studio")) return true;
  return skippedAtRoot.has(parts[0]!) || isTemporaryPath(relative);
}

export interface WatchFeedListener {
  /** `relative` is null when the watch lost track of what changed. */
  change(root: string, relative: string | null): void;
  /** A project's watch started (`on`) or stopped. */
  watching(root: string, on: boolean): void;
}

const listeners = new Set<WatchFeedListener>();
const watched = new Set<string>();

/** Listens to the feed; the projects already watched are announced first. */
export function subscribeWatchFeed(listener: WatchFeedListener): () => void {
  listeners.add(listener);
  for (const root of watched) listener.watching(root, true);
  return () => void listeners.delete(listener);
}

export function feedWatching(root: string, on: boolean) {
  if (on) watched.add(root);
  else if (!watched.delete(root)) return;
  for (const listener of listeners) listener.watching(root, on);
}

export function feedChange(root: string, relative: string | null) {
  for (const listener of listeners) listener.change(root, relative);
}

/** The projects whose watch is running now. */
export function watchedRoots(): string[] {
  return [...watched];
}
