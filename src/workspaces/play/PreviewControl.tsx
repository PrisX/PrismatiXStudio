import {useEffect, useMemo, useState} from "react";
import {ChevronRight, FlaskConical, Loader2, Play, RotateCcw, Square, SquareTerminal, TextCursor} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {play as messages} from "@/lib/i18n/messages/play";
import {usePlay} from "@/lib/play";
import {useProject} from "@/lib/project/store";
import {useStoryCursor} from "@/lib/story/cursor";
import {useStoryDocument} from "@/lib/story/document";
import {Button} from "@/components/ui/button";
import {IconButton, ShortcutKeys} from "@/components/studio/primitives";
import {Picker} from "@/components/studio/fields";
import {formatElapsed} from "@/lib/ship/tasks";
import {usePageActivity} from "@/lib/use-page-activity";

/** The time, ticking every `every` ms while `active` and the window is visible. */
export function useNow(active: boolean, every = 1000) {
  const [now, setNow] = useState(() => Date.now());
  const visible = usePageActivity((state) => state.visible);
  useEffect(() => {
    if (!active || !visible) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [active, every, visible]);
  return now;
}

/** The native Preview: start it at the title, the Story cursor or any scene/label. */
export function PreviewControl({onShowConsole}: {onShowConsole(): void}) {
  const t = useT(messages);
  const status = usePlay((state) => state.status);
  const at = usePlay((state) => state.at);
  const live = usePlay((state) => state.mode === "live");
  const startedAt = usePlay((state) => state.startedAt);
  const exitCode = usePlay((state) => state.exitCode);
  const quickExit = usePlay((state) => state.quickExit);
  const errors = usePlay((state) => state.log.filter((entry) => entry.level === "error").length);
  const {start, stop, restart} = usePlay.getState();
  const cursor = useStoryCursor((state) => state.at);
  // "main:12" as the author says it: "main, line 12" ("main:start" stays a label).
  const placeLabel = (place: string) => {
    const match = /^(.*):(\d+)$/u.exec(place);
    return match ? t("preview.place", {scene: match[1]!, line: match[2]!}) : place.replace(":", " · ");
  };
  const scenes = useProject((state) => state.scenes);
  const [sceneId, setSceneId] = useState<string | undefined>();
  const [label, setLabel] = useState<string | undefined>();
  const scene = scenes.find((item) => item.id === sceneId) ?? scenes[0];
  const document = useStoryDocument(scene?.path);
  const labels = useMemo(() => document.facts?.labels ?? [], [document.facts]);
  const running = status === "running" || status === "starting";
  const now = useNow(running);

  const statusText = status === "starting" ? t("preview.starting")
    : status === "running" ? t("preview.running")
    : status === "exited" ? (quickExit ? t("quickExit.status") : exitCode === 0 || exitCode === null ? t("preview.stopped") : t("preview.exited", {code: exitCode}))
    : t("preview.idle");

  return (
    <div className="hairline-b space-y-3 p-3">
      <div className="flex items-center gap-2">
        <span className={cn(
          "size-2 shrink-0 rounded-full",
          status === "running" ? "bg-success shadow-[0_0_0_3px_oklch(0.78_0.14_155/0.18)]"
            : status === "starting" ? "animate-pulse bg-warning"
            : status === "exited" && exitCode !== 0 && exitCode !== null ? "bg-danger" : "bg-white/20",
        )} />
        <span className="text-sm font-medium text-foreground">{live && running ? t("preview.live") : t("preview.title")}</span>
        <span className="text-sm text-muted-foreground">{statusText}</span>
        {running && startedAt && <span className="ml-auto font-mono text-xs tabular-nums text-faint-foreground">{formatElapsed(now - startedAt)}</span>}
      </div>

      {running ? (
        <>
          <p className="truncate font-mono text-xs text-muted-foreground" title={at ?? undefined}>
            {at ? placeLabel(at) : t("preview.fromTitle")}
          </p>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="secondary" className="h-7 flex-1 text-sm" onClick={() => void restart()}>
              {status === "starting" ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" strokeWidth={1.75} />}
              {t("preview.restart")}
            </Button>
            <Button size="sm" variant="secondary" className="h-7 flex-1 text-sm" onClick={() => void stop()}>
              <Square className="size-3 fill-current" />
              {t("preview.stop")}
            </Button>
            <IconButton icon={SquareTerminal} label={t("nav.console")} onClick={onShowConsole} />
          </div>
          {live ? (
            <p className="flex items-center gap-1.5 text-sm leading-snug text-warning">
              <FlaskConical className="size-3 shrink-0" />
              <span className="min-w-0 flex-1">{t("live.status")}</span>
              <button type="button" onClick={() => void start()} className="shrink-0 font-medium text-foreground underline underline-offset-2 hover:text-foreground/80">{t("live.playReal")}</button>
            </p>
          ) : <p className="text-xs leading-snug text-faint-foreground">{t("preview.liveHint")}</p>}
        </>
      ) : (
        <>
          <Button size="sm" className="h-8 w-full text-sm" onClick={() => void start()}>
            <Play className="size-3.5 fill-current" />
            {t("preview.playTitle")}
            <ShortcutKeys shortcut="f5" className="ml-auto opacity-70" />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="h-7 w-full justify-start text-sm"
            disabled={!cursor}
            onClick={() => cursor && void start({at: cursor})}
            title={cursor ? undefined : t("preview.noCursor")}
          >
            <TextCursor className="size-3.5 shrink-0" strokeWidth={1.75} />
            <span className="min-w-0 truncate">{t("preview.playCursor")}</span>
            {cursor && <span className="ml-auto min-w-0 truncate text-sm text-muted-foreground" title={cursor}>{placeLabel(cursor)}</span>}
          </Button>
          {/* Another scene or section: the expert way in, one click away. */}
          <details className="group space-y-1.5">
            <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
              <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" strokeWidth={1.75} />
              {t("preview.fromScene")}
            </summary>
            <Picker
              value={scene?.id}
              options={scenes.map((item) => ({value: item.id, label: item.title, detail: item.title !== item.id ? item.id : undefined}))}
              onCommit={(value) => {
                setSceneId(value);
                setLabel(undefined);
              }}
              placeholder={t("preview.scenePlaceholder")}
            />
            <div className="flex gap-1.5">
              <Picker
                className="flex-1"
                value={label}
                options={labels.map((item) => ({value: item.name, label: `*${item.name}`, detail: `:${item.line}`}))}
                onCommit={setLabel}
                emptyLabel={t("preview.sceneStart")}
                placeholder={t("preview.sceneStart")}
              />
              <IconButton
                icon={Play}
                label={t("preview.playScene")}
                disabled={!scene}
                onClick={() => scene && void start({at: label ? `${scene.id}:${label}` : scene.id})}
                className="well size-7"
              />
            </div>
          </details>
          {status === "exited" && quickExit && (
            <button type="button" onClick={onShowConsole} className="w-full rounded-md bg-warning/10 px-2 py-1.5 text-left text-sm text-warning hover:bg-warning/15">
              {t("quickExit.title")} · {t("quickExit.log")}
            </button>
          )}
          {status === "exited" && errors > 0 && (
            <button type="button" onClick={onShowConsole} className="w-full rounded-md bg-danger/10 px-2 py-1.5 text-left text-sm text-danger hover:bg-danger/15">
              {t("preview.errorsInLog", {count: errors})}
            </button>
          )}
        </>
      )}
    </div>
  );
}
