// What the Player draws while a screen's controls appear, hide and are
// hovered, as numbers: per control, its fade, slide, wipe and scale at any
// moment, and when each one starts and ends. The Screens preview, timeline
// and preset thumbnails all read this, so they show exactly what plays.
//
// Every formula mirrors the Runtime line for line:
//   PrismatiXEngine/Engine/UI/Control.cpp
//     Control::Update  — the show clock starts at 0 when the screen opens; a
//                        staggering parent gives each visible child
//                        `stagger * order`; the hover amount ramps linearly
//                        over hoverTransitionSeconds (0.12); "showStarted"
//                        (showSound) fires once this control and every parent
//                        have passed their delay + stagger.
//     Control::Draw    — fade 1-(1-p)² (p with linearTransition), the ease
//                        curves (quad, linear, cubic, back with c1 = 1.70158),
//                        slide = offset * (1 - eased), wipe reveal = eased
//                        clamped, grow = scale + (1 - scale) * eased about the
//                        pivot (the centre), a hide running the curve
//                        backwards, hover grow 1 + (s-1)(1-(1-a)²); a control
//                        whose own delay has not passed draws nothing, so its
//                        children wait for it.
//     Control::Draw    — (transform) scale and rotation turn about the pivot
//                        (the layout pivot), the transition grow about the
//                        centre, then the translation and the slide move it;
//                        alpha = opacity × the fade, multiplied down the tree.
//   The screen's own clips (screen-motion.ts) set opacity, scale,
//                        translation, rotation and pivot on their targets as
//                        they play: the enter clip from the moment the screen
//                        opens, alongside the controls' show transitions.
//   PrismatiXEngine/Engine/UI/VirtualizedView.cpp PresentItem — the items of
//                        a list take its itemShowTransition (when set) and its
//                        stagger, in order.
//   packages/authoring-sdk/src/jsx-ui.ts Modal — a dialog's children sit in
//                        its panel, the second of [backdrop, panel].
// The Runtime stores the alpha as a byte; the preview keeps it exact.
//
// No React or app imports: node can run this in tests.

import {num, pair, record, str, type JsonValue, type Props, type StudioNode} from "./model.ts";
import type {Box, ResolvedScene} from "./resolve.ts";
import type {Rect} from "./layout.ts";
import {canonicalId, sampleClip, type Clip, type ClipValues} from "./screen-motion.ts";

export type Ease = "quad" | "linear" | "cubic" | "back";
export const eases: readonly Ease[] = ["quad", "linear", "cubic", "back"];
export type Wipe = "none" | "left" | "right" | "up" | "down";
export const wipes: readonly Wipe[] = ["none", "left", "right", "up", "down"];
/** show: the screen opens; hide: controls are hidden; hover: the pointer rests; exit: a startup screen leaves. */
export type MotionMode = "show" | "hide" | "hover" | "exit";

/** Control::Draw's easeOut: eased progress for a show; `back` overshoots past 1. */
export function easeOut(ease: Ease, t: number): number {
  const u = 1 - t;
  switch (ease) {
    case "linear": return t;
    case "cubic": return 1 - u * u * u;
    case "back": {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * (t - 1) * (t - 1) * (t - 1) + c1 * (t - 1) * (t - 1);
    }
    default: return 1 - u * u;
  }
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

export interface TransitionSpec {
  seconds: number;
  delay: number;
  offset: [number, number];
  /** The curve the slide, wipe and scale follow (`linearTransition` turns quad into linear). */
  ease: Ease;
  wipe: Wipe;
  scale: number;
  fade: boolean;
  /** linearTransition: the fade is linear too. */
  linear: boolean;
}

/** The authored transition (`showTransition`, `itemShowTransition`...) with the Runtime's defaults and limits. */
export function transitionSpec(value: JsonValue | undefined, phase: "show" | "hide", linear = false): TransitionSpec | null {
  const raw = record(value);
  if (!raw || !finite(raw.seconds)) return null;
  const offset = pair(raw.offset);
  const object = record(raw.offset);
  // Without an offset a control slides up 8px as it shows and does not slide as it hides.
  const x = offset?.[0] ?? (finite(object?.x) ? object.x : 0);
  const y = offset?.[1] ?? (finite(object?.y) ? object.y : phase === "show" ? 8 : 0);
  const authored = eases.includes(raw.ease as Ease) ? raw.ease as Ease : "quad";
  return {
    seconds: clamp(raw.seconds, 0, 2),
    delay: phase === "show" && finite(raw.delay) ? clamp(raw.delay, 0, 10) : 0,
    offset: [clamp(x, -2000, 2000), clamp(y, -2000, 2000)],
    ease: linear && authored === "quad" ? "linear" : authored,
    wipe: wipes.includes(raw.wipe as Wipe) ? raw.wipe as Wipe : "none",
    scale: finite(raw.scale) ? clamp(raw.scale, 0, 10) : 1,
    fade: raw.fade !== false,
    linear,
  };
}

/** One control's look at a moment, relative to its rest. */
export interface Pose {
  /** Not drawn (still waiting, or gone). */
  hidden: boolean;
  /** Alpha factor from the fade. */
  alpha: number;
  dx: number;
  dy: number;
  grow: number;
  wipe: Wipe;
  /** Share of the control the wipe shows from its edge. */
  reveal: number;
}

export const restPose: Pose = {hidden: false, alpha: 1, dx: 0, dy: 0, grow: 1, wipe: "none", reveal: 1};
const hiddenPose: Pose = {...restPose, hidden: true, alpha: 0};

/** A control `shown` seconds after its show began (its delay and stagger already taken off). */
export function showPose(spec: TransitionSpec | null, shown: number): Pose {
  if (shown < 0) return hiddenPose;
  if (!spec) return restPose;
  const progress = spec.seconds > 0 ? clamp(shown / spec.seconds, 0, 1) : 1;
  const remaining = 1 - progress;
  const eased = easeOut(spec.ease, progress);
  const left = 1 - eased;
  return {
    hidden: false,
    alpha: spec.fade ? (spec.linear ? progress : 1 - remaining * remaining) : 1,
    dx: spec.offset[0] * left,
    dy: spec.offset[1] * left,
    grow: spec.scale + (1 - spec.scale) * eased,
    wipe: spec.wipe,
    reveal: clamp(eased, 0, 1),
  };
}

/** A control `elapsed` seconds into its hide; without a hide transition it is gone at once. */
export function hidePose(spec: TransitionSpec | null, elapsed: number): Pose {
  if (elapsed < 0) return restPose;
  if (!spec || spec.seconds <= 0 || elapsed >= spec.seconds) return hiddenPose;
  const gone = clamp(elapsed / spec.seconds, 0, 1);
  // A hide runs the curve backwards (ease-in).
  const travelled = 1 - easeOut(spec.ease, 1 - gone);
  return {
    hidden: false,
    alpha: spec.fade ? (spec.linear ? 1 - gone : 1 - gone * gone) : 1,
    dx: spec.offset[0] * travelled,
    dy: spec.offset[1] * travelled,
    grow: 1 + (spec.scale - 1) * travelled,
    wipe: spec.wipe,
    reveal: clamp(1 - travelled, 0, 1),
  };
}

/** The Runtime's default hoverTransitionSeconds. */
export const hoverSeconds = 0.12;
/** The hover preview: the pointer stays this long, then leaves. */
const hoverHold = 0.9;

/** Control::Update's hover amount: a linear ramp in, held, then out. */
export function hoverAmount(t: number, seconds = hoverSeconds): number {
  if (t < 0) return 0;
  if (seconds <= 0) return t < hoverHold ? 1 : 0;
  if (t < hoverHold) return Math.min(1, t / seconds);
  return Math.max(0, Math.min(1, hoverHold / seconds) - (t - hoverHold) / seconds);
}

/** Control::Draw's hover grow for an amount. */
export function hoverGrow(scale: number, amount: number): number {
  return 1 + (scale - 1) * (1 - (1 - amount) * (1 - amount));
}

// Sounds -------------------------------------------------------------------------

export interface SoundSpec {
  path?: string;
  variants?: string[];
  volume: number;
  /** Seconds after the control begins to show (show sounds only). */
  delay: number;
}

/** `showSound` / `hideSound`: a path, or {path, variants, volume, delay}. */
export function soundSpec(value: JsonValue | undefined): SoundSpec | null {
  if (typeof value === "string") return value ? {path: value, volume: 1, delay: 0} : null;
  const raw = record(value);
  if (!raw) return null;
  const path = str(raw.path) || undefined;
  const variants = Array.isArray(raw.variants) ? raw.variants.filter((item): item is string => typeof item === "string" && item !== "") : [];
  if (!path && variants.length === 0) return null;
  return {path, ...(variants.length ? {variants} : {}), volume: finite(raw.volume) ? clamp(raw.volume, 0, 1) : 1,
    delay: finite(raw.delay) ? clamp(raw.delay, 0, 10) : 0};
}

/** The file one play picks: variants replace the path, one at random. */
export function pickSound(sound: SoundSpec, random = Math.random): string | undefined {
  if (sound.variants?.length) return sound.variants[Math.floor(random() * sound.variants.length) % sound.variants.length];
  return sound.path;
}

// The screen's show timeline -----------------------------------------------------

/** When a control plays as the screen opens. */
export interface Track {
  box: Box;
  /** The transition it plays (its own, or its list's item transition). */
  spec: TransitionSpec | null;
  /** The delay a staggering parent gives it. */
  stagger: number;
  /** Its own show starts: delay + stagger. */
  start: number;
  /** It is first drawn: the latest start of it and its parents (its showSound plays then). */
  appear: number;
  /** Its show has finished. */
  end: number;
  /** A copy of an item template, or a Player-made cell. */
  item: boolean;
  /** A Player-made cell of a named list (drawn inside the list's element). */
  cell?: number;
  /** In the game at start (not visible={false}, shown under the preview data). */
  present: boolean;
}

/** A screen clip the Player plays by itself, with the boxes it moves. */
export interface ScreenClipPlay {
  clip: Clip;
  /** Boxes whose node the clip's tracks target. */
  targets: Box[];
}

export interface ShowTimeline {
  /** The screen's enter clip: plays from the moment it opens. */
  enter: ScreenClipPlay | null;
  /** A startup screen's exit clip: plays before it leaves. */
  exit: ScreenClipPlay | null;
  tracks: Track[];
  byBox: Map<Box, Track>;
  /** Player-made cells by their list's box. */
  cells: Map<Box, Track[]>;
  sounds: {at: number; sound: SoundSpec; box: Box}[];
  /** Everything has appeared and settled. */
  duration: number;
}

export function isItemsView(node: StudioNode): boolean {
  return ["ItemsGrid", "ItemsList", "ItemsPlaced"].includes(node.type) ||
    (node.type === "Grid" && node.children.length === 0) ||
    (node.type === "Control" && ["GridView", "ListView", "PlacedItemsView"].includes(str(node.props.runtimeType) ?? ""));
}

const staggerOf = (props: Props) => (finite(props.stagger) ? clamp(props.stagger, 0, 2) : 0);
const linearOf = (props: Props) => props.linearTransition === true;
const present = (box: Box) => box.shown && !box.startsHidden && !box.editorHidden;

function clipPlay(scene: ResolvedScene, clip: Clip | undefined): ScreenClipPlay | null {
  if (!clip) return null;
  const ids = new Set(clip.tracks.map((track) => track.nodeId));
  return {clip, targets: scene.boxes.filter((box) => !box.ghost && ids.has(canonicalId(box.node) ?? ""))};
}

export function buildShowTimeline(scene: ResolvedScene, screen: {enter?: Clip; exit?: Clip} = {}): ShowTimeline {
  const tracks: Track[] = [];
  const byBox = new Map<Box, Track>();
  const cells = new Map<Box, Track[]>();
  const sounds: ShowTimeline["sounds"] = [];
  // Visible children counted so far, per parent (the stagger order).
  const order = new Map<Box, number>();
  for (const box of scene.boxes) {
    const parent = box.parent;
    const parentTrack = parent ? byBox.get(parent) : undefined;
    const isPresent = present(box) && (parentTrack?.present ?? true);
    let spec = transitionSpec(box.node.props.showTransition, "show", linearOf(box.node.props));
    let stagger = 0;
    // A dialog's children are in its panel, which its stagger starts second.
    let gate = 0;
    const item = box.itemIndex !== undefined;
    if (parent) {
      if (parent.node.type === "Modal") gate = staggerOf(parent.node.props);
      else {
        const index = item ? box.itemIndex! : (order.get(parent) ?? 0);
        if (isPresent && !item) order.set(parent, index + 1);
        stagger = staggerOf(parent.node.props) * index;
      }
      if (item) {
        const itemSpec = transitionSpec(parent.node.props.itemShowTransition, "show");
        if (itemSpec) spec = itemSpec;
      }
    }
    const start = (spec?.delay ?? 0) + stagger;
    const appear = Math.max(start, gate, parentTrack?.appear ?? 0);
    const track: Track = {box, spec, stagger, start, appear, end: Math.max(appear, start + (spec?.seconds ?? 0)), item, present: isPresent};
    tracks.push(track);
    byBox.set(box, track);
    const sound = soundSpec(box.node.props.showSound);
    // Control::Update: the sound waits its own delay once the control began to show.
    if (sound && isPresent) sounds.push({at: appear + sound.delay, sound, box});
    // The Player fills a named list's cells; they play its item transition.
    if (box.cells?.length) {
      const itemSpec = transitionSpec(box.node.props.itemShowTransition, "show");
      const step = staggerOf(box.node.props);
      cells.set(box, box.cells.map((_, index) => {
        const cellStart = (itemSpec?.delay ?? 0) + step * index;
        const cellAppear = Math.max(cellStart, appear);
        return {box, spec: itemSpec, stagger: step * index, start: cellStart, appear: cellAppear,
          end: Math.max(cellAppear, cellStart + (itemSpec?.seconds ?? 0)), item: true, cell: index, present: isPresent};
      }));
    }
  }
  const enter = clipPlay(scene, screen.enter);
  let duration = enter && enter.targets.length > 0 && !enter.clip.loop ? enter.clip.duration : 0;
  for (const track of tracks) if (track.present) duration = Math.max(duration, track.end);
  for (const list of cells.values()) for (const track of list) if (track.present) duration = Math.max(duration, track.end);
  for (const item of sounds) duration = Math.max(duration, item.at);
  return {enter, exit: clipPlay(scene, screen.exit), tracks, byBox, cells, sounds, duration};
}

// Composed frames ----------------------------------------------------------------

/** (x, y) → (a·x + c·y + e, b·x + d·y + f), as Renderer2D's AffineTransform2D. */
export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export const identity: Affine = {a: 1, b: 0, c: 0, d: 1, e: 0, f: 0};

export function compose(outer: Affine, inner: Affine): Affine {
  return {
    a: outer.a * inner.a + outer.c * inner.b,
    b: outer.b * inner.a + outer.d * inner.b,
    c: outer.a * inner.c + outer.c * inner.d,
    d: outer.b * inner.c + outer.d * inner.d,
    e: outer.a * inner.e + outer.c * inner.f + outer.e,
    f: outer.b * inner.e + outer.d * inner.f + outer.f,
  };
}

export function invert(m: Affine): Affine {
  const det = m.a * m.d - m.b * m.c || 1e-9;
  return {a: m.d / det, b: -m.b / det, c: -m.c / det, d: m.a / det, e: (m.c * m.f - m.d * m.e) / det, f: (m.b * m.e - m.a * m.f) / det};
}

/** Axis-aligned bounds of a rectangle under a transform (Renderer2D::TransformBounds). */
export function transformBounds(m: Affine, rect: Rect): Rect {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [x, y] of [[rect.x, rect.y], [rect.x + rect.w, rect.y], [rect.x, rect.y + rect.h], [rect.x + rect.w, rect.y + rect.h]] as const) {
    xs.push(m.a * x + m.c * y + m.e);
    ys.push(m.b * x + m.d * y + m.f);
  }
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return {x: left, y: top, w: Math.max(...xs) - left, h: Math.max(...ys) - top};
}

function intersect(a: Rect | null, b: Rect): Rect {
  if (!a) return b;
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  return {x: left, y: top, w: Math.max(0, right - left), h: Math.max(0, bottom - top)};
}

/** Control::Draw's local transform: grow about the centre, then the slide. */
export function poseTransform(rect: Rect, pose: Pose): Affine {
  const px = rect.x + rect.w / 2;
  const py = rect.y + rect.h / 2;
  return {a: pose.grow, b: 0, c: 0, d: pose.grow, e: px - pose.grow * px + pose.dx, f: py - pose.grow * py + pose.dy};
}

/**
 * Control::Draw's whole local transform: a clip's scale and rotation about
 * the pivot (fractions of the rectangle), the transition's grow about the
 * centre, then the clip's translation and the slide.
 */
export function controlTransform(rect: Rect, pose: Pose, values: ClipValues | undefined, pivot: [number, number]): Affine {
  if (!values || (values.scale === undefined && values.rotation === undefined && values.translation === undefined)) return poseTransform(rect, pose);
  const [sx, sy] = values.scale ?? [1, 1];
  const [fx, fy] = values.pivot ?? pivot;
  const radians = ((values.rotation ?? 0) * Math.PI) / 180;
  const cs = Math.cos(radians);
  const sn = Math.sin(radians);
  const g = pose.grow;
  const px = rect.x + fx * rect.w;
  const py = rect.y + fy * rect.h;
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const [tx, ty] = values.translation ?? [0, 0];
  return {
    a: cs * sx * g, b: sn * sx * g, c: -sn * sy * g, d: cs * sy * g,
    e: cx + g * (px - (cs * sx * px - sn * sy * py) - cx) + tx + pose.dx,
    f: cy + g * (py - (sn * sx * px + cs * sy * py) - cy) + ty + pose.dy,
  };
}

/** The part of `rect` a wipe shows (Control::Draw's `shown` clip rectangle). */
export function wipeRect(rect: Rect, wipe: Wipe, reveal: number): Rect | null {
  if (wipe === "none" || reveal >= 1) return null;
  if (wipe === "left") return {...rect, w: rect.w * reveal};
  if (wipe === "right") return {...rect, x: rect.x + rect.w * (1 - reveal), w: rect.w * reveal};
  if (wipe === "up") return {...rect, h: rect.h * reveal};
  return {...rect, y: rect.y + rect.h * (1 - reveal), h: rect.h * reveal};
}

/** Clips its children like Runtime clipContent (lists clip their items). */
const clipsChildren = (node: StudioNode) => node.props.clipContent === true || node.type === "ItemsGrid" || node.type === "ItemsList";

export interface BoxFrame {
  hidden: boolean;
  /** Game pixels → game pixels, everything above included. */
  matrix: Affine;
  /** Its own pose's transform (for cells drawn inside their list). */
  local: Affine;
  /** Alpha factor from every fade above and its own. */
  alpha: number;
  /** Its own fade. */
  ownAlpha: number;
  /** Screen clip from wipes and clipping parents, or null. */
  clip: Rect | null;
  /** The preview moves it away from its rest. */
  moving: boolean;
}

export interface MotionFrame {
  boxes: Map<Box, BoxFrame>;
  cells: Map<Box, BoxFrame[]>;
}

export interface FrameRequest {
  mode: MotionMode;
  time: number;
  /** Nodes the preview plays; null for the whole screen. */
  scope: Set<string> | null;
}

/** The controls a hide preview hides: those asked about, or every one with a hide animation or sound. */
export function hides(box: Box, scope: Set<string> | null): boolean {
  if (box.ghost) return false;
  return scope ? scope.has(box.id) : box.node.props.hideTransition !== undefined || box.node.props.hideSound !== undefined;
}

function inScope(box: Box, scope: Set<string> | null): boolean {
  if (!scope) return true;
  for (let cursor: Box | null = box; cursor; cursor = cursor.parent) if (scope.has(cursor.id)) return true;
  return false;
}

/** A scoped preview plays the screen clip when a scoped control is one of its targets, inside one, or holds one. */
function clipInScope(scene: ResolvedScene, play: ScreenClipPlay, scope: Set<string> | null): boolean {
  if (!scope) return true;
  const targets = new Set(play.targets);
  if (play.targets.some((target) => inScope(target, scope))) return true;
  for (const id of scope) for (let cursor = scene.byId.get(id) ?? null; cursor; cursor = cursor.parent) if (targets.has(cursor)) return true;
  return false;
}

/** The screen clip a mode plays at `time`, by canonical node id (null: none). */
export function screenClipValues(scene: ResolvedScene, timeline: ShowTimeline, mode: MotionMode, time: number, scope: Set<string> | null): Map<string, ClipValues> | null {
  const play = mode === "show" ? timeline.enter : mode === "exit" ? timeline.exit : null;
  if (!play || play.targets.length === 0 || (mode === "show" && !clipInScope(scene, play, scope))) return null;
  return sampleClip(play.clip, time);
}

/** The node's authored opacity: what a clip's opacity replaces. */
const authoredOpacity = (box: Box) => num(record(box.node.props.style)?.opacity, 1);

/** Every control's composed look at `time` into the preview. */
export function motionFrame(scene: ResolvedScene, timeline: ShowTimeline, request: FrameRequest): MotionFrame {
  const boxes = new Map<Box, BoxFrame>();
  const cells = new Map<Box, BoxFrame[]>();
  const {mode, time, scope} = request;
  const screenClip = screenClipValues(scene, timeline, mode, time, scope);
  for (const box of scene.boxes) {
    const parent = box.parent ? boxes.get(box.parent) : undefined;
    const track = timeline.byBox.get(box);
    const scoped = inScope(box, scope);
    let pose = restPose;
    if (mode === "show") {
      // Out of the preview's scope a control rests; in it, it plays its show.
      if (scoped && track) pose = track.present ? showPose(track.spec, time - track.start) : hiddenPose;
    } else if (mode === "hide") {
      // The controls asked about hide together, from the moment they are hidden.
      if (hides(box, scope)) {
        pose = hidePose(transitionSpec(box.node.props.hideTransition, "hide", linearOf(box.node.props)), time);
      }
    } else if (mode === "hover" && scoped) {
      const scale = box.itemIndex !== undefined && box.parent && finite(box.parent.node.props.itemHoverScale)
        ? box.parent.node.props.itemHoverScale : box.node.props.hoverScale;
      // A list's items: the first one is pointed at.
      const pointed = scope ? scope.has(box.id) || (box.itemIndex === 0 && !!box.parent && scope.has(box.parent.id)) : true;
      if (pointed && finite(scale) && scale !== 1) pose = {...restPose, grow: hoverGrow(clamp(scale, 0.1, 4), hoverAmount(time))};
    }
    const hidden = (parent?.hidden ?? false) || pose.hidden;
    const values = screenClip && !box.ghost ? screenClip.get(canonicalId(box.node) ?? "") : undefined;
    const local = controlTransform(box.rect, pose, values, [box.layout.pivotX, box.layout.pivotY]);
    // A clip's opacity replaces the authored one (which the canvas already draws).
    const authored = authoredOpacity(box);
    const clipAlpha = values?.opacity === undefined ? 1 : authored > 0 ? values.opacity / authored : 1;
    const matrix = parent ? compose(parent.matrix, local) : local;
    let clip = parent?.clip ?? null;
    // The parent's clipContent, under the parent's transform.
    if (box.parent && clipsChildren(box.parent.node)) clip = intersect(clip, transformBounds(parent?.matrix ?? identity, box.parent.rect));
    const wiped = wipeRect(box.rect, pose.wipe, pose.reveal);
    if (wiped) clip = intersect(clip, transformBounds(matrix, wiped));
    const moving = pose !== restPose || values !== undefined || (parent?.moving ?? false);
    const ownAlpha = pose.alpha * clipAlpha;
    const frame: BoxFrame = {hidden, matrix, local, alpha: (parent?.alpha ?? 1) * ownAlpha, ownAlpha, clip, moving};
    boxes.set(box, frame);
    const listCells = timeline.cells.get(box);
    if (listCells && box.cells) {
      cells.set(box, listCells.map((cellTrack, index) => {
        const rect = box.cells![index]!.rect;
        let cellPose = restPose;
        if (mode === "show" && scoped) cellPose = cellTrack.present ? showPose(cellTrack.spec, time - cellTrack.start) : hiddenPose;
        else if (mode === "hover" && scoped && index === 0 && finite(box.node.props.itemHoverScale) && box.node.props.itemHoverScale !== 1) {
          cellPose = {...restPose, grow: hoverGrow(clamp(box.node.props.itemHoverScale, 0.1, 4), hoverAmount(time))};
        }
        const cellLocal = poseTransform(rect, cellPose);
        const cellWipe = wipeRect(rect, cellPose.wipe, cellPose.reveal);
        return {
          hidden: hidden || cellPose.hidden, matrix: compose(matrix, cellLocal), local: cellLocal,
          alpha: frame.alpha * cellPose.alpha, ownAlpha: cellPose.alpha,
          clip: cellWipe ? transformBounds(cellLocal, cellWipe) : null, moving: cellPose !== restPose,
        };
      }));
    }
  }
  return {boxes, cells};
}

/** How long the preview of a mode runs. */
export function motionDuration(scene: ResolvedScene, timeline: ShowTimeline, mode: MotionMode, scope: Set<string> | null): number {
  if (mode === "hover") return hoverHold + hoverSeconds + 0.2;
  if (mode === "exit") return timeline.exit && !timeline.exit.clip.loop ? timeline.exit.clip.duration : 0;
  if (mode === "hide") {
    let longest = 0;
    for (const box of scene.boxes) {
      if (!hides(box, scope)) continue;
      longest = Math.max(longest, transitionSpec(box.node.props.hideTransition, "hide")?.seconds ?? 0);
    }
    return longest;
  }
  if (!scope) return timeline.duration;
  let longest = timeline.enter && !timeline.enter.clip.loop && clipInScope(scene, timeline.enter, scope) ? timeline.enter.clip.duration : 0;
  for (const track of timeline.tracks) if (track.present && inScope(track.box, scope)) longest = Math.max(longest, track.end);
  for (const [box, list] of timeline.cells) if (inScope(box, scope)) for (const track of list) longest = Math.max(longest, track.end);
  for (const item of timeline.sounds) if (inScope(item.box, scope)) longest = Math.max(longest, item.at);
  return longest;
}

/** Sounds the preview plays: at their time into the preview. */
export function motionSounds(scene: ResolvedScene, timeline: ShowTimeline, mode: MotionMode, scope: Set<string> | null): {at: number; sound: SoundSpec; box: Box}[] {
  if (mode === "show") return timeline.sounds.filter((item) => inScope(item.box, scope));
  if (mode === "hide") {
    const result: {at: number; sound: SoundSpec; box: Box}[] = [];
    for (const box of scene.boxes) {
      if (!hides(box, scope)) continue;
      const sound = soundSpec(box.node.props.hideSound);
      if (sound) result.push({at: 0, sound, box});
    }
    return result;
  }
  return [];
}
