import {fitMarkers, iconOnlyBelow} from "@/lib/play/timeline-markers";
import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent} from "react";
import {Asterisk, BookOpen, Image, Music, Split} from "lucide-react";
import {cn} from "@/lib/utils";
import type {CommandCategory} from "@/lib/story/catalog";
import {stepAtTime, type Trace, type TraceLayout} from "@/lib/play/storyboard";

// The route as a strip: one tick per step coloured by its command family,
// width by how long it holds the story; markers above for scenes, labels,
// chapters, choices and background/music changes. Drag anywhere to scrub.

const rulerHeight = 16;
const sceneRow = 19;
const labelRow = 30;
const assetRow = 41;
const trackTop = 52;
const trackHeight = 40;
export const timelineHeight = trackTop + trackHeight + 8;

const families: CommandCategory[] = ["text", "stage", "audio", "flow", "effect", "system"];

function readColors(): Record<CommandCategory | "blue" | "line" | "faint", string> {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  const result = Object.fromEntries(families.map((family) => [family, read(`--cat-${family}`, "#999")])) as Record<CommandCategory, string>;
  return {...result, blue: read("--blue", "#52a8ff"), line: "rgba(255,255,255,0.1)", faint: read("--faint-foreground", "#888")};
}

function rulerStep(pxPerSecond: number): number {
  for (const seconds of [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800]) if (seconds * pxPerSecond >= 72) return seconds;
  return 3600;
}

export function formatClock(ms: number): string {
  const total = Math.max(0, ms) / 1000;
  const minutes = Math.floor(total / 60);
  const seconds = total - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${seconds.toFixed(1).padStart(4, "0")}`;
}

interface Marker {
  key: string;
  step: number;
  x: number;
  kind: "scene" | "label" | "chapter" | "choice" | "bg" | "bgm";
  text: string;
  decided?: boolean;
  waiting?: boolean;
  /** Room to the next marker on the same row (px): its text is cut there so two never overlap. */
  room?: number;
}



export function Timeline({trace, layout, time, playing, current, zoom, onZoom, onSeek, onScrub, onChoice}: {
  trace: Trace;
  layout: TraceLayout;
  time: number;
  playing: boolean;
  current: number;
  /** Pixels per second; null fits the whole route. */
  zoom: number | null;
  onZoom(pxPerSecond: number | null): void;
  onSeek(time: number): void;
  onScrub(active: boolean): void;
  onChoice(step: number): void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState({left: 0, width: 0});
  const colors = useMemo(() => readColors(), []);
  const total = Math.max(layout.total, 1);
  const fit = view.width > 0 ? Math.max(0.5, (view.width - 24) / (total / 1000)) : 40;
  const pxPerSecond = zoom ?? fit;
  const scale = pxPerSecond / 1000;
  const contentWidth = Math.max(view.width, total * scale + 24);

  // Track the visible window.
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const update = () => setView({left: element.scrollLeft, width: element.clientWidth});
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    element.addEventListener("scroll", update, {passive: true});
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", update);
    };
  }, []);

  // Wheel scrolls sideways; Ctrl/⌘+wheel zooms around the pointer.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const rect = element.getBoundingClientRect();
        const pointer = event.clientX - rect.left;
        const at = (element.scrollLeft + pointer - 12) / scale;
        const next = Math.min(2000, Math.max(0.5, pxPerSecond * (event.deltaY < 0 ? 1.25 : 0.8)));
        onZoom(next);
        requestAnimationFrame(() => {
          element.scrollLeft = at * (next / 1000) + 12 - pointer;
        });
      } else if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        event.preventDefault();
        element.scrollLeft += event.deltaY;
      }
    };
    element.addEventListener("wheel", wheel, {passive: false});
    return () => element.removeEventListener("wheel", wheel);
  }, [scale, pxPerSecond, onZoom]);

  // Keep the playhead in view while playing or stepping.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || view.width === 0) return;
    const x = time * scale + 12;
    if (x < element.scrollLeft + 16 || x > element.scrollLeft + view.width - 32) {
      element.scrollLeft = Math.max(0, x - (playing ? view.width * 0.2 : view.width * 0.5));
    }
  }, [time, scale, playing, view.width]);

  // Draw the visible part of the route.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || view.width === 0) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(view.width * ratio);
    canvas.height = Math.round(timelineHeight * ratio);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, view.width, timelineHeight);
    const origin = view.left - 12;
    const toX = (ms: number) => ms * scale - origin;

    // Ruler.
    const every = rulerStep(pxPerSecond);
    context.font = "10px 'Geist Mono Variable', monospace";
    context.textBaseline = "top";
    const firstTick = Math.max(0, Math.floor(origin / scale / 1000 / every) * every);
    for (let seconds = firstTick; seconds * 1000 <= total + every * 1000; seconds += every) {
      const x = Math.round(toX(seconds * 1000)) + 0.5;
      if (x > view.width) break;
      context.fillStyle = "rgba(255,255,255,0.14)";
      context.fillRect(x, rulerHeight - 5, 1, 5);
      context.fillStyle = colors.faint;
      context.globalAlpha = 0.8;
      const minutes = Math.floor(seconds / 60);
      const rest = seconds - minutes * 60;
      context.fillText(every < 1 ? `${minutes}:${rest.toFixed(1).padStart(4, "0")}` : `${minutes}:${String(Math.round(rest)).padStart(2, "0")}`, x + 3, 2);
      context.globalAlpha = 1;
    }
    context.fillStyle = colors.line;
    context.fillRect(0, rulerHeight, view.width, 1);

    // Track background.
    context.fillStyle = "rgba(0,0,0,0.25)";
    context.fillRect(Math.max(0, toX(0)), trackTop, Math.min(view.width, total * scale), trackHeight);

    // Steps.
    const first = Math.max(0, stepAtTime(layout, Math.max(0, origin / scale)));
    for (let index = first; index < trace.steps.length; index += 1) {
      const start = layout.starts[index]!;
      const x = toX(start);
      if (x > view.width) break;
      const width = Math.max(1.5, layout.durations[index]! * scale - (scale > 0.02 ? 1 : 0));
      const step = trace.steps[index]!;
      const color = colors[step.category];
      if (step.kind === "text") {
        context.globalAlpha = index === current ? 0.75 : 0.32;
        context.fillStyle = color;
        context.fillRect(x, trackTop + 13, width, 14);
        context.globalAlpha = index === current ? 1 : 0.7;
        context.fillRect(x, trackTop + 13, Math.min(1.5, width), 14);
      } else if (step.kind === "choice") {
        context.globalAlpha = index === current ? 1 : 0.85;
        context.fillStyle = colors.flow;
        context.fillRect(x, trackTop + 2, width, trackHeight - 4);
      } else {
        context.globalAlpha = index === current ? 1 : 0.8;
        context.fillStyle = color;
        context.fillRect(x, trackTop + 4, width, trackHeight - 8);
      }
      if (step.notes.some((note) => note.kind === "condition-unknown" || note.kind === "choice-condition-unknown")) {
        context.globalAlpha = 1;
        context.fillStyle = "oklch(0.83 0.13 80)";
        context.beginPath();
        context.arc(x + 3, trackTop + trackHeight - 3, 2.2, 0, Math.PI * 2);
        context.fill();
      }
      // Scene boundaries.
      if (step.marks.some((mark) => mark.kind === "scene")) {
        context.globalAlpha = 1;
        context.fillStyle = "rgba(255,255,255,0.28)";
        context.fillRect(Math.round(x) - 1, sceneRow - 2, 1, trackTop + trackHeight - sceneRow + 2);
      }
    }
    context.globalAlpha = 1;
  }, [trace, layout, view, scale, pxPerSecond, total, colors, current]);

  // Markers in (and a little around) the visible window.
  const markers = useMemo(() => {
    const result: Marker[] = [];
    const min = view.left - 200;
    const max = view.left + view.width + 50;
    for (const step of trace.steps) {
      if (step.marks.length === 0) continue;
      const x = layout.starts[step.index]! * scale + 12;
      if (x < min) continue;
      if (x > max) break;
      step.marks.forEach((mark, index) => {
        if (mark.kind === "choice") {
          result.push({key: `${step.index}-${index}`, step: step.index, x, kind: "choice", text: mark.text, decided: step.choice?.decided, waiting: step.choice?.chosen === null});
        } else result.push({key: `${step.index}-${index}`, step: step.index, x, kind: mark.kind, text: mark.text});
      });
    }
    return fitMarkers(result);
  }, [trace, layout, scale, view]);

  const seekFromPointer = useCallback((clientX: number) => {
    const element = scrollRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const ms = (clientX - rect.left + element.scrollLeft - 12) / scale;
    onSeek(Math.min(Math.max(0, ms), Math.max(0, layout.total - 1)));
  }, [scale, onSeek, layout.total]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("[data-marker]")) return;
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    onScrub(true);
    seekFromPointer(event.clientX);
    const move = (moveEvent: PointerEvent) => seekFromPointer(moveEvent.clientX);
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      onScrub(false);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  const headX = time * scale + 12;

  return (
    <div ref={scrollRef} className="well relative overflow-x-auto overflow-y-hidden rounded-md" style={{height: timelineHeight + 10}}>
      <div className="relative cursor-pointer touch-none select-none" style={{width: contentWidth, height: timelineHeight}} onPointerDown={onPointerDown}>
        <canvas ref={canvasRef} className="pointer-events-none sticky left-0 block" style={{width: view.width, height: timelineHeight}} />
        {markers.map((marker) => <MarkerChip key={marker.key} marker={marker} onChoice={onChoice} />)}
        <div className="pointer-events-none absolute top-0 bottom-0 w-px bg-blue" style={{left: headX}}>
          <div className="absolute -top-px -left-[0.3125rem] h-2.5 w-[0.6875rem] rounded-b-[3px] bg-blue" />
        </div>
      </div>
    </div>
  );
}

function MarkerChip({marker, onChoice}: {marker: Marker; onChoice(step: number): void}) {
  const top = marker.kind === "scene" || marker.kind === "chapter" ? sceneRow : marker.kind === "label" ? labelRow : assetRow;
  if (marker.kind === "choice") {
    return (
      <button
        type="button"
        data-marker
        title={marker.text}
        onClick={() => onChoice(marker.step)}
        className={cn(
          "absolute flex h-[1.125rem] max-w-40 -translate-x-px items-center gap-1 rounded-[4px] px-1 text-sm leading-none whitespace-nowrap transition-colors",
          marker.waiting ? "bg-cat-flow text-black" : marker.decided ? "bg-cat-flow/25 text-cat-flow ring-1 ring-cat-flow/50" : "bg-black/70 text-cat-flow/90 ring-1 ring-cat-flow/30 hover:bg-black/85",
        )}
        style={{left: marker.x, top: trackTop + 11, maxWidth: marker.room !== undefined ? Math.max(20, marker.room) : undefined}}
      >
        <Split className="size-2.5 shrink-0" strokeWidth={2} />
        <span className="truncate">{marker.text || "?"}</span>
      </button>
    );
  }
  const Icon = marker.kind === "label" ? Asterisk : marker.kind === "chapter" ? BookOpen : marker.kind === "bg" ? Image : marker.kind === "bgm" ? Music : null;
  const tone = marker.kind === "scene" ? "text-foreground" : marker.kind === "label" ? "text-muted-foreground"
    : marker.kind === "chapter" ? "text-cat-flow" : marker.kind === "bg" ? "text-cat-stage" : "text-cat-audio";
  // Too close to the next marker for any text: the icon alone, the name on hover.
  const iconOnly = marker.kind === "bg" || marker.kind === "bgm" || (marker.room !== undefined && marker.room < iconOnlyBelow);
  return (
    <span
      data-marker
      title={marker.text}
      className={cn("pointer-events-none absolute flex items-center gap-0.5 text-sm leading-none whitespace-nowrap", tone, !iconOnly && "max-w-36")}
      style={{left: marker.x + (iconOnly ? -1 : 2), top, maxWidth: marker.room !== undefined && !iconOnly ? marker.room : undefined}}
    >
      {Icon && <Icon className="size-2.5 shrink-0" strokeWidth={2} />}
      {!iconOnly && <span className={cn("truncate", marker.kind === "scene" && "font-medium")}>{marker.text}</span>}
    </span>
  );
}
