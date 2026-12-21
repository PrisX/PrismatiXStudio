import {useEffect, useRef, useState, type ReactNode} from "react";
import {AlertTriangle, Loader2, ShieldAlert} from "lucide-react";
import {appBasics} from "@/lib/i18n/messages/app";
import {askTrust} from "@/lib/project/trust";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {preview} from "@/lib/i18n/messages/preview";
import {useProject} from "@/lib/project/store";
import {usePseudoPreview} from "@/lib/preview/pseudo";
import {EngineView, type SeekProblem, type ViewStatus, type ViewTarget} from "@/lib/preview/engine-view";
import type {PreviewEvent} from "@/lib/preview/protocol";
import type {VersionNotice} from "@/lib/preview/version";
import {failureLine, noticeLine, unavailableLine} from "@/lib/preview/wording";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";

// The engine's own picture of the game (the WASM Preview, src/lib/preview),
// over a placeholder the caller draws (the Studio's sketch of the same
// thing). The placeholder shows until the engine's first frame and whenever
// the engine view is unavailable; the badge says which one is on screen.

/** After a save, how long to wait for more saves before rebuilding. */
const refreshDelayMs = 400;

type SurfaceProps = Parameters<typeof EngineSurface>[0];

/**
 * The engine's picture builds and runs the project: until the project is
 * trusted it shows the Studio's sketch with one calm line and the way to
 * trust it (lib/project/trust.ts), never an error.
 */
export function PreviewSurface(props: SurfaceProps) {
  const trusted = useProject((state) => state.codeTrust === "trusted");
  if (!trusted) return <RestrictedSurface placeholder={props.placeholder} className={props.className} />;
  return <EngineSurface {...props} />;
}

function RestrictedSurface({placeholder, className}: {placeholder?: ReactNode; className?: string}) {
  const ta = useT(appBasics);
  return (
    <div className={cn("relative overflow-hidden bg-black", className)}>
      {placeholder}
      <div className="absolute inset-x-2 bottom-2 flex flex-wrap items-center justify-center gap-2 rounded-md border border-white/10 bg-black/70 px-2.5 py-1.5 text-xs text-white/80 backdrop-blur-sm">
        <ShieldAlert className="size-3.5 shrink-0 text-warning" strokeWidth={1.75} />
        <span>{ta("restricted.preview")}</span>
        <button type="button" onClick={() => askTrust()} className="font-medium text-white underline underline-offset-2 hover:text-white/80">{ta("restricted.trust")}</button>
      </div>
    </div>
  );
}

function EngineSurface({target, placeholder, className, interactive = false, animate = false, onView, onEvents, badge = true, badgeSide = "left", pseudoAware = false}: {
  target: ViewTarget;
  /** Draws the pseudo-localised build while its switch is on (the Story stage, the Screens engine view). */
  pseudoAware?: boolean;
  /** Shown under the engine's picture until it draws, and instead of it when it cannot. */
  placeholder?: ReactNode;
  className?: string;
  /** Clicks go to the engine (advance, choices); otherwise the picture is inert. */
  interactive?: boolean;
  /** Keep running frames (typewriter, transitions); otherwise draw once per change. */
  animate?: boolean;
  onView?: (view: EngineView | null) => void;
  onEvents?: (events: PreviewEvent[]) => void;
  badge?: boolean;
  /** Where the badge sits: the Story stage keeps the top left for a place card. */
  badgeSide?: "left" | "right";
}) {
  const root = useProject((state) => state.root);
  const resolution = useProject((state) => state.manifest?.resolution);
  const editedAt = useProject((state) => state.editedAt);
  // The story index decides which scenes are in the game: writing it (Add to game, the story map) rebuilds too.
  const storyIndex = useProject((state) => state.storyIndex);
  const pseudo = usePseudoPreview((state) => state.on) && pseudoAware;
  const width = resolution?.width ?? 1920;
  const height = resolution?.height ?? 1080;
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EngineView | null>(null);
  const [status, setStatus] = useState<ViewStatus>({kind: "loading", step: "runtime"});
  const [drawn, setDrawn] = useState(false);
  const [busy, setBusy] = useState(false);
  // The line asked for is past an animation the engine cannot jump over, or its scene is not in the game: the placeholder (the sketch) instead.
  const [seekProblem, setSeekProblem] = useState<SeekProblem>(null);
  const blocked = seekProblem !== null;
  const targetRef = useRef(target);
  targetRef.current = target;
  const onEventsRef = useRef(onEvents);
  onEventsRef.current = onEvents;
  const onViewRef = useRef(onView);
  onViewRef.current = onView;

  // One engine per mount (a canvas can be handed to a worker only once).
  useEffect(() => {
    const host = hostRef.current;
    if (!root || !host) return;
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 size-full";
    host.appendChild(canvas);
    const view = new EngineView(root, canvas, {width, height}, pseudo);
    viewRef.current = view;
    setDrawn(false);
    const offStatus = view.onStatus((next) => {
      setStatus(next);
      if (next.kind === "ready") setDrawn(true);
    });
    const offEvents = view.onEvents((events) => onEventsRef.current?.(events));
    const rect = host.getBoundingClientRect();
    view.resize(rect.width, rect.height, window.devicePixelRatio || 1);
    void view.start(targetRef.current).then(() => setSeekProblem(view.seekProblem));
    onViewRef.current?.(view);
    const observer = new ResizeObserver(([entry]) => {
      if (entry) view.resize(entry.contentRect.width, entry.contentRect.height, window.devicePixelRatio || 1);
    });
    observer.observe(host);
    return () => {
      observer.disconnect();
      offStatus();
      offEvents();
      onViewRef.current?.(null);
      view.dispose();
      viewRef.current = null;
      canvas.remove();
    };
  }, [root, width, height, pseudo]);

  // What to draw changed (callers keep `target` the same object until it does): seek or show the screen.
  // A change while the engine was loading is shown once it is ready.
  const ready = status.kind === "ready";
  useEffect(() => {
    const view = viewRef.current;
    if (!view || view.current.kind !== "ready" || view.shown === targetRef.current) return;
    let live = true;
    setBusy(true);
    void view.show(targetRef.current).finally(() => {
      if (!live) return;
      setBusy(false);
      setSeekProblem(view.seekProblem);
    });
    return () => { live = false; };
  }, [target, ready]);

  // A save or a new story index: rebuild the game and draw the same target again.
  const indexSeen = useRef(storyIndex);
  useEffect(() => {
    const view = viewRef.current;
    const indexChanged = indexSeen.current !== storyIndex;
    indexSeen.current = storyIndex;
    if (!view || (editedAt === 0 && !indexChanged)) return;
    const timer = window.setTimeout(() => {
      setBusy(true);
      void view.refresh().finally(() => {
        setBusy(false);
        setSeekProblem(view.seekProblem);
      });
    }, refreshDelayMs);
    return () => window.clearTimeout(timer);
  }, [editedAt, storyIndex]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || status.kind !== "ready") return;
    if (!animate) return;
    view.animate(true);
    const visibility = () => view.animate(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      view.animate(false);
    };
  }, [animate, status.kind]);

  const showEngine = drawn && status.kind !== "unavailable" && !(blocked && placeholder);
  return (
    <div className={cn("relative overflow-hidden bg-black", className)}>
      {!showEngine && placeholder}
      <div
        ref={hostRef}
        className={cn("absolute inset-0 transition-opacity duration-200", showEngine ? "opacity-100" : "opacity-0", interactive ? "cursor-pointer" : "pointer-events-none")}
        onPointerDown={interactive ? (event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          void viewRef.current?.pointer(event.clientX - rect.left, event.clientY - rect.top);
        } : undefined}
      />
      {badge && <StatusBadge status={status} drawn={showEngine} busy={busy} side={badgeSide} seekProblem={seekProblem} notice={viewRef.current?.notice ?? null}
        buildProblems={(viewRef.current?.buildDiagnostics ?? []).some((item) => item.severity === "error")} />}
    </div>
  );
}

function StatusBadge({status, drawn, busy, buildProblems, notice, seekProblem = null, side = "left"}: {status: ViewStatus; drawn: boolean; busy: boolean; buildProblems: boolean; notice: VersionNotice | null; seekProblem?: SeekProblem; side?: "left" | "right"}) {
  const t = useT(preview);
  let label: string;
  let detail: string;
  let tone: "engine" | "sketch" | "warning" = "sketch";
  if (status.kind === "unavailable") {
    label = t("sketch");
    detail = unavailableLine(t, status.problem);
    tone = "warning";
  } else if (status.kind === "error") {
    label = drawn ? t("engine") : t("sketch");
    detail = status.message === "build" ? t("error.build") : `${t("error.title")}: ${failureLine(status.diagnostics[0], status.message)}`;
    tone = "warning";
  } else if (status.kind === "loading" && !drawn) {
    label = t("sketch");
    detail = `${t(`loading.${status.step}`)} ${t("sketch.hint")}`;
  } else if (seekProblem) {
    label = drawn ? t("engine") : t("sketch");
    detail = t(seekProblem === "notInGame" ? "notInGame" : seekProblem === "noRoute" ? "noRoute" : "seekBlocked");
    tone = "warning";
  } else {
    label = t("engine");
    detail = buildProblems ? t("buildProblems") : t("engine.hint");
    if (notice) detail = `${detail}\n${noticeLine(t, notice)}`;
    tone = buildProblems || (notice?.code === "PXPREVIEW-VERSION-003" || notice?.code === "PXPREVIEW-VERSION-004") ? "warning" : "engine";
  }
  const loading = busy || (status.kind === "loading");
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-preview-status={status.kind}
          className={cn(
            "absolute top-1.5 z-10 inline-flex h-[1.125rem] max-w-[calc(100%-0.75rem)] items-center gap-1 rounded-full border px-1.5 text-xs font-medium whitespace-nowrap backdrop-blur-sm",
            side === "left" ? "left-1.5" : "right-1.5",
            tone === "engine" && "border-white/15 bg-black/55 text-white/80",
            tone === "sketch" && "border-white/10 bg-black/45 text-white/55",
            tone === "warning" && "border-warning/30 bg-black/60 text-warning",
          )}
        >
          {loading ? <Loader2 className="size-2.5 animate-spin" strokeWidth={2} /> : tone === "warning" ? <AlertTriangle className="size-2.5" strokeWidth={2} /> : <span className={cn("size-1.5 rounded-full", tone === "engine" ? "bg-success" : "bg-white/40")} />}
          {/* A small thumbnail (Story's stage strip) truncates the word rather than wrapping over the picture. */}
          <span className="min-w-0 truncate">{label}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-72 whitespace-pre-line text-xs leading-snug">{detail}</TooltipContent>
    </Tooltip>
  );
}
