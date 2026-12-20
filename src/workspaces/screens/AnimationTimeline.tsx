import {InfoTip} from "@/components/studio/info-tip";
import {shownName} from "./layer-label";
import {useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent} from "react";
import {ChevronDown, ChevronUp, Clapperboard, ClipboardPaste, Copy, Gauge, Pause, Play, Repeat, RotateCcw, Square, TriangleAlert, Volume2} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT, type MessageTable, type Translate} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {useRegisterCommands} from "@/lib/commands";
import {useProject} from "@/lib/project/store";
import {useScreenEditor} from "@/lib/screens/editor";
import {record, type JsonValue, type Props, type StudioDocument} from "@/lib/screens/model";
import {easeOut, hoverSeconds, soundSpec, transitionSpec, type Ease, type MotionMode, type ScreenClipPlay, type ShowTimeline, type SoundSpec} from "@/lib/screens/motion";
import {clipEase, type Phase} from "@/lib/screens/screen-motion";
import {setProps} from "@/lib/screens/ops";
import type {Box, ResolvedScene} from "@/lib/screens/resolve";
import {IconButton, Pill, Segmented, ToolbarDivider} from "@/components/studio/primitives";
import {OverflowItem, OverflowMenu, useToolbarFits} from "@/components/studio/toolbar-overflow";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {animationClipboard, pasteAnimation} from "./animation-presets";
import {soundProp, soundValue} from "./animation-widgets";
import {useScreenAnimationFocus} from "./screen-animation";
import {
  clearPreviewFrame, drawPreviewFrame, endHold, playPreviewSound, previewModel, stopPreviewSounds, useMotionPreview, type PreviewSpeed,
} from "./motion-preview";

// The screen's choreography under the canvas: every animated control as a
// bar from when it starts to when it settles (list items as a fan), sounds
// as markers, and a playhead the canvas preview follows. Dragging a bar
// moves its delay, its end its length, a sound its delay; each drag is one
// undo step.

/** A screen that takes longer than this to settle keeps the player waiting. */
export const longEntrance = 2.5;

type ScreensKey = typeof screens extends MessageTable<infer K> ? K : never;

// The clock -------------------------------------------------------------------------

/** Runs the preview clock and draws its frames on the canvas. Renders nothing. */
export function MotionPlayer({scene, timeline, startupSound}: {scene: ResolvedScene; timeline: ShowTimeline;
  /** A startup screen's own sound (player.splashes `audio`, `audioDelay` seconds in): it plays as the screen appears. */
  startupSound?: {at: number; sound: SoundSpec} | null;
}) {
  const root = useProject((state) => state.root) ?? "";
  const mode = useMotionPreview((state) => state.mode);
  const active = useMotionPreview((state) => state.active);
  const playing = useMotionPreview((state) => state.playing);
  const time = useMotionPreview((state) => state.time);
  const scope = useMotionPreview((state) => state.scope);
  const model = useMemo(() => previewModel(scene, timeline, mode, scope), [scene, timeline, mode, scope]);
  const modelRef = useRef(model);
  modelRef.current = model;
  const startupRef = useRef(startupSound);
  startupRef.current = startupSound;

  useEffect(() => {
    useMotionPreview.setState({duration: model.duration});
  }, [model.duration]);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let id = 0;
    const tick = (now: number) => {
      const state = useMotionPreview.getState();
      if (!state.playing) return;
      const dt = Math.min(0.25, (now - last) / 1000) * state.speed;
      last = now;
      const {duration, sounds} = modelRef.current;
      let next = state.time + dt;
      // Sounds whose moment this frame passed (one at 0 plays on the first frame).
      for (const item of sounds) if (item.at >= state.time && item.at < next) playPreviewSound(root, item.sound);
      // The whole screen appearing, as the Player starts the game: with the startup screen's sound.
      const startup = startupRef.current;
      if (startup && state.mode === "show" && !state.scope && startup.at >= state.time && startup.at < next) playPreviewSound(root, startup.sound);
      if (next >= duration + endHold) {
        if (!state.loop) {
          useMotionPreview.getState().stop();
          return;
        }
        next = 0;
      }
      useMotionPreview.setState({time: next});
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, root]);

  useLayoutEffect(() => {
    if (active) drawPreviewFrame(scene, timeline, mode, time, scope);
    else clearPreviewFrame();
  }, [active, scene, timeline, mode, time, scope]);

  useEffect(() => {
    if (!active) stopPreviewSounds();
  }, [active]);

  useEffect(() => () => {
    useMotionPreview.getState().stop();
    clearPreviewFrame();
    stopPreviewSounds();
  }, []);
  return null;
}

// Rows ---------------------------------------------------------------------------------

/** What dragging a bar changes. */
type Drag =
  | {kind: "delay"; id: string; prop: "showTransition" | "itemShowTransition"}
  | {kind: "seconds"; id: string; prop: "showTransition" | "hideTransition" | "itemShowTransition"}
  | {kind: "stagger"; id: string; index: number}
  | {kind: "soundDelay"; id: string};

interface Bar {
  start: number;
  end: number;
  /** Drawn from here (before it, a parent still hides it). */
  appear: number;
  ease: Ease;
  /** A screen clip's curve (instead of a control's ease). */
  curve?: (t: number) => number;
  body?: Drag;
  edge?: Drag;
  /** One of a list's items: drawn thin, in a fan. */
  lane?: {index: number; count: number};
}

interface Row {
  key: string;
  box: Box;
  label: string;
  depth: number;
  bars: Bar[];
  sound?: {at: number; drag?: Drag};
  /** The bars are a list's items. */
  items?: boolean;
  /** The screen's own enter or exit clip (edited in the screen's Inspector). */
  screen?: Phase;
}

/** The screen clip as one row: its target(s) and its length, with the opacity's curve. */
function screenRow(play: ScreenClipPlay | null, phase: Phase, label: string): Row | null {
  if (!play || play.targets.length === 0) return null;
  const track = play.clip.tracks.find((item) => item.property === "opacity") ?? play.clip.tracks[0];
  const ease = track?.keys[1]?.easing ?? "linear";
  return {
    key: `screen:${phase}`, box: play.targets[0]!, depth: 0, screen: phase,
    label: `${label} · ${play.targets.map((box) => shownName(box.node)).join(", ")}`,
    bars: [{start: 0, end: play.clip.duration, appear: 0, ease: "linear", curve: (t) => clipEase(ease, t)}],
  };
}

const itemProp = (list: Box) => (list.node.props.itemShowTransition !== undefined ? "itemShowTransition" : undefined);

function showRows(timeline: ShowTimeline): Row[] {
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const track of timeline.tracks) {
    const box = track.box;
    if (!track.present || seen.has(box.id) || (box.ghost && box.itemIndex === undefined)) continue;
    const sound = soundSpec(box.node.props.showSound);
    const label = shownName(box.node);
    if (track.item && box.parent) {
      // A list's items: one row, a bar per copy.
      seen.add(box.id);
      const list = box.parent;
      const copies = timeline.tracks.filter((item) => item.box.id === box.id && item.item && item.present);
      const prop = itemProp(list);
      rows.push({
        key: `${box.id}:items`, box, label, depth: box.depth, items: true,
        bars: copies.map((copy, index) => ({
          start: copy.start, end: copy.start + (copy.spec?.seconds ?? 0), appear: copy.appear, ease: copy.spec?.ease ?? "quad",
          body: index === 0 ? (prop ? {kind: "delay", id: list.id, prop} : {kind: "delay", id: box.id, prop: "showTransition"}) : {kind: "stagger", id: list.id, index},
          edge: prop ? {kind: "seconds", id: list.id, prop} : {kind: "seconds", id: box.id, prop: "showTransition"},
          lane: {index, count: copies.length},
        })),
        ...(sound ? {sound: {at: copies[0]!.appear + sound.delay}} : {}),
      });
      continue;
    }
    if (box.ghost) continue;
    seen.add(box.id);
    const animated = track.spec || track.stagger > 0 || sound;
    if (animated) {
      rows.push({
        key: box.id, box, label, depth: box.depth,
        bars: [{
          start: track.start, end: track.start + (track.spec?.seconds ?? 0), appear: track.appear, ease: track.spec?.ease ?? "quad",
          body: {kind: "delay", id: box.id, prop: "showTransition"},
          edge: track.spec ? {kind: "seconds", id: box.id, prop: "showTransition"} : undefined,
        }],
        ...(sound ? {sound: {at: track.appear + sound.delay, drag: {kind: "soundDelay", id: box.id}}} : {}),
      });
    }
    const cells = timeline.cells.get(box);
    if (cells?.length && (box.node.props.itemShowTransition !== undefined || box.node.props.stagger !== undefined)) {
      const prop = itemProp(box);
      rows.push({
        key: `${box.id}:cells`, box, label: `${label} · ${cells.length}`, depth: box.depth + 1, items: true,
        bars: cells.map((cell, index) => ({
          start: cell.start, end: cell.start + (cell.spec?.seconds ?? 0), appear: cell.appear, ease: cell.spec?.ease ?? "quad",
          body: index === 0 ? (prop ? {kind: "delay", id: box.id, prop} : undefined) : {kind: "stagger", id: box.id, index},
          edge: prop ? {kind: "seconds", id: box.id, prop} : undefined,
          lane: {index, count: cells.length},
        })),
      });
    }
  }
  return rows;
}

function hideRows(scene: ResolvedScene): Row[] {
  const rows: Row[] = [];
  for (const box of scene.boxes) {
    if (box.ghost || box.editorHidden) continue;
    const spec = transitionSpec(box.node.props.hideTransition, "hide", box.node.props.linearTransition === true);
    const sound = soundSpec(box.node.props.hideSound);
    if (!spec && !sound) continue;
    rows.push({
      key: box.id, box, label: shownName(box.node), depth: box.depth,
      bars: spec ? [{start: 0, end: spec.seconds, appear: 0, ease: spec.ease, edge: {kind: "seconds", id: box.id, prop: "hideTransition"}}] : [],
      ...(sound ? {sound: {at: 0}} : {}),
    });
  }
  return rows;
}

function hoverRows(scene: ResolvedScene): Row[] {
  const rows: Row[] = [];
  for (const box of scene.boxes) {
    if (box.ghost || box.editorHidden) continue;
    const scale = box.node.props.hoverScale ?? box.node.props.itemHoverScale;
    if (typeof scale !== "number" || scale === 1) continue;
    rows.push({
      key: box.id, box, label: `${shownName(box.node)} · ×${scale}`, depth: box.depth,
      bars: [{start: 0, end: hoverSeconds, appear: 0, ease: "quad"}, {start: 0.9, end: 0.9 + hoverSeconds, appear: 0.9, ease: "quad"}],
    });
  }
  return rows;
}

// Edits -----------------------------------------------------------------------------------

const snap = (value: number, step: number) => Math.round(value / step) * step;
const round = (value: number) => Number(value.toFixed(3));

function patchTransition(props: Props, prop: string, patch: Record<string, JsonValue | undefined>): Props {
  const current = record(props[prop]) ?? {seconds: 0};
  const next = {...current, ...patch} as Record<string, JsonValue | undefined>;
  for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
  return {...props, [prop]: next as JsonValue};
}

/** The document with `drag` moved by `dt` seconds from the original props. */
function applyDrag(doc: StudioDocument, drag: Drag, dt: number, fine: boolean): StudioDocument {
  const step = fine ? 0.01 : 0.05;
  return setProps(doc, [drag.id], (props) => {
    if (drag.kind === "delay") {
      const current = record(props[drag.prop]);
      const delay = round(Math.min(10, Math.max(0, snap((typeof current?.delay === "number" ? current.delay : 0) + dt, step))));
      if (!current && delay === 0) return props;
      return patchTransition(props, drag.prop, {delay: delay || undefined});
    }
    if (drag.kind === "seconds") {
      const current = record(props[drag.prop]);
      const seconds = round(Math.min(2, Math.max(0, snap((typeof current?.seconds === "number" ? current.seconds : 0) + dt, step))));
      return patchTransition(props, drag.prop, {seconds});
    }
    if (drag.kind === "stagger") {
      const current = typeof props.stagger === "number" ? props.stagger : 0;
      const stagger = round(Math.min(2, Math.max(0, snap(current + dt / drag.index, fine ? 0.005 : 0.01))));
      return {...props, stagger: stagger || undefined};
    }
    const sound = soundValue(props.showSound);
    if (!sound) return props;
    const delay = round(Math.min(10, Math.max(0, snap((sound.delay ?? 0) + dt, step))));
    return {...props, showSound: soundProp({...sound, delay})};
  });
}

// The strip -----------------------------------------------------------------------------

const labelWidth = 168;
const rowHeight = 24;

/** The keys act on the canvas (or this strip) only, so fields and lists keep theirs. */
function canvasKeys() {
  const active = document.activeElement;
  return !active || active === document.body || active.closest("[data-screen-canvas]") !== null ||
    active.closest("[data-motion-timeline]") !== null || active.closest('[role="tree"]') !== null;
}

export function AnimationTimeline({scene, timeline, editable}: {scene: ResolvedScene; timeline: ShowTimeline; editable: boolean}) {
  const t = useT(screens);
  const preview = useMotionPreview();
  const selection = useScreenEditor((state) => state.selection);
  const [clipboard, setClipboard] = useState(animationClipboard.get());
  useEffect(() => animationClipboard.subscribe(() => setClipboard(animationClipboard.get())), []);
  const barRef = useRef<HTMLDivElement>(null);
  const fits = useToolbarFits(barRef, `${preview.mode}|${!!timeline.exit}`);

  const rows = useMemo(() => {
    if (preview.mode === "exit") return [screenRow(timeline.exit, "exit", t("motion.screenExit"))].filter((row): row is Row => !!row);
    if (preview.mode === "show") return [screenRow(timeline.enter, "enter", t("motion.screenEnter")), ...showRows(timeline)].filter((row): row is Row => !!row);
    return preview.mode === "hide" ? hideRows(scene) : hoverRows(scene);
  }, [scene, timeline, preview.mode, t]);
  // A screen without an exit has nothing to show in that mode.
  useEffect(() => {
    if (preview.mode === "exit" && !timeline.exit) useMotionPreview.getState().setMode("show");
  }, [preview.mode, timeline.exit]);
  const openScreen = () => {
    useScreenEditor.getState().select([]);
    useScreenAnimationFocus.getState().focus();
  };
  const longest = rows.reduce((value, row) => Math.max(value, ...row.bars.map((bar) => Math.max(bar.end, bar.appear)), row.sound?.at ?? 0), 0);
  const span = Math.max(1, Math.ceil((Math.max(longest, preview.duration) + 0.3) * 2) / 2);
  const trackRef = useRef<HTMLDivElement>(null);
  const [trackWidth, setTrackWidth] = useState(600);
  useLayoutEffect(() => {
    const element = trackRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => entry && setTrackWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [preview.timelineOpen]);
  const pps = Math.max(20, (trackWidth - 16) / span);
  const entrance = timeline.duration;

  const play = (mode: MotionMode, scope: string[] | null) => useMotionPreview.getState().play(mode, scope);
  const toggle = () => {
    const state = useMotionPreview.getState();
    if (state.playing) state.pause();
    else if (state.active) state.resume();
    else state.play(state.mode, null);
  };
  const selectedIds = () => useScreenEditor.getState().selection;
  const copy = () => {
    const box = selectedIds().length === 1 ? scene.byId.get(selectedIds()[0]!) : undefined;
    if (box) animationClipboard.set(box.node);
  };
  const paste = () => {
    const ids = selectedIds();
    if (ids.length && animationClipboard.get()) useScreenEditor.getState().update((doc) => pasteAnimation(doc, ids));
  };

  useRegisterCommands(() => {
    const group = t("motion.cmd.group");
    return [
      {id: "screens.motion.toggle", title: t("motion.cmd.toggle"), icon: Play, shortcut: "p", group, enabled: canvasKeys, run: toggle},
      {id: "screens.motion.playSelection", title: t("motion.cmd.playSelection"), icon: RotateCcw, shortcut: "shift+p", group, enabled: canvasKeys,
        run: () => play("show", selectedIds().length ? selectedIds() : null)},
      {id: "screens.motion.playHide", title: t("motion.cmd.playHide"), shortcut: "alt+p", group, enabled: canvasKeys,
        run: () => play("hide", selectedIds().length ? selectedIds() : null)},
      {id: "screens.motion.stop", title: t("motion.cmd.stop"), icon: Square, group, enabled: () => useMotionPreview.getState().active, run: () => useMotionPreview.getState().stop()},
      {id: "screens.motion.timeline", title: t("motion.cmd.timeline"), shortcut: "alt+t", group,
        run: () => useMotionPreview.getState().setTimelineOpen(!useMotionPreview.getState().timelineOpen)},
      {id: "screens.motion.loop", title: t("motion.cmd.loop"), icon: Repeat, group, run: () => useMotionPreview.getState().setLoop(!useMotionPreview.getState().loop)},
      {id: "screens.motion.slow", title: t("motion.cmd.slow"), icon: Gauge, group, run: () => {
        const speed = useMotionPreview.getState().speed;
        useMotionPreview.getState().setSpeed(speed === 1 ? 0.5 : speed === 0.5 ? 0.25 : 1);
      }},
      {id: "screens.motion.copy", title: t("motion.cmd.copy"), icon: Copy, shortcut: "mod+alt+c", group, enabled: () => selectedIds().length === 1, run: copy},
      {id: "screens.motion.paste", title: t("motion.cmd.paste"), icon: ClipboardPaste, shortcut: "mod+alt+v", group,
        enabled: () => editable && selectedIds().length > 0 && !!animationClipboard.get(), run: paste},
    ];
  }, [t, scene, editable]);

  // Dragging bars, sounds and the playhead.
  const dragBar = (event: ReactPointerEvent, drag: Drag | undefined, select: string) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const editor = useScreenEditor.getState();
    if (!drag || !editable) {
      editor.select([select]);
      return;
    }
    event.preventDefault();
    const startX = event.clientX;
    let moved = false;
    editor.begin();
    document.body.style.cursor = drag.kind === "seconds" ? "ew-resize" : "grabbing";
    const move = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      if (!moved && Math.abs(dx) < 3) return;
      moved = true;
      useScreenEditor.getState().live((doc) => applyDrag(doc, drag, dx / pps, moveEvent.altKey));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
      if (moved) useScreenEditor.getState().end();
      else {
        useScreenEditor.getState().cancel();
        useScreenEditor.getState().select([select]);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const scrub = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const element = event.currentTarget;
    const seekTo = (clientX: number) => {
      const left = element.getBoundingClientRect().left + 8;
      useMotionPreview.getState().seek(Math.max(0, Math.min(span, (clientX - left) / pps)));
    };
    seekTo(event.clientX);
    const move = (moveEvent: PointerEvent) => seekTo(moveEvent.clientX);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const ticks: number[] = [];
  const minor = pps >= 160 ? 0.1 : pps >= 70 ? 0.25 : 0.5;
  for (let value = 0; value <= span + 1e-6; value += minor) ticks.push(Number(value.toFixed(3)));
  const showPlayhead = preview.active || preview.time > 0;
  const x = (seconds: number) => 8 + seconds * pps;

  return (
    <div data-motion-timeline className="hairline-t shrink-0 bg-surface">
      {/* Narrow: speed, loop, copy and paste fold into ⋯ (components/studio/toolbar-overflow.tsx); nothing spills over the inspector. */}
      <div ref={barRef} className="flex h-9 items-center gap-1 overflow-x-auto px-2 [scrollbar-width:none] [&>*]:shrink-0">
        <IconButton icon={preview.playing ? Pause : Play} label={preview.playing ? t("motion.pause") : t("motion.play")} shortcut="p" onClick={toggle} />
        <IconButton icon={RotateCcw} label={t("motion.replay")} shortcut="shift+p" onClick={() => play(preview.mode, null)} />
        <IconButton icon={Square} label={t("motion.cmd.stop")} disabled={!preview.active} onClick={() => preview.stop()} />
        <Segmented
          size="xs"
          className="ml-1"
          value={preview.mode}
          options={[
            {value: "show", label: t("motion.mode.show"), title: t("motion.mode.showHint")},
            {value: "hide", label: t("motion.mode.hide"), title: t("motion.mode.hideHint")},
            {value: "hover", label: t("motion.mode.hover"), title: t("motion.mode.hoverHint")},
            ...(timeline.exit ? [{value: "exit" as const, label: t("motion.mode.exit"), title: t("motion.mode.exitHint")}] : []),
          ]}
          onChange={(mode) => preview.setMode(mode)}
        />
        <span className="ml-2 font-mono text-xs text-muted-foreground tabular-nums">
          {Math.min(preview.time, preview.duration).toFixed(2)} / {preview.duration.toFixed(2)} s
        </span>
        {preview.scope && preview.active && <Pill tone="blue">{t("motion.scoped", {count: preview.scope.length})}</Pill>}
        {preview.mode === "show" && entrance > longEntrance && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span><Pill tone="warning"><TriangleAlert className="size-3" />{t("motion.long", {seconds: entrance.toFixed(1)})}</Pill></span>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-64">{t("motion.longHint")}</TooltipContent>
          </Tooltip>
        )}
        <div className="ml-auto flex items-center gap-0.5">
          {fits ? (
            <>
              <Segmented<string>
                size="xs"
                value={String(preview.speed)}
                options={[{value: "1", label: "1×"}, {value: "0.5", label: "0.5×"}, {value: "0.25", label: "0.25×"}]}
                onChange={(value) => preview.setSpeed(Number(value) as PreviewSpeed)}
              />
              <IconButton icon={Repeat} label={t("motion.cmd.loop")} active={preview.loop} onClick={() => preview.setLoop(!preview.loop)} />
              <ToolbarDivider />
              <IconButton icon={Copy} label={t("motion.cmd.copy")} shortcut="mod+alt+c" disabled={selection.length !== 1} onClick={copy} />
              <IconButton icon={ClipboardPaste} label={t("motion.cmd.paste")} shortcut="mod+alt+v" disabled={!editable || selection.length === 0 || !clipboard} onClick={paste} />
              <ToolbarDivider />
            </>
          ) : (
            <OverflowMenu>
              {([1, 0.5, 0.25] as const).map((speed) => (
                <OverflowItem key={speed} icon={Gauge} label={`${speed}×`} checked={preview.speed === speed} onSelect={() => preview.setSpeed(speed as PreviewSpeed)} />
              ))}
              <OverflowItem icon={Repeat} label={t("motion.cmd.loop")} checked={preview.loop} onSelect={() => preview.setLoop(!preview.loop)} />
              <OverflowItem icon={Copy} label={t("motion.cmd.copy")} shortcut="mod+alt+c" disabled={selection.length !== 1} onSelect={copy} />
              <OverflowItem icon={ClipboardPaste} label={t("motion.cmd.paste")} shortcut="mod+alt+v" disabled={!editable || selection.length === 0 || !clipboard} onSelect={paste} />
            </OverflowMenu>
          )}
          <IconButton icon={preview.timelineOpen ? ChevronDown : ChevronUp} label={t("motion.cmd.timeline")} shortcut="alt+t" onClick={() => preview.setTimelineOpen(!preview.timelineOpen)} />
        </div>
      </div>
      {preview.timelineOpen && (
        <div className="max-h-[13.75rem] overflow-y-auto hairline-t">
          {/* The time ruler: press or drag to scrub. */}
          <div className="sticky top-0 z-10 flex h-6 bg-surface">
            <div className="flex shrink-0 items-center px-3 text-xs text-faint-foreground" style={{width: labelWidth}}>
              {rows.length > 0 ? t("motion.rows", {count: rows.length}) : null}
            </div>
            <div ref={trackRef} className="relative min-w-0 flex-1 cursor-col-resize select-none" onPointerDown={scrub}>
              {ticks.map((value) => {
                const major = Math.abs(value * 2 - Math.round(value * 2)) < 1e-6;
                return (
                  <div key={value} className="absolute top-0 bottom-0" style={{left: x(value)}}>
                    <div className={cn("absolute bottom-0 w-px", major ? "h-2 bg-white/25" : "h-1 bg-white/12")} />
                    {major && <span className="absolute top-0.5 left-1 font-mono text-xs text-faint-foreground tabular-nums">{value}s</span>}
                  </div>
                );
              })}
              {showPlayhead && <div className="pointer-events-none absolute top-0 bottom-0 w-px bg-blue" style={{left: x(Math.min(preview.time, span))}} />}
            </div>
          </div>
          {rows.length === 0 ? (
            <p className="flex items-center gap-1 px-3 py-3 text-sm text-muted-foreground">
              {t("motion.empty.short")}
              <InfoTip label={t("motion.empty.short")}>{t(`motion.empty.${preview.mode}`)}</InfoTip>
            </p>
          ) : rows.map((row) => {
            const selected = row.screen ? selection.length === 0 : selection.includes(row.box.id);
            return (
              <div key={row.key} data-motion-row={row.label} className={cn("group flex hover:bg-white/[0.025]", selected && "bg-blue/[0.07]")} style={{height: rowHeight}}>
                <button
                  type="button"
                  onClick={() => (row.screen ? openScreen() : useScreenEditor.getState().select([row.box.id]))}
                  className={cn("flex shrink-0 items-center gap-1 truncate pr-2 text-left text-sm", selected ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
                  style={{width: labelWidth, paddingLeft: 12 + Math.min(6, row.depth) * 10}}
                  title={row.label}
                >
                  {row.screen && <Clapperboard className="size-3 shrink-0 text-blue" strokeWidth={1.75} />}
                  <span className="truncate">{row.label}</span>
                  {row.items && <span className="shrink-0 text-xs text-faint-foreground">{t("motion.items")}</span>}
                </button>
                <div className="relative min-w-0 flex-1">
                  {showPlayhead && <div className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-blue/60" style={{left: x(Math.min(preview.time, span))}} />}
                  {row.bars.map((bar, index) => <BarView key={index} bar={bar} x={x} pps={pps} selected={selected} editable={editable} screen={!!row.screen}
                    onBody={(event) => {
                      if (!row.screen) return dragBar(event, bar.body, row.box.id);
                      event.stopPropagation();
                      openScreen();
                    }} onEdge={(event) => dragBar(event, bar.edge, row.box.id)} t={t} />)}
                  {row.sound && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label={t("motion.soundAt", {seconds: row.sound.at.toFixed(2)})}
                          onPointerDown={(event) => dragBar(event, row.sound!.drag, row.box.id)}
                          className={cn("absolute top-1/2 z-20 flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-cat-audio/20 text-cat-audio ring-1 ring-cat-audio/50",
                            row.sound.drag && editable ? "cursor-grab" : "cursor-pointer")}
                          style={{left: x(row.sound.at)}}
                        >
                          <Volume2 className="size-2.5" strokeWidth={2} />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="top">{t("motion.soundAt", {seconds: row.sound.at.toFixed(2)})}</TooltipContent>
                    </Tooltip>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function BarView({bar, x, pps, selected, editable, screen, onBody, onEdge, t}: {
  bar: Bar;
  /** A screen clip's bar: tinted, and it opens the screen's Inspector. */
  screen?: boolean;
  x(seconds: number): number;
  pps: number;
  selected: boolean;
  editable: boolean;
  onBody(event: ReactPointerEvent): void;
  onEdge(event: ReactPointerEvent): void;
  t: Translate<ScreensKey>;
}) {
  const left = x(bar.start);
  const width = Math.max(0, (bar.end - bar.start) * pps);
  const lane = bar.lane;
  const laneHeight = lane ? Math.max(2, Math.min(6, 16 / lane.count)) : 14;
  const top = lane ? 4 + lane.index * Math.min(laneHeight + 1, 16 / lane.count) : (rowHeight - 14) / 2;
  // The part a parent still hides (its own clock runs, nothing is drawn).
  const hiddenWidth = Math.max(0, Math.min(bar.appear, bar.end) - bar.start) * pps;
  const title = `${bar.start.toFixed(2)}s → ${bar.end.toFixed(2)}s${bar.appear > bar.start + 0.001 ? ` · ${t("motion.gated", {seconds: (bar.appear - bar.start).toFixed(2)})}` : ""}`;
  if (width < 1) {
    // No transition: it just appears at its start.
    return (
      <div title={title} onPointerDown={onBody}
        className={cn("absolute size-2.5 -translate-x-1/2 rotate-45 rounded-[2px]", selected ? "bg-blue" : "bg-white/50", editable && bar.body ? "cursor-grab" : "cursor-pointer")}
        style={{left: x(Math.max(bar.start, bar.appear)), top: rowHeight / 2 - 5}} />
    );
  }
  const curve = Array.from({length: 17}, (_, index) => {
    const p = index / 16;
    return `${(p * 100).toFixed(1)},${(100 - Math.min(1.1, Math.max(-0.1, bar.curve ? bar.curve(p) : easeOut(bar.ease, p))) * 90 - 5).toFixed(1)}`;
  }).join(" ");
  return (
    <>
      {!lane && bar.start > 0 && (
        <div className="pointer-events-none absolute border-t border-dashed border-white/15" style={{left: x(0), width: Math.max(0, left - x(0)), top: rowHeight / 2}} />
      )}
      <div
        data-motion-bar
        title={title}
        onPointerDown={onBody}
        className={cn("absolute overflow-hidden rounded-[3px] ring-1 ring-inset", selected ? "bg-blue/35 ring-blue/70" : screen ? "bg-blue/[0.16] ring-blue/35" : "bg-white/[0.12] ring-white/20",
          editable && bar.body ? "cursor-grab active:cursor-grabbing" : "cursor-pointer")}
        style={{left, width, top, height: laneHeight}}
      >
        {hiddenWidth > 0 && <div className="absolute inset-y-0 left-0 bg-[repeating-linear-gradient(135deg,rgb(0_0_0/0.45)_0_3px,transparent_3px_6px)]" style={{width: hiddenWidth}} />}
        {!lane && (
          <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <polyline points={curve} fill="none" stroke="white" strokeOpacity={0.45} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          </svg>
        )}
        {editable && bar.edge && (
          <div onPointerDown={(event) => {
            event.stopPropagation();
            onEdge(event);
          }} data-motion-edge className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize hover:bg-white/40" />
        )}
      </div>
    </>
  );
}

