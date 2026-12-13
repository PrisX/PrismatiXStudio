import * as React from "react";
import {join, useProject} from "@/lib/project/store";
import type {PackDeclaration} from "./declarations";

// A pack's data file through the project store: read, written with undo,
// created with the folder the build must ship (`resourceIncludes`).

export interface PackDocument<T> {
  /** Absolute path of the file. */
  path: string;
  /** The file read as the pack's document; null when it is missing or unreadable. */
  value: T | null;
  state: "loading" | "missing" | "unreadable" | "ready";
  /** Whether prismatix.json ships the file's folder. */
  included: boolean;
  write(next: T): void;
  create(initial: T): Promise<void>;
  include(): Promise<void>;
}

export function usePackDocument<T>(declaration: PackDeclaration, read: (text: string | undefined) => T | null): PackDocument<T> {
  const root = useProject((state) => state.root) ?? "";
  const path = join(root, declaration.file);
  const text = useProject((state) => state.documents[path]?.text);
  const includes = useProject((state) => state.manifest?.resourceIncludes);
  const [missing, setMissing] = React.useState(false);
  React.useEffect(() => {
    setMissing(false);
    if (!root) return;
    void useProject.getState().loadText(path).catch(() => setMissing(true));
  }, [root, path]);
  const value = React.useMemo(() => read(text), [text, read]);
  const included = (Array.isArray(includes) ? includes as string[] : []).some((folder) => {
    const normal = folder.replace(/\\/gu, "/").replace(/\/+$/u, "");
    return declaration.file === normal || declaration.file.startsWith(`${normal}/`);
  });
  const include = React.useCallback(async () => {
    await useProject.getState().updateManifest((manifest) => {
      const current = Array.isArray(manifest.resourceIncludes) ? manifest.resourceIncludes as string[] : [];
      return current.includes(declaration.include) ? manifest : {...manifest, resourceIncludes: [...current, declaration.include]};
    });
  }, [declaration.include]);
  return {
    path,
    value,
    state: text === undefined ? (missing ? "missing" : "loading") : value === null ? "unreadable" : "ready",
    included,
    write: (next: T) => useProject.getState().setText(path, `${JSON.stringify(next, null, 2)}\n`),
    create: async (initial: T) => {
      await useProject.getState().writeJson(path, initial);
      setMissing(false);
      if (!included) await include();
      await useProject.getState().refreshFiles();
    },
    include,
  };
}
