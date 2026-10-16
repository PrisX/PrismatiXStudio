import {useCallback, useEffect, useMemo, useState} from "react";
import {useProject} from "@/lib/project/store";

// A JSON file of the project read and written through the project store, so
// the raw-file view, external editors and the structured forms stay in sync.

export interface JsonDocumentHandle<T> {
  /** True until the first read finishes. */
  loading: boolean;
  /** The file does not exist (yet). */
  missing: boolean;
  /** The file exists but is not valid JSON; the forms are read-only then. */
  error: string | null;
  value: T | null;
  text: string | null;
  write(next: T): Promise<void>;
  /** Writes the file for the first time. */
  create(initial: T): Promise<void>;
}

export function useJsonDocument<T>(path: string | null | undefined): JsonDocumentHandle<T> {
  const document = useProject((state) => (path ? state.documents[path] : undefined));
  const exists = useProject((state) => (path ? state.files.some((file) => file.path === path) : false));
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    setLoading(true);
    useProject.getState().loadText(path)
      .then(() => !cancelled && setMissing(false))
      .catch(() => !cancelled && setMissing(true))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [path, exists]);

  const text = document?.text ?? null;
  const parsed = useMemo(() => {
    if (text === null) return {value: null, error: null};
    try {
      return {value: JSON.parse(text) as T, error: null};
    } catch (error) {
      return {value: null, error: (error as Error).message};
    }
  }, [text]);

  const write = useCallback(async (next: T) => {
    if (!path) return;
    await useProject.getState().writeJson(path, next);
  }, [path]);

  const create = useCallback(async (initial: T) => {
    if (!path) return;
    await useProject.getState().writeJson(path, initial);
    setMissing(false);
    await useProject.getState().refreshFiles();
  }, [path]);

  return {
    loading: !!path && loading && text === null,
    missing: !!path && missing && text === null,
    error: parsed.error,
    value: parsed.value,
    text,
    write,
    create,
  };
}
