import * as React from "react";
import {AlertTriangle, CheckCircle2, CircleAlert, Clapperboard, Loader2, Plus, Redo2, Undo2} from "lucide-react";
import {fileUrl} from "@/lib/host/bridge";
import {basename, join, useDocument, useProject} from "@/lib/project/store";
import {durationSeconds, rate} from "@/lib/motion/model";
import {motionLine} from "@/lib/motion/story-lines";
import {templateIds, type TemplateId} from "@/lib/motion/templates";
import {EmptyState, IconButton, Panel, PanelHeader, Pill, ToolbarDivider} from "@/components/studio/primitives";
import {OpenExternalButton} from "@/components/studio/open-external";
import {StoryLine, useMotionT, useSplit} from "../shared";
import {useMotionUi} from "../state";
import {Inspector} from "./Inspector";
import {MotionCanvas} from "./MotionCanvas";
import {NewClipDialog} from "./NewClipDialog";
import {useClip} from "./store";
import {Timeline} from "./Timeline";
import {useClipValidation, useValidationLoop} from "./validation";

// The .pxmotion editor: canvas and inspector above, the timeline below.

function usePlayback() {
  const playing = useClip((state) => state.playing);
  const root = useProject((state) => state.root) ?? "";
  React.useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const state = useClip.getState();
      const doc = state.doc;
      if (!doc || !state.playing) return;
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const duration = durationSeconds(doc);
      const loop = doc.loop || state.loopPreview;
      const from = state.time;
      let next = from + dt * state.speed;
      const fire = (start: number, end: number) => {
        for (const marker of doc.markers ?? []) {
          const at = marker.time / rate(doc);
          if (marker.audio && at >= start && at < end) {
            const audio = new Audio(fileUrl(join(root, marker.audio)));
            void audio.play().catch(() => undefined);
          }
        }
      };
      let stop = false;
      if (state.speed > 0) {
        if (next >= duration) {
          fire(from, duration + 1e-9);
          if (loop) {
            next %= duration;
            fire(0, next);
          } else {
            next = duration;
            stop = true;
          }
        } else fire(from, next);
      } else if (next <= 0) {
        if (loop) next = duration + (next % duration);
        else {
          next = 0;
          stop = true;
        }
      }
      useClip.setState({time: next, ...(stop ? {playing: false} : {})});
      if (!stop) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, root]);
}

function StatusPill() {
  const t = useMotionT();
  const local = useClipValidation((state) => state.local);
  const sdk = useClipValidation((state) => state.sdk);
  const count = local.length + sdk.diagnostics.filter((item) => !local.some((issue) => issue.code === item.code)).length;
  if (sdk.state === "running" && count === 0) return <Pill><Loader2 className="size-2.5 animate-spin" /> {t("sdk.running")}</Pill>;
  if (count > 0) return <Pill tone="danger"><CircleAlert className="size-2.5" /> {t("sdk.problems", {count})}</Pill>;
  if (sdk.state === "unavailable" || sdk.state === "failed") return <Pill tone="warning"><AlertTriangle className="size-2.5" /> {t("sdk.localOnly")}</Pill>;
  if (sdk.valid) return <Pill tone="success"><CheckCircle2 className="size-2.5" /> {t("sdk.validShort")}</Pill>;
  return null;
}

export function ClipEditor() {
  const t = useMotionT();
  const path = useMotionUi((state) => state.clip);
  const entry = useDocument(path);
  const doc = useClip((state) => state.doc);
  const loadedPath = useClip((state) => state.path);
  const parseError = useClip((state) => state.parseError);
  const canUndo = useClip((state) => state.past.length > 0);
  const canRedo = useClip((state) => state.future.length > 0);
  const rel = useProject((state) => state.rel);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const split = useSplit("timeline", 340, 180, 760);
  usePlayback();
  useValidationLoop();

  React.useEffect(() => {
    setLoadError(null);
    if (!path) {
      useClip.getState().close();
      return;
    }
    let alive = true;
    useProject.getState().loadText(path)
      .then((text) => alive && useClip.getState().load(path, text))
      .catch((error: Error) => alive && setLoadError(error.message));
    return () => {
      alive = false;
    };
  }, [path]);

  React.useEffect(() => {
    if (entry && path && useClip.getState().path === path) useClip.getState().sync(entry.text);
  }, [entry?.text, path]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!path) return null;
  if (loadError || (loadedPath === path && !doc)) {
    return (
      <Panel className="flex-1">
        <EmptyState icon={CircleAlert} title={t("clip.unreadable")} description={loadError ?? parseError ?? undefined}>
          <OpenExternalButton path={path} />
        </EmptyState>
      </Panel>
    );
  }
  if (!doc || loadedPath !== path) {
    return <Panel className="flex-1 items-center justify-center"><Loader2 className="size-4 animate-spin text-faint-foreground" /></Panel>;
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 gap-2">
        <Panel className="flex-1">
          <PanelHeader icon={Clapperboard} title={doc.id} subtitle={rel(path)}>
            <StatusPill />
            <ToolbarDivider />
            <IconButton icon={Undo2} label={t("action.undo")} shortcut="mod+z" disabled={!canUndo} onClick={() => useClip.getState().undo()} />
            <IconButton icon={Redo2} label={t("action.redo")} shortcut="mod+shift+z" disabled={!canRedo} onClick={() => useClip.getState().redo()} />
            <ToolbarDivider />
            <OpenExternalButton path={path} />
          </PanelHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
            <MotionCanvas />
            <StoryLine line={motionLine(rel(path), {await: !doc.loop})} hint={t("copy.where")} />
          </div>
        </Panel>
        <Panel className="w-[300px] shrink-0">
          <Inspector />
        </Panel>
      </div>
      {split.handle}
      <Panel className="shrink-0" style={{height: split.size}}>
        <Timeline />
      </Panel>
    </div>
  );
}

/** What the clips section shows with no clip open: templates to start from. */
export function ClipsEmpty({clipCount}: {clipCount: number}) {
  const t = useMotionT();
  const [template, setTemplate] = React.useState<TemplateId | null>(null);
  return (
    <Panel className="flex-1">
      <EmptyState
        icon={Clapperboard}
        title={clipCount > 0 ? t("clips.pick") : t("clips.emptyTitle")}
        description={t("clips.emptyDescription")}
      >
        <div className="mt-2 grid w-[560px] max-w-full grid-cols-2 gap-2">
          {templateIds.filter((id) => id !== "empty").map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setTemplate(id)}
              className="glass flex items-start gap-3 rounded-lg p-3 text-left transition-colors hover:bg-white/[0.06]"
            >
              <Plus className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              <span>
                <span className="block text-xs text-foreground">{t(`template.${id}`)}</span>
                <span className="block text-2xs leading-snug text-faint-foreground">{t(`template.${id}.hint`)}</span>
              </span>
            </button>
          ))}
        </div>
      </EmptyState>
      <NewClipDialog open={template !== null} initialTemplate={template ?? undefined} onOpenChange={(open) => !open && setTemplate(null)} />
    </Panel>
  );
}

export function clipLabel(path: string) {
  return basename(path).replace(/\.pxmotion$/u, "");
}

