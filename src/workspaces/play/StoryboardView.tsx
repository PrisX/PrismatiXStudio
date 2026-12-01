import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {
  ChevronFirst, Clapperboard, ExternalLink, Gauge, ListRestart, Maximize2, Minus, Pause, Play, Plus,
  PanelRight, SkipBack, SkipForward, StepBack, StepForward, TextCursor,
} from "lucide-react";
import {useToolbarFits} from "@/components/studio/toolbar-overflow";
import {dockedSides, useViewportWidth} from "@/lib/use-width";
import {useUiScale} from "@/lib/ui-scale";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {play as messages} from "@/lib/i18n/messages/play";
import {useRegisterCommands} from "@/lib/commands";
import {useNav} from "@/lib/nav";
import {usePlay} from "@/lib/play";
import {useProject} from "@/lib/project/store";
import {useStoryCursor} from "@/lib/story/cursor";
import {
  buildTrace, labelSteps, layoutTrace, stateAt, stepAtTime, type Step, type StoryboardStart,
} from "@/lib/play/storyboard";
import {StageView} from "@/components/stage/StageView";
import {Button} from "@/components/ui/button";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Slider} from "@/components/ui/slider";
import {EmptyState, IconButton, Panel, PanelHeader, ToolbarDivider} from "@/components/studio/primitives";
import {Picker} from "@/components/studio/fields";
import {useStoryboardSource} from "./source";
import {useStoryboardTarget} from "./state";
import {formatClock, Timeline} from "./Timeline";
import {StepSidebar} from "./StepSidebar";
import {ChoiceOverlay, EndingBanner} from "./StageOverlays";
import {openInStory} from "./links";

const effectKeyframes = `
@keyframes px-shake{0%,100%{transform:translate(0,0)}20%{transform:translate(-6px,2px)}40%{transform:translate(5px,-3px)}60%{transform:translate(-4px,3px)}80%{transform:translate(3px,-2px)}}
@keyframes px-flash{from{opacity:.85}to{opacity:0}}`;

export function StoryboardView() {
  const t = useT(messages);
  // Narrow: a shorter toolbar (components/studio/toolbar-overflow.tsx) and the step panel over the stage (lib/use-width.ts dockedSides).
  const headerRef = useRef<HTMLElement>(null);
  const fits = useToolbarFits(headerRef);
  const docked = dockedSides(useViewportWidth(), useUiScale((state) => state.scale));
  const [sideOpen, setSideOpen] = useState(false);
  const {source, loading} = useStoryboardSource();
  const storyIndex = useProject((state) => state.storyIndex);
  const scenesInfo = useProject((state) => state.scenes);
  const start = useStoryboardTarget((state) => state.start);
  const decisions = useStoryboardTarget((state) => state.decisions);
  const nonce = useStoryboardTarget((state) => state.nonce);
  const settings = useStoryboardTarget((state) => state.settings);
  const cursor = useStoryCursor();

  // Where the route begins: the chosen start, else the Story cursor, else the entry scene.
  const effectiveStart = useMemo<StoryboardStart | null>(() => {
    if (start && source.scenes.some((scene) => scene.id === start.sceneId)) return start;
    if (cursor.sceneId && source.scenes.some((scene) => scene.id === cursor.sceneId)) return {sceneId: cursor.sceneId};
    const entry = storyIndex?.entryScene;
    const first = source.scenes.find((scene) => scene.id === entry) ?? source.scenes[0];
    return first ? {sceneId: first.id} : null;
  }, [start, cursor.sceneId, storyIndex?.entryScene, source.scenes]);

  const trace = useMemo(() => (effectiveStart ? buildTrace(source, effectiveStart, {decisions}) : null), [source, effectiveStart, decisions]);
  const layout = useMemo(() => (trace ? layoutTrace(trace, settings) : null), [trace, settings]);

  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null);
  const timeRef = useRef(0);
  const scrubbing = useRef(false);
  const pendingStep = useRef<number | null>(null);
  const resumeAfterChoice = useRef(false);

  const seek = useCallback((next: number) => {
    timeRef.current = next;
    setTime(next);
  }, []);

  const current = layout && trace && trace.steps.length > 0 ? Math.max(0, stepAtTime(layout, time)) : -1;
  const step: Step | undefined = trace?.steps[current];

  // Back to the beginning when the start changes or another workspace asks.
  useEffect(() => {
    seek(0);
    setPlaying(false);
  }, [nonce, effectiveStart?.sceneId, effectiveStart?.label, effectiveStart?.line, seek]);

  // After a decision the route is rebuilt: continue at the step after the choice.
  useEffect(() => {
    if (!layout || pendingStep.current === null) {
      if (layout && timeRef.current >= layout.total) seek(Math.max(0, layout.total - 1));
      return;
    }
    const target = Math.min(pendingStep.current, layout.starts.length - 1);
    pendingStep.current = null;
    if (target >= 0) seek(layout.starts[target]!);
    if (resumeAfterChoice.current) {
      resumeAfterChoice.current = false;
      setPlaying(true);
    }
  }, [layout, seek]);

  // Playback: advance time; stop at a choice nobody has made, and at the end.
  useEffect(() => {
    if (!playing || !layout || !trace) return;
    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const elapsed = now - last;
      last = now;
      if (scrubbing.current) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const from = timeRef.current;
      let next = from + elapsed;
      const fromIndex = stepAtTime(layout, from);
      const toIndex = stepAtTime(layout, next);
      let stop = false;
      for (let index = fromIndex; index <= toIndex; index += 1) {
        const candidate = trace.steps[index];
        const atStart = index === fromIndex ? from <= layout.starts[index]! + 1 : true;
        if (candidate?.kind === "choice" && !candidate.choice?.decided && atStart) {
          next = layout.starts[index]!;
          stop = true;
          resumeAfterChoice.current = true;
          break;
        }
      }
      if (next >= layout.total) {
        next = Math.max(0, layout.total - 1);
        stop = true;
      }
      timeRef.current = next;
      setTime(next);
      if (stop) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, layout, trace]);

  const snapshot = useMemo(() => (trace && current >= 0 ? stateAt(trace, current) : null), [trace, current]);
  const previous = useMemo(() => (trace && current > 0 ? stateAt(trace, current - 1) : null), [trace, current]);

  const reveal = playing && step?.kind === "text" && layout && settings.textSpeed > 0
    ? ((time - layout.starts[current]!) * settings.textSpeed) / 1000
    : undefined;

  const goStep = useCallback((index: number) => {
    if (!layout || layout.starts.length === 0) return;
    const clamped = Math.min(layout.starts.length - 1, Math.max(0, index));
    seek(layout.starts[clamped]!);
  }, [layout, seek]);

  const labels = useMemo(() => (trace ? labelSteps(trace) : []), [trace]);

  const choose = useCallback((stepIndex: number, option: number) => {
    const target = trace?.steps[stepIndex];
    if (!target?.choice) return;
    resumeAfterChoice.current = resumeAfterChoice.current || playing;
    pendingStep.current = stepIndex + 1;
    if (target.choice.chosen === option && target.choice.decided) {
      // Same answer: just move on.
      pendingStep.current = null;
      goStep(stepIndex + 1);
      if (resumeAfterChoice.current) {
        resumeAfterChoice.current = false;
        setPlaying(true);
      }
      return;
    }
    useStoryboardTarget.getState().decide(target.choice.ordinal, option);
  }, [trace, playing, goStep]);

  const actions = useRef({
    toggle: () => {}, prev: () => {}, next: () => {}, prevLabel: () => {}, nextLabel: () => {}, home: () => {}, choose: (_: number) => {},
  });
  // Moving by hand cancels "carry on after the choice".
  const userGo = (index: number) => {
    resumeAfterChoice.current = false;
    goStep(index);
  };
  actions.current = {
    toggle: () => {
      if (!layout) return;
      if (!playing && time >= layout.total - 2) seek(0);
      resumeAfterChoice.current = false;
      setPlaying((value) => !value);
    },
    prev: () => userGo(current - 1),
    next: () => userGo(current + 1),
    prevLabel: () => {
      const before = [...labels].reverse().find((index) => index < current);
      userGo(before ?? 0);
    },
    nextLabel: () => {
      const after = labels.find((index) => index > current);
      if (after !== undefined) userGo(after);
    },
    home: () => userGo(0),
    choose: (option: number) => {
      if (step?.kind === "choice" && step.choice?.options[option]) choose(step.index, option);
    },
  };

  useRegisterCommands(() => [
    {id: "play.storyboard.toggle", title: t("cmd.toggle"), icon: Play, shortcut: "space", group: t("title"), run: () => actions.current.toggle()},
    {id: "play.storyboard.prev", title: t("cmd.prev"), icon: StepBack, shortcut: "arrowleft", group: t("title"), run: () => actions.current.prev()},
    {id: "play.storyboard.next", title: t("cmd.next"), icon: StepForward, shortcut: "arrowright", group: t("title"), run: () => actions.current.next()},
    {id: "play.storyboard.prevLabel", title: t("cmd.prevLabel"), icon: SkipBack, shortcut: "shift+arrowleft", group: t("title"), run: () => actions.current.prevLabel()},
    {id: "play.storyboard.nextLabel", title: t("cmd.nextLabel"), icon: SkipForward, shortcut: "shift+arrowright", group: t("title"), run: () => actions.current.nextLabel()},
    {id: "play.storyboard.home", title: t("cmd.home"), icon: ChevronFirst, shortcut: "home", group: t("title"), run: () => actions.current.home()},
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((number) => ({
      id: `play.storyboard.choose${number}`, title: t("cmd.choose", {number}), shortcut: String(number), hidden: true,
      run: () => actions.current.choose(number - 1),
    })),
  ], [t]);

  const startOptions = useMemo(() => source.scenes.flatMap((scene) => {
    const info = scenesInfo.find((item) => item.id === scene.id);
    const labelsOf = scene.model.blocks.filter((block) => block.kind === "label").map((block) => (block as {name: string}).name);
    return [
      {value: scene.id, label: info?.title ?? scene.id, detail: scene.id, group: scene.id},
      ...labelsOf.map((label) => ({value: `${scene.id}:${label}`, label: `　*${label}`, detail: scene.id, keywords: `${scene.id} ${label}`})),
    ];
  }), [source.scenes, scenesInfo]);
  const startValue = effectiveStart ? (effectiveStart.label ? `${effectiveStart.sceneId}:${effectiveStart.label}` : effectiveStart.sceneId) : undefined;

  if (!loading && source.scenes.length === 0) {
    return (
      <Panel className="min-w-0 flex-1">
        <EmptyState icon={Clapperboard} title={t("board.empty.title")} description={t("board.empty.description")}>
          <Button size="sm" variant="secondary" onClick={() => useNav.getState().go("story")}>{t("board.empty.action")}</Button>
        </EmptyState>
      </Panel>
    );
  }

  const shake = step?.kind === "command" && snapshot?.stage.events.includes("shake");
  const flash = step?.kind === "command" && snapshot?.stage.events.includes("flash");
  const bgmChanged = snapshot?.stage.bgm !== previous?.stage.bgm;
  const sceneTitle = step ? scenesInfo.find((item) => item.id === step.sceneId)?.title ?? step.sceneId : "";
  const atEnd = !!(trace && layout && current === trace.steps.length - 1);

  return (
    <>
      <Panel className="relative min-w-0 flex-1">
        <style>{effectKeyframes}</style>
        <PanelHeader ref={headerRef} icon={Clapperboard} title={t("board.title")}>
          {fits && <span className="mr-1 text-xs text-faint-foreground">{t("board.from")}</span>}
          <Picker
            className={fits ? "w-56" : "w-32"}
            value={startValue}
            options={startOptions}
            onCommit={(value) => {
              if (!value) return;
              const [sceneId, label] = value.split(":");
              useStoryboardTarget.getState().set({sceneId: sceneId!, label});
            }}
            placeholder={t("board.pickStart")}
          />
          <IconButton
            icon={TextCursor}
            label={cursor.at ? t("board.fromCursor", {at: cursor.at}) : t("preview.noCursor")}
            disabled={!cursor.sceneId}
            onClick={() => cursor.sceneId && useStoryboardTarget.getState().set({sceneId: cursor.sceneId, line: cursor.line ?? undefined})}
          />
          <IconButton
            icon={ListRestart}
            label={t("board.resetChoices")}
            disabled={decisions.length === 0}
            onClick={() => useStoryboardTarget.getState().resetDecisions()}
          />
          <ToolbarDivider />
          <PlaybackSettingsButton />
          {fits ? (
            <Button
              size="xs"
              variant="secondary"
              className="ml-1"
              disabled={!step}
              onClick={() => step && void usePlay.getState().start({at: `${step.sceneId}:${step.line}`})}
            >
              <ExternalLink className="size-3" strokeWidth={1.75} /> {t("board.playNative")}
            </Button>
          ) : (
            <IconButton icon={ExternalLink} label={t("board.playNative")} disabled={!step} onClick={() => step && void usePlay.getState().start({at: `${step.sceneId}:${step.line}`})} />
          )}
          {!docked.right && <IconButton icon={PanelRight} label={t("side.step")} active={sideOpen} onClick={() => setSideOpen(!sideOpen)} />}
        </PanelHeader>

        <div className="relative min-h-0 flex-1 p-2">
          <div
            className="well relative h-full overflow-hidden rounded-md"
            style={shake ? {animation: "px-shake 420ms ease-out"} : undefined}
          >
            {snapshot && <StageView state={snapshot.stage} reveal={reveal} className="absolute inset-0" />}
            {flash && <div key={`flash-${current}`} className="pointer-events-none absolute inset-0 bg-white" style={{animation: "px-flash 380ms ease-out forwards"}} />}
            {step && (
              <div className="pointer-events-none absolute top-2.5 left-2.5 flex max-w-[70%] flex-wrap items-center gap-1.5">
                <span className="rounded-md bg-black/60 px-2 py-0.5 text-sm text-white/85 ring-1 ring-white/10 backdrop-blur-sm">{sceneTitle}</span>
                {snapshot?.stage.chapter && <span className="rounded-md bg-black/60 px-2 py-0.5 text-sm text-cat-flow ring-1 ring-white/10 backdrop-blur-sm">{snapshot.stage.chapter}</span>}
                {snapshot?.stage.bgm && (
                  <span className={cn("rounded-md bg-black/60 px-2 py-0.5 font-mono text-xs text-cat-audio ring-1 ring-white/10 backdrop-blur-sm transition-opacity", bgmChanged && "ring-cat-audio/50")}>
                    ♪ {snapshot.stage.bgm}
                  </span>
                )}
              </div>
            )}
            {step?.kind === "choice" && step.choice && (
              <ChoiceOverlay step={step} waiting={!step.choice.decided} onChoose={(option) => choose(step.index, option)} />
            )}
            {atEnd && trace && step?.kind !== "choice" && <EndingBanner trace={trace} />}
            {!trace && loading && <div className="absolute inset-0 animate-pulse bg-white/[0.02]" />}
          </div>
        </div>

        {/* The controls never shrink; the time, the step count and the line give way (truncated, the count hidden when narrow). */}
        <div className="hairline-t flex h-10 shrink-0 items-center gap-0.5 px-2 [&>*]:shrink-0">
          <IconButton icon={ChevronFirst} label={t("cmd.home")} shortcut="home" onClick={() => actions.current.home()} />
          <IconButton icon={SkipBack} label={t("cmd.prevLabel")} shortcut="shift+arrowleft" onClick={() => actions.current.prevLabel()} />
          <IconButton icon={StepBack} label={t("cmd.prev")} shortcut="arrowleft" onClick={() => actions.current.prev()} />
          <button
            type="button"
            onClick={() => actions.current.toggle()}
            aria-label={playing ? t("cmd.pause") : t("cmd.play")}
            className="mx-1 flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform duration-150 hover:scale-105"
          >
            {playing ? <Pause className="size-3.5 fill-current" /> : <Play className="ml-0.5 size-3.5 fill-current" />}
          </button>
          <IconButton icon={StepForward} label={t("cmd.next")} shortcut="arrowright" onClick={() => actions.current.next()} />
          <IconButton icon={SkipForward} label={t("cmd.nextLabel")} shortcut="shift+arrowright" onClick={() => actions.current.nextLabel()} />
          <ToolbarDivider />
          <span className="!shrink min-w-0 truncate font-mono text-xs text-muted-foreground tabular-nums">
            {formatClock(time)} <span className="text-faint-foreground">/ {formatClock(layout?.total ?? 0)}</span>
          </span>
          <span className={cn("!shrink ml-3 min-w-0 truncate font-mono text-xs text-faint-foreground tabular-nums", !fits && "hidden")}>
            {t("board.step", {current: Math.max(0, current + 1), total: trace?.steps.length ?? 0})}
          </span>
          {step && (
            <button type="button" onClick={() => openInStory(step.sceneId, step.line)} className="!shrink ml-3 min-w-[2rem] truncate font-mono text-xs text-muted-foreground hover:text-foreground hover:underline">
              {step.sceneId}:{step.line}
            </button>
          )}
          <div className="ml-auto flex items-center gap-0.5">
            <IconButton icon={Minus} label={t("board.zoomOut")} onClick={() => setZoom((value) => Math.max(0.5, (value ?? 40) * 0.7))} />
            <IconButton icon={Maximize2} label={t("board.zoomFit")} active={zoom === null} onClick={() => setZoom(null)} />
            <IconButton icon={Plus} label={t("board.zoomIn")} onClick={() => setZoom((value) => Math.min(2000, (value ?? 40) * 1.4))} />
          </div>
        </div>

        <div className="px-2 pb-2">
          {trace && layout && trace.steps.length > 0 ? (
            <Timeline
              trace={trace}
              layout={layout}
              time={time}
              playing={playing}
              current={current}
              zoom={zoom}
              onZoom={setZoom}
              onSeek={(next) => {
                resumeAfterChoice.current = false;
                seek(next);
              }}
              onScrub={(active) => (scrubbing.current = active)}
              onChoice={(index) => userGo(index)}
            />
          ) : (
            <div className="well flex h-[6.875rem] items-center justify-center rounded-md text-xs text-faint-foreground">
              {trace ? <EndingBanner trace={trace} inline /> : t("board.loading")}
            </div>
          )}
        </div>
        {!docked.right && sideOpen && <StepSidebar overlay trace={trace} current={current} snapshot={snapshot} onSeekStep={userGo} onChoose={choose} />}
      </Panel>
      {docked.right && <StepSidebar trace={trace} current={current} snapshot={snapshot} onSeekStep={userGo} onChoose={choose} />}
    </>
  );
}

function PlaybackSettingsButton() {
  const t = useT(messages);
  const settings = useStoryboardTarget((state) => state.settings);
  const update = useStoryboardTarget((state) => state.setSettings);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconButton icon={Gauge} label={t("board.settings")} />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-4 p-4">
        <div className="space-y-2">
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-foreground">{t("board.textSpeed")}</span>
            <span className="font-mono text-xs text-muted-foreground">
              {settings.textSpeed === 0 ? t("board.instant") : t("board.cps", {value: settings.textSpeed})}
            </span>
          </div>
          <Slider min={0} max={120} step={5} value={[settings.textSpeed]} onValueChange={([value]) => update({textSpeed: value ?? 30})} />
        </div>
        <div className="space-y-2">
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-foreground">{t("board.autoWait")}</span>
            <span className="font-mono text-xs text-muted-foreground">{(settings.autoWaitMs / 1000).toFixed(1)} s</span>
          </div>
          <Slider min={0} max={5000} step={100} value={[settings.autoWaitMs]} onValueChange={([value]) => update({autoWaitMs: value ?? 1200})} />
        </div>
        <p className="text-xs leading-relaxed text-faint-foreground">{t("board.settingsHint")}</p>
      </PopoverContent>
    </Popover>
  );
}
