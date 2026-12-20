import * as React from "react";
import {AlertTriangle, ListPlus, Maximize2, ZoomIn, ZoomOut} from "lucide-react";
import {cn} from "@/lib/utils";
import type {Performance} from "@/lib/story/performances";
import {IconButton, PanelHeader, ToolbarDivider} from "@/components/studio/primitives";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from "@/components/ui/dropdown-menu";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {useMotionT} from "../shared";
import {moveStep, parseStep, resizeStep, setLength, snapMs, stepTiming, type PerformanceIssue} from "./model";
import {stepIcon, stepTone, useStepWords} from "./words";
import {performanceStepCommands} from "@/lib/story/performances";
import {readableMs} from "./PerformanceList";

// The performance as a timeline: one row per step, a bar from its start to
// its end. Drag a bar to move its start, its right edge to change how long it
// plays, the end line to change the performance's length (50 ms steps; Alt
// for none). The ruler seeks the preview; the playhead follows it.

const labelWidth = 208;
const rowHeight = 32;

function tickStep(pxPerMs: number): number {
  for (const step of [50, 100, 250, 500, 1000, 2000, 5000, 10000]) if (step * pxPerMs >= 56) return step;
  return 10000;
}

export function StepTimeline({performance, editable, selected, onSelect, onCommit, playhead, onSeek, active, issues, onAdd}: {
  performance: Performance;
  editable: boolean;
  selected: number | null;
  onSelect(index: number | null): void;
  onCommit(next: Performance, group?: string): void;
  /** Milliseconds. */
  playhead: number;
  onSeek(ms: number): void;
  active: ReadonlySet<number>;
  issues: readonly PerformanceIssue[];
  onAdd(command: (typeof performanceStepCommands)[number]): void;
}) {
  const t = useMotionT();
  const words = useStepWords(performance);
  const scroller = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(600);
  const [zoom, setZoom] = React.useState(1);
  React.useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(200, entry!.contentRect.width - labelWidth)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const timings = React.useMemo(() => performance.steps.map((step) => stepTiming(step.command)), [performance.steps]);
  const span = Math.max(500, performance.length, ...performance.steps.map((step, index) => step.at + timings[index]!.durationMs)) * 1.06;
  const pxPerMs = ((width - 16) / span) * zoom;
  const trackWidth = Math.max(width, span * pxPerMs + 16);
  const x = (ms: number) => 8 + ms * pxPerMs;
  const step = tickStep(pxPerMs);
  const ticks = Array.from({length: Math.floor(span / step) + 1}, (_, index) => index * step);
  const stepIssues = (index: number) => issues.filter((issue) => issue.step === index);

  /** A drag that writes one undo step however long it is held. */
  const drag = (event: React.PointerEvent, apply: (deltaMs: number, free: boolean) => Performance | null) => {
    if (!editable || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const element = event.currentTarget as HTMLElement;
    element.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const group = `drag:${Date.now()}`;
    let moved = false;
    const move = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      if (!moved && Math.abs(dx) < 3) return;
      moved = true;
      const next = apply(dx / pxPerMs, moveEvent.altKey);
      if (next) onCommit(next, group);
    };
    const up = () => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
    };
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", up);
  };

  const seek = (event: React.PointerEvent<HTMLDivElement>) => {
    const element = event.currentTarget;
    element.setPointerCapture(event.pointerId);
    const at = (clientX: number) => {
      const rect = element.getBoundingClientRect();
      onSeek(Math.min(performance.length, Math.max(0, (clientX - rect.left - 8) / pxPerMs)));
    };
    at(event.clientX);
    const move = (moveEvent: PointerEvent) => at(moveEvent.clientX);
    const up = () => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
    };
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
  };

  const base = performance;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader title={t("perf.steps")} subtitle={`${performance.steps.length} · ${readableMs(performance.length)}`}>
        {editable && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-white/[0.07] hover:text-foreground">
                <ListPlus className="size-3.5" strokeWidth={1.75} /> {t("perf.addStep")}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {performanceStepCommands.map((command) => {
                const Icon = stepIcon(command);
                return <DropdownMenuItem key={command} onSelect={() => onAdd(command)}><Icon className={stepTone(command).text} /> {words.name(command)}</DropdownMenuItem>;
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <ToolbarDivider />
        <IconButton icon={ZoomOut} label={t("zoom.out")} disabled={zoom <= 1} onClick={() => setZoom((value) => Math.max(1, value / 1.5))} />
        <IconButton icon={ZoomIn} label={t("zoom.in")} disabled={zoom >= 12} onClick={() => setZoom((value) => Math.min(12, value * 1.5))} />
        <IconButton icon={Maximize2} label={t("zoom.fit")} disabled={zoom === 1} onClick={() => setZoom(1)} />
      </PanelHeader>
      <div ref={scroller} className="relative min-h-0 flex-1 overflow-auto" onPointerDown={(event) => {
        if (event.target === event.currentTarget) onSelect(null);
      }}>
        <div className="relative" style={{width: labelWidth + trackWidth, minHeight: "100%"}}>
          {/* The ruler: click or drag to move the playhead; the end line sets the length. */}
          <div className="sticky top-0 z-20 flex h-7 border-b border-edge bg-surface">
            <div className="sticky left-0 z-10 flex shrink-0 items-center border-r border-edge bg-surface px-3 text-xs text-faint-foreground" style={{width: labelWidth}}>
              {editable ? t("perf.snapHint") : t("perf.readOnlyShort")}
            </div>
            <div className="relative h-full cursor-pointer touch-none" style={{width: trackWidth}} onPointerDown={seek}>
              {ticks.map((tick) => (
                <span key={tick} className="absolute top-0 bottom-0 border-l border-edge pl-1 text-xs leading-7 text-faint-foreground tabular-nums" style={{left: x(tick)}}>
                  {tick % 1000 === 0 ? `${tick / 1000}s` : tick % 500 === 0 || step >= 250 ? `${(tick / 1000).toFixed(tick % 100 === 0 ? 1 : 2)}` : ""}
                </span>
              ))}
            </div>
          </div>
          {performance.steps.map((item, index) => {
            const timing = timings[index]!;
            const block = parseStep(item.command);
            const command = block?.name ?? "";
            const Icon = stepIcon(command);
            const tone = stepTone(command);
            const problems = stepIssues(index);
            const isSelected = selected === index;
            const left = x(item.at);
            const barWidth = Math.max(timing.durationMs * pxPerMs, 0);
            const instant = barWidth < 6;
            return (
              <div key={index} className={cn("flex border-b border-edge/60", isSelected && "bg-white/[0.035]")} style={{height: rowHeight}}>
                <button type="button" onClick={() => onSelect(index)}
                  className={cn("sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r border-edge bg-surface px-3 text-left", isSelected ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
                  style={{width: labelWidth}}>
                  <Icon className={cn("size-3.5 shrink-0", tone.text)} strokeWidth={1.75} />
                  <span className="shrink-0 text-sm">{command ? words.name(command) : t("perf.badStep")}</span>
                  <span className="min-w-0 truncate text-xs text-faint-foreground">{words.summary(item.command)}</span>
                  {problems.length > 0 && <AlertTriangle className="ml-auto size-3.5 shrink-0 text-warning" strokeWidth={1.75} aria-label={t("perf.hasProblem")} />}
                </button>
                <div className="relative" style={{width: trackWidth}} onPointerDown={(event) => {
                  if (event.target === event.currentTarget) onSelect(null);
                }}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label={`${command ? words.name(command) : ""} ${readableMs(item.at)}`}
                        onClick={() => onSelect(index)}
                        onKeyDown={(event) => {
                          if (!editable) return;
                          const by = event.shiftKey ? 250 : 50;
                          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                            event.preventDefault();
                            onCommit(moveStep(performance, index, item.at + (event.key === "ArrowLeft" ? -by : by)), `nudge:${index}`);
                          }
                        }}
                        onPointerDown={(event) => {
                          onSelect(index);
                          drag(event, (delta, free) => moveStep(base, index, snapMs(item.at + delta, !free)));
                        }}
                        className={cn(
                          "absolute border outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-blue/60",
                          instant ? "top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[3px]" : "top-1 bottom-1 rounded-[5px]",
                          tone.bar,
                          editable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                          isSelected && "ring-2 ring-blue/70",
                          active.has(index) && "shadow-[0_0_0_1px_rgb(255_255_255/0.5),0_0_12px_rgb(255_255_255/0.18)]",
                          timing.endless && "border-dashed",
                        )}
                        style={instant ? {left} : {left, width: barWidth}}
                      >
                        {!instant && barWidth > 40 && <span className="pointer-events-none absolute inset-y-0 left-1.5 flex items-center truncate text-xs text-foreground/80 tabular-nums" style={{maxWidth: barWidth - 12}}>{readableMs(timing.durationMs)}</span>}
                      </div>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {t("perf.barTip", {start: readableMs(item.at), length: readableMs(timing.durationMs)})}
                      {timing.written ? "" : ` · ${t("perf.defaultTime")}`}
                    </TooltipContent>
                  </Tooltip>
                  {editable && timing.resizable && (
                    // The end: drag to change how long the step plays.
                    <span
                      aria-hidden
                      className="absolute top-1 bottom-1 z-[1] w-2 cursor-ew-resize rounded-r-[5px] hover:bg-white/30"
                      style={{left: left + (instant ? 6 : barWidth - 4)}}
                      onPointerDown={(event) => {
                        onSelect(index);
                        drag(event, (delta, free) => resizeStep(base, index, Math.max(0, snapMs(timing.durationMs + delta, !free))));
                      }}
                    />
                  )}
                </div>
              </div>
            );
          })}
          {performance.steps.length === 0 && <p className="px-3 py-4 text-sm text-faint-foreground">{t("perf.noSteps")}</p>}
          {/* The end of the performance, then the playhead, across every row. */}
          <div className="pointer-events-none absolute top-0 bottom-0 z-10" style={{left: labelWidth + x(performance.length)}}>
            <div className="absolute top-0 bottom-0 w-px bg-white/35" />
            <div className="absolute top-7 bottom-0 left-px bg-black/25" style={{width: Math.max(0, trackWidth - x(performance.length))}} />
            {editable && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    role="separator"
                    aria-label={t("perf.end")}
                    className="pointer-events-auto absolute top-0 -left-1.5 flex h-7 w-3 cursor-ew-resize items-center justify-center"
                    onPointerDown={(event) => drag(event, (delta, free) => setLength(base, Math.max(50, snapMs(performance.length + delta, !free))))}
                  >
                    <span className="h-4 w-1.5 rounded-sm bg-white/70" />
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top">{t("perf.endTip", {length: readableMs(performance.length)})}</TooltipContent>
              </Tooltip>
            )}
          </div>
          <div className="pointer-events-none absolute top-0 bottom-0 z-20 w-0.5 rounded-full bg-blue" style={{left: labelWidth + x(playhead) - 1}} />
        </div>
      </div>
    </div>
  );
}
