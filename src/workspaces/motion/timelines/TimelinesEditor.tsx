import * as React from "react";
import {ChartGantt, CheckCircle2, CircleAlert, Flag, Layers, Loader2, Plus, RefreshCw, Trash2, X} from "lucide-react";
import {cn} from "@/lib/utils";
import {historyStep} from "@/lib/project/history";
import {HistoryButtons} from "@/lib/project/history-buttons";
import {basename, join, useDocument, useProject} from "@/lib/project/store";
import {motionBridge, type SdkDiagnostic} from "@/lib/motion/client";
import {timelineCurve, timelineCurves, type TimelineCurve} from "@/lib/motion/easing";
import {identifierPattern} from "@/lib/motion/model";
import {timelineLine} from "@/lib/motion/story-lines";
import {bindingProperties, bindingTargets} from "@/lib/motion/timeline-bindings";
import {
  bindingKinds, newTimeline, parseTimeline, sampleTimelineTrack, serializeTimeline, trackLabel, uuid,
  type BindingKind, type JsonValue, type TimelineDoc, type TimelineTrack,
} from "@/lib/motion/timeline";
import {Field, NumberInput, Picker, SwitchInput, TextInput, inputClass} from "@/components/studio/fields";
import {EmptyState, IconButton, Panel, PanelBody, PanelHeader, Pill, Section, Segmented, ToolbarDivider} from "@/components/studio/primitives";
import {OpenExternalButton} from "@/components/studio/open-external";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {CurvePlot, PreviewTransport, StoryLine, useClock, useMotionT} from "../shared";
import {motionHistory, useMotionHistory} from "../history";
import {useMotionUi} from "../state";

// .pxtimeline and .pxanim: bound tracks of keyframes, named markers and
// nested clips. Numeric tracks are previewed as value curves sampled with the
// engine's timeline easing; everything else is shown as stepped values.

const laneLeft = 12;

function JsonInput({value, onCommit}: {value: JsonValue; onCommit(value: JsonValue): void}) {
  const text = typeof value === "number" ? String(value) : JSON.stringify(value);
  const [draft, setDraft] = React.useState(text);
  const [bad, setBad] = React.useState(false);
  React.useEffect(() => {
    setDraft(text);
    setBad(false);
  }, [text]);
  return (
    <input
      value={draft}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft === text) return;
        try {
          onCommit(JSON.parse(draft) as JsonValue);
          setBad(false);
        } catch {
          // A bare word is a string.
          if (/^[^"[{\d-]/u.test(draft.trim()) && !["true", "false", "null"].includes(draft.trim())) onCommit(draft.trim());
          else setBad(true);
        }
      }}
      onKeyDown={(event) => event.key === "Enter" && (event.target as HTMLInputElement).blur()}
      className={cn(inputClass, "h-6 font-mono", bad && "border-danger/60")}
    />
  );
}

function TrackLane({track, duration, width, playhead, selected, onSelectKey}: {
  track: TimelineTrack;
  duration: number;
  width: number;
  playhead: number;
  selected: number | null;
  onSelectKey(index: number): void;
}) {
  const scale = (width - laneLeft * 2) / Math.max(0.001, duration);
  const numeric = track.keys.every((key) => typeof key.value === "number") && track.keys.length > 0;
  let path = "";
  if (numeric) {
    const values = track.keys.map((key) => key.value as number);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const steps = 160;
    for (let step = 0; step <= steps; step += 1) {
      const time = (duration * step) / steps;
      const value = sampleTimelineTrack(track, time) as number;
      path += `${step === 0 ? "M" : "L"}${laneLeft + time * scale},${24 - ((value - min) / range) * 18}`;
    }
  }
  return (
    <div className="relative h-8" style={{width}}>
      {numeric && (
        <svg className="pointer-events-none absolute inset-0" width={width} height={32}>
          <path d={path} fill="none" stroke="oklch(1 0 0 / 0.22)" strokeWidth={1} />
        </svg>
      )}
      {track.keys.map((key, index) => (
        <button
          key={index}
          type="button"
          title={`${key.time}s · ${JSON.stringify(key.value)} · ${key.curve}`}
          onClick={() => onSelectKey(index)}
          className={cn("absolute top-1/2 flex size-3.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center", selected === index ? "text-blue" : "text-cat-stage")}
          style={{left: laneLeft + key.time * scale}}
        >
          <span className={cn("block size-[9px] rotate-45 rounded-[2px] border border-current", selected === index ? "bg-blue" : "bg-current/35")} />
        </button>
      ))}
      <span className="pointer-events-none absolute top-0 bottom-0 w-px bg-blue/70" style={{left: laneLeft + Math.min(playhead, duration) * scale}} />
    </div>
  );
}

function NewTimelineDialog({open, onOpenChange}: {open: boolean; onOpenChange(open: boolean): void}) {
  const t = useMotionT();
  const root = useProject((state) => state.root);
  const files = useProject((state) => state.files);
  const [kind, setKind] = React.useState<"timeline" | "animation">("timeline");
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const id = name.trim() || (kind === "timeline" ? "intro" : "breathe");
  const rel = `Content/Motion/${id}.${kind === "timeline" ? "pxtimeline" : "pxanim"}`;
  const exists = root ? files.some((file) => file.path === join(root, rel)) : false;
  const error = !identifierPattern.test(id) ? t("new.badId") : exists ? t("new.exists") : null;
  const create = async () => {
    if (!root || error) return;
    setBusy(true);
    try {
      const doc = newTimeline(kind, kind === "timeline" ? id : uuid());
      doc.name = id;
      const project = useProject.getState();
      // One undo step: the file and its catalog entry.
      await historyStep(motionHistory, t("history.newTimeline", {name: id}), async () => {
        project.setText(join(root, rel), serializeTimeline(doc), {immediate: true});
        await project.saveAll();
        await project.updateManifest((current) => ({
          ...current,
          assets: [...(current.assets ?? []), {id: kind === "animation" ? doc.id : uuid(), name: id, kind, source: rel}],
        }));
      });
      useMotionUi.getState().openTimeline(join(root, rel));
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="glass-strong max-w-md border-white/10 bg-popover">
        <DialogHeader>
          <DialogTitle className="text-sm">{t("timelines.newTitle")}</DialogTitle>
          <DialogDescription className="text-xs">{t("timelines.newDescription")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Segmented value={kind} className="w-full" options={[{value: "timeline", label: ".pxtimeline"}, {value: "animation", label: ".pxanim"}]} onChange={(value) => setKind(value as typeof kind)} />
          <label className="block space-y-1.5">
            <span className="text-xs text-muted-foreground">{t("new.name")}</span>
            <input autoFocus value={name} placeholder={id} spellCheck={false} onChange={(event) => setName(event.target.value)} className={cn(inputClass, "h-8 font-mono", error && "border-danger/60")} />
            <p className={cn("text-2xs", error ? "text-danger" : "text-faint-foreground")}>{error ?? rel}</p>
          </label>
          <p className="text-2xs text-faint-foreground">{t("timelines.registerNote")}</p>
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>{t("action.cancel")}</Button>
          <Button size="sm" onClick={() => void create()} disabled={busy || !!error}>{busy && <Loader2 className="size-3.5 animate-spin" />}{t("new.create")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TimelineEditor({path}: {path: string}) {
  const t = useMotionT();
  const root = useProject((state) => state.root) ?? "";
  const rel = useProject((state) => state.rel);
  const manifest = useProject((state) => state.manifest);
  const entry = useDocument(path);
  const history = useMotionHistory();
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [selectedTrack, setSelectedTrack] = React.useState<number | null>(0);
  const [selectedKey, setSelectedKey] = React.useState<number | null>(null);
  const [sdk, setSdk] = React.useState<{state: "idle" | "running" | "done" | "unavailable"; valid: boolean | null; diagnostics: SdkDiagnostic[]}>({state: "idle", valid: null, diagnostics: []});
  const laneHost = React.useRef<HTMLDivElement>(null);
  const [laneWidth, setLaneWidth] = React.useState(600);
  React.useEffect(() => {
    setLoadError(null);
    void useProject.getState().loadText(path).catch((reason: Error) => setLoadError(reason.message));
  }, [path]);
  React.useEffect(() => {
    const element = laneHost.current;
    if (!element) return;
    const observer = new ResizeObserver(([item]) => item && setLaneWidth(Math.max(240, item.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  });
  const parsed = React.useMemo(() => (entry ? parseTimeline(entry.text, path) : null), [entry?.text, path]); // eslint-disable-line react-hooks/exhaustive-deps
  const doc = parsed?.doc ?? null;
  const duration = Math.max(0.001, doc?.duration ?? 1);
  const clock = useClock(duration, {loop: doc?.loop ?? false});

  React.useEffect(() => {
    if (!doc || !root) return;
    const timer = setTimeout(() => {
      setSdk((state) => ({...state, state: "running"}));
      void motionBridge.validateDocument(root, doc.kind, JSON.parse(serializeTimeline(doc)), rel(path))
        .then((result) => setSdk({state: result.available ? "done" : "unavailable", valid: result.valid, diagnostics: result.diagnostics}))
        .catch(() => setSdk({state: "unavailable", valid: null, diagnostics: []}));
    }, 700);
    return () => clearTimeout(timer);
  }, [entry?.text, root]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loadError || (entry && !doc)) {
    return <Panel className="flex-1"><EmptyState icon={CircleAlert} title={t("timelines.unreadable")} description={loadError ?? parsed?.error}><OpenExternalButton path={path} /></EmptyState></Panel>;
  }
  if (!doc) return <Panel className="flex-1 items-center justify-center"><Loader2 className="size-4 animate-spin text-faint-foreground" /></Panel>;

  const commit = (next: TimelineDoc) => useProject.getState().setText(path, serializeTimeline(next));
  const characters = (manifest?.characters ?? []).map((item) => item.alias).filter((alias): alias is string => typeof alias === "string");
  const stageEffects = (manifest?.effects ?? []).map((item) => item.id);
  const track = selectedTrack !== null ? doc.tracks[selectedTrack] : undefined;
  const key = track && selectedKey !== null ? track.keys[selectedKey] : undefined;
  const updateTrack = (index: number, next: TimelineTrack) => commit({...doc, tracks: doc.tracks.map((item, position) => (position === index ? next : item))});
  const playhead = Math.min(clock.elapsed, duration);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-2">
      <Panel className="min-w-0 flex-1">
        <PanelHeader icon={ChartGantt} title={doc.name ?? doc.id} subtitle={rel(path)}>
          {sdk.state === "running" ? <Loader2 className="size-3.5 animate-spin text-faint-foreground" />
            : sdk.valid ? <Pill tone="success"><CheckCircle2 className="size-2.5" />{t("sdk.validShort")}</Pill>
            : sdk.state === "done" ? <Pill tone="danger">{t("sdk.problems", {count: sdk.diagnostics.length})}</Pill> : null}
          <OpenExternalButton path={path} />
          <ToolbarDivider />
          <HistoryButtons history={history} />
        </PanelHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
          <PreviewTransport clock={clock} duration={duration} marks={doc.markers.map((marker) => marker.time)} />
          <div className="well min-h-0 flex-1 overflow-y-auto rounded-md">
            <div className="grid grid-cols-[220px_minmax(0,1fr)]">
              <div className="hairline-b flex h-8 items-center gap-1.5 px-2 text-2xs text-faint-foreground"><Flag className="size-3" />{t("timelines.markers")}</div>
              <div ref={laneHost} className="hairline-b relative h-8">
                {doc.markers.map((marker, index) => (
                  <span key={index} title={`${marker.name} · ${marker.time}s`} className="absolute top-1 bottom-1 max-w-32 truncate rounded-r-[4px] border-l-2 border-cat-flow bg-cat-flow/10 pr-1.5 pl-1 text-[10px] text-cat-flow"
                    style={{left: laneLeft + (marker.time / duration) * (laneWidth - laneLeft * 2)}}>{marker.name}</span>
                ))}
              </div>
              {doc.nested.length > 0 && (
                <>
                  <div className="hairline-b flex h-8 items-center gap-1.5 px-2 text-2xs text-faint-foreground"><Layers className="size-3" />{t("timelines.nested")}</div>
                  <div className="hairline-b relative h-8">
                    {doc.nested.map((nested, index) => (
                      <span key={index} className="absolute top-1.5 bottom-1.5 max-w-48 truncate rounded-[4px] bg-cat-system/15 px-1.5 text-[10px] leading-5 text-cat-system"
                        style={{left: laneLeft + (nested.start / duration) * (laneWidth - laneLeft * 2)}}>
                        {typeof nested.clip === "string" ? basename(nested.clip) : basename(String((nested.clip as {path?: string})?.path ?? "clip"))} ×{nested.speed}
                      </span>
                    ))}
                  </div>
                </>
              )}
              {doc.tracks.map((item, index) => {
                const current = sampleTimelineTrack(item, playhead);
                return (
                  <React.Fragment key={index}>
                    <button type="button" onClick={() => {
                      setSelectedTrack(index);
                      setSelectedKey(null);
                    }} className={cn("hairline-b flex h-8 min-w-0 flex-col items-start justify-center px-2 text-left", selectedTrack === index ? "bg-blue/10" : "hover:bg-white/[0.04]")}>
                      <span className="w-full truncate font-mono text-[11px] text-foreground">{trackLabel(item)}</span>
                      <span className="w-full truncate font-mono text-[10px] text-faint-foreground">{current === undefined ? "—" : typeof current === "number" ? current.toFixed(3) : JSON.stringify(current)}</span>
                    </button>
                    <div className={cn("hairline-b", selectedTrack === index && "bg-blue/[0.04]")}>
                      <TrackLane track={item} duration={duration} width={laneWidth} playhead={playhead} selected={selectedTrack === index ? selectedKey : null}
                        onSelectKey={(keyIndex) => {
                          setSelectedTrack(index);
                          setSelectedKey(keyIndex);
                          clock.setPlaying(false);
                          clock.seek(item.keys[keyIndex]!.time);
                        }} />
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
            {doc.tracks.length === 0 && <p className="px-3 py-6 text-center text-xs text-faint-foreground">{t("timelines.noTracks")}</p>}
          </div>
          <StoryLine line={timelineLine(rel(path), {await: !doc.loop})} />
        </div>
      </Panel>
      <Panel className="w-[340px] shrink-0">
        <PanelHeader title={t("actions.controls")}>
          <IconButton icon={RefreshCw} label={t("clip.recheck")} onClick={() => commit({...doc})} />
        </PanelHeader>
        <PanelBody>
          <Section title={doc.kind === "timeline" ? ".pxtimeline" : ".pxanim"}>
            <Field label={t("inspector.id")} hint={doc.kind === "animation" ? t("timelines.uuidHint") : undefined}>
              <TextInput value={doc.id} mono onCommit={(id) => commit({...doc, id: id.trim()})} />
            </Field>
            <Field label={t("timelines.name")}><TextInput value={doc.name} onCommit={(name) => commit({...doc, name})} /></Field>
            <Field label={t("clip.duration")}><NumberInput value={doc.duration} min={0} max={86400} step={0.1} unit="s" onCommit={(value) => value !== undefined && commit({...doc, duration: value})} /></Field>
            {doc.kind === "animation" && <Field label={t("clip.loop")}><SwitchInput value={doc.loop ?? false} onCommit={(loop) => commit({...doc, loop})} /></Field>}
          </Section>
          <Section title={t("timelines.tracks")} actions={
            <button type="button" onClick={() => {
              const next: TimelineTrack = {...(doc.kind === "timeline" ? {id: `track-${doc.tracks.length + 1}`} : {}), binding: {kind: "camera", target: "main", property: "zoom"},
                keys: [{time: 0, value: 1, curve: "linear"}, {time: doc.duration, value: 1, curve: "linear"}]};
              commit({...doc, tracks: [...doc.tracks, next]});
              setSelectedTrack(doc.tracks.length);
            }} className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-2xs text-muted-foreground hover:bg-white/[0.07] hover:text-foreground">
              <Plus className="size-3" /> {t("timelines.addTrack")}
            </button>
          }>
            {track && selectedTrack !== null ? (
              <>
                {doc.kind === "timeline" && (
                  <Field label={t("inspector.id")}><TextInput value={track.id} mono onCommit={(id) => updateTrack(selectedTrack, {...track, id: id.trim()})} /></Field>
                )}
                <Field label={t("timelines.binding")}>
                  <Picker value={track.binding.kind} options={bindingKinds.map((kind) => ({value: kind, label: kind, detail: t(`timelines.kind.${kind}` as "timelines.kind.stage")}))}
                    onCommit={(kind) => kind && updateTrack(selectedTrack, {...track, binding: {...track.binding, kind: kind as BindingKind}})} />
                </Field>
                <Field label={t("timelines.target")}>
                  <Picker value={track.binding.target} allowCustom
                    options={bindingTargets(track.binding.kind, characters).map((item) => ({value: item.value, label: item.value, detail: item.hint}))}
                    onCommit={(target) => target !== undefined && updateTrack(selectedTrack, {...track, binding: {...track.binding, target}})} />
                </Field>
                <Field label={t("timelines.property")} hint={track.binding.kind === "ui" || track.binding.kind === "text" ? t("timelines.uiBindingHint") : undefined}>
                  <Picker value={track.binding.property} allowCustom
                    options={bindingProperties(track.binding.kind, track.binding.target, characters, stageEffects).map((item) => ({value: item.value, label: item.value, detail: item.hint}))}
                    onCommit={(property) => property !== undefined && updateTrack(selectedTrack, {...track, binding: {...track.binding, property}})} />
                </Field>
                <div className="space-y-1">
                  {track.keys.map((item, index) => (
                    <div key={index} className={cn("grid grid-cols-[60px_minmax(0,1fr)_86px_20px] items-center gap-1 rounded-md p-0.5", selectedKey === index && "bg-blue/10")}>
                      <NumberInput value={item.time} min={0} step={0.05} className="h-6" onCommit={(time) => {
                        if (time === undefined) return;
                        const keys = track.keys.map((existing, position) => (position === index ? {...existing, time} : existing)).sort((a, b) => a.time - b.time);
                        updateTrack(selectedTrack, {...track, keys});
                      }} />
                      <JsonInput value={item.value} onCommit={(value) => updateTrack(selectedTrack, {...track, keys: track.keys.map((existing, position) => (position === index ? {...existing, value} : existing))})} />
                      <Picker value={item.curve} className="h-6" options={timelineCurves.map((curve) => ({value: curve, label: curve, icon: <CurvePlot fn={(x) => timelineCurve(curve, x)} className="h-3 w-4" samples={16} />}))}
                        onCommit={(curve) => curve && updateTrack(selectedTrack, {...track, keys: track.keys.map((existing, position) => (position === index ? {...existing, curve: curve as TimelineCurve} : existing))})} />
                      <button type="button" aria-label={t("key.delete")} onClick={() => updateTrack(selectedTrack, {...track, keys: track.keys.filter((_, position) => position !== index)})}
                        className="flex size-5 items-center justify-center rounded text-faint-foreground hover:text-danger"><X className="size-3" /></button>
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => {
                    const time = Math.round(playhead * 1000) / 1000;
                    const value = sampleTimelineTrack(track, time) ?? 0;
                    const keys = [...track.keys.filter((item) => Math.abs(item.time - time) > 1e-6), {time, value, curve: "linear" as TimelineCurve}].sort((a, b) => a.time - b.time);
                    updateTrack(selectedTrack, {...track, keys});
                  }} className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-2xs text-muted-foreground hover:bg-white/[0.07] hover:text-foreground">
                    <Plus className="size-3" /> {t("timelines.keyAtPlayhead", {time: playhead.toFixed(2)})}
                  </button>
                  <IconButton icon={Trash2} label={t("timelines.deleteTrack")} tone="danger" className="ml-auto" onClick={() => {
                    commit({...doc, tracks: doc.tracks.filter((_, position) => position !== selectedTrack)});
                    setSelectedTrack(null);
                  }} />
                </div>
                {key && <p className="text-2xs text-faint-foreground">{t("timelines.keyHint")}</p>}
              </>
            ) : <p className="text-2xs text-faint-foreground">{t("timelines.pickTrack")}</p>}
          </Section>
          <Section title={t("timelines.markers")} defaultOpen={doc.markers.length > 0} actions={
            <button type="button" onClick={() => commit({...doc, markers: [...doc.markers, {...(doc.kind === "timeline" ? {id: `marker-${doc.markers.length + 1}`} : {}), time: Math.round(playhead * 1000) / 1000, name: `marker-${doc.markers.length + 1}`, payload: {}}]})}
              className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-2xs text-muted-foreground hover:bg-white/[0.07] hover:text-foreground"><Plus className="size-3" /> {t("timelines.addMarker")}</button>
          }>
            {doc.markers.map((marker, index) => (
              <div key={index} className="grid grid-cols-[60px_minmax(0,1fr)_minmax(0,1fr)_20px] items-center gap-1">
                <NumberInput value={marker.time} min={0} step={0.05} className="h-6" onCommit={(time) => time !== undefined && commit({...doc, markers: doc.markers.map((item, position) => (position === index ? {...item, time} : item))})} />
                <TextInput value={marker.name} className="h-6" onCommit={(name) => commit({...doc, markers: doc.markers.map((item, position) => (position === index ? {...item, name, ...(doc.kind === "timeline" && identifierPattern.test(name) && item.id === item.name ? {id: name} : {})} : item))})} />
                <JsonInput value={marker.payload as JsonValue} onCommit={(payload) => payload && typeof payload === "object" && !Array.isArray(payload) &&
                  commit({...doc, markers: doc.markers.map((item, position) => (position === index ? {...item, payload: payload as Record<string, JsonValue>} : item))})} />
                <button type="button" aria-label={t("timelines.deleteMarker")} onClick={() => commit({...doc, markers: doc.markers.filter((_, position) => position !== index)})}
                  className="flex size-5 items-center justify-center rounded text-faint-foreground hover:text-danger"><X className="size-3" /></button>
              </div>
            ))}
          </Section>
          <Section title={t("timelines.nested")} defaultOpen={doc.nested.length > 0}>
            {doc.nested.map((nested, index) => (
              <div key={index} className="grid grid-cols-[60px_minmax(0,1fr)_60px_20px] items-center gap-1">
                <NumberInput value={nested.start} min={0} step={0.05} unit="s" className="h-6" onCommit={(start) => start !== undefined && commit({...doc, nested: doc.nested.map((item, position) => (position === index ? {...item, start} : item))})} />
                <JsonInput value={nested.clip} onCommit={(clip) => commit({...doc, nested: doc.nested.map((item, position) => (position === index ? {...item, clip} : item))})} />
                <NumberInput value={nested.speed} min={0.01} step={0.05} unit="×" className="h-6" onCommit={(speed) => speed && commit({...doc, nested: doc.nested.map((item, position) => (position === index ? {...item, speed} : item))})} />
                <button type="button" aria-label={t("timelines.deleteNested")} onClick={() => commit({...doc, nested: doc.nested.filter((_, position) => position !== index)})}
                  className="flex size-5 items-center justify-center rounded text-faint-foreground hover:text-danger"><X className="size-3" /></button>
              </div>
            ))}
            <p className="text-2xs leading-snug text-faint-foreground">{doc.kind === "timeline" ? t("timelines.nestedHintTimeline") : t("timelines.nestedHintAnim")}</p>
          </Section>
          {sdk.diagnostics.length > 0 && (
            <Section title={t("clip.checks")}>
              {sdk.diagnostics.map((diagnostic, index) => (
                <p key={index} className="text-2xs leading-snug text-danger">{diagnostic.message}{diagnostic.details ? ` — ${diagnostic.details}` : ""} <span className="font-mono text-faint-foreground">{diagnostic.code}</span></p>
              ))}
            </Section>
          )}
        </PanelBody>
      </Panel>
    </div>
  );
}

export default function TimelinesEditor() {
  const t = useMotionT();
  const path = useMotionUi((state) => state.timeline);
  const files = useProject((state) => state.files);
  const creating = useMotionUi((state) => state.creating === "timelines");
  const setCreating = (open: boolean) => useMotionUi.getState().setCreating(open ? "timelines" : null);
  const exists = path ? files.some((file) => file.path === path) : false;
  return (
    <>
      {path && exists ? <TimelineEditor key={path} path={path} /> : (
        <Panel className="flex-1">
          <EmptyState icon={ChartGantt} title={t("timelines.emptyTitle")} description={t("timelines.emptyDescription")}>
            <Button size="sm" onClick={() => setCreating(true)}><Plus className="size-3.5" /> {t("timelines.new")}</Button>
          </EmptyState>
        </Panel>
      )}
      <NewTimelineDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}
