import {useEffect, useMemo} from "react";
import {useProject} from "@/lib/project/store";
import {useCompiledScreens} from "@/lib/screens/client";
import type {ViewTarget} from "@/lib/preview/engine-view";
import {PreviewSurface} from "@/components/preview/PreviewSurface";

// The Screens editor's engine view: the engine's WASM Preview drawing the
// screen being edited, from its saved TSX compiled the way `prismatix ui
// compile` does (the bridge's screens.compile), laid exactly over the DOM
// approximation so the edit handles above it still line up. It follows saves.

/** Debounce of recompiles after a save (typing in the Inspector saves often). */
const compileDelayMs = 350;

export function EngineOverlay({path}: {path: string}) {
  const root = useProject((state) => state.root) ?? "";
  const revision = useProject((state) => state.revision);
  const compiled = useCompiledScreens((state) => state.entries[path]);
  const compile = useCompiledScreens((state) => state.compile);
  useEffect(() => {
    if (!root) return;
    const timer = window.setTimeout(() => void compile(root, path, revision), compiled ? compileDelayMs : 0);
    return () => window.clearTimeout(timer);
  }, [root, path, revision]); // eslint-disable-line react-hooks/exhaustive-deps
  const document = compiled?.result?.document ?? null;
  const target = useMemo<ViewTarget>(() => (document ? {screen: {document}} : {}), [document]);
  if (!document) return null;
  return <PreviewSurface target={target} className="size-full bg-transparent" />;
}
