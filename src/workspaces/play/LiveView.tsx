import {useCallback, useMemo, useRef, useState} from "react";
import {ExternalLink, Play, RotateCcw, SkipForward, TextCursor} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {preview} from "@/lib/i18n/messages/preview";
import {usePlay} from "@/lib/play";
import {useProject} from "@/lib/project/store";
import {useStoryCursor} from "@/lib/story/cursor";
import type {EngineView, ViewTarget} from "@/lib/preview/engine-view";
import type {PreviewEvent} from "@/lib/preview/protocol";
import {PreviewSurface} from "@/components/preview/PreviewSurface";
import {Button} from "@/components/ui/button";
import {IconButton, Panel, PanelHeader, ToolbarDivider} from "@/components/studio/primitives";
import {openLocation} from "./links";
import {connectPreviewDebugger} from "@/lib/debug/preview-channel";

// Live preview: the engine itself plays the game inside the Studio (the WASM
// Preview in a worker). It reloads after every save and starts from the top
// or from the Story cursor; clicks advance and pick choices. "Play game"
// still opens the native Player for everything (saves, settings, video).

interface LogLine {
  at: number;
  level: "info" | "warning" | "error";
  code?: string;
  message: string;
  file?: string;
  line?: number;
}

const maxLog = 300;

function linesOf(events: PreviewEvent[]): LogLine[] {
  const lines: LogLine[] = [];
  const at = Date.now();
  for (const event of events) {
    if (event.type === "output") {
      const level = event.level === "error" ? "error" : event.level === "warning" ? "warning" : "info";
      lines.push({at, level, message: String(event.message ?? ""), file: typeof event.source === "string" ? event.source : undefined, line: typeof event.line === "number" ? event.line : undefined});
    } else if (event.type === "diagnostics" || event.type === "unsupported") {
      for (const item of event.diagnostics ?? [])
        lines.push({at, level: item.severity === "warning" ? "warning" : item.severity === "info" ? "info" : "error", code: item.code, message: item.message,
          file: item.source?.path || undefined, line: item.source?.line || undefined});
    } else if (event.type === "crashed") {
      lines.push({at, level: "error", code: String(event.code ?? ""), message: String(event.message ?? "")});
    }
  }
  return lines;
}

export function LiveView() {
  const t = useT(preview);
  const root = useProject((state) => state.root);
  const scenes = useProject((state) => state.scenes);
  const rel = useProject((state) => state.rel);
  const cursor = useStoryCursor();
  const viewRef = useRef<EngineView | null>(null);
  const disconnectDebug = useRef<(() => void) | null>(null);
  const [log, setLog] = useState<LogLine[]>([]);
  const [line, setLine] = useState<number | null>(null);
  // What the engine starts from after each load: the top, or a Story line it plays on from.
  const [start, setStart] = useState<ViewTarget>({play: true});

  const cursorSource = useMemo(() => {
    const scene = scenes.find((item) => item.id === cursor.sceneId);
    return scene && cursor.line ? {sourceUri: rel(scene.path), line: cursor.line} : null;
  }, [scenes, cursor.sceneId, cursor.line, rel]);

  const onEvents = useCallback((events: PreviewEvent[]) => {
    const added = linesOf(events);
    if (added.length > 0) setLog((current) => [...current, ...added].slice(-maxLog));
    for (let index = events.length - 1; index >= 0; index -= 1) {
      if (events[index]!.type === "runtimeFocus") {
        setLine(Number(events[index]!.line) || null);
        break;
      }
    }
  }, []);

  const playFromStart = () => {
    const target = {play: true};
    setStart(target);
    void viewRef.current?.show(target);
  };
  const playFromCursor = () => {
    if (!cursorSource) return;
    const target = {story: {...cursorSource, play: true}};
    setStart(target);
    void viewRef.current?.show(target);
  };

  if (!root) return null;
  return (
    <Panel className="min-w-0 flex-1">
      <PanelHeader title={t("live.title")} subtitle={t("live.clickHint")}>
        <Button size="sm" className="h-7 text-sm" onClick={playFromStart}>
          <Play className="size-3.5 fill-current" />{t("live.fromStart")}
        </Button>
        <Button size="sm" variant="secondary" className="h-7 text-sm" disabled={!cursorSource} onClick={playFromCursor}>
          <TextCursor className="size-3.5" strokeWidth={1.75} />{t("live.fromCursor")}
        </Button>
        <ToolbarDivider />
        <IconButton icon={SkipForward} label={t("live.next")} onClick={() => void viewRef.current?.control("advance")} />
        <IconButton icon={RotateCcw} label={t("live.reload")} onClick={() => void viewRef.current?.refresh()} />
        <IconButton icon={ExternalLink} label={t("live.hint")} onClick={() => void usePlay.getState().start(cursor.at ? {at: cursor.at} : {})} />
      </PanelHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 lg:flex-row">
        <div className="well flex min-h-0 min-w-0 flex-[3] items-center justify-center rounded-md p-2">
          <PreviewSurface
            target={start}
            interactive
            animate
            onView={(view) => {
              viewRef.current = view;
              // The Story debugger follows this view while it plays (when the engine has one).
              disconnectDebug.current?.();
              disconnectDebug.current = view ? connectPreviewDebugger(view) : null;
            }}
            onEvents={onEvents}
            className="aspect-video max-h-full w-full rounded-sm"
          />
        </div>
        <div className="flex min-h-[8.75rem] min-w-0 flex-1 flex-col overflow-hidden rounded-md border border-edge bg-surface-2 lg:max-w-[22.5rem]">
          <div className="hairline-b flex h-8 shrink-0 items-center gap-2 px-2.5">
            <span className="text-sm font-semibold text-foreground">{t("live.log")}</span>
            {line !== null && <span className="ml-auto font-mono text-xs text-faint-foreground">{t("live.at", {line})}</span>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto py-1 font-mono text-xs leading-[1.125rem]">
            {log.length === 0 ? (
              <p className="px-2.5 py-2 font-sans text-xs text-faint-foreground">{t("live.logEmpty")}</p>
            ) : log.map((entry, index) => (
              <div key={index} className={cn("px-2.5 py-[2px]", entry.level === "error" && "bg-danger/[0.06]", entry.level === "warning" && "bg-warning/[0.04]")}>
                {entry.code && <span className={cn("mr-2", entry.level === "error" ? "text-danger" : entry.level === "warning" ? "text-warning" : "text-faint-foreground")}>{entry.code}</span>}
                <span className="selectable break-words whitespace-pre-wrap text-foreground">{entry.message}</span>
                {entry.file && (
                  <button type="button" onClick={() => openLocation(entry.file, entry.line, entry)} className="ml-2 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                    {entry.file}{entry.line ? `:${entry.line}` : ""}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </Panel>
  );
}
