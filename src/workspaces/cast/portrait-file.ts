import {useCallback, useEffect, useMemo, useState} from "react";
import {create} from "zustand";
import {useProject} from "@/lib/project/store";
import {writeText} from "@/lib/cast/edit";
import {portraitText, type SdkDiagnostic} from "@/lib/cast/host";
import {parsePortrait, serializePortrait, type PortraitDocument} from "@/lib/cast/portrait";

// A `.pxportrait` open for editing. Edits are written at once in the SDK's
// canonical form; shortly after, the project's own SDK serialises the same
// input so its diagnostics show and its exact bytes are kept.

interface SdkState {
  checking: boolean;
  /** True when the project's SDK answered (false: the local mirror was used). */
  sdk: boolean;
  diagnostics: SdkDiagnostic[];
}

export const usePortraitSdk = create<{byPath: Record<string, SdkState>}>(() => ({byPath: {}}));
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function setSdk(path: string, state: Partial<SdkState>) {
  usePortraitSdk.setState((current) => ({
    byPath: {...current.byPath, [path]: {...(current.byPath[path] ?? {checking: false, sdk: false, diagnostics: []}), ...state}},
  }));
}

export function checkWithSdk(path: string, doc: PortraitDocument, delay = 500) {
  clearTimeout(timers.get(path));
  setSdk(path, {checking: true});
  timers.set(path, setTimeout(() => {
    timers.delete(path);
    void portraitText(doc).then((result) => {
      setSdk(path, {checking: false, sdk: result.sdk, diagnostics: result.diagnostics});
      if (!result.sdk || result.diagnostics.length > 0) return;
      const current = useProject.getState().documents[path]?.text;
      // Keep the SDK's bytes when nothing changed meanwhile.
      if (current !== undefined && current !== result.text && current === serializePortrait(doc)) useProject.getState().setText(path, result.text);
    });
  }, delay));
}

export interface PortraitHandle {
  doc: PortraitDocument | null;
  error: string | null;
  loading: boolean;
  update(change: (doc: PortraitDocument) => PortraitDocument, options?: {coalesce?: string}): void;
}

export function usePortraitFile(path: string | null): PortraitHandle {
  const document = useProject((state) => (path ? state.documents[path] : undefined));
  const loadText = useProject((state) => state.loadText);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    setError(null);
    loadText(path).then((text) => {
      const parsed = parsePortrait(text);
      if (parsed.doc) checkWithSdk(path, parsed.doc, 0);
    }).catch((failure: Error) => setError(failure.message));
  }, [path, loadText]);
  const text = document?.text;
  const parsed = useMemo(() => (text === undefined ? null : parsePortrait(text)), [text]);
  const update = useCallback<PortraitHandle["update"]>((change, options) => {
    if (!path) return;
    const current = useProject.getState().documents[path]?.text;
    if (current === undefined) return;
    const {doc} = parsePortrait(current);
    if (!doc) return;
    const next = change(structuredClone(doc));
    writeText(path, serializePortrait(next), options);
    checkWithSdk(path, next);
  }, [path]);
  return {
    doc: parsed?.doc ?? null,
    error: error ?? parsed?.error ?? null,
    loading: !!path && text === undefined && error === null,
    update,
  };
}

/** Reads, changes and writes a portrait outside React. */
export async function changePortrait(path: string, change: (doc: PortraitDocument) => PortraitDocument) {
  const text = await useProject.getState().loadText(path);
  const {doc} = parsePortrait(text);
  if (!doc) return;
  const next = change(structuredClone(doc));
  writeText(path, serializePortrait(next));
  checkWithSdk(path, next);
}
