import * as React from "react";
import {
  AudioLines, ChevronLeft, ChevronRight, Diamond, Eye, EyeOff, FastForward, Folder, Image as ImageIcon, Layers, Magnet,
  Maximize2, MoreHorizontal, Pause, Play, Plus, Repeat, Rewind, SkipBack, SkipForward, Trash2, ZoomIn, ZoomOut,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {fileUrl} from "@/lib/host/bridge";
import {basename, join, useProject} from "@/lib/project/store";
import {
  durationSeconds, findTrack, isDiscrete, layerProperties, layerTree, rate, sameTime, tintToHex, hexToTint, uniqueId,
  type MotionDoc, type MotionLayer, type MotionProperty, type Tint,
} from "@/lib/motion/model";
import {motionCurve} from "@/lib/motion/easing";
import {ColorInput, NumberInput} from "@/components/studio/fields";
import {Switch} from "@/components/ui/switch";
import {IconButton, Segmented, ToolbarDivider} from "@/components/studio/primitives";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from "@/components/ui/dropdown-menu";
import {useMotionT} from "../shared";
import {
  addKeyAtPlayhead, deleteSelection, frameStep, goTo, jumpKey, togglePlay,
} from "./commands";
import {keyAt, keyClipSeconds, layerById, moveKeys, setValue, toggleKey, valueAt} from "./ops";
import {isKeySelected, useClip, type KeyRef} from "./store";
import {CurveEditor} from "./CurveEditor";
import {addLayer, LayerMenuItems} from "./layer-actions";
import {timelineApi} from "./timeline-api";

// The clip timeline: a ruler with a draggable playhead, an audio marker
// lane, and one row per layer with expandable property tracks. Keys are
// diamonds: click to select (Shift adds), drag to move with snapping,
// double-click a track to key it, drag on empty space to box-select.

const labelWidth = 268;
const pad = 14;
const rulerHeight = 26;
const layerRow = 30;
const propertyRow = 28;
const markerRow = 26;

/** The family hue of each property, used sparingly on its diamonds. */
const propertyTone: Record<MotionProperty, string> = {
  x: "text-cat-stage", y: "text-cat-stage", scaleX: "text-cat-flow", scaleY: "text-cat-flow", rotation: "text-cat-system",
  opacity: "text-cat-text", visible: "text-cat-text", tint: "text-cat-effect", frame: "text-cat-audio",
};

function formatTime(doc: MotionDoc, seconds: number): string {
  if (doc.tickRate) return `${Math.round(seconds * rate(doc))}t`;
  return `${seconds.toFixed(2)}s`;
}

function rulerSteps(doc: MotionDoc, zoom: number): {major: number; minor: number} {
  if (doc.tickRate) {
    const tick = 1 / rate(doc);
    const counts = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 3000, 6000];
    const majorTicks = counts.find((count) => count * tick * zoom >= 64) ?? counts[counts.length - 1]!;
    const minorTicks = counts.slice().reverse().find((count) => count < majorTicks && majorTicks % count === 0 && count * tick * zoom >= 8) ?? majorTicks;
    return {major: majorTicks * tick, minor: minorTicks * tick};
  }
  const steps = [1 / 60, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  const major = steps.find((step) => step * zoom >= 64) ?? 300;
  const minor = steps.slice().reverse().find((step) => step < major && Math.abs(major / step - Math.round(major / step)) < 1e-6 && step * zoom >= 8) ?? major;
  return {major, minor};
}

const xOf = (seconds: number, zoom: number) => pad + seconds * zoom;

function Ruler({doc, zoom, width, onScrub}: {doc: MotionDoc; zoom: number; width: number; onScrub(event: React.PointerEvent): void}) {
  const duration = durationSeconds(doc);
  const {major, minor} = rulerSteps(doc, zoom);
  const ticks: React.ReactNode[] = [];
  const count = Math.floor(duration / minor + 1e-6);
  for (let index = 0; index <= count && index < 5000; index += 1) {
    const time = index * minor;
    const isMajor = Math.abs(time / major - Math.round(time / major)) < 1e-6;
    ticks.push(
      <span key={index} className={cn("absolute bottom-0 w-px", isMajor ? "h-2.5 bg-white/30" : "h-1.5 bg-white/12")} style={{left: xOf(time, zoom)}}>
        {isMajor && <span className="absolute bottom-3 left-1 font-mono text-[10px] text-faint-foreground tabular-nums whitespace-nowrap">{formatTime(doc, time)}</span>}
      </span>,
    );
  }
  return (
    <div onPointerDown={onScrub} className="relative h-full cursor-ew-resize touch-none" style={{width}}>
      {ticks}
      <span className="absolute top-1 bottom-0 w-px bg-white/25" style={{left: xOf(duration, zoom)}} />
    </div>
  );
}

function Playhead({zoom, height, scroller}: {zoom: number; height: number; scroller: React.RefObject<HTMLDivElement | null>}) {
  const time = useClip((state) => state.time);
  const playing = useClip((state) => state.playing);
  const left = labelWidth + xOf(time, zoom);
  React.useEffect(() => {
    const element = scroller.current;
    if (!element || !playing) return;
    const visibleRight = element.scrollLeft + element.clientWidth;
    if (left > visibleRight - 40 || left < element.scrollLeft + labelWidth) element.scrollLeft = Math.max(0, left - labelWidth - 60);
  }, [left, playing, scroller]);
  return (
    <div className="pointer-events-none absolute top-0 z-20 w-px bg-iris" style={{left, height}}>
      <span className="absolute -top-px -left-[5px] h-3 w-[11px] rounded-b-[3px] bg-iris" />
    </div>
  );
}

function KeyDiamond({x, selected, tone, step, kind, data, title}: {
  x: number;
  selected: boolean;
  tone: string;
  step?: boolean;
  kind: "key" | "summary";
  data: Record<string, string>;
  title?: string;
}) {
  return (
    <span
      data-kind={kind}
      {...Object.fromEntries(Object.entries(data).map(([key, value]) => [`data-${key}`, value]))}
      title={title}
      className={cn(
        "absolute top-1/2 z-[1] flex size-3 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center",
        selected ? "text-iris" : tone,
      )}
      style={{left: x}}
    >
      <span
        className={cn(
          "pointer-events-none block rotate-45 rounded-[2px] border transition-colors duration-150",
          kind === "summary" ? "size-[7px]" : "size-[9px]",
          step ? "rounded-none" : "",
          selected ? "border-iris bg-iris shadow-[0_0_0_3px_var(--iris-soft)]" : "border-current bg-current/35",
        )}
      />
    </span>
  );
}

/** A faint curve between keys, so intervals read as motion, not just dots. */
function IntervalShapes({doc, layer, property, zoom}: {doc: MotionDoc; layer: string; property: MotionProperty; zoom: number}) {
  const track = findTrack(doc, layer, property);
  if (!track || track.keys.length < 2 || property === "visible" || property === "tint") return null;
  const values = track.keys.map((key) => (typeof key.value === "number" ? key.value : 0));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const height = propertyRow - 10;
  const y = (value: number) => 5 + height - ((value - min) / range) * height;
  const paths: string[] = [];
  for (let index = 0; index < track.keys.length - 1; index += 1) {
    const left = track.keys[index]!;
    const right = track.keys[index + 1]!;
    const x0 = xOf(keyClipSeconds(doc, layer, left.time), zoom);
    const x1 = xOf(keyClipSeconds(doc, layer, right.time), zoom);
    const from = typeof left.value === "number" ? left.value : 0;
    const to = typeof right.value === "number" ? right.value : 0;
    const steps = Math.max(2, Math.min(48, Math.round((x1 - x0) / 4)));
    let path = `M${x0},${y(from)}`;
    for (let step = 1; step <= steps; step += 1) {
      const fraction = step / steps;
      const value = left.curve === "step" ? (step === steps ? to : from) : from + (to - from) * motionCurve(left.curve, fraction, left.bezier);
      path += ` L${x0 + (x1 - x0) * fraction},${y(value)}`;
    }
    paths.push(path);
  }
  return (
    <svg className="pointer-events-none absolute inset-0 h-full overflow-visible" width="100%">
      {paths.map((path, index) => <path key={index} d={path} fill="none" stroke="oklch(1 0 0 / 0.16)" strokeWidth={1} />)}
    </svg>
  );
}

function PropertyValue({doc, layer, property, time}: {doc: MotionDoc; layer: MotionLayer; property: MotionProperty; time: number}) {
  const value = valueAt(doc, layer.id, property, time);
  const commit = (next: number | boolean | Tint) => {
    const store = useClip.getState();
    store.commit(setValue(store.doc!, layer.id, property, next, store.time), `value-${layer.id}-${property}`);
  };
  if (property === "visible") {
    return <Switch checked={value === true} onCheckedChange={(checked) => commit(checked)} className="scale-75" />;
  }
  if (property === "tint") {
    return (
      <div className="w-[96px]">
        <ColorInput value={tintToHex(value as Tint)} onCommit={(hex) => {
          const tint = hexToTint(hex);
          if (tint) commit(tint);
        }} />
      </div>
    );
  }
  const step = property === "opacity" || property === "scaleX" || property === "scaleY" ? 0.01 : property === "frame" ? 1 : 1;
  const max = property === "frame" ? Math.max(0, (layer.frames?.length ?? 1) - 1) : property === "opacity" ? 1 : undefined;
  const min = property === "frame" || property === "opacity" ? 0 : undefined;
  const shown = typeof value === "number" ? Math.round(value * (step < 1 ? 1000 : 10)) / (step < 1 ? 1000 : 10) : 0;
  return (
    <NumberInput
      value={shown}
      step={step}
      min={min}
      max={max}
      onCommit={(next) => next !== undefined && commit(property === "frame" ? Math.round(next) : next)}
      className="h-6 w-[96px]"
    />
  );
}

export function Timeline() {
  const t = useMotionT();
  const doc = useClip((state) => state.doc)!;
  const zoom = useClip((state) => state.zoom);
  const expanded = useClip((state) => state.expanded);
  const selectedLayer = useClip((state) => state.selectedLayer);
  const selectedKeys = useClip((state) => state.selectedKeys);
  const selectedMarker = useClip((state) => state.selectedMarker);
  const activeProperty = useClip((state) => state.activeProperty);
  const playing = useClip((state) => state.playing);
  const speed = useClip((state) => state.speed);
  const loopPreview = useClip((state) => state.loopPreview);
  const snap = useClip((state) => state.snap);
  const time = useClip((state) => state.time);
  const root = useProject((state) => state.root) ?? "";
  const scroller = React.useRef<HTMLDivElement>(null);
  const content = React.useRef<HTMLDivElement>(null);
  const [marquee, setMarquee] = React.useState<{x: number; y: number; w: number; h: number} | null>(null);

  const duration = durationSeconds(doc);
  const laneWidth = Math.max(pad * 2 + duration * zoom, 200);
  const tree = layerTree(doc);
  const rows: ({kind: "layer"; layer: MotionLayer; depth: number} | {kind: "property"; layer: MotionLayer; depth: number; property: MotionProperty})[] = [];
  for (const {layer, depth} of tree) {
    rows.push({kind: "layer", layer, depth});
    if (expanded[layer.id]) for (const property of layerProperties(layer)) rows.push({kind: "property", layer, depth, property});
  }
  const totalHeight = rulerHeight + markerRow + rows.reduce((sum, row) => sum + (row.kind === "layer" ? layerRow : propertyRow), 0);

  const secondsAt = (clientX: number) => {
    const element = content.current;
    if (!element) return 0;
    const rect = element.getBoundingClientRect();
    return (clientX - rect.left - labelWidth - pad) / zoom;
  };

  const snapCandidates = (exclude: KeyRef[]): number[] => {
    const store = useClip.getState();
    const candidates = [store.time, 0, duration];
    for (const track of doc.tracks) for (const key of track.keys) {
      if (exclude.some((ref) => ref.layer === track.layer && ref.property === track.property && sameTime(ref.time, key.time))) continue;
      candidates.push(keyClipSeconds(doc, track.layer, key.time));
    }
    for (const marker of doc.markers ?? []) candidates.push(marker.time / rate(doc));
    return candidates;
  };

  const snapTime = (seconds: number, candidates: number[], enabled: boolean) => {
    if (!enabled) return seconds;
    const threshold = 6 / zoom;
    let best = seconds;
    let distance = threshold;
    for (const candidate of candidates) {
      const gap = Math.abs(candidate - seconds);
      if (gap < distance) {
        distance = gap;
        best = candidate;
      }
    }
    if (best !== seconds) return best;
    const step = frameStep();
    return Math.round(seconds / step) * step;
  };

  const scrub = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const store = useClip.getState();
    store.setPlaying(false);
    const candidates = snapCandidates([]).slice(1);
    const update = (clientX: number, alt: boolean) => store.setTime(snapTime(secondsAt(clientX), candidates, snap && !alt));
    update(event.clientX, event.altKey);
    const move = (moveEvent: PointerEvent) => update(moveEvent.clientX, moveEvent.altKey);
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };

  const dragKeys = (event: React.PointerEvent, grabbed: KeyRef[], grabbedSeconds: number) => {
    const store = useClip.getState();
    const snapshot = store.doc!;
    const current = store.selectedKeys;
    const already = grabbed.every((ref) => isKeySelected(current, ref.layer, ref.property, ref.time));
    let selection: KeyRef[];
    if (event.shiftKey) {
      selection = already
        ? current.filter((ref) => !grabbed.some((item) => item.layer === ref.layer && item.property === ref.property && sameTime(item.time, ref.time)))
        : [...current, ...grabbed];
      store.setSelectedKeys(selection);
      return;
    }
    selection = already ? current : grabbed;
    store.setSelectedKeys(selection);
    store.selectLayer(grabbed[0]!.layer);
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const candidates = snapCandidates(selection);
    const group = `key-drag-${Date.now()}`;
    let moved = false;
    const move = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      if (!moved && Math.abs(dx) < 3) return;
      moved = true;
      const wanted = Math.max(0, grabbedSeconds + dx / zoom);
      const landed = snapTime(wanted, candidates, useClip.getState().snap && !moveEvent.altKey);
      const result = moveKeys(snapshot, selection, landed - grabbedSeconds);
      useClip.getState().commit(result.doc, group);
      useClip.getState().setSelectedKeys(result.refs);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      if (!moved) {
        const state = useClip.getState();
        state.setPlaying(false);
        state.setTime(grabbedSeconds);
      }
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };

  const dragMarker = (event: React.PointerEvent, id: string) => {
    const store = useClip.getState();
    store.selectMarker(id);
    const snapshot = store.doc!;
    const marker = (snapshot.markers ?? []).find((item) => item.id === id);
    if (!marker) return;
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const start = marker.time / rate(snapshot);
    const candidates = snapCandidates([]).filter((value) => Math.abs(value - start) > 1e-9);
    const group = `marker-drag-${Date.now()}`;
    const move = (moveEvent: PointerEvent) => {
      const seconds = Math.min(duration, Math.max(0, snapTime(start + (moveEvent.clientX - startX) / zoom, candidates, useClip.getState().snap && !moveEvent.altKey)));
      const authored = snapshot.tickRate ? Math.round(seconds * rate(snapshot)) : Math.round(seconds * 10000) / 10000;
      const markers = (snapshot.markers ?? []).map((item) => (item.id === id ? {...item, time: authored} : item)).sort((a, b) => a.time - b.time);
      useClip.getState().commit({...snapshot, markers}, group);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };

  const onLanesPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    const element = (event.target as HTMLElement).closest<HTMLElement>("[data-kind]");
    const kind = element?.dataset.kind;
    if (kind === "key" && element) {
      const ref: KeyRef = {layer: element.dataset.layer!, property: element.dataset.property as MotionProperty, time: Number(element.dataset.time)};
      useClip.getState().set({activeProperty: {layer: ref.layer, property: ref.property}});
      dragKeys(event, [ref], keyClipSeconds(doc, ref.layer, ref.time));
      return;
    }
    if (kind === "summary" && element) {
      const layer = element.dataset.layer!;
      const seconds = Number(element.dataset.seconds);
      const refs: KeyRef[] = [];
      for (const track of doc.tracks) {
        if (track.layer !== layer) continue;
        for (const key of track.keys) if (Math.abs(keyClipSeconds(doc, layer, key.time) - seconds) < 1e-6) refs.push({layer, property: track.property, time: key.time});
      }
      if (refs.length > 0) dragKeys(event, refs, seconds);
      return;
    }
    if (kind === "marker" && element) {
      dragMarker(event, element.dataset.marker!);
      return;
    }
    if (kind === "lane" && element?.dataset.property) {
      useClip.getState().set({activeProperty: {layer: element.dataset.layer!, property: element.dataset.property as MotionProperty}});
    }
    // Empty space: box-select, or a click that moves the playhead.
    const host = content.current;
    if (!host) return;
    const hostRect = host.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const additive = event.shiftKey;
    const before = useClip.getState().selectedKeys;
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    let moved = false;
    const move = (moveEvent: PointerEvent) => {
      if (!moved && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 4) return;
      moved = true;
      const left = Math.min(startX, moveEvent.clientX);
      const top = Math.min(startY, moveEvent.clientY);
      const right = Math.max(startX, moveEvent.clientX);
      const bottom = Math.max(startY, moveEvent.clientY);
      setMarquee({x: left - hostRect.left, y: top - hostRect.top, w: right - left, h: bottom - top});
      const hits: KeyRef[] = [];
      for (const diamond of host.querySelectorAll<HTMLElement>("[data-kind='key']")) {
        const rect = diamond.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        if (cx >= left && cx <= right && cy >= top && cy <= bottom)
          hits.push({layer: diamond.dataset.layer!, property: diamond.dataset.property as MotionProperty, time: Number(diamond.dataset.time)});
      }
      useClip.getState().setSelectedKeys(additive ? [...before, ...hits.filter((hit) => !isKeySelected(before, hit.layer, hit.property, hit.time))] : hits);
    };
    const up = (upEvent: PointerEvent) => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      setMarquee(null);
      if (!moved) {
        const store = useClip.getState();
        if (!additive) store.setSelectedKeys([]);
        store.setPlaying(false);
        store.setTime(snapTime(secondsAt(upEvent.clientX), snapCandidates([]).slice(1), store.snap && !upEvent.altKey));
      }
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };

  const onLanesDoubleClick = (event: React.MouseEvent) => {
    const element = (event.target as HTMLElement).closest<HTMLElement>("[data-kind='lane']");
    if (!element?.dataset.property) return;
    const layer = element.dataset.layer!;
    const property = element.dataset.property as MotionProperty;
    const store = useClip.getState();
    const seconds = Math.max(0, Math.min(duration, snapTime(secondsAt(event.clientX), snapCandidates([]), store.snap && !event.altKey)));
    store.setTime(seconds);
    if (keyAt(store.doc!, layer, property, seconds)) return;
    const result = toggleKey(store.doc!, layer, property, seconds);
    store.commit(result.doc);
    if (result.added) store.setSelectedKeys([result.added]);
  };

  const onWheel = (event: React.WheelEvent) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    const element = scroller.current;
    if (!element) return;
    const at = secondsAt(event.clientX);
    const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
    const next = Math.min(4000, Math.max(8, zoom * factor));
    useClip.getState().set({zoom: next});
    requestAnimationFrame(() => {
      const rect = element.getBoundingClientRect();
      element.scrollLeft = Math.max(0, labelWidth + pad + at * next - (event.clientX - rect.left));
    });
  };

  const fit = () => {
    const element = scroller.current;
    if (!element) return;
    const available = element.clientWidth - labelWidth - pad * 2 - 8;
    useClip.getState().set({zoom: Math.min(4000, Math.max(8, available / duration))});
    element.scrollLeft = 0;
  };
  const fitRef = React.useRef(fit);
  fitRef.current = fit;
  React.useEffect(() => {
    timelineApi.fit = () => fitRef.current();
    return () => {
      timelineApi.fit = () => {};
    };
  }, []);
  // Open a clip fitted to the view.
  const path = useClip((state) => state.path);
  React.useEffect(() => {
    requestAnimationFrame(() => fitRef.current());
  }, [path]);

  const addMarker = () => {
    const store = useClip.getState();
    const current = store.doc!;
    const id = uniqueId("cue", (current.markers ?? []).map((marker) => marker.id));
    const authored = current.tickRate ? Math.round(store.time * rate(current)) : Math.round(store.time * 10000) / 10000;
    const markers = [...(current.markers ?? []), {id, time: authored, audio: "", bus: "se" as const}].sort((a, b) => a.time - b.time);
    store.commit({...current, markers});
    store.selectMarker(id);
  };

  const keyCountAtPlayhead = selectedLayer
    ? layerProperties(layerById(doc, selectedLayer) ?? {id: ""}).filter((property) => keyAt(doc, selectedLayer, property, time)).length
    : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Transport */}
      <div className="hairline-b flex h-10 shrink-0 items-center gap-1 px-2">
        <IconButton icon={SkipBack} label={t("transport.start")} shortcut="home" onClick={() => goTo("start")} />
        <IconButton icon={ChevronLeft} label={t("transport.prevKey")} shortcut="shift+arrowleft" onClick={() => jumpKey(-1)} />
        <IconButton icon={playing ? Pause : Play} label={playing ? t("transport.pause") : t("transport.play")} shortcut="space" onClick={togglePlay} size="md"
          className={cn(playing && "text-iris")} />
        <IconButton icon={ChevronRight} label={t("transport.nextKey")} shortcut="shift+arrowright" onClick={() => jumpKey(1)} />
        <IconButton icon={SkipForward} label={t("transport.end")} shortcut="end" onClick={() => goTo("end")} />
        <div className="ml-1 flex items-baseline gap-1 font-mono text-xs tabular-nums">
          <span className="text-foreground">{formatTime(doc, time)}</span>
          <span className="text-faint-foreground">/ {formatTime(doc, duration)}</span>
          {playing && speed !== 1 && (
            <span className="ml-1 flex items-center gap-0.5 self-center text-2xs text-muted-foreground">
              {speed > 0 ? <FastForward className="size-3" strokeWidth={1.75} aria-hidden /> : <Rewind className="size-3" strokeWidth={1.75} aria-hidden />}
              {Math.abs(speed)}×
            </span>
          )}
        </div>
        <ToolbarDivider />
        <Segmented
          size="xs"
          value={String(Math.abs(speed)) as "0.25" | "0.5" | "1" | "2"}
          options={[{value: "0.25", label: "¼×"}, {value: "0.5", label: "½×"}, {value: "1", label: "1×"}, {value: "2", label: "2×"}]}
          onChange={(value) => useClip.getState().setSpeed(Number(value) * (speed < 0 ? -1 : 1))}
        />
        <IconButton icon={Repeat} label={t("transport.loopPreview")} active={loopPreview} onClick={() => useClip.getState().set({loopPreview: !loopPreview})} />
        <IconButton icon={Magnet} label={t("transport.snap")} active={snap} onClick={() => useClip.getState().set({snap: !snap})} />
        <ToolbarDivider />
        <IconButton icon={Diamond} label={t("key.add")} shortcut="k" onClick={addKeyAtPlayhead} className={cn(keyCountAtPlayhead > 0 && "text-iris")} />
        <IconButton icon={Trash2} label={t("key.delete")} shortcut="delete" tone="danger" disabled={selectedKeys.length === 0 && !selectedMarker} onClick={deleteSelection} />
        <span className="text-2xs text-faint-foreground tabular-nums">{selectedKeys.length > 0 ? t("key.selected", {count: selectedKeys.length}) : ""}</span>
        <div className="ml-auto flex items-center gap-0.5">
          <IconButton icon={ZoomOut} label={t("zoom.out")} shortcut="-" onClick={() => useClip.getState().set({zoom: Math.max(8, zoom / 1.4)})} />
          <input
            type="range"
            min={Math.log(8)}
            max={Math.log(4000)}
            step={0.01}
            value={Math.log(zoom)}
            onChange={(event) => useClip.getState().set({zoom: Math.exp(Number(event.target.value))})}
            className="h-1 w-24 cursor-pointer accent-[var(--iris)]"
            aria-label={t("zoom.label")}
          />
          <IconButton icon={ZoomIn} label={t("zoom.in")} shortcut="=" onClick={() => useClip.getState().set({zoom: Math.min(4000, zoom * 1.4)})} />
          <IconButton icon={Maximize2} label={t("zoom.fit")} shortcut="shift+z" onClick={fit} />
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <div ref={scroller} onWheel={onWheel} className="relative min-h-0 min-w-0 flex-1 overflow-auto">
          <div ref={content} className="relative" style={{width: labelWidth + laneWidth, minHeight: totalHeight}}>
            {/* Ruler row */}
            <div className="sticky top-0 z-30 flex" style={{height: rulerHeight}}>
              <div className="glass-strong hairline-b sticky left-0 z-10 flex shrink-0 items-center gap-1 border-r border-white/[0.06] px-2" style={{width: labelWidth}}>
                <Layers className="size-3.5 text-faint-foreground" strokeWidth={1.75} />
                <span className="text-2xs font-medium tracking-wide text-muted-foreground uppercase">{t("timeline.layers")}</span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <IconButton icon={Plus} label={t("layer.add")} className="ml-auto size-6" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-52">
                    <DropdownMenuItem onSelect={() => addLayer("image")}><ImageIcon /> {t("layer.addImage")}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => addLayer("group")}><Folder /> {t("layer.addGroup")}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <div className="hairline-b bg-[var(--glass-strong)] backdrop-blur-xl" style={{width: laneWidth}}>
                <Ruler doc={doc} zoom={zoom} width={laneWidth} onScrub={scrub} />
              </div>
            </div>

            <div onPointerDown={onLanesPointerDown} onDoubleClick={onLanesDoubleClick} className="relative">
              {/* Audio markers */}
              <div className="flex" style={{height: markerRow}}>
                <div className="hairline-b sticky left-0 z-10 flex shrink-0 items-center gap-1.5 border-r border-white/[0.06] bg-[oklch(0.17_0.005_285)] px-2" style={{width: labelWidth}}>
                  <AudioLines className="size-3.5 text-cat-audio" strokeWidth={1.75} />
                  <span className="text-xs text-muted-foreground">{t("timeline.audio")}</span>
                  <IconButton icon={Plus} label={t("marker.add")} className="ml-auto size-6" onClick={addMarker} onPointerDown={(event) => event.stopPropagation()} />
                </div>
                <div data-kind="lane" className="hairline-b relative" style={{width: laneWidth}}>
                  {(doc.markers ?? []).map((marker) => (
                    <span
                      key={marker.id}
                      data-kind="marker"
                      data-marker={marker.id}
                      title={`${marker.id} · ${marker.audio || "—"} (${marker.bus})`}
                      className={cn(
                        "absolute top-1 bottom-1 flex max-w-40 cursor-grab items-center gap-1 rounded-r-[4px] border-l-2 pr-1.5 pl-1 text-[10px] whitespace-nowrap",
                        selectedMarker === marker.id ? "border-iris bg-iris/20 text-iris" : "border-cat-audio bg-cat-audio/10 text-cat-audio",
                        !marker.audio && "border-dashed",
                      )}
                      style={{left: xOf(marker.time / rate(doc), zoom)}}
                    >
                      <span className="pointer-events-none truncate">{marker.audio ? basename(marker.audio) : t("marker.noAudio")}</span>
                    </span>
                  ))}
                </div>
              </div>

              {rows.map((row) => {
                if (row.kind === "layer") {
                  const layer = row.layer;
                  const group = layer.kind === "group";
                  const isSelected = selectedLayer === layer.id;
                  const summary = new Map<number, boolean>();
                  for (const track of doc.tracks) {
                    if (track.layer !== layer.id) continue;
                    for (const key of track.keys) {
                      const seconds = Math.round(keyClipSeconds(doc, layer.id, key.time) * 1e6) / 1e6;
                      summary.set(seconds, (summary.get(seconds) ?? false) || isKeySelected(selectedKeys, layer.id, track.property, key.time));
                    }
                  }
                  const visible = valueAt(doc, layer.id, "visible", time) === true;
                  return (
                    <div key={`layer-${layer.id}`} className="group/row flex" style={{height: layerRow}}>
                      <div
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          useClip.getState().selectLayer(layer.id);
                        }}
                        onDoubleClick={(event) => {
                          event.stopPropagation();
                          useClip.getState().toggleExpanded(layer.id);
                        }}
                        className={cn(
                          "hairline-b sticky left-0 z-10 flex shrink-0 cursor-default items-center gap-1 border-r border-white/[0.06] pr-1 transition-colors",
                          isSelected ? "bg-[oklch(0.24_0.03_275)]" : "bg-[oklch(0.17_0.005_285)] hover:bg-[oklch(0.19_0.005_285)]",
                        )}
                        style={{width: labelWidth, paddingLeft: 6 + row.depth * 14}}
                      >
                        <button
                          type="button"
                          aria-label={t("timeline.expand")}
                          onClick={() => useClip.getState().toggleExpanded(layer.id)}
                          className="flex size-5 items-center justify-center rounded text-faint-foreground hover:text-foreground"
                        >
                          <ChevronRight className={cn("size-3.5 transition-transform duration-150", expanded[layer.id] && "rotate-90")} strokeWidth={1.75} />
                        </button>
                        {group ? (
                          <Folder className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                        ) : (
                          <span className="checker size-5 shrink-0 overflow-hidden rounded-[3px] ring-1 ring-white/10">
                            {layer.image && <img src={fileUrl(join(root, layer.image))} alt="" className="size-full object-contain" draggable={false} />}
                          </span>
                        )}
                        <span className={cn("min-w-0 flex-1 truncate text-xs", isSelected ? "text-foreground" : "text-muted-foreground")}>{layer.id}</span>
                        {layer.mask && <span className="rounded bg-white/[0.06] px-1 text-[10px] text-faint-foreground" title={t("layer.maskedBy", {mask: layer.mask})}>M</span>}
                        {layer.blendMode && layer.blendMode !== "normal" && (
                          <span className="rounded bg-white/[0.06] px-1 text-[10px] text-faint-foreground">{layer.blendMode === "additive" ? "+" : "×"}</span>
                        )}
                        <button
                          type="button"
                          aria-label={t("layer.visible")}
                          onClick={(event) => {
                            event.stopPropagation();
                            const store = useClip.getState();
                            store.commit(setValue(store.doc!, layer.id, "visible", !visible, store.time));
                          }}
                          className="flex size-6 items-center justify-center rounded text-faint-foreground hover:text-foreground"
                        >
                          {visible ? <Eye className="size-3.5" strokeWidth={1.75} /> : <EyeOff className="size-3.5" strokeWidth={1.75} />}
                        </button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button type="button" aria-label={t("layer.more")} className="flex size-6 items-center justify-center rounded text-faint-foreground opacity-0 group-hover/row:opacity-100 hover:text-foreground data-[state=open]:opacity-100">
                              <MoreHorizontal className="size-3.5" strokeWidth={1.75} />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start" className="w-52">
                            <LayerMenuItems layerId={layer.id} />
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      <div data-kind="lane" data-layer={layer.id} className={cn("hairline-b relative", isSelected && "bg-iris/[0.04]")} style={{width: laneWidth}}>
                        {[...summary.entries()].map(([seconds, selected]) => (
                          <KeyDiamond key={seconds} kind="summary" x={xOf(seconds, zoom)} selected={selected} tone="text-white/45"
                            data={{layer: layer.id, seconds: String(seconds)}} />
                        ))}
                      </div>
                    </div>
                  );
                }
                const {layer, property} = row;
                const track = findTrack(doc, layer.id, property);
                const animated = !!track && track.keys.length > 0;
                const atPlayhead = animated && !!keyAt(doc, layer.id, property, time);
                const active = activeProperty?.layer === layer.id && activeProperty.property === property;
                return (
                  <div key={`prop-${layer.id}-${property}`} className="flex" style={{height: propertyRow}}>
                    <div
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        useClip.getState().set({activeProperty: {layer: layer.id, property}});
                        useClip.getState().selectLayer(layer.id);
                      }}
                      className={cn(
                        "hairline-b sticky left-0 z-10 flex shrink-0 items-center gap-1 border-r border-white/[0.06] pr-1",
                        active ? "bg-[oklch(0.2_0.012_275)]" : "bg-[oklch(0.155_0.005_285)]",
                      )}
                      style={{width: labelWidth, paddingLeft: 30 + row.depth * 14}}
                    >
                      <button
                        type="button"
                        aria-label={t("key.toggle")}
                        title={t("key.toggle")}
                        onClick={() => {
                          const store = useClip.getState();
                          const result = toggleKey(store.doc!, layer.id, property, store.time);
                          store.commit(result.doc);
                          store.setSelectedKeys(result.added ? [result.added] : []);
                        }}
                        className={cn("flex size-5 items-center justify-center rounded hover:bg-white/[0.07]", atPlayhead ? "text-iris" : animated ? propertyTone[property] : "text-faint-foreground")}
                      >
                        <Diamond className={cn("size-3", atPlayhead && "fill-current")} strokeWidth={1.75} />
                      </button>
                      <span className={cn("min-w-0 flex-1 truncate text-xs", animated ? "text-foreground" : "text-muted-foreground")}>{t(`prop.${property}`)}</span>
                      {animated && (
                        <>
                          <button type="button" aria-label={t("transport.prevKey")} onClick={() => jumpPropertyKey(-1, layer.id, property)} className="flex size-5 items-center justify-center rounded text-faint-foreground hover:text-foreground">
                            <ChevronLeft className="size-3" strokeWidth={1.75} />
                          </button>
                          <button type="button" aria-label={t("transport.nextKey")} onClick={() => jumpPropertyKey(1, layer.id, property)} className="flex size-5 items-center justify-center rounded text-faint-foreground hover:text-foreground">
                            <ChevronRight className="size-3" strokeWidth={1.75} />
                          </button>
                        </>
                      )}
                      <PropertyValue doc={doc} layer={layer} property={property} time={time} />
                    </div>
                    <div data-kind="lane" data-layer={layer.id} data-property={property} className={cn("hairline-b relative", active && "bg-white/[0.02]")} style={{width: laneWidth}}>
                      <IntervalShapes doc={doc} layer={layer.id} property={property} zoom={zoom} />
                      {track?.keys.map((key) => (
                        <KeyDiamond
                          key={key.time}
                          kind="key"
                          x={xOf(keyClipSeconds(doc, layer.id, key.time), zoom)}
                          selected={isKeySelected(selectedKeys, layer.id, property, key.time)}
                          tone={propertyTone[property]}
                          step={isDiscrete(property) || key.curve === "step"}
                          data={{layer: layer.id, property, time: String(key.time)}}
                          title={`${formatTime(doc, keyClipSeconds(doc, layer.id, key.time))} · ${formatValue(key.value)} · ${t(`curve.${key.curve}`)}`}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
              {rows.length === 0 && (
                <div className="sticky left-0 px-4 py-6 text-xs text-faint-foreground" style={{width: labelWidth + 240}}>{t("timeline.empty")}</div>
              )}
              {marquee && (
                <div className="pointer-events-none absolute z-40 rounded-[3px] border border-iris/70 bg-iris/10"
                  style={{left: marquee.x, top: marquee.y - rulerHeight, width: marquee.w, height: marquee.h}} />
              )}
            </div>
            <Playhead zoom={zoom} height={Math.max(totalHeight, 0)} scroller={scroller} />
          </div>
        </div>
        <CurveEditor />
      </div>
    </div>
  );
}

function jumpPropertyKey(direction: 1 | -1, layer: string, property: MotionProperty) {
  const state = useClip.getState();
  const doc = state.doc;
  if (!doc) return;
  const keys = (findTrack(doc, layer, property)?.keys ?? []).map((key) => ({time: key.time, seconds: keyClipSeconds(doc, layer, key.time)}));
  const target = direction > 0 ? keys.find((key) => key.seconds > state.time + 1e-6) : [...keys].reverse().find((key) => key.seconds < state.time - 1e-6);
  if (target === undefined) return;
  state.setPlaying(false);
  state.setTime(target.seconds);
  state.set({activeProperty: {layer, property}});
  state.setSelectedKeys([{layer, property, time: target.time}]);
}

export function formatValue(value: unknown): string {
  if (typeof value === "number") return String(Math.round(value * 1000) / 1000);
  if (typeof value === "boolean") return value ? "on" : "off";
  if (value && typeof value === "object" && "r" in value) return tintToHex(value as Tint);
  return "—";
}
