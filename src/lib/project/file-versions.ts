import {useCallback, useSyncExternalStore} from "react";
import type {FileEntry} from "@/lib/host/bridge";
import {entryVersion} from "@/lib/host/file-url";
import {useProject} from "./store";

// Versions for file URLs (fileUrl's `v=`). The bridge lets the browser keep a
// versioned URL's bytes for good, so the version must change exactly when
// that file does: each file is versioned by its own time and size from the
// project's file list. (The project-wide revision changes with any file, and
// as a version it made every image on screen download and decode again.)

export {entryVersion};

/** Paths as the file list spells them (forward slashes, no doubled separators). */
const normalize = (path: string) => path.replaceAll("\\", "/").replace(/\/{2,}/gu, "/");

let listed: readonly FileEntry[] | null = null;
let versions = new Map<string, string>();
const listeners = new Set<() => void>();

function current(): Map<string, string> {
  const files = useProject.getState().files;
  if (files !== listed) {
    listed = files;
    const next = new Map<string, string>();
    for (const file of files) if (file.kind === "file") next.set(file.path, entryVersion(file));
    versions = next;
  }
  return versions;
}

useProject.subscribe((state, previous) => {
  if (state.files === previous.files) return;
  current();
  for (const listener of listeners) listener();
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The version of a project file by absolute path; undefined when the file list does not have it (the URL then revalidates). */
export function fileVersion(path: string): string | undefined {
  return current().get(normalize(path));
}

/** One file's version; re-renders only when that file changes. */
export function useFileVersion(path: string | null | undefined): string | undefined {
  return useSyncExternalStore(subscribe, () => (path ? fileVersion(path) : undefined));
}

/**
 * `fileVersion` for a component showing many files (a thumbnail grid). It
 * re-renders when the file list changes; only the URLs of files that changed
 * are new.
 */
export function useFileVersions(): (path: string) => string | undefined {
  const map = useSyncExternalStore(subscribe, current);
  return useCallback((path: string) => map.get(normalize(path)), [map]);
}
