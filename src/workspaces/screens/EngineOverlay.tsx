import {useEffect, useMemo, useRef} from "react";
import {useProject} from "@/lib/project/store";
import {useCompiledScreens} from "@/lib/screens/client";
import {useScreenEditor} from "@/lib/screens/editor";
import type {EngineView, ViewStatus, ViewTarget} from "@/lib/preview/engine-view";
import type {PreviewDiagnostic} from "@/lib/preview/protocol";
import type {VersionNotice} from "@/lib/preview/version";
import type {UiSampleData} from "@/lib/screens/engine-sample";
import {PreviewSurface} from "@/components/preview/PreviewSurface";
import {cn} from "@/lib/utils";

// The Screens editor's engine view: the engine's WASM Preview drawing the
// screen being edited, from its saved TSX compiled the way `prismatix ui
// compile` does (the bridge's screens.compile), as that screen of the Player
// (`uiScreen`) on the author's sample data in the sample language, laid
// exactly over the Studio's sketch so the edit handles above it still line
// up. It follows saves; while a drag is under way the sketch shows through,
// since the engine's picture catches up only once the edit is saved.

/** Debounce of recompiles after a save (typing in the Inspector saves often). */
const compileDelayMs = 350;

/** What the engine view is doing, for the view switch and its notes. */
export interface EngineState {
  status: ViewStatus;
  /** It has drawn this screen at least once (its picture is on screen). */
  drawn: boolean;
  notice: VersionNotice | null;
  /** What the engine said of the last apply (sample data, UI language, version, words). */
  diagnostics: PreviewDiagnostic[];
}

export function EngineOverlay({path, uiScreen, uiScreenFallback, sampleData, locale, hidden = false, onState}: {
  path: string;
  uiScreen?: string;
  /** Shown by an engine whose preview predates `uiScreen` (a HUD state): the nearest screen it has. */
  uiScreenFallback?: string;
  sampleData?: UiSampleData;
  locale?: string;
  /** Kept running but out of sight (a button state is previewed in the sketch). */
  hidden?: boolean;
  onState(state: EngineState | null): void;
}) {
  const root = useProject((state) => state.root) ?? "";
  const revision = useProject((state) => state.revision);
  const compiled = useCompiledScreens((state) => state.entries[path]);
  const compile = useCompiledScreens((state) => state.compile);
  const dragging = useScreenEditor((state) => state.gesture !== null);
  useEffect(() => {
    if (!root) return;
    const timer = window.setTimeout(() => void compile(root, path, revision), compiled ? compileDelayMs : 0);
    return () => window.clearTimeout(timer);
  }, [root, path, revision]); // eslint-disable-line react-hooks/exhaustive-deps
  const document = compiled?.result?.document ?? null;
  // The sample data as text: a new object with the same data is the same picture (no second apply).
  const sampleText = sampleData ? JSON.stringify(sampleData) : "";
  const target = useMemo<ViewTarget>(() => (document ? {screen: {document, uiScreen, ...(uiScreenFallback && uiScreenFallback !== uiScreen ? {uiScreenFallback} : {}),
    sampleData: sampleText ? JSON.parse(sampleText) as unknown : undefined, locale}} : {}),
    [document, uiScreen, uiScreenFallback, sampleText, locale]);
  const onStateRef = useRef(onState);
  onStateRef.current = onState;
  const state = useRef<EngineState>({status: {kind: "loading", step: "runtime"}, drawn: false, notice: null, diagnostics: []});
  const report = (patch: Partial<EngineState>) => {
    state.current = {...state.current, ...patch};
    onStateRef.current(state.current);
  };
  useEffect(() => () => onStateRef.current(null), []);
  // The screen does not compile (or not yet): nothing for the engine to draw, said instead of waiting.
  const failed = !!compiled && !compiled.loading && !compiled.result?.document;
  useEffect(() => {
    if (failed) report({status: {kind: "error", message: "build", diagnostics: []}, drawn: false});
  }, [failed]); // eslint-disable-line react-hooks/exhaustive-deps
  const watch = useRef<(() => void) | null>(null);
  const onView = (view: EngineView | null) => {
    watch.current?.();
    watch.current = null;
    if (!view) return;
    const offStatus = view.onStatus((status) => report({status, notice: view.notice, ...(status.kind === "ready" ? {drawn: true} : {})}));
    const offApplied = view.onApplied((diagnostics) => report({diagnostics, notice: view.notice}));
    watch.current = () => {
      offStatus();
      offApplied();
    };
  };
  if (!document) return null;
  return (
    // Animated: a screen's show animation plays out as in the Player, so the picture is the screen as it
    // settles, not its first frame (everything that fades or slides in would be missing). A still picture
    // costs a few frames a second (lib/preview/pacing.ts).
    <PreviewSurface target={target} badge={false} onView={onView} animate pseudoAware
      className={cn("size-full bg-transparent transition-opacity duration-150", (dragging || hidden) && "opacity-0")} />
  );
}
