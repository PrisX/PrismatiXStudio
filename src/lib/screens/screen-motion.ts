// A screen's own animations: the document-level `animations` block (clips of
// property tracks and the state machine that plays them), which the Studio
// keeps in `scene.extra.animations` and the generator writes as the Scene's
// `animations` prop. This module reads which clips the Player plays by itself,
// recognises the simple enter/exit effects the Inspector edits, writes them
// back as valid SDK JSON, and samples a clip as the Runtime does so the
// preview composes it with the controls' own transitions.
//
// When the Player plays them (PrismatiXEngine/Engine/UI):
//   UiApplication::ApplyDocument installs every screen with autoplay on, and
//   UIAnimationController::SetLibrary then travels to the machine's entry
//   state: the entry state's clip plays whenever the screen is opened (a
//   startup screen, the title, a menu, the HUD).
//   Startup/SplashSequencePlayer: on a startup screen (player.splashes) the
//   state named by the entry's enterAnimation ("enter" when unset) plays as it
//   appears and the one named by exitAnimation ("exit") before it leaves; an
//   empty name plays nothing, and a name with no state warns (PXBOOT1104/1105).
//   Nothing else plays a clip by itself: other states wait for a behaviour
//   graph or an `animation.travel` action.
// How a clip plays (Animation.cpp AnimationPlayer):
//   a track sets its node's property outright (opacity replaces the authored
//   opacity, scale/translation/pivot are vectors); between two keys the value
//   is interpolated with the *second* key's easing (quad in/out/in-out,
//   linear, step holds the first), clamped to 0..1; a discrete key holds; the
//   last values stay when the clip ends.
// How the property composes (Control::Draw): alpha = opacity × the show fade,
// multiplied down the tree; the transform turns scale/rotation about the pivot
// (the layout pivot), grows the transition about the centre, then adds the
// translation and the slide.
//
// No React or app imports: node can run this in tests.

import {record, str, walk, type JsonValue, type StudioDocument, type StudioNode} from "./model.ts";

export type ClipEase = "linear" | "easeIn" | "easeOut" | "easeInOut" | "step" | "easeOutCubic" | "easeOutQuint" | "easeOutExpo";
/** The curves the Inspector offers (step is kept when read, never offered); the stronger ease-outs since engine 09c704be. */
export const clipEases: readonly ClipEase[] = ["easeOut", "easeOutCubic", "easeOutQuint", "easeOutExpo", "linear", "easeIn", "easeInOut"];

/** Animation.cpp EaseValue. */
export function clipEase(ease: ClipEase, value: number): number {
  const t = Math.min(1, Math.max(0, value));
  switch (ease) {
    case "easeIn": return t * t;
    case "easeOut": return t * (2 - t);
    case "easeInOut": return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
    case "easeOutCubic": return 1 - (1 - t) ** 3;
    case "easeOutQuint": return 1 - (1 - t) ** 5;
    case "easeOutExpo": return t >= 1 ? 1 : 1 - 2 ** (-10 * t);
    case "step": return 0;
    default: return t;
  }
}

export interface ClipKey {
  id: string;
  time: number;
  value: JsonValue;
  easing: ClipEase;
  interpolation: "linear" | "discrete";
}

export interface ClipTrack {
  id: string;
  /** The canonical id of the node it animates. */
  nodeId: string;
  property: string;
  keys: ClipKey[];
}

export interface Clip {
  id: string;
  name: string;
  duration: number;
  loop: boolean;
  tracks: ClipTrack[];
}

export interface ClipState {
  id: string;
  name: string;
  clipId: string;
}

export interface ScreenAnimations {
  clips: Clip[];
  states: ClipState[];
  entry: string;
}

const easeNames = new Set<string>(["linear", "easeIn", "easeOut", "easeInOut", "step", "easeOutCubic", "easeOutQuint", "easeOutExpo"]);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

function readClip(value: JsonValue): Clip | null {
  const raw = record(value);
  if (!raw || !str(raw.id) || !str(raw.name)) return null;
  const tracks: ClipTrack[] = [];
  for (const item of Array.isArray(raw.tracks) ? raw.tracks : []) {
    const track = record(item);
    if (!track || !str(track.nodeId) || !str(track.property)) continue;
    const keys: ClipKey[] = [];
    for (const entry of Array.isArray(track.keys) ? track.keys : []) {
      const key = record(entry);
      if (!key || !finite(key.time) || key.value === undefined) continue;
      keys.push({
        id: str(key.id) ?? "", time: key.time, value: key.value,
        easing: easeNames.has(str(key.easing) ?? "") ? key.easing as ClipEase : "linear",
        interpolation: key.interpolation === "discrete" ? "discrete" : "linear",
      });
    }
    tracks.push({id: str(track.id) ?? "", nodeId: track.nodeId as string, property: track.property as string, keys});
  }
  return {id: raw.id as string, name: raw.name as string, duration: finite(raw.duration) ? Math.max(0, raw.duration) : 0, loop: raw.loop === true, tracks};
}

/** The screen's clips and states as the Player reads them, or null without an animations block. */
export function readAnimations(doc: StudioDocument): ScreenAnimations | null {
  const block = record(doc.scene.extra?.animations);
  if (!block) return null;
  const clips = (Array.isArray(block.clips) ? block.clips : []).map(readClip).filter((clip): clip is Clip => clip !== null);
  const machine = record(block.stateMachine) ?? {};
  const states: ClipState[] = [];
  for (const item of Array.isArray(machine.states) ? machine.states : []) {
    const state = record(item);
    if (state && str(state.id) && str(state.name) && str(state.clipId)) states.push({id: state.id as string, name: state.name as string, clipId: state.clipId as string});
  }
  return {clips, states, entry: str(machine.entryStateId) ?? ""};
}

// Which clips play by themselves ------------------------------------------------------

/** How the Player shows this screen: as a startup screen (player.splashes) or not. */
export interface PlaybackContext {
  /** The entry's enterAnimation/exitAnimation state names ("" plays nothing). */
  splash?: {enter: string; exit: string};
}

const normalPath = (path: string) => path.replaceAll("\\", "/").replace(/^\.\//u, "");

/** The `player.splashes` entry that shows one of `sources` (project-relative), with its index. */
export function splashEntryFor(settings: Record<string, unknown> | undefined, sources: string[]): {index: number; entry: Record<string, unknown>} | null {
  const list = Array.isArray(settings?.["player.splashes"]) ? settings["player.splashes"] as unknown[] : [];
  const wanted = new Set(sources.map(normalPath));
  const index = list.findIndex((item) => {
    const scene = record(item as JsonValue)?.scene;
    return typeof scene === "string" && wanted.has(normalPath(scene));
  });
  return index < 0 ? null : {index, entry: list[index] as Record<string, unknown>};
}

/** A `player.splashes` entry's names, with the Player's defaults. */
export function splashNames(entry: Record<string, unknown> | undefined): {enter: string; exit: string} | undefined {
  if (!entry) return undefined;
  return {
    enter: typeof entry.enterAnimation === "string" ? entry.enterAnimation : "enter",
    exit: typeof entry.exitAnimation === "string" ? entry.exitAnimation : "exit",
  };
}

export type ClipRole =
  /** Plays as the screen appears (a startup screen's enter, or the entry state). */
  | "enter"
  /** Plays before a startup screen leaves. */
  | "exit"
  /** The entry state of a startup screen that names another enter state: plays on load, then gives way. */
  | "load"
  /** A state only a behaviour graph or an action travels to. */
  | "manual"
  /** No state plays it. */
  | "unused";

export interface ScreenClip {
  clip: Clip;
  role: ClipRole;
  /** The states that play it. */
  states: ClipState[];
  /** The state the Player plays it through (the enter or exit state). */
  trigger?: ClipState;
}

export interface ScreenClips {
  enter?: ScreenClip;
  exit?: ScreenClip;
  /** Every other clip except the no-op rest clip the entry may point at. */
  others: ScreenClip[];
}

/** A clip that changes nothing: the entry state's stand-in when the screen has no enter animation. */
export function isRestClip(clip: Clip): boolean {
  return clip.tracks.length === 0;
}

export function screenClips(animations: ScreenAnimations | null, context: PlaybackContext): ScreenClips {
  const result: ScreenClips = {others: []};
  if (!animations) return result;
  const clipOf = (state: ClipState | undefined) => (state ? animations.clips.find((clip) => clip.id === state.clipId) : undefined);
  const statesOf = (clip: Clip) => animations.states.filter((state) => state.clipId === clip.id);
  const entryState = animations.states.find((state) => state.id === animations.entry);
  let enterState: ClipState | undefined;
  let exitState: ClipState | undefined;
  if (context.splash) {
    enterState = context.splash.enter ? animations.states.find((state) => state.name === context.splash!.enter) : undefined;
    exitState = context.splash.exit ? animations.states.find((state) => state.name === context.splash!.exit) : undefined;
  } else enterState = entryState;
  const enterClip = clipOf(enterState);
  if (enterClip && !isRestClip(enterClip)) result.enter = {clip: enterClip, role: "enter", states: statesOf(enterClip), trigger: enterState};
  const exitClip = clipOf(exitState);
  if (exitClip && exitClip !== enterClip) result.exit = {clip: exitClip, role: "exit", states: statesOf(exitClip), trigger: exitState};
  for (const clip of animations.clips) {
    if (clip === result.enter?.clip || clip === result.exit?.clip) continue;
    const states = statesOf(clip);
    if (isRestClip(clip) && (states.length === 0 || states.every((state) => state === entryState || state.name === "rest"))) continue;
    const role: ClipRole = states.length === 0 ? "unused" : entryState && states.includes(entryState) ? (context.splash ? "load" : "enter") : "manual";
    result.others.push({clip, role, states});
  }
  return result;
}

// The simple effects -------------------------------------------------------------------

export type EffectKind = "fade" | "zoom" | "slide";
export const effectKinds: readonly EffectKind[] = ["fade", "zoom", "slide"];
export type Direction = "up" | "down" | "left" | "right";
export const directions: readonly Direction[] = ["up", "down", "left", "right"];
export type Phase = "enter" | "exit";

export interface ScreenEffect {
  kind: EffectKind;
  seconds: number;
  ease: ClipEase;
  /** The Studio id of the node it animates. */
  target: string;
  /** zoom: the size it grows from (enter) or shrinks to (exit), 1 = its own size. */
  scale: number;
  /** slide: how far it travels, in game pixels, and which way. */
  distance: number;
  direction: Direction;
}

export const effectDefaults = {seconds: {enter: 0.6, exit: 0.5}, ease: {enter: "easeOut", exit: "easeIn"}, scale: 0.92, distance: 48} as const;

export function defaultEffect(phase: Phase, kind: EffectKind, target: string, from?: Partial<ScreenEffect>): ScreenEffect {
  return {
    kind, target,
    seconds: from?.seconds ?? effectDefaults.seconds[phase],
    ease: from?.ease ?? effectDefaults.ease[phase],
    scale: from?.scale ?? effectDefaults.scale,
    distance: from?.distance ?? effectDefaults.distance,
    direction: from?.direction ?? "up",
  };
}

const restName = /^rest\d*$/u;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** The node's canonical id when it authors one (the id clips and behaviours refer to). */
export function canonicalId(node: StudioNode): string | undefined {
  const id = str(node.props.id);
  return id && uuidPattern.test(id) ? id : undefined;
}

/** Studio node by canonical id. */
export function nodeByCanonicalId(doc: StudioDocument, id: string): StudioNode | undefined {
  let found: StudioNode | undefined;
  walk(doc.nodes, (node) => {
    if (found) return false;
    if (str(node.props.id) === id) found = node;
  });
  return found;
}

function vec(value: JsonValue | undefined): [number, number] | undefined {
  const raw = record(value);
  if (!raw || raw.type !== "vec2" || !finite(raw.x) || !finite(raw.y)) return undefined;
  return [raw.x, raw.y];
}

const vec2 = (x: number, y: number): JsonValue => ({type: "vec2", x, y});
const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;

/** The slide offset a direction means: where an enter comes from, where an exit goes. */
function slideOffset(effect: Pick<ScreenEffect, "distance" | "direction">, phase: Phase): [number, number] {
  const d = effect.distance;
  const toward: Record<Direction, [number, number]> = {up: [0, -d], down: [0, d], left: [-d, 0], right: [d, 0]};
  const [x, y] = toward[effect.direction];
  // Moving up into place starts below it; moving up out of place ends above it.
  return phase === "enter" ? [-x || 0, -y || 0] : [x, y];
}

/** The effect a clip reads as, or null for anything else (shown as custom, never rewritten). */
export function effectOfClip(doc: StudioDocument, clip: Clip, phase: Phase): ScreenEffect | null {
  if (clip.loop || clip.tracks.length === 0 || clip.duration <= 0) return null;
  const nodeId = clip.tracks[0]!.nodeId;
  if (clip.tracks.some((track) => track.nodeId !== nodeId)) return null;
  const node = nodeByCanonicalId(doc, nodeId);
  if (!node) return null;
  const byProperty = new Map(clip.tracks.map((track) => [track.property, track]));
  if (byProperty.size !== clip.tracks.length) return null;
  const opacity = byProperty.get("opacity");
  if (!opacity) return null;
  // Every changing track goes from the start to the end in one segment with one curve.
  const ease = opacity.keys[1]?.easing;
  const span = (track: ClipTrack) => track.keys.length === 2 && near(track.keys[0]!.time, 0) && near(track.keys[1]!.time, clip.duration) &&
    track.keys.every((key) => key.interpolation === "linear") && track.keys[1]!.easing === ease;
  if (!ease || ease === "step" || !span(opacity)) return null;
  const [from, to] = opacity.keys.map((key) => key.value);
  if (typeof from !== "number" || typeof to !== "number" || !near(from, phase === "enter" ? 0 : 1) || !near(to, phase === "enter" ? 1 : 0)) return null;
  const effect = defaultEffect(phase, "fade", node.id, {seconds: clip.duration, ease});
  const scale = byProperty.get("scale");
  const translation = byProperty.get("translation");
  const pivot = byProperty.get("pivot");
  const known = 1 + (scale ? 1 : 0) + (translation ? 1 : 0) + (pivot ? 1 : 0);
  if (known !== clip.tracks.length || (scale && translation)) return null;
  if (scale) {
    if (!span(scale)) return null;
    const [a, b] = scale.keys.map((key) => vec(key.value));
    const rest = phase === "enter" ? b : a;
    const moved = phase === "enter" ? a : b;
    if (!rest || !moved || !near(rest[0], 1) || !near(rest[1], 1) || !near(moved[0], moved[1]) || near(moved[0], 1)) return null;
    // The zoom turns about the centre: one key holds the pivot there.
    const centre = pivot?.keys.length === 1 ? vec(pivot.keys[0]!.value) : undefined;
    if (!centre || !near(centre[0], 0.5) || !near(centre[1], 0.5)) return null;
    return {...effect, kind: "zoom", scale: moved[0]};
  }
  if (pivot) return null;
  if (translation) {
    if (!span(translation)) return null;
    const [a, b] = translation.keys.map((key) => vec(key.value));
    const rest = phase === "enter" ? b : a;
    const moved = phase === "enter" ? a : b;
    if (!rest || !moved || !near(rest[0], 0) || !near(rest[1], 0) || (moved[0] !== 0 && moved[1] !== 0) || (moved[0] === 0 && moved[1] === 0)) return null;
    const distance = Math.abs(moved[0] || moved[1]);
    // An enter from below travels up; an exit towards below travels down.
    const sign = phase === "enter" ? -1 : 1;
    const direction: Direction = moved[0] !== 0 ? (moved[0] * sign > 0 ? "right" : "left") : (moved[1] * sign > 0 ? "down" : "up");
    return {...effect, kind: "slide", distance, direction};
  }
  return effect;
}

export type NewId = () => string;
export const randomId: NewId = () => crypto.randomUUID();

/** The clip an effect plays on `target` (a canonical id), keeping the ids of `existing` where it can. */
export function effectClip(effect: ScreenEffect, phase: Phase, target: string, existing: {id: string; name: string} & Partial<Pick<Clip, "tracks">>, newId: NewId = randomId): Clip {
  const d = Math.max(0, effect.seconds);
  const enter = phase === "enter";
  const track = (property: string, values: JsonValue[], times: number[] = [0, d]): ClipTrack => {
    const previous = existing.tracks?.find((item) => item.property === property && item.nodeId === target) ?? existing.tracks?.find((item) => item.property === property);
    return {
      id: previous?.id || newId(), nodeId: target, property,
      keys: values.map((value, index) => ({
        id: previous?.keys[index]?.id || newId(), time: times[index]!, value,
        // The second key's curve is the one the Player plays; the first carries the same for readers.
        easing: effect.ease, interpolation: "linear" as const,
      })),
    };
  };
  const tracks = [track("opacity", enter ? [0, 1] : [1, 0])];
  if (effect.kind === "zoom") {
    tracks.push(track("scale", enter ? [vec2(effect.scale, effect.scale), vec2(1, 1)] : [vec2(1, 1), vec2(effect.scale, effect.scale)]));
    tracks.push(track("pivot", [vec2(0.5, 0.5)], [0]));
  } else if (effect.kind === "slide") {
    const [x, y] = slideOffset(effect, phase);
    tracks.push(track("translation", enter ? [vec2(x, y), vec2(0, 0)] : [vec2(0, 0), vec2(x, y)]));
  }
  return {id: existing.id, name: existing.name, duration: d, loop: false, tracks};
}

// Writing the block ---------------------------------------------------------------------

function clipJson(clip: Clip): JsonValue {
  return {
    id: clip.id, name: clip.name, duration: clip.duration, loop: clip.loop,
    tracks: clip.tracks.map((track) => ({
      id: track.id, nodeId: track.nodeId, property: track.property,
      keys: track.keys.map((key) => ({id: key.id, time: key.time, value: key.value, easing: key.easing, interpolation: key.interpolation})),
    })),
  };
}

function uniqueName(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let index = 2; ; index += 1) if (!used.has(`${base}${index}`)) return `${base}${index}`;
}

/** Gives `node` a canonical id when it has none, so a clip can target it. */
function withCanonicalId(doc: StudioDocument, nodeId: string, newId: NewId): {doc: StudioDocument; id: string | undefined} {
  let assigned: string | undefined;
  const visit = (nodes: StudioNode[]): StudioNode[] => {
    let changed = false;
    const next = nodes.map((node) => {
      if (node.id === nodeId) {
        assigned = canonicalId(node);
        if (assigned) return node;
        assigned = newId();
        changed = true;
        return {...node, props: {...node.props, id: assigned}};
      }
      const children = visit(node.children);
      if (children === node.children) return node;
      changed = true;
      return {...node, children};
    });
    return changed ? next : nodes;
  };
  const nodes = visit(doc.nodes);
  return {doc: nodes === doc.nodes ? doc : {...doc, nodes}, id: assigned};
}

/**
 * Sets (or with null removes) the screen's enter or exit effect. Clip, track,
 * key and state ids are kept; other clips, states, parameters and transitions
 * are left as they are. The entry state stays valid: when the enter clip goes
 * and other states remain, a no-op `rest` state takes its place, and when no
 * animation is left the block goes.
 */
export function setScreenEffect(doc: StudioDocument, phase: Phase, effect: ScreenEffect | null, context: PlaybackContext, newId: NewId = randomId): StudioDocument {
  const raw = record(doc.scene.extra?.animations);
  const block: Record<string, JsonValue> = raw ? structuredClone(raw) : {};
  const machineRaw = record(block.stateMachine);
  const machine: Record<string, JsonValue> = machineRaw ? {...machineRaw} : {};
  let clips = (Array.isArray(block.clips) ? block.clips : []).filter((item) => record(item)) as Record<string, JsonValue>[];
  let states = (Array.isArray(machine.states) ? machine.states : []).filter((item) => record(item)) as Record<string, JsonValue>[];
  let entry = str(machine.entryStateId) ?? "";
  const current = readAnimations(doc);
  const roles = screenClips(current, context);
  const role = phase === "enter" ? roles.enter : roles.exit;
  const isRest = (clip: JsonValue) => {
    const parsed = readClip(clip);
    return !!parsed && isRestClip(parsed);
  };
  const stateName = phase === "enter" ? context.splash?.enter || "enter" : context.splash?.exit || "exit";

  if (!effect) {
    if (!role?.trigger) return doc;
    // The state that plays it goes; its clip goes with the last state using it.
    states = states.filter((state) => state.id !== role.trigger!.id);
    if (!states.some((state) => state.clipId === role.clip.id)) clips = clips.filter((clip) => clip.id !== role.clip.id);
  } else {
    const placed = withCanonicalId(doc, effect.target, newId);
    doc = placed.doc;
    if (!placed.id) return doc;
    let state = states.find((item) => item.id === (role?.trigger?.id ?? "")) ?? states.find((item) => item.name === stateName);
    let clip = state ? clips.find((item) => item.id === state!.clipId) : undefined;
    const shared = clip && states.filter((item) => item.clipId === clip!.id).length > 1;
    if (!clip || shared || isRest(clip)) {
      // A clip of its own (another state's, or the no-op rest clip, stays as it is).
      clip = {id: newId(), name: uniqueName(stateName, clips.map((item) => str(item.name) ?? "")), duration: 0, loop: false, tracks: []};
      clips = [...clips, clip];
    }
    const next = effectClip(effect, phase, placed.id, readClip(clip) ?? {id: clip.id as string, name: clip.name as string}, newId);
    clips = clips.map((item) => (item === clip ? {...item, ...(clipJson(next) as Record<string, JsonValue>)} : item));
    if (!state) {
      state = {id: newId(), name: uniqueName(stateName, states.map((item) => str(item.name) ?? "")), clipId: clip.id as string, position: {x: 240 * states.length, y: 0}};
      states = [...states, state];
    } else if (state.clipId !== clip.id) {
      const id = state.id;
      states = states.map((item) => (item.id === id ? {...item, clipId: clip!.id as string} : item));
    }
    // The enter is what the screen plays on load.
    const entryState = states.find((item) => item.id === entry);
    const entryClip = entryState ? clips.find((item) => item.id === entryState.clipId) : undefined;
    if (phase === "enter" && (!context.splash || !entryState || (entryClip && isRest(entryClip)))) entry = state.id as string;
  }

  // Rest stand-ins are only needed for the entry, and only while something else remains.
  // (Only the ones this module makes: an author's own empty clips stay.)
  const restClip = (clip: Record<string, JsonValue>) => restName.test(str(clip.name) ?? "") && isRest(clip);
  const restState = (state: Record<string, JsonValue>) => {
    const clip = clips.find((item) => item.id === state.clipId);
    return restName.test(str(state.name) ?? "") && !!clip && restClip(clip);
  };
  if (states.every(restState) && clips.every(restClip)) {
    const extra = {...(doc.scene.extra ?? {})};
    delete extra.animations;
    return {...doc, scene: {...doc.scene, extra: Object.keys(extra).length > 0 ? extra : undefined}};
  }
  if (!states.some((state) => state.id === entry)) {
    let rest = states.find(restState);
    if (!rest) {
      const clip = {id: newId(), name: uniqueName("rest", clips.map((item) => str(item.name) ?? "")), duration: 0, loop: false, tracks: []};
      clips = [...clips, clip];
      rest = {id: newId(), name: uniqueName("rest", states.map((item) => str(item.name) ?? "")), clipId: clip.id, position: {x: 240 * states.length, y: 0}};
      states = [...states, rest];
    }
    entry = rest.id as string;
  }
  states = states.filter((state) => state.id === entry || !restState(state));
  clips = clips.filter((clip) => !restClip(clip) || states.some((state) => state.clipId === clip.id));
  // Transitions into a removed state would not load.
  const ids = new Set(states.map((state) => state.id as string));
  const transitions = (Array.isArray(machine.transitions) ? machine.transitions : []).filter((item) => {
    const transition = record(item);
    const to = str(transition?.toStateId);
    const from = str(transition?.fromStateId);
    return !to || ids.has(to) && (!from || ids.has(from));
  });
  const nextBlock: Record<string, JsonValue> = {
    ...block,
    clips,
    stateMachine: {...machine, entryStateId: entry, parameters: Array.isArray(machine.parameters) ? machine.parameters : [], states, transitions},
  };
  return {...doc, scene: {...doc.scene, extra: {...(doc.scene.extra ?? {}), animations: nextBlock}}};
}

/**
 * What a startup screen's `player.splashes` entry should name so the Player
 * plays this document's enter and exit (and warns about nothing): a state that
 * exists, the default, or "" for none. Returns the entry unchanged when it
 * already does.
 */
export function reconcileSplashEntry<T extends Record<string, unknown>>(entry: T, doc: StudioDocument): T {
  const states = readAnimations(doc)?.states ?? [];
  const has = (name: string) => states.some((state) => state.name === name);
  const next: Record<string, unknown> = {...entry};
  for (const [key, fallback] of [["enterAnimation", "enter"], ["exitAnimation", "exit"]] as const) {
    const named = typeof entry[key] === "string" ? entry[key] as string : fallback;
    if (named && has(named)) continue;
    if (has(fallback)) delete next[key];
    else next[key] = "";
  }
  const same = Object.keys(next).length === Object.keys(entry).length && Object.keys(next).every((key) => next[key] === entry[key]);
  return same ? entry : next as T;
}

// Playing a clip ------------------------------------------------------------------------

/** The properties a clip sets on one node at a moment. */
export interface ClipValues {
  opacity?: number;
  scale?: [number, number];
  translation?: [number, number];
  rotation?: number;
  pivot?: [number, number];
}

function sampleTrack(track: ClipTrack, time: number): JsonValue | undefined {
  const keys = track.keys;
  if (keys.length === 0) return undefined;
  if (time <= keys[0]!.time) return keys[0]!.value;
  if (time >= keys[keys.length - 1]!.time) return keys[keys.length - 1]!.value;
  const right = keys.findIndex((key) => time < key.time);
  const a = keys[right - 1]!;
  const b = keys[right]!;
  if (a.interpolation === "discrete" || b.interpolation === "discrete") return a.value;
  const span = b.time - a.time;
  const t = Math.min(1, Math.max(0, clipEase(b.easing, span > 0 ? (time - a.time) / span : 1)));
  if (typeof a.value === "number" && typeof b.value === "number") return a.value + (b.value - a.value) * t;
  const from = vec(a.value);
  const to = vec(b.value);
  if (from && to) return vec2(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t);
  return t < 1 ? a.value : b.value;
}

/** Every node's values `time` seconds into the clip (looping clips wrap; others hold their end). */
export function sampleClip(clip: Clip, time: number): Map<string, ClipValues> {
  const at = clip.loop && clip.duration > 0 ? ((time % clip.duration) + clip.duration) % clip.duration : Math.min(Math.max(0, time), clip.duration);
  const result = new Map<string, ClipValues>();
  for (const track of clip.tracks) {
    const value = sampleTrack(track, at);
    if (value === undefined) continue;
    const values = result.get(track.nodeId) ?? {};
    if (track.property === "opacity" && finite(value)) values.opacity = Math.min(1, Math.max(0, value));
    else if (track.property === "rotation" && finite(value)) values.rotation = value;
    else if (track.property === "scale" || track.property === "translation" || track.property === "pivot") {
      const pairValue = vec(value);
      if (pairValue) values[track.property] = pairValue;
    } else continue;
    result.set(track.nodeId, values);
  }
  return result;
}

/** One track as people read it: what it changes, from what to what. */
export interface TrackSummary {
  nodeId: string;
  property: string;
  from: string;
  to: string;
  keys: number;
}

function show(value: JsonValue | undefined): string {
  if (typeof value === "number") return String(Number(value.toFixed(3)));
  const pairValue = vec(value);
  if (pairValue) return `${Number(pairValue[0].toFixed(3))}, ${Number(pairValue[1].toFixed(3))}`;
  const raw = record(value);
  if (raw && typeof raw.value === "string") return raw.value;
  return typeof value === "string" ? value : JSON.stringify(value);
}

export function trackSummaries(clip: Clip): TrackSummary[] {
  return clip.tracks.map((track) => ({
    nodeId: track.nodeId, property: track.property, keys: track.keys.length,
    from: show(track.keys[0]?.value), to: show(track.keys[track.keys.length - 1]?.value),
  }));
}

/** The pair for a slide offset a direction means (for previews and labels). */
export function effectOffset(effect: ScreenEffect, phase: Phase): [number, number] {
  return slideOffset(effect, phase);
}

