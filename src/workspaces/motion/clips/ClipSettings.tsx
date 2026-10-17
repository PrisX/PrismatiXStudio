import * as React from "react";
import {AlertTriangle, CheckCircle2, CircleAlert, Loader2, RefreshCw, Wand2} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useProject} from "@/lib/project/store";
import {durationSeconds, identifierPattern, rate, retime} from "@/lib/motion/model";
import {motionLine} from "@/lib/motion/story-lines";
import {Field, NumberInput, SwitchInput, TextInput} from "@/components/studio/fields";
import {Section, Segmented} from "@/components/studio/primitives";
import {OpenExternalButton} from "@/components/studio/open-external";
import {StoryLine, useMotionT, useResolution} from "../shared";
import {useClip} from "./store";
import {runSdkValidation, useClipValidation} from "./validation";

// Clip-wide settings, how to use the clip in a Story, and what the SDK
// thinks of it.

export function ClipSettings() {
  const t = useMotionT();
  const doc = useClip((state) => state.doc)!;
  const path = useClip((state) => state.path)!;
  const rel = useProject((state) => state.rel);
  const resolution = useResolution();
  const local = useClipValidation((state) => state.local);
  const sdk = useClipValidation((state) => state.sdk);
  const [awaitPlayback, setAwait] = React.useState(true);
  const [speed, setSpeed] = React.useState(1);
  const commit = (patch: Partial<typeof doc>, group?: string) => {
    const store = useClip.getState();
    const next = {...store.doc!, ...patch};
    for (const key of Object.keys(patch) as (keyof typeof patch)[]) if (patch[key] === undefined) delete next[key];
    store.commit(next, group);
  };
  const ticks = doc.tickRate !== undefined;
  const seconds = durationSeconds(doc);
  const line = motionLine(rel(path), {await: awaitPlayback && !doc.loop, speed});

  return (
    <>
      <Section title={t("clip.useInStory")}>
        <StoryLine line={line} />
        <div className="flex items-center gap-3">
          <SwitchInput value={awaitPlayback && !doc.loop} onCommit={setAwait} label={t("clip.await")} />
          <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
            {t("clip.speed")}
            <NumberInput value={speed} min={0.05} max={16} step={0.05} unit="×" onCommit={(value) => setSpeed(value ?? 1)} className="w-24" />
          </span>
        </div>
        <p className="text-2xs leading-snug text-faint-foreground">{doc.loop ? t("clip.awaitLoop") : t("clip.useHint")}</p>
      </Section>

      <Section title={t("clip.settings")}>
        <Field label={t("inspector.id")}>
          <TextInput value={doc.id} mono onCommit={(value) => identifierPattern.test(value.trim()) && commit({id: value.trim()})} />
        </Field>
        <Field label={t("clip.canvas")} hint={doc.canvas.width !== resolution.width || doc.canvas.height !== resolution.height ? (
          <button type="button" className="text-blue hover:underline" onClick={() => commit({canvas: {...resolution}})}>
            {t("clip.useResolution", {width: resolution.width, height: resolution.height})}
          </button>
        ) : undefined}>
          <div className="grid grid-cols-2 gap-1.5">
            <NumberInput value={doc.canvas.width} min={1} max={16384} unit="w" onCommit={(value) => value && commit({canvas: {...doc.canvas, width: value}}, "canvas-w")} />
            <NumberInput value={doc.canvas.height} min={1} max={16384} unit="h" onCommit={(value) => value && commit({canvas: {...doc.canvas, height: value}}, "canvas-h")} />
          </div>
        </Field>
        <Field label={t("clip.timeUnit")}>
          <Segmented
            value={ticks ? "ticks" : "seconds"}
            options={[{value: "seconds", label: t("clip.seconds")}, {value: "ticks", label: t("clip.ticks")}]}
            onChange={(unit) => {
              const store = useClip.getState();
              if (unit === "ticks" && !ticks) store.commit(retime(store.doc!, 60));
              if (unit === "seconds" && ticks) store.commit(retime(store.doc!, undefined));
            }}
          />
        </Field>
        {ticks && (
          <Field label={t("clip.tickRate")} hint={t("clip.tickRateHint")}>
            <NumberInput value={doc.tickRate} min={0.001} max={1000} step={1} unit="/s" onCommit={(value) => {
              if (!value) return;
              const store = useClip.getState();
              store.commit(retime(store.doc!, value));
            }} />
          </Field>
        )}
        <Field label={t("clip.duration")} hint={ticks ? t("clip.durationSeconds", {seconds: seconds.toFixed(3)}) : undefined}>
          <NumberInput value={doc.duration} min={ticks ? 1 : 0.01} step={ticks ? 1 : 0.1} unit={ticks ? "t" : "s"} onCommit={(value) => value && value > 0 && commit({duration: value}, "duration")} />
        </Field>
        <Field label={t("clip.loop")}>
          <SwitchInput value={doc.loop} onCommit={(loop) => commit({loop})} />
        </Field>
        <Field label={t("clip.scaleMode")} hint={t(`clip.scaleMode.${doc.scaleMode ?? "fit"}.hint`)}>
          <Segmented
            value={doc.scaleMode ?? "fit"}
            options={[{value: "fit", label: t("clip.scaleMode.fit")}, {value: "fill", label: t("clip.scaleMode.fill")}, {value: "stretch", label: t("clip.scaleMode.stretch")}]}
            onChange={(scaleMode) => commit({scaleMode: scaleMode === "fit" ? undefined : scaleMode})}
          />
        </Field>
        <p className="text-2xs text-faint-foreground">{t("clip.rateNote", {rate: rate(doc)})}</p>
      </Section>

      <Section
        title={t("clip.checks")}
        actions={<button type="button" onClick={() => void runSdkValidation()} className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-2xs text-muted-foreground hover:bg-white/[0.07] hover:text-foreground">
          <RefreshCw className={cn("size-3", sdk.state === "running" && "animate-spin")} /> {t("clip.recheck")}
        </button>}
      >
        <div className="flex items-center gap-2 text-xs">
          {sdk.state === "running" ? <Loader2 className="size-3.5 animate-spin text-faint-foreground" />
            : sdk.valid === true && local.length === 0 ? <CheckCircle2 className="size-3.5 text-success" strokeWidth={1.75} />
            : sdk.state === "unavailable" || sdk.state === "failed" ? <AlertTriangle className="size-3.5 text-warning" strokeWidth={1.75} />
            : <CircleAlert className="size-3.5 text-danger" strokeWidth={1.75} />}
          <span className="text-muted-foreground">
            {sdk.state === "unavailable" ? t("sdk.unavailable") : sdk.state === "failed" ? t("sdk.failed")
              : sdk.valid === true && local.length === 0 ? t("sdk.valid") : sdk.state === "running" ? t("sdk.running") : t("sdk.problems", {count: local.length + sdk.diagnostics.length})}
          </span>
        </div>
        <IssueList />
        {sdk.canonical && (
          <button
            type="button"
            onClick={() => {
              useProject.getState().setText(path, sdk.canonical!, {immediate: true, history: false});
              toast.success(t("sdk.normalized"));
            }}
            className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:bg-white/[0.07] hover:text-foreground"
            title={t("sdk.normalizeHint")}
          >
            <Wand2 className="size-3.5" strokeWidth={1.75} /> {t("sdk.normalize")}
          </button>
        )}
      </Section>

      <Section title={t("clip.file")}>
        <div className="flex items-center gap-1">
          <code className="selectable min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground" title={path}>{rel(path)}</code>
          <OpenExternalButton path={path} />
        </div>
      </Section>
    </>
  );
}

export function IssueList({limit}: {limit?: number}) {
  const t = useMotionT();
  const local = useClipValidation((state) => state.local);
  const sdk = useClipValidation((state) => state.sdk);
  const rows = [
    ...local.map((issue) => ({
      key: `l-${issue.code}-${issue.layer ?? ""}-${issue.track ?? ""}-${issue.marker ?? ""}-${issue.field ?? ""}`,
      code: issue.code.startsWith("PX") ? issue.code : undefined,
      text: t(`issue.${issue.key}` as "issue.clipId", issue.values),
      where: issue.track ?? issue.layer ?? issue.marker,
      layer: issue.layer,
    })),
    ...sdk.diagnostics.filter((diagnostic) => !local.some((issue) => issue.code === diagnostic.code)).map((diagnostic, index) => ({
      key: `s-${index}`,
      code: diagnostic.code,
      text: diagnostic.details ? `${diagnostic.message ?? ""} — ${diagnostic.details}` : diagnostic.message ?? "",
      where: undefined,
      layer: undefined,
    })),
  ];
  if (rows.length === 0) return null;
  return (
    <ul className="space-y-1">
      {rows.slice(0, limit ?? rows.length).map((row) => (
        <li key={row.key}>
          <button
            type="button"
            onClick={() => {
              if (!row.layer) return;
              const store = useClip.getState();
              if (store.doc?.layers.some((layer) => layer.id === row.layer)) store.selectLayer(row.layer);
            }}
            className="flex w-full items-start gap-1.5 rounded-md px-1.5 py-1 text-left text-xs hover:bg-white/[0.05]"
          >
            <CircleAlert className="mt-0.5 size-3 shrink-0 text-danger" strokeWidth={1.75} />
            <span className="min-w-0 flex-1 leading-snug text-muted-foreground">
              {row.where && <span className="mr-1 font-mono text-2xs text-foreground">{row.where}</span>}
              {row.text}
              {row.code && <span className="ml-1 font-mono text-[10px] text-faint-foreground">{row.code}</span>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
