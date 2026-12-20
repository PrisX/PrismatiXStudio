// Depth and the 2.5D camera (engine 3072e160, docs/story-reference.md "Depth
// and camera moves"), as the Studio draws them in its sketches: the same model
// as the engine's Stage (Engine/VN/Runtime/StageCamera.cpp), so a sketch, a
// performance preview and the Player agree on where things end up.
//
// The characters' plane (depth 0) is one camera distance away at rest; a
// target at depth d is 1 + d away. Zoom z brings the camera to 1/z: a target
// at depth d then draws z(1 + d)/(1 + zd) times its size and follows a pan
// 1/(1 + zd) as far as the characters do. At rest every depth draws as it
// would without one. No React.

/** The named camera moves of [camera], in the engine's order. */
export const cameraMoves = ["push-in", "pull-back", "pan-left", "pan-right", "pan-up", "pan-down", "rack-focus", "sway", "still", "reset"] as const;
export type CameraMove = (typeof cameraMoves)[number];

/** [depth]'s named distances (the SDK's storyDepthNames). */
export const depthNames = {far: 3, back: 1, stage: 0, near: -0.3} as const;
export type DepthName = keyof typeof depthNames;
export const depthRange = {min: -0.9, max: 50} as const;

/** Moves that need who they are about. */
export const movesNeedingWho: ReadonlySet<string> = new Set(["rack-focus"]);
/** Moves that may name who they are about. */
export const movesTakingWho: ReadonlySet<string> = new Set(["push-in", "rack-focus"]);
/** Moves whose size (`amount=`) means something. */
export const movesTakingAmount: ReadonlySet<string> = new Set(["push-in", "pan-left", "pan-right", "pan-up", "pan-down", "rack-focus", "sway"]);

export const isCameraMove = (value: string | undefined): value is CameraMove => (cameraMoves as readonly string[]).includes(value ?? "");

/** A move's stock time, in milliseconds, when no time is written. */
export function cameraMoveDefaultMs(move: string): number {
  if (move === "push-in") return 1200;
  if (move === "pull-back") return 1000;
  if (move.startsWith("pan-")) return 1500;
  if (move === "rack-focus") return 800;
  return 600;
}

/** A depth as written (`far`, `-0.3`) as a number; undefined when it is neither a name nor a number in range. */
export function depthValue(written: string | undefined): number | undefined {
  if (written === undefined) return undefined;
  const text = written.trim();
  if (Object.hasOwn(depthNames, text)) return depthNames[text as DepthName];
  if (!/^-?\d+(?:\.\d+)?$/u.test(text)) return undefined;
  const value = Number(text);
  return value >= depthRange.min && value <= depthRange.max ? value : undefined;
}

/** The camera as the Stage holds it. */
export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  /** Degrees, clockwise. */
  rotation: number;
  /** The depth that is sharp. */
  focus: number;
  /** 0 (off) to 1. */
  blur: number;
  /** Handheld sway, 0 to 1. */
  sway: number;
}

export const restingCamera: CameraState = {x: 0, y: 0, zoom: 1, rotation: 0, focus: 0, blur: 0, sway: 0};

export interface DepthProjection {
  /** Size, relative to the picture as authored. */
  scale: number;
  /** Share of the characters' pan this depth follows. */
  pan: number;
  opacity: number;
}

const nearFadeStart = 0.2;
const nearHidden = 0.05;

export function projectDepth(depth: number, zoom: number): DepthProjection {
  if (depth === 0) return {scale: zoom, pan: 1, opacity: 1};
  const distance = 1 + zoom * depth;
  if (distance <= nearHidden) return {scale: (zoom * (1 + depth)) / nearHidden, pan: 1 / nearHidden, opacity: 0};
  return {
    scale: (zoom * (1 + depth)) / distance,
    pan: 1 / distance,
    opacity: distance < nearFadeStart ? (distance - nearHidden) / (nearFadeStart - nearHidden) : 1,
  };
}

/**
 * The CSS transform (origin at the stage's top-left) that draws a layer at
 * `depth` through `camera` on a stage `width`×`height`, and its opacity.
 * Depth 0 is exactly the plain camera: scale about the centre, then the pan.
 */
export function depthTransform(camera: CameraState, depth: number, width: number, height: number, options: {cover?: boolean; extra?: {x: number; y: number; roll: number}} = {}): {transform: string; opacity: number} {
  const projection = projectDepth(depth, camera.zoom);
  let scale = projection.scale;
  const cx = width / 2;
  const cy = height / 2;
  const extra = options.extra ?? {x: 0, y: 0, roll: 0};
  const x = (camera.x + extra.x) * projection.pan;
  const y = (camera.y + extra.y) * projection.pan;
  const degrees = camera.rotation + extra.roll;
  // A background keeps its edges off screen while the camera is not zoomed out: each screen corner,
  // taken back into the picture, lands inside it (the engine's cover).
  if (options.cover && camera.zoom >= 1) {
    const radians = (degrees * Math.PI) / 180;
    const c = Math.cos(radians), s = Math.sin(radians);
    for (const cornerX of [-cx, cx]) for (const cornerY of [-cy, cy]) {
      const px = cornerX - x, py = cornerY - y;
      scale = Math.max(scale, Math.abs(c * px + s * py) / cx, Math.abs(-s * px + c * py) / cy);
    }
  }
  const rotate = degrees ? ` rotate(${degrees}deg)` : "";
  return {transform: `translate(${cx + x}px, ${cy + y}px)${rotate} scale(${scale}) translate(${-cx}px, ${-cy}px)`, opacity: projection.opacity};
}

const blurPixels = 16;
const maxBlurPixels = 48;

/** The depth-of-field blur, in stage pixels, of a layer at `depth` (0 when blur is off). */
export function depthBlur(camera: CameraState, depth: number, height: number): number {
  if (camera.blur <= 0) return 0;
  const zoom = Math.max(0.01, camera.zoom);
  const distance = Math.max(0.05, 1 / zoom + depth);
  const focus = Math.max(0.05, 1 / zoom + camera.focus);
  const defocus = Math.min(1.5, Math.abs(distance - focus) / distance);
  return Math.min(maxBlurPixels, camera.blur * blurPixels * (height / 720) * defocus);
}

/** A pan never shows past the pictures' edges: the camera comes in just enough. */
function framed(zoom: number, x: number, y: number, width: number, height: number) {
  const slackX = Math.max(0, (zoom - 1) * width * 0.5);
  const slackY = Math.max(0, (zoom - 1) * height * 0.5);
  return {zoom, x: Math.min(slackX, Math.max(-slackX, x)), y: Math.min(slackY, Math.max(-slackY, y))};
}

export interface MoveContext {
  width: number;
  height: number;
  /** The centre of who a move names, on the stage at rest; undefined when it is not on stage. */
  centreOf(who: string): {x: number; y: number} | undefined;
  /** Who stands at which depth (0 when not set). */
  depthOf(who: string): number;
}

/**
 * Where a named move leaves the camera (the engine's Stage::PlayCameraMove):
 * the values it moves to. Unknown moves change nothing.
 */
export function cameraAfterMove(camera: CameraState, move: string, who: string | undefined, amount: number, context: MoveContext): CameraState {
  const size = Math.min(4, Math.max(0, Number.isFinite(amount) ? amount : 1));
  const {width: w, height: h} = context;
  switch (move) {
    case "push-in": {
      const zoom = 1 + 0.25 * size;
      const centre = who ? context.centreOf(who) : undefined;
      if (!centre) return {...camera, ...framed(zoom, 0, 0, w, h)};
      const projection = projectDepth(context.depthOf(who!), zoom);
      return {...camera, ...framed(zoom, (-0.7 * projection.scale * (centre.x - w / 2)) / projection.pan, (-0.7 * projection.scale * (centre.y - h / 2)) / projection.pan, w, h)};
    }
    case "pull-back":
      return {...camera, ...framed(1, 0, 0, w, h)};
    case "pan-left": case "pan-right": case "pan-up": case "pan-down": {
      const horizontal = move === "pan-left" || move === "pan-right";
      const sign = move === "pan-left" || move === "pan-up" ? 1 : -1;
      const x = horizontal ? camera.x + sign * w * 0.08 * size : camera.x;
      const y = horizontal ? camera.y : camera.y + sign * h * 0.08 * size;
      const zoom = Math.max(camera.zoom, 1 + (2.04 * Math.abs(x)) / w, 1 + (2.04 * Math.abs(y)) / h);
      return {...camera, ...framed(zoom, x, y, w, h)};
    }
    case "rack-focus":
      if (!who) return camera;
      return {...camera, focus: context.depthOf(who), blur: camera.blur > 0 ? camera.blur : Math.min(1, Math.max(0, 0.6 * Math.max(size, 0.01)))};
    case "sway":
      return {...camera, sway: Math.min(1, Math.max(0, 0.5 * size))};
    case "still":
      return {...camera, sway: 0};
    case "reset":
      return {...restingCamera};
    default:
      return camera;
  }
}

/** Eases by the names Story writes (`outCubic`, `inOutSine`…); unknown names are smooth in and out. */
export function easeAt(name: string | undefined, t: number): number {
  const x = Math.min(1, Math.max(0, t));
  switch (name) {
    case "linear": return x;
    case "inQuad": return x * x;
    case "outQuad": return 1 - (1 - x) ** 2;
    case "inOutQuad": return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
    case "inCubic": return x ** 3;
    case "outCubic": return 1 - (1 - x) ** 3;
    case "inSine": return 1 - Math.cos((x * Math.PI) / 2);
    case "outSine": return Math.sin((x * Math.PI) / 2);
    case "inOutSine": return -(Math.cos(Math.PI * x) - 1) / 2;
    case "inExpo": return x === 0 ? 0 : 2 ** (10 * x - 10);
    case "outExpo": return x === 1 ? 1 : 1 - 2 ** (-10 * x);
    case "smoothstep": return x * x * (3 - 2 * x);
    default: return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
  }
}

/** Between two cameras, `t` of the way (already eased). */
export function mixCamera(from: CameraState, to: CameraState, t: number): CameraState {
  const mix = (a: number, b: number) => a + (b - a) * t;
  return {x: mix(from.x, to.x), y: mix(from.y, to.y), zoom: mix(from.zoom, to.zoom), rotation: mix(from.rotation, to.rotation),
    focus: mix(from.focus, to.focus), blur: mix(from.blur, to.blur), sway: mix(from.sway, to.sway)};
}

/** The handheld drift at `seconds` for a sway of `sway` (the engine's three slow sines), in stage pixels and degrees. */
export function swayOffset(sway: number, seconds: number, height: number): {x: number; y: number; roll: number} {
  if (sway <= 0) return {x: 0, y: 0, roll: 0};
  const reach = sway * height * 0.006;
  const tau = 2 * Math.PI;
  return {
    x: (Math.sin(seconds * tau * 0.21) + 0.5 * Math.sin(seconds * tau * 0.47 + 1.7)) * reach,
    y: (Math.sin(seconds * tau * 0.17 + 0.9) + 0.4 * Math.sin(seconds * tau * 0.39)) * reach * 0.7,
    roll: Math.sin(seconds * tau * 0.13 + 0.4) * sway * 0.35,
  };
}
