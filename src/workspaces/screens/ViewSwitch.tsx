import {AlertTriangle, ChevronRight, Info, Loader2} from "lucide-react";
import {useT} from "@/lib/i18n";
import {preview} from "@/lib/i18n/messages/preview";
import {appBasics} from "@/lib/i18n/messages/app";
import {engineNotes, failureLine, noticeLine, unavailableLine, type EngineNote} from "@/lib/preview/wording";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {cn} from "@/lib/utils";
import type {EngineState} from "./EngineOverlay";
import {PseudoToggle} from "@/components/preview/PseudoToggle";

// The switch above the Screens canvas between the engine's real frame (the
// default wherever the engine view can draw) and the Studio's sketch. The
// lit half is what is on screen; why the engine view is not, and what the
// engine said of the screen's sample data, language and version, are one
// hover or one click away.

export type ScreenView = "engine" | "sketch";

/** Whether the engine's picture is what the canvas shows. */
export function engineOnScreen(view: ScreenView, state: EngineState | null, trusted: boolean, statePreview = false): boolean {
  return view === "engine" && trusted && !statePreview && !!state && state.drawn && state.status.kind !== "unavailable";
}

export function ViewSwitch({view, onView, state, trusted, available = true, statePreview = false}: {
  view: ScreenView;
  onView(view: ScreenView): void;
  state: EngineState | null;
  trusted: boolean;
  /** The screen can be drawn by the engine at all (its file exists). */
  available?: boolean;
  /** A button state (hover, pressed, disabled) is previewed: only the sketch draws it. */
  statePreview?: boolean;
}) {
  const t = useT(preview);
  const ta = useT(appBasics);
  const shown = engineOnScreen(view, state, trusted, statePreview);
  const status = state?.status;
  const unavailable = !available || !trusted || status?.kind === "unavailable";
  const loading = view === "engine" && !unavailable && !shown && !statePreview && status?.kind !== "error";
  const failed = view === "engine" && status?.kind === "error" && !shown;
  const engineDetail = !trusted ? ta("restricted.preview")
    : statePreview && view === "engine" && !unavailable ? t("view.statePreview")
    : status?.kind === "unavailable" ? unavailableLine(t, status.problem)
    : failed ? (status.message === "build" ? t("error.build") : `${t("error.title")}: ${failureLine(status.diagnostics[0], status.message)}`)
    : loading ? t("view.loading")
    : [t("view.engineHint"), state?.notice ? noticeLine(t, state.notice) : null].filter(Boolean).join("\n");
  // A version notice is said on the engine half already.
  const notes = shown ? engineNotes(state?.diagnostics ?? []).filter((note) => !(state?.notice && note.code.startsWith("PXPREVIEW-VERSION-"))) : [];
  const warn = view === "engine" && (unavailable || failed || state?.notice?.code === "PXPREVIEW-VERSION-003" || state?.notice?.code === "PXPREVIEW-VERSION-004");
  const segment = "inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-xs font-medium whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue";
  return (
    <div className="flex items-center gap-1">
      <div role="group" aria-label={t("view.label")} data-testid="screen-view-switch"
        className="inline-flex items-center rounded-full border border-white/10 bg-black/55 p-0.5 backdrop-blur-sm">
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" aria-pressed={view === "engine"} data-testid="screen-view-engine" data-on-screen={shown ? "true" : "false"}
              onClick={() => onView("engine")}
              className={cn(segment, shown || (view === "engine" && !unavailable && !statePreview) ? "bg-white/[0.12] text-white" : "text-white/60 hover:text-white",
                warn && "text-warning hover:text-warning")}>
              {loading ? <Loader2 className="size-3 animate-spin" strokeWidth={2} />
                : warn ? <AlertTriangle className="size-3" strokeWidth={2} />
                : <span className={cn("size-1.5 rounded-full", shown ? "bg-success" : "bg-white/40")} />}
              {t("engine")}
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-72 whitespace-pre-line text-sm leading-snug">{engineDetail}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" aria-pressed={view === "sketch"} data-testid="screen-view-sketch" data-on-screen={shown ? "false" : "true"}
              onClick={() => onView("sketch")}
              className={cn(segment, !shown && (view === "sketch" || unavailable || statePreview) ? "bg-white/[0.12] text-white" : "text-white/60 hover:text-white")}>
              {t("sketch")}
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-72 text-sm leading-snug">{t("view.sketchHint")}</TooltipContent>
        </Tooltip>
      </div>
      {view === "engine" && trusted && available && !statePreview && <PseudoToggle variant="chip" />}
      {notes.length > 0 && <Notes notes={notes} />}
    </div>
  );
}

function Notes({notes}: {notes: EngineNote[]}) {
  const t = useT(preview);
  const worst = notes[0]!.severity;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" data-testid="engine-notes" aria-label={`${t("notes.title")} · ${t("notes.button", {count: notes.length})}`}
          className={cn("inline-flex h-6 items-center gap-1 rounded-full border bg-black/55 px-2 text-xs font-medium backdrop-blur-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue",
            worst === "info" ? "border-white/10 text-white/70 hover:text-white" : "border-warning/30 text-warning")}>
          {worst === "info" ? <Info className="size-3" strokeWidth={2} /> : <AlertTriangle className="size-3" strokeWidth={2} />}
          {notes.length}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-2 p-3">
        <p className="text-sm font-medium text-foreground">{t("notes.title")}</p>
        <ul className="space-y-2">
          {notes.map((note) => (
            <li key={`${note.code}|${note.detail}`} className="flex gap-2 text-sm leading-snug" data-code={note.code}>
              {note.severity === "info" ? <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                : <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" strokeWidth={1.75} />}
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-foreground">{note.key ? t(note.key, note.values) : note.detail}</p>
                {note.hint && <p className="text-muted-foreground">{t(note.hint.key, note.hint.values)}</p>}
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-0.5 rounded text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue">
                    <ChevronRight className="size-3 transition-transform group-open:rotate-90" strokeWidth={2} />{t("error.details")}
                  </summary>
                  <p className="mt-1 font-mono text-xs break-words text-muted-foreground">{note.code}{note.key ? ` · ${note.detail}` : ""}</p>
                </details>
              </div>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
