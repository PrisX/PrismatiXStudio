import {readParam} from "@/lib/story/edit";
import type {CommandBlock} from "@/lib/story/model";
import {positionFraction} from "@/lib/story/staging";
import {cameraAfterMove, depthValue, isCameraMove, restingCamera, type CameraState} from "@/lib/story/camera-depth";
import {expandAction, restPose, sampleAction, sampleFlash, sampleShake, type ActorPose} from "@/lib/motion/actions";
import {ease} from "@/lib/motion/easing";
import type {StageDressing, StageParticles} from "@/lib/story/stage";
import type {PerformanceStep} from "@/lib/story/performances";
import {parseStep, stepTiming, substituteParameters} from "./model";

// A performance played on the preview's sample scene, frame by frame (no
// React): the camera and depths with the engine's model (camera-depth.ts),
// a later move taking over the parts it changes from wherever the camera is
// then; shakes, flashes and actions sampled as the Stage plays them
// (lib/motion/actions.ts); tone, mask, letterbox and particles fading over
// their time. Sound effects are markers (the preview plays them as it passes).

/** Who stands on the sample stage: a name a step writes for them, where (fraction of the width), and how tall they draw. */
export interface SampleCast {
  name: string;
  at: number;
}

export interface PreviewContext {
  width: number;
  height: number;
  cast: readonly SampleCast[];
}

/** A step ready to play: its parameters filled in. */
export interface PlayedStep {
  index: number;
  at: number;
  durationMs: number;
  block: CommandBlock | null;
}

export interface PreviewFrame {
  camera: CameraState;
  /** Depth of each target: `bg`, `particles-front`/`particles-back`, a cast member's name. */
  depths: Record<string, number>;
  /** The stage's shake (px) and the message window's. */
  shake: {x: number; y: number};
  windowShake: {x: number; y: number};
  flash: {color: string; level: number} | null;
  /** Tone and mask as a cross-fade: what was there and what comes, each with its weight. */
  tones: {tone: NonNullable<StageDressing["tone"]>; weight: number}[];
  masks: {mask: NonNullable<StageDressing["mask"]>; weight: number}[];
  letterbox: {size: number; color: string} | null;
  particles: {layer: "front" | "back"; particles: StageParticles; opacity: number}[];
  /** Each cast member's action pose and where they stand (fraction of the width). */
  poses: Record<string, ActorPose>;
  positions: Record<string, number>;
}

/** The steps with the sample values in, in start order (the same start: as written). */
export function playedSteps(steps: readonly PerformanceStep[], values: Record<string, string>): PlayedStep[] {
  return steps
    .map((step, index) => {
      const command = substituteParameters(step.command, values);
      return {index, at: step.at, durationMs: stepTiming(command).durationMs, block: parseStep(command)};
    })
    .sort((a, b) => a.at - b.at || a.index - b.index);
}

const progressOf = (step: PlayedStep, t: number) => (step.durationMs <= 0 ? 1 : Math.min(1, Math.max(0, (t - step.at) / step.durationMs)));
const num = (value: string | undefined) => (value === undefined || value.trim() === "" || !Number.isFinite(Number(value)) ? undefined : Number(value));
const unit = (value: string | undefined) => {
  const parsed = num(value);
  return parsed === undefined ? undefined : Math.min(1, Math.max(0, parsed));
};
const hex = (value: string | undefined, fallback: string) => {
  const clean = (value ?? "").replace(/^#/u, "");
  return /^[0-9a-f]{6}$/iu.test(clean) ? clean : fallback;
};

interface Tween<S> {
  at: number;
  durationMs: number;
  easeName: string;
  from: S;
  to: S;
  fields: readonly (keyof S)[];
}

const cameraFields = ["x", "y", "zoom", "rotation", "focus", "blur", "sway"] as const;

function evalTweens<S extends object>(start: S, tweens: readonly Tween<S>[], t: number): S {
  const state = {...start};
  for (const tween of tweens) {
    if (tween.at > t) continue;
    const p = tween.durationMs <= 0 ? 1 : ease(tween.easeName, Math.min(1, Math.max(0, (t - tween.at) / tween.durationMs)));
    for (const field of tween.fields) {
      const from = tween.from[field] as unknown as number;
      const to = tween.to[field] as unknown as number;
      (state as Record<keyof S, unknown>)[field] = from + (to - from) * p;
    }
  }
  return state;
}

/** Everything that does not change frame to frame: the camera's and depths' moves worked out once. */
export interface PreviewPlan {
  steps: PlayedStep[];
  context: PreviewContext;
  depthTweens: Map<string, Tween<{value: number}>[]>;
  cameraTweens: Tween<CameraState>[];
}

export function planPreview(steps: PlayedStep[], context: PreviewContext): PreviewPlan {
  const depthTweens = new Map<string, Tween<{value: number}>[]>();
  const depthAt = (target: string, t: number) => {
    const key = target === "particles" ? "particles-front" : target;
    return evalTweens({value: 0}, depthTweens.get(key) ?? [], t).value;
  };
  for (const step of steps) {
    if (step.block?.name !== "depth") continue;
    const target = readParam(step.block, "target") ?? readParam(step.block, "image");
    const value = depthValue(readParam(step.block, "value"));
    if (target === undefined || value === undefined) continue;
    const keys = target === "particles" ? ["particles-front", "particles-back"] : [target];
    for (const key of keys) {
      const list = depthTweens.get(key) ?? [];
      list.push({at: step.at, durationMs: step.durationMs, easeName: readParam(step.block, "ease") ?? "inOutCubic", from: {value: depthAt(key, step.at)}, to: {value}, fields: ["value"]});
      depthTweens.set(key, list);
    }
  }
  const cameraTweens: Tween<CameraState>[] = [];
  for (const step of steps) {
    if (step.block?.name !== "camera") continue;
    const block = step.block;
    const from = evalTweens(restingCamera, cameraTweens, step.at);
    const move = readParam(block, "move");
    const easeName = readParam(block, "ease") ?? "outCubic";
    if (isCameraMove(move)) {
      const who = readParam(block, "target") ?? readParam(block, "image");
      const to = cameraAfterMove(from, move, who, num(readParam(block, "amount")) ?? 1, {
        width: context.width, height: context.height,
        depthOf: (name) => depthAt(name, step.at),
        centreOf: (name) => {
          if (name === "bg") return {x: context.width / 2, y: context.height / 2};
          const member = context.cast.find((item) => item.name === name);
          return member ? {x: context.width * member.at, y: context.height * 0.55} : undefined;
        },
      });
      const fields: (keyof CameraState)[] = move === "rack-focus" ? ["focus", "blur"] : move === "sway" || move === "still" ? ["sway"]
        : move === "reset" ? [...cameraFields] : ["x", "y", "zoom"];
      cameraTweens.push({at: step.at, durationMs: step.durationMs, easeName, from, to, fields});
      continue;
    }
    const focus = readParam(block, "focus");
    const focusDepth = focus === undefined ? undefined : depthValue(focus) ?? depthAt(focus, step.at);
    const written: Partial<CameraState> = {
      x: num(readParam(block, "x")), y: num(readParam(block, "y")), zoom: num(readParam(block, "zoom")), rotation: num(readParam(block, "rotate")),
      focus: focusDepth, blur: unit(readParam(block, "blur")), sway: unit(readParam(block, "sway")),
    };
    const fields = cameraFields.filter((field) => written[field] !== undefined);
    if (fields.length === 0) continue;
    cameraTweens.push({at: step.at, durationMs: step.durationMs, easeName, from, to: {...from, ...Object.fromEntries(fields.map((field) => [field, written[field]]))}, fields});
  }
  return {steps, context, depthTweens, cameraTweens};
}

const particleAmounts: Record<string, number> = {light: 0.5, normal: 1, heavy: 1.8};

/** The sample scene `t` milliseconds into the performance. */
export function previewAt(plan: PreviewPlan, t: number): PreviewFrame {
  const {steps, context} = plan;
  const frame: PreviewFrame = {
    camera: evalTweens(restingCamera, plan.cameraTweens, t),
    depths: {},
    shake: {x: 0, y: 0},
    windowShake: {x: 0, y: 0},
    flash: null,
    tones: [],
    masks: [],
    letterbox: null,
    particles: [],
    poses: {},
    positions: Object.fromEntries(context.cast.map((member) => [member.name, member.at])),
  };
  for (const [key, tweens] of plan.depthTweens) frame.depths[key] = evalTweens({value: 0}, tweens, t).value;

  let tone: {tone: NonNullable<StageDressing["tone"]> | null; fadeFrom: NonNullable<StageDressing["tone"]> | null; p: number} = {tone: null, fadeFrom: null, p: 1};
  let mask: {mask: NonNullable<StageDressing["mask"]> | null; fadeFrom: NonNullable<StageDressing["mask"]> | null; p: number} = {mask: null, fadeFrom: null, p: 1};
  type Letterbox = {from: number; to: number; color: string; p: number};
  let letterbox = null as Letterbox | null;
  const particles: Record<"front" | "back", {particles: StageParticles | null; fadeFrom: StageParticles | null; p: number}> = {
    front: {particles: null, fadeFrom: null, p: 1}, back: {particles: null, fadeFrom: null, p: 1},
  };

  for (const step of steps) {
    const block = step.block;
    if (!block || step.at > t) continue;
    const elapsed = (t - step.at) / 1000;
    const p = progressOf(step, t);
    const read = (name: string) => readParam(block, name);
    switch (block.name) {
      case "shake": {
        const dir = read("dir");
        const offset = sampleShake({durationMs: step.durationMs, amplitude: num(read("amplitude")) ?? 12,
          dir: dir === "h" || dir === "v" || dir === "r" ? dir : undefined, count: num(read("count"))}, elapsed);
        const target = read("target") === "window" ? frame.windowShake : frame.shake;
        target.x += offset[0];
        target.y += offset[1];
        break;
      }
      case "flash": {
        const loop = Math.max(1, Math.round(num(read("loop")) ?? 1));
        const level = sampleFlash(Math.max(1, Math.round(step.durationMs / loop)), unit(read("alpha")) ?? 1, loop, elapsed);
        if (level > (frame.flash?.level ?? 0)) frame.flash = {color: hex(read("color"), "FFFFFF"), level};
        break;
      }
      case "tone": {
        const mode = read("mode");
        const color = read("color");
        const next = mode === "none" || (mode === undefined && color === undefined) ? null
          : {...(mode !== undefined ? {look: mode} : {color: hex(color, "FFFFFF")}), amount: unit(read("amount")) ?? 1};
        // What shows when it starts fades out as the new one fades in.
        const showing = tone.p >= 0.5 ? tone.tone : tone.fadeFrom;
        tone = {tone: next, fadeFrom: showing, p};
        break;
      }
      case "mask": {
        const kind = read("kind");
        const image = read("image");
        const next = kind === "none" || (kind === undefined && image === undefined) ? null
          : {...(kind !== undefined ? {kind} : {image: image!}), amount: unit(read("amount")) ?? 1};
        const showing = mask.p >= 0.5 ? mask.mask : mask.fadeFrom;
        mask = {mask: next, fadeFrom: showing, p};
        break;
      }
      case "letterbox": {
        const on = read("mode") === "on";
        const last: Letterbox | null = letterbox;
        const current: number = last ? last.from + (last.to - last.from) * last.p : 0;
        const size = Math.min(0.4, Math.max(0, num(read("size")) ?? 0.12));
        letterbox = {from: current, to: on ? size : 0, color: on ? hex(read("color"), "000000") : last?.color ?? "000000", p};
        break;
      }
      case "particles": {
        const kind = read("kind");
        if (!kind) break;
        const layers: ("front" | "back")[] = kind === "none" && read("layer") === undefined ? ["front", "back"] : [read("layer") === "back" ? "back" : "front"];
        for (const layer of layers) {
          const showing = particles[layer].p >= 0.5 ? particles[layer].particles : particles[layer].fadeFrom;
          particles[layer] = {
            particles: kind === "none" ? null : {kind, amount: particleAmounts[read("amount") ?? "normal"] ?? 1, wind: Math.min(3, Math.max(-3, num(read("wind")) ?? 0))},
            fadeFrom: showing, p,
          };
        }
        break;
      }
      case "act": {
        const who = read("character");
        if (!who || !Object.hasOwn(frame.positions, who)) break;
        const loop = Math.round(num(read("loop")) ?? 1);
        const track = expandAction({preset: read("preset") ?? "", size: num(read("size")), timeMs: stepSegment(read("duration")), loop, ease: read("ease")});
        if (track) frame.poses[who] = sampleAction(track, elapsed).pose;
        break;
      }
      case "move": {
        const who = read("character");
        if (!who || !Object.hasOwn(frame.positions, who)) break;
        const to = positionFraction(read("position"));
        if (to === undefined) break;
        const from = frame.positions[who]!;
        frame.positions[who] = from + (to - from) * ease(read("ease") ?? "outCubic", p);
        break;
      }
    }
  }

  if (tone.fadeFrom && tone.p < 1) frame.tones.push({tone: tone.fadeFrom, weight: 1 - tone.p});
  if (tone.tone) frame.tones.push({tone: tone.tone, weight: tone.p});
  if (mask.fadeFrom && mask.p < 1) frame.masks.push({mask: mask.fadeFrom, weight: 1 - mask.p});
  if (mask.mask) frame.masks.push({mask: mask.mask, weight: mask.p});
  if (letterbox) {
    const size = letterbox.from + (letterbox.to - letterbox.from) * letterbox.p;
    if (size > 0.0005) frame.letterbox = {size, color: letterbox.color};
  }
  for (const layer of ["back", "front"] as const) {
    const item = particles[layer];
    if (item.fadeFrom && item.p < 1) frame.particles.push({layer, particles: item.fadeFrom, opacity: 1 - item.p});
    if (item.particles) frame.particles.push({layer, particles: item.particles, opacity: item.p});
  }
  for (const member of context.cast) frame.poses[member.name] ??= restPose;
  return frame;
}

/** An act's written time (a segment, in ms), or undefined for the preset's own. */
function stepSegment(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const match = /^(\d+(?:\.\d+)?)(ms|s)?$/u.exec(value.trim());
  return match ? Number(match[1]) * (match[2] === "s" ? 1000 : 1) : undefined;
}

/** Which steps are playing at `t` (for the timeline's highlight). */
export function activeSteps(steps: readonly PlayedStep[], t: number): Set<number> {
  const active = new Set<number>();
  for (const step of steps) if (t >= step.at && t <= step.at + Math.max(step.durationMs, 120)) active.add(step.index);
  return active;
}
