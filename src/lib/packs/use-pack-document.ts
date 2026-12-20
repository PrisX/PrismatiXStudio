import * as React from "react";
import {join, useProject} from "@/lib/project/store";
import type {PackDeclaration} from "./declarations";

// A pack's data file through the project store: read, written with undo,
// created from its default. The build ships a file an extension declares
// with the folder it names: resourceIncludes needs no entry (engine 140898e5).

export interface PackDocument<T> {
  /** Absolute path of the file. */
  path: string;
  /** The file read as the pack's document; null when it is missing or unreadable. */
  value: T | null;
  state: "loading" | "missing" | "unreadable" | "ready";
  write(next: T): void;
  create(initial: T): Promise<void>;
}

export function usePackDocument<T>(declaration: PackDeclaration, read: (text: string | undefined) => T | null): PackDocument<T> {
  const root = useProject((state) => state.root) ?? "";
  const path = join(root, declaration.file);
  const text = useProject((state) => state.documents[path]?.text);
  const [missing, setMissing] = React.useState(false);
  React.useEffect(() => {
    setMissing(false);
    if (!root) return;
    void useProject.getState().loadText(path).catch(() => setMissing(true));
  }, [root, path]);
  const value = React.useMemo(() => read(text), [text, read]);
  return {
    path,
    value,
    state: text === undefined ? (missing ? "missing" : "loading") : value === null ? "unreadable" : "ready",
    write: (next: T) => useProject.getState().setText(path, `${JSON.stringify(next, null, 2)}\n`),
    create: async (initial: T) => {
      await useProject.getState().writeJson(path, initial);
      setMissing(false);
      await useProject.getState().refreshFiles();
      // The check said this file was missing: check again so that warning goes with it.
      if (useProject.getState().diagnostics.some((item) => item.file?.endsWith(path) || item.message?.includes(path))) void useProject.getState().validate();
    },
  };
}
