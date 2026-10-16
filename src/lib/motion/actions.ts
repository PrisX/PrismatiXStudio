import {actionEase, ease} from "./easing.ts";

// Story stage effects replayed exactly as the engine plays them:
// actor action presets (Engine/VN/Runtime/ActorAction.cpp), the Artemis quake
// and the simple decaying shake (Stage.cpp), coloured flashes, the
// show/hide approach and [move] tweens.

export interface ActorPose {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  /** Vertical scale relative to `scale` (wiggle stretches in anti-phase). */
  scaleY: number;
}

export const restPose: ActorPose = {x: 0, y: 0, scale: 1, rotation: 0, scaleY: 1};

type Channel = "x" | "y" | "scale" | "scaleXY" | "rotation";
type Shape = "out" | "swing" | "sequence" | "dip" | "wobble";

export interface ActionPreset {
  name: string;
  channel: Channel;
  size: number;
  timeMs: number;
  ease: string;
  shape: Shape;
  sequence?: [number, number][];
  absoluteSecond?: boolean;
}

export const actionPresets: ActionPreset[] = [
  {name: "hop", channel: "y", size: -15, timeMs: 120, ease: "out", shape: "out"},
  {name: "jump", channel: "y", size: -20, timeMs: 300, ease: "out", shape: "out"},
  {name: "startle", channel: "scale", size: 110, timeMs: 80, ease: "linear", shape: "out"},
  {name: "yawn", channel: "y", size: -12, timeMs: 800, ease: "inout", shape: "sequence", sequence: [[1, 1], [1 / 0.66, 2], [0, 1]]},
  {name: "bow", channel: "y", size: 20, timeMs: 600, ease: "inout", shape: "sequence", sequence: [[1, 1], [0.95, 0.75], [0, 0.75]]},
  {name: "nod", channel: "y", size: 10, timeMs: 120, ease: "out", shape: "sequence", sequence: [[1, 1], [5, 0.5], [0, 0.5]], absoluteSecond: true},
  {name: "nods", channel: "y", size: 12, timeMs: 100, ease: "out", shape: "sequence", sequence: [[1, 1], [0, 1], [1, 1], [0, 1]]},
  {name: "tremble", channel: "y", size: 8, timeMs: 50, ease: "linear", shape: "sequence",
    sequence: [[1, 1], [-1, 1], [1, 1], [-1, 1], [0.75, 1], [-0.75, 1], [0.75, 1], [-0.75, 1], [0, 1]]},
  {name: "shake-head", channel: "x", size: 12, timeMs: 120, ease: "out", shape: "swing"},
  {name: "sway", channel: "rotation", size: 2, timeMs: 1500, ease: "inout", shape: "swing"},
  {name: "float", channel: "y", size: 10, timeMs: 2000, ease: "inout", shape: "swing"},
  {name: "wiggle", channel: "scaleXY", size: 5, timeMs: 100, ease: "linear", shape: "swing"},
  {name: "dip", channel: "y", size: 20, timeMs: 500, ease: "", shape: "dip"},
  {name: "lift", channel: "y", size: -20, timeMs: 500, ease: "", shape: "dip"},
  {name: "nudge-right", channel: "x", size: 20, timeMs: 500, ease: "", shape: "dip"},
  {name: "nudge-left", channel: "x", size: -20, timeMs: 500, ease: "", shape: "dip"},
  {name: "bob", channel: "y", size: 20, timeMs: 500, ease: "", shape: "wobble"},
  {name: "waver", channel: "x", size: 20, timeMs: 500, ease: "", shape: "wobble"},
];

export function actionPreset(name: string): ActionPreset | undefined {
  return actionPresets.find((preset) => preset.name === name);
}

/** What `size` measures for a preset. */
export function sizeUnit(preset: ActionPreset): "px" | "%" | "°" {
  return preset.channel === "rotation" ? "°" : preset.channel === "scale" || preset.channel === "scaleXY" ? "%" : "px";
}

function poseFor(channel: Channel, value: number): ActorPose {
  const pose = {...restPose};
  switch (channel) {
    case "x": pose.x = value; break;
    case "y": pose.y = value; break;
    case "scale": pose.scale = value; break;
    case "scaleXY":
      pose.scale = value;
      pose.scaleY = value > 0 ? (2 - value) / value : 1;
      break;
    case "rotation": pose.rotation = value; break;
  }
  return pose;
}

export interface ActionKey {
  duration: number;
  to: ActorPose;
  ease: string;
}

export interface ActionTrack {
  start: ActorPose;
  keys: ActionKey[];
  /** Index of the first key of the repeating body; keys.length when not looping. */
  loopFrom: number;
}

export interface ActionRequest {
  preset: string;
  /** 0 keeps the preset's size. */
  size?: number;
  /** 0 or undefined keeps the preset's segment time. */
  timeMs?: number;
  /** -1 loops forever. */
  loop?: number;
  ease?: string;
}

/** ExpandActorAction: the keys a preset plays for one request. */
export function expandAction(request: ActionRequest): ActionTrack | null {
  const preset = actionPreset(request.preset);
  const loop = request.loop ?? 1;
  const timeMs = request.timeMs ?? 0;
  if (!preset || loop === 0 || loop < -1 || loop > 1000 || timeMs < 0 || timeMs > 600_000) return null;
  const requested = request.size ?? 0;
  const size = requested === 0 ? preset.size : Math.abs(requested) * Math.sign(preset.size || 1);
  const seconds = (timeMs > 0 ? timeMs : preset.timeMs) / 1000;
  const authoredEase = request.ease ?? "";
  const keyEase = actionEase(authoredEase === "" ? preset.ease : authoredEase);
  const scale = preset.channel === "scale" || preset.channel === "scaleXY";
  const rest = scale ? 1 : 0;
  const value = (multiple: number) => {
    if (!scale) return size * multiple;
    return preset.shape === "out" ? 1 + (size / 100 - 1) * multiple : 1 + (size / 100) * multiple;
  };
  const track: ActionTrack = {start: poseFor(preset.channel, rest), keys: [], loopFrom: Number.MAX_SAFE_INTEGER};
  const key = (target: number, timeFactor: number, easeName: string) =>
    track.keys.push({duration: Math.max(0.001, seconds * timeFactor), to: poseFor(preset.channel, target), ease: easeName});
  const forever = loop === -1;
  const loops = forever ? 1 : loop;
  switch (preset.shape) {
    case "out":
      if (forever) track.loopFrom = 0;
      for (let index = 0; index < loops; index += 1) {
        key(value(1), 1, keyEase);
        key(rest, 1, keyEase);
      }
      break;
    case "sequence":
      if (forever) track.loopFrom = 0;
      for (let index = 0; index < loops; index += 1) {
        preset.sequence!.forEach(([multiple, time], step) => {
          const target = preset.absoluteSecond && step === 1 ? multiple : multiple === 0 ? rest : value(multiple);
          key(target, time, keyEase);
        });
      }
      break;
    case "swing":
      key(value(-1), 1, keyEase);
      if (forever) {
        track.loopFrom = track.keys.length;
        key(value(1), 1, keyEase);
        key(value(-1), 1, keyEase);
        break;
      }
      for (let half = 0; half < loops * 2; half += 1) key(value(half % 2 === 0 ? 1 : -1), 1, keyEase);
      key(rest, 1, keyEase);
      break;
    case "dip":
      if (forever) track.loopFrom = 0;
      for (let index = 0; index < loops; index += 1) {
        key(value(1), 0.5, authoredEase === "" ? "outQuad" : keyEase);
        key(rest, 0.5, authoredEase === "" ? "inQuad" : keyEase);
      }
      break;
    case "wobble": {
      const outEase = authoredEase === "" ? "outQuad" : keyEase;
      key(value(1), 0.25, outEase);
      key(value(-1), 0.5, outEase);
      if (forever) {
        track.loopFrom = track.keys.length;
        key(value(1), 0.5, outEase);
        key(value(-1), 0.5, outEase);
        break;
      }
      for (let index = 1; index < loops; index += 1) {
        key(value(1), 0.5, outEase);
        key(value(-1), 0.5, outEase);
      }
      key(rest, 0.25, outEase);
      break;
    }
  }
  if (track.loopFrom > track.keys.length) track.loopFrom = track.keys.length;
  return track;
}

export function trackDuration(track: ActionTrack): number {
  return track.keys.reduce((total, key) => total + key.duration, 0);
}

/** SampleActorAction. */
export function sampleAction(track: ActionTrack, elapsed: number): {pose: ActorPose; finished: boolean} {
  if (track.keys.length === 0) return {pose: track.start, finished: true};
  let total = 0;
  let loopStart = 0;
  track.keys.forEach((key, index) => {
    if (index === track.loopFrom) loopStart = total;
    total += key.duration;
  });
  const loops = track.loopFrom < track.keys.length;
  let time = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
  if (time >= total) {
    if (!loops) return {pose: track.keys[track.keys.length - 1]!.to, finished: true};
    const period = total - loopStart;
    time = period > 0 ? loopStart + ((time - loopStart) % period) : loopStart;
  }
  let from = track.start;
  let cursor = 0;
  for (const key of track.keys) {
    if (time < cursor + key.duration) {
      const t = (time - cursor) / key.duration;
      const eased = ease(key.ease, Math.min(1, Math.max(0, t)));
      const lerp = (a: number, b: number) => a + (b - a) * eased;
      return {
        pose: {x: lerp(from.x, key.to.x), y: lerp(from.y, key.to.y), scale: lerp(from.scale, key.to.scale),
          rotation: lerp(from.rotation, key.to.rotation), scaleY: lerp(from.scaleY, key.to.scaleY)},
        finished: false,
      };
    }
    cursor += key.duration;
    from = key.to;
  }
  return {pose: track.keys[track.keys.length - 1]!.to, finished: true};
}

/** The `[act alias stop]` return: back to rest over 150 ms. */
export function returnTrack(from: ActorPose, seconds = 0.15): ActionTrack {
  return {start: from, keys: [{duration: Math.max(0.001, seconds), to: {...restPose}, ease: "outQuad"}], loopFrom: 1};
}

/** The value that moves for a preset's channel, for plotting. */
export function channelValue(preset: ActionPreset, pose: ActorPose): number {
  switch (preset.channel) {
    case "x": return pose.x;
    case "y": return pose.y;
    case "scale":
    case "scaleXY": return pose.scale;
    case "rotation": return pose.rotation;
  }
}

/**
 * Affine transform of an action about a pivot (Stage.cpp ActionTransform):
 * images and backgrounds turn and scale about their anchor.
 */
export function actionMatrix(pose: ActorPose, pivotX: number, pivotY: number): [number, number, number, number, number, number] {
  const radians = (pose.rotation * Math.PI) / 180;
  const scaleY = pose.scale * pose.scaleY;
  const a = Math.cos(radians) * pose.scale;
  const b = Math.sin(radians) * pose.scale;
  const c = -Math.sin(radians) * scaleY;
  const d = Math.cos(radians) * scaleY;
  return [a, b, c, d, pivotX + pose.x - (a * pivotX + c * pivotY), pivotY + pose.y - (b * pivotX + d * pivotY)];
}

// Shake ----------------------------------------------------------------------------

export interface QuakeCurve {
  axis: "h" | "v" | "r";
  amplitude: number;
  swingSeconds: number;
  count: number;
}

function quakeKeys(curve: QuakeCurve, doubled: boolean): number[] {
  const keys = [-curve.amplitude];
  let size = curve.amplitude;
  let sign = 1;
  for (let swing = 0; swing < curve.count; swing += 1) {
    let value = Math.ceil(size * sign);
    if (value === 0) value = 1;
    keys.push(value);
    if (doubled) keys.push(-value);
    sign = -sign;
    size *= 0.85;
  }
  keys.push(0);
  return keys;
}

function sampleQuakeKeys(keys: number[], first: number, rest: number, elapsed: number): number {
  let start = 0;
  for (let index = 0; index + 1 < keys.length; index += 1) {
    const length = index === 0 ? first : rest;
    if (elapsed < start + length && length > 0) {
      const t = (elapsed - start) / length;
      const eased = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
      return keys[index]! + (keys[index + 1]! - keys[index]!) * eased;
    }
    start += length;
  }
  return 0;
}

export function quakeDuration(curve: QuakeCurve): number {
  return curve.swingSeconds * (Math.max(0, curve.count) + 0.5);
}

/** SampleQuake: the Artemis `quake` curve of `[shake ... dir=]`. */
export function sampleQuake(curve: QuakeCurve, elapsed: number): [number, number] {
  if (curve.count <= 0 || curve.swingSeconds <= 0 || elapsed < 0 || elapsed >= quakeDuration(curve)) return [0, 0];
  const swing = curve.swingSeconds;
  const single = sampleQuakeKeys(quakeKeys(curve, false), swing / 2, swing, elapsed);
  if (curve.axis === "h") return [single, 0];
  if (curve.axis === "v") return [0, single];
  return [sampleQuakeKeys(quakeKeys(curve, true), swing / 4, swing / 2, elapsed), single];
}

export interface ShakeRequest {
  durationMs: number;
  amplitude: number;
  dir?: "h" | "v" | "r";
  count?: number;
}

/**
 * Offset of a `[shake]` at `elapsed` seconds. Without dir= it is the
 * engine's decaying sine (phase advancing 55 rad/s, y at 1.3x the rate and
 * 0.6x the size); with dir= it follows the quake curve.
 */
export function sampleShake(request: ShakeRequest, elapsed: number): [number, number] {
  const duration = Math.max(0, request.durationMs / 1000);
  if (elapsed < 0 || elapsed >= duration) return [0, 0];
  if (request.dir) {
    const count = Math.min(100, Math.max(1, request.count ?? 10));
    return sampleQuake({axis: request.dir, amplitude: request.amplitude, swingSeconds: duration / (count + 0.5), count}, elapsed);
  }
  const remaining = duration - elapsed;
  const phase = elapsed * 55;
  const amp = request.amplitude * (duration > 0 ? remaining / duration : 0);
  return [Math.sin(phase) * amp, Math.cos(phase * 1.3) * amp * 0.6];
}

// Flash ------------------------------------------------------------------------------

/** Stage::Flash: a triangle wave 0 → alpha → 0 per cycle; `durationMs` is one cycle. */
export function sampleFlash(durationMs: number, alpha: number, loop: number, elapsed: number): number {
  const half = Math.max(1, Math.floor(durationMs / 2)) / 1000;
  const total = half * 2 * Math.min(Math.max(1, loop), 50);
  if (elapsed < 0 || elapsed >= total || alpha <= 0) return 0;
  const phase = (elapsed % (half * 2)) / half;
  const level = phase < 1 ? phase : 2 - phase;
  return Math.min(1, Math.max(0, level * Math.min(1, alpha)));
}

export function flashDuration(durationMs: number, loop: number): number {
  return (Math.max(1, Math.floor(durationMs / 2)) / 1000) * 2 * Math.min(Math.max(1, loop), 50);
}

// Show, hide, move ---------------------------------------------------------------------

/** Stage `Approach` integrated continuously: value moves `rate` of the remaining gap per second. */
export function approach(from: number, to: number, rate: number, elapsed: number): number {
  return to + (from - to) * Math.exp(-rate * Math.max(0, elapsed));
}

export const showFadeRate = 6;
export const slideRate = 9;
export const slideOffset = 40;

/** Seconds until an approach is visually settled (within 1%). */
export function approachSettle(rate: number): number {
  return Math.log(100) / rate;
}

/** A `[move x= y= scale= rotate=]` tween value (default 600 ms, outCubic). */
export function sampleTween(from: number, to: number, durationMs: number, easeName: string, elapsed: number): number {
  const duration = Math.max(0, durationMs) / 1000;
  if (duration <= 0) return to;
  return from + (to - from) * ease(easeName, elapsed / duration);
}

export const slotFraction: Record<"left" | "center" | "right", number> = {left: 0.25, center: 0.5, right: 0.75};
