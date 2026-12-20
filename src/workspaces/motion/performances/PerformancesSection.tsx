import * as React from "react";
import {AlertTriangle, Copy, Drama, FileWarning, Loader2, Pause, Play, Repeat, Settings2, Square, Trash2, Unlink} from "lucide-react";
import {cn} from "@/lib/utils";
import {fileUrl} from "@/lib/host/bridge";
import {useLocale} from "@/lib/i18n";
import {useRegisterCommands} from "@/lib/commands";
import {HistoryButtons} from "@/lib/project/history-buttons";
import {useStoryAssetNames} from "@/lib/project/assets";
import {useDocument, useProject} from "@/lib/project/store";
import {pickWords, type Performance} from "@/lib/story/performances";
import {EmptyState, IconButton, Panel, PanelHeader, Pill, ToolbarDivider} from "@/components/studio/primitives";
import {OpenExternalButton} from "@/components/studio/open-external";
import {Field, TextInput} from "@/components/studio/fields";
import {Button} from "@/components/ui/button";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {expressionPath} from "@/components/stage/StageView";
import {ImagePicker, StoryLine, useClock, useMotionT, useResolution, useSplit} from "../shared";
import {useMotionHistory} from "../history";
import {useMotionUi} from "../state";
import {useBackground} from "../stage-parts";
import {duplicate, unlistPerformance} from "./actions";
import {findEntry, usePerformanceEntries, usePerformanceList, type PerformanceEntry} from "./entries";
import {PerformanceInspector} from "./Inspector";
import {addStep, checkPerformance, contentEnd, removeStep, stepTemplate, stepsNeedingWho, whoParameter, type StepCommand} from "./model";
import {readableMs} from "./PerformanceList";
import {PreviewStage, type CastMember} from "./PreviewStage";
import {activeSteps, planPreview, playedSteps, previewAt} from "./simulate";
import {StepTimeline} from "./StepTimeline";
import {usePerformanceEditor} from "./store";

// 演出庫 · Performances: every performance the Story can [perform], played on a
// sample scene; a project's own edited as a timeline of steps. Built-in ones
// are read-only (a copy is one click away); edits save to the project's
// .pxperform file as they are made, each one undoable.

/** The project file open in the editor, kept in step with the file. */
function useEditorFile(entry: PerformanceEntry | undefined) {
  const abs = useProject((state) => state.abs);
  const path = entry && !entry.stock && entry.rel && !entry.missing ? abs(entry.rel) : null;
  const document = useDocument(path);
  React.useEffect(() => {
    if (!path || !entry?.rel) {
      usePerformanceEditor.getState().close();
      return;
    }
    let alive = true;
    const rel = entry.rel;
    useProject.getState().loadText(path)
      .then((text) => alive && usePerformanceEditor.getState().load(path, rel, text))
      .catch(() => alive && usePerformanceEditor.getState().close());
    return () => {
      alive = false;
    };
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (document && path && usePerformanceEditor.getState().path === path) usePerformanceEditor.getState().sync(document.text);
  }, [document?.text, path]); // eslint-disable-line react-hooks/exhaustive-deps
  return path;
}

/** One or two characters to play on: the project's first characters, else plain figures. */
function useCast(count: number): CastMember[] {
  const t = useMotionT();
  const characters = useProject((state) => state.characters);
  const root = useProject((state) => state.root) ?? "";
  return React.useMemo(() => {
    const drawn = characters.filter((character) => character.doc);
    return Array.from({length: count}, (_, index) => {
      const character = drawn[index];
      return character
        ? {name: character.alias, src: expressionPath(root, character, undefined), doc: character.doc, label: character.displayName}
        : {name: index === 0 ? "a" : "b", label: index === 0 ? t("perf.sampleA") : t("perf.sampleB")};
    });
  }, [characters, root, count, t]);
}

/** Problems the project's SDK found in the file: what is wrong and what to do, on screen. */
function FileProblems({entry}: {entry: PerformanceEntry}) {
  const t = useMotionT();
  if (entry.problems.length === 0) return null;
  return (
    <div className="space-y-1.5">
      {entry.problems.map((problem, index) => (
        <div key={index} className="flex gap-2 rounded-md border border-warning/25 bg-warning/[0.07] px-3 py-2">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" strokeWidth={1.75} />
          <div className="min-w-0 text-sm leading-snug">
            <p className="text-foreground">{problem.message}</p>
            {problem.hint && <p className="text-muted-foreground">{problem.hint}</p>}
          </div>
          <span className="ml-auto shrink-0 self-start text-xs text-faint-foreground">{t("perf.fromCheck")}</span>
        </div>
      ))}
    </div>
  );
}

function SampleSettings({performance, values, setValue, castCount, setCastCount, cast, background}: {
  performance: Performance;
  values: Record<string, string>;
  setValue(name: string, value: string): void;
  castCount: number;
  setCastCount(count: number): void;
  cast: readonly CastMember[];
  background: React.ReactNode;
}) {
  const t = useMotionT();
  const locale = useLocale((state) => state.locale);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-white/[0.07] hover:text-foreground">
          <Settings2 className="size-3.5" strokeWidth={1.75} /> {t("perf.sample")}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-2.5 p-3">
        <Field label={t("actions.background")}>{background}</Field>
        <Field label={t("perf.sampleCast")}>
          <div className="flex gap-1">
            {[1, 2].map((count) => (
              <button key={count} type="button" onClick={() => setCastCount(count)}
                className={cn("h-7 flex-1 rounded-md border text-sm", castCount === count ? "border-edge-hover bg-surface-3 text-foreground" : "border-edge-strong text-muted-foreground hover:text-foreground")}>
                {t("perf.castCount", {count})}
              </button>
            ))}
          </div>
        </Field>
        {performance.parameters.map((parameter) => (
          <Field key={parameter.name} label={pickWords(parameter.labels, locale) ?? parameter.name}>
            {parameter.kind === "who" ? (
              <div className="flex flex-wrap gap-1">
                {[...cast.map((member) => ({value: member.name, label: member.label})), {value: "", label: t("perf.nobody")}].map((option) => (
                  <button key={option.value || "none"} type="button" onClick={() => setValue(parameter.name, option.value)}
                    className={cn("h-7 rounded-md border px-2 text-sm", (values[parameter.name] ?? "") === option.value ? "border-edge-hover bg-surface-3 text-foreground" : "border-edge-strong text-muted-foreground hover:text-foreground")}>
                    {option.label}
                  </button>
                ))}
              </div>
            ) : <TextInput value={values[parameter.name] ?? ""} onCommit={(next) => setValue(parameter.name, next)} />}
          </Field>
        ))}
        <p className="text-xs leading-snug text-faint-foreground">{t("perf.sampleHint")}</p>
      </PopoverContent>
    </Popover>
  );
}

function Editor({entry, all}: {entry: PerformanceEntry; all: readonly PerformanceEntry[]}) {
  const t = useMotionT();
  const locale = useLocale((state) => state.locale);
  const resolution = useResolution();
  const history = useMotionHistory();
  const path = useEditorFile(entry);
  const editorPath = usePerformanceEditor((state) => state.path);
  const editorDoc = usePerformanceEditor((state) => state.doc);
  const unreadable = usePerformanceEditor((state) => state.unreadable);
  const selected = usePerformanceEditor((state) => state.selectedStep);
  const split = useSplit("performances", 300, 160, 760);
  const ses = useStoryAssetNames("se");
  const [bg, setBg, bgOptions] = useBackground();
  const background = bgOptions.find((item) => item.value === bg)?.path;

  const own = !entry.stock && path !== null && editorPath === path;
  const performance: Performance | null = entry.stock ? entry.performance : own ? editorDoc : null;
  const editable = !entry.stock && own && editorDoc !== null;
  const others = React.useMemo(() => all.filter((item) => item.key !== entry.key && !item.stock && item.performance).map((item) => item.performance!.name), [all, entry.key]);
  const issues = React.useMemo(() => (performance && editable ? checkPerformance(performance, others) : []), [performance, editable, others]);
  const commit = React.useCallback((next: Performance, group?: string) => usePerformanceEditor.getState().commit(next, group), []);
  const select = React.useCallback((index: number | null) => usePerformanceEditor.getState().selectStep(index), []);
  // A built-in one has no editor document: its selection is kept here.
  const [stockSelected, setStockSelected] = React.useState<number | null>(null);
  React.useEffect(() => setStockSelected(null), [entry.key]);
  const selection = entry.stock ? stockSelected : selected;
  const onSelect = entry.stock ? setStockSelected : select;

  // The sample: one or two characters, each who field bound to one of them.
  const whoCount = performance?.parameters.filter((parameter) => parameter.kind === "who").length ?? 0;
  const [castCount, setCastCount] = React.useState(Math.min(2, Math.max(1, whoCount)));
  React.useEffect(() => setCastCount(Math.min(2, Math.max(1, whoCount))), [entry.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const cast = useCast(castCount);
  const [chosen, setChosen] = React.useState<Record<string, string>>({});
  React.useEffect(() => setChosen({}), [entry.key]);
  const values = React.useMemo(() => {
    const result: Record<string, string> = {};
    let who = 0;
    for (const parameter of performance?.parameters ?? []) {
      if (Object.hasOwn(chosen, parameter.name)) result[parameter.name] = chosen[parameter.name]!;
      else if (parameter.kind === "who") result[parameter.name] = cast[who++ % cast.length]!.name;
      else result[parameter.name] = parameter.default ?? (parameter.kind === "number" ? "1" : parameter.kind === "color" ? "FFFFFF" : "");
    }
    return result;
  }, [performance?.parameters, chosen, cast]); // eslint-disable-line react-hooks/exhaustive-deps

  const steps = React.useMemo(() => (performance ? playedSteps(performance.steps, values) : []), [performance, values]);
  const plan = React.useMemo(() => planPreview(steps, {width: resolution.width, height: resolution.height,
    cast: cast.map((member, index) => ({name: member.name, at: cast.length === 1 ? 0.5 : index === 0 ? 0.3 : 0.7}))}), [steps, resolution.width, resolution.height, cast]);
  const span = performance ? Math.max(performance.length, contentEnd({steps: performance.steps})) : 0;
  const [loop, setLoop] = React.useState(false);
  const clock = useClock(span / 1000 + 0.25, {loop, autoplay: true});
  const ms = Math.min(span, clock.elapsed * 1000);
  const frame = previewAt(plan, ms);
  const playing = activeSteps(steps, ms);

  // Sound effects play as the playhead passes them.
  const heard = React.useRef(0);
  React.useEffect(() => {
    const from = heard.current;
    heard.current = ms;
    if (!clock.playing || ms < from) return;
    for (const step of steps) {
      if (step.block?.name !== "se" || !(step.at > from || (from === 0 && step.at === 0)) || step.at > ms) continue;
      const name = step.block.args.find((arg) => arg.name === undefined)?.raw;
      const file = ses.find((item) => item.name === name)?.path;
      if (file) void new Audio(fileUrl(file)).play().catch(() => undefined);
    }
  }, [ms, clock.playing]); // eslint-disable-line react-hooks/exhaustive-deps

  const stop = () => {
    clock.setPlaying(false);
    clock.seek(0);
    heard.current = 0;
  };
  useRegisterCommands(() => {
    const here = () => useMotionUi.getState().section === "performances";
    // Delete (or Backspace) removes the selected step of the performance on screen, one undo step.
    const stepSelected = () => here() && editable && usePerformanceEditor.getState().doc !== null && usePerformanceEditor.getState().selectedStep !== null;
    const deleteStep = () => {
      const {doc, selectedStep} = usePerformanceEditor.getState();
      if (!doc || selectedStep === null) return;
      usePerformanceEditor.getState().commit(removeStep(doc, selectedStep));
      usePerformanceEditor.getState().selectStep(doc.steps.length > 1 ? Math.min(selectedStep, doc.steps.length - 2) : null);
    };
    return [
      {id: "performances.play", title: t("transport.play"), icon: Play, shortcut: "space", group: t("ws.title"), enabled: here, run: () => clock.toggle()},
      {id: "performances.deleteStep", title: t("perf.deleteStep"), icon: Trash2, shortcut: "delete", group: t("ws.title"), enabled: stepSelected, run: deleteStep},
      {id: "performances.deleteStep.backspace", title: t("perf.deleteStep"), shortcut: "backspace", hidden: true, group: t("ws.title"), enabled: stepSelected, run: deleteStep},
    ];
  }, [t, clock.toggle, editable]);

  const add = (command: StepCommand) => {
    if (!performance || !editable) return;
    let doc = performance;
    let who = doc.parameters.find((parameter) => parameter.kind === "who")?.name;
    if (!who && stepsNeedingWho.has(command)) {
      doc = {...doc, parameters: [...doc.parameters, whoParameter(false)]};
      who = "who";
    }
    const added = addStep(doc, {at: Math.round(ms / 50) * 50, command: stepTemplate(command, {who, se: ses[0]?.name})});
    commit(added.performance);
    select(added.index);
  };

  const label = performance ? pickWords(performance.labels, locale) ?? performance.name : entry.label;
  const storyLine = performance ? `[perform ${performance.name}${performance.parameters.filter((parameter) => parameter.default === undefined)
    .map((parameter) => ` ${parameter.name}=${parameter.kind === "who" ? cast[0]!.name : values[parameter.name] || "1"}`).join("")}]` : "";
  const onDuplicate = () => performance && void duplicate(performance, all.flatMap((item) => (item.performance ? [item.performance] : [])));

  if (entry.missing || (!entry.stock && own && unreadable)) {
    return (
      <Panel className="flex-1">
        <EmptyState icon={FileWarning} title={entry.missing ? t("perf.missing") : t("perf.unreadable")} description={entry.missing ? t("perf.missingHint") : t("perf.unreadableHint")}>
          <div className="w-[32rem] max-w-full"><FileProblems entry={entry} /></div>
          {path && !entry.missing && <OpenExternalButton path={path} />}
          {entry.rel && (
            <Button variant="outline" size="sm" onClick={() => void unlistPerformance(entry.rel!, t("perf.unlisted", {name: entry.label}))}>
              <Unlink className="size-3.5" /> {t("perf.removeFromList")}
            </Button>
          )}
        </EmptyState>
      </Panel>
    );
  }
  if (!performance) return <Panel className="flex-1 items-center justify-center"><Loader2 className="size-4 animate-spin text-faint-foreground" /></Panel>;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 gap-2">
        <Panel className="min-w-0 flex-1">
          <PanelHeader icon={Drama} title={label} subtitle={`${entry.stock ? t("perf.stock") : t("perf.project")} · ${readableMs(performance.length)}`}>
            <Tooltip>
              <TooltipTrigger asChild><span><Pill>{t("perf.sketch")}</Pill></span></TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-64">{t("perf.sketchHint")}</TooltipContent>
            </Tooltip>
            <ToolbarDivider />
            {editable && <><HistoryButtons history={history} /><ToolbarDivider /></>}
            <IconButton icon={Copy} label={entry.stock ? t("perf.duplicateToEdit") : t("perf.duplicate")} onClick={onDuplicate} />
            {path && <OpenExternalButton path={path} />}
          </PanelHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
            <FileProblems entry={entry} />
            <PreviewStage frame={frame} seconds={clock.elapsed} width={resolution.width} height={resolution.height} background={background} cast={cast}
              className="well min-h-0 flex-1 rounded-md" />
            <div className="flex items-center gap-1">
              <IconButton icon={clock.playing ? Pause : Play} label={clock.playing ? t("transport.pause") : t("transport.play")} shortcut="space" size="md" onClick={clock.toggle} />
              <IconButton icon={Square} label={t("perf.stop")} onClick={stop} />
              <IconButton icon={Repeat} label={t("transport.loopPreview")} active={loop} onClick={() => setLoop(!loop)} />
              <span className="ml-1 font-mono text-xs tabular-nums text-muted-foreground">{(ms / 1000).toFixed(2)} / {(span / 1000).toFixed(2)} s</span>
              <span className="flex-1" />
              <SampleSettings performance={performance} values={values} setValue={(name, value) => setChosen((current) => ({...current, [name]: value}))}
                castCount={castCount} setCastCount={setCastCount} cast={cast}
                background={<ImagePicker value={bg} options={bgOptions} onCommit={setBg} allowNone />} />
            </div>
            <StoryLine line={storyLine} hint={t("copy.where")} />
          </div>
        </Panel>
        <Panel className="w-[17rem] shrink-0 xl:w-[21.25rem]">
          <PerformanceInspector performance={performance} editable={editable} selected={selection} onSelect={onSelect} onCommit={commit}
            issues={issues} others={others} onDuplicate={onDuplicate} rel={entry.rel} />
        </Panel>
      </div>
      {split.handle}
      <Panel className="shrink-0" style={{height: split.size}}>
        <StepTimeline performance={performance} editable={editable} selected={selection} onSelect={onSelect} onCommit={commit}
          playhead={ms} onSeek={(at) => {
            clock.setPlaying(false);
            clock.seek(at / 1000);
            heard.current = at;
          }} active={playing} issues={issues} onAdd={add} />
      </Panel>
    </div>
  );
}

export default function PerformancesSection() {
  const t = useMotionT();
  usePerformanceList();
  const {entries, status} = usePerformanceEntries();
  const key = useMotionUi((state) => state.performance);
  const entry = findEntry(entries, key);
  // Nothing picked yet: the first one, so the section opens on something playing.
  React.useEffect(() => {
    if (!key && entries[0]) useMotionUi.getState().openPerformance(entries[0].key);
  }, [key, entries]);
  if (!entry) {
    return (
      <Panel className="flex-1">
        <EmptyState icon={Drama} title={status === "loading" ? t("perf.loading") : t("perf.pick")} description={t("perf.pickHint")} />
      </Panel>
    );
  }
  return <Editor key={entry.key} entry={entry} all={entries} />;
}
