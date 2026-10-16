// Easing exactly as the engine computes it: Engine/Support/Easing.h for the
// named eases ([move], [camera], [bg ease=], actor actions), Engine/SDK/Motion.cpp
// for .pxmotion key curves and Engine/Animation/Timeline.cpp for timelines.

export const engineEaseNames = [
  "linear", "inQuad", "outQuad", "inOutQuad", "inCubic", "outCubic", "inOutCubic", "inQuart", "outQuart",
  "inOutQuart", "inSine", "outSine", "inOutSine", "inExpo", "outExpo", "inOutExpo", "inBack", "outBack",
  "inOutBack", "inElastic", "outElastic", "inBounce", "outBounce", "smoothstep",
] as const;

const PI = Math.PI;

function outBounce(t: number): number {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) {
    t -= 1.5 / d1;
    return n1 * t * t + 0.75;
  }
  if (t < 2.5 / d1) {
    t -= 2.25 / d1;
    return n1 * t * t + 0.9375;
  }
  t -= 2.625 / d1;
  return n1 * t * t + 0.984375;
}

const named: Record<string, (t: number) => number> = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => t * (2 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  inCubic: (t) => t * t * t,
  outCubic: (t) => {
    const f = t - 1;
    return f * f * f + 1;
  },
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1),
  inQuart: (t) => t * t * t * t,
  outQuart: (t) => {
    const f = t - 1;
    return 1 - f * f * f * f;
  },
  inOutQuart: (t) => (t < 0.5 ? 8 * t * t * t * t : 1 - 8 * (t - 1) * (t - 1) * (t - 1) * (t - 1)),
  inSine: (t) => 1 - Math.cos(t * PI * 0.5),
  outSine: (t) => Math.sin(t * PI * 0.5),
  inOutSine: (t) => -(Math.cos(PI * t) - 1) * 0.5,
  inExpo: (t) => (t <= 0 ? 0 : 2 ** (10 * t - 10)),
  outExpo: (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
  inOutExpo: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 2 ** (20 * t - 10) * 0.5 : (2 - 2 ** (-20 * t + 10)) * 0.5),
  inBack: (t) => {
    const c1 = 1.70158;
    return (c1 + 1) * t * t * t - c1 * t * t;
  },
  outBack: (t) => {
    const c1 = 1.70158;
    const f = t - 1;
    return 1 + (c1 + 1) * f * f * f + c1 * f * f;
  },
  inOutBack: (t) => {
    const c2 = 1.70158 * 1.525;
    return t < 0.5
      ? ((2 * t) * (2 * t) * ((c2 + 1) * 2 * t - c2)) * 0.5
      : ((2 * t - 2) * (2 * t - 2) * ((c2 + 1) * (2 * t - 2) + c2) + 2) * 0.5;
  },
  inElastic: (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return -(2 ** (10 * t - 10)) * Math.sin((t * 10 - 10.75) * ((2 * PI) / 3));
  },
  outElastic: (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * ((2 * PI) / 3)) + 1;
  },
  inBounce: (t) => 1 - outBounce(1 - t),
  outBounce,
  smoothstep: (t) => t * t * (3 - 2 * t),
};

/** `support::Ease(name, t)`: clamps to [0, 1] at the ends; unknown names are linear. */
export function ease(name: string | undefined, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return (named[name ?? "linear"] ?? named.linear!)(t);
}

/** Action `ease=` values map onto the engine's quad eases. */
export function actionEase(authored: string | undefined): string {
  if (!authored || authored === "none" || authored === "linear") return "linear";
  if (authored === "in") return "inQuad";
  if (authored === "out") return "outQuad";
  if (authored === "inout") return "inOutQuad";
  return authored;
}

export interface Bezier {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Cubic Bézier timing, solved by bisection exactly like MotionSampler. */
export function cubicBezier(bezier: Bezier, value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  const sample = (first: number, second: number, t: number) => {
    const inverse = 1 - t;
    return 3 * inverse * inverse * t * first + 3 * inverse * t * t * second + t * t * t;
  };
  let low = 0;
  let high = 1;
  for (let iteration = 0; iteration < 24; iteration += 1) {
    const middle = (low + high) * 0.5;
    if (sample(bezier.x1, bezier.x2, middle) < value) low = middle;
    else high = middle;
  }
  return sample(bezier.y1, bezier.y2, (low + high) * 0.5);
}

export type MotionCurve = "step" | "linear" | "easeIn" | "easeOut" | "easeInOut" | "cubicBezier";
export const motionCurves: MotionCurve[] = ["step", "linear", "easeIn", "easeOut", "easeInOut", "cubicBezier"];

/** The interval ease of a .pxmotion key (its curve applies to the interval it starts). */
export function motionCurve(curve: MotionCurve | string | undefined, value: number, bezier?: Bezier): number {
  switch (curve) {
    case "step": return 0;
    case "easeIn": return value * value;
    case "easeOut": return 1 - (1 - value) * (1 - value);
    case "easeInOut": return value < 0.5 ? 2 * value * value : 1 - 2 * (1 - value) * (1 - value);
    case "cubicBezier": return bezier ? cubicBezier(bezier, value) : value;
    default: return value;
  }
}

export type TimelineCurve = "step" | "linear" | "easeIn" | "easeOut" | "easeInOut" | "backOut";
export const timelineCurves: TimelineCurve[] = ["step", "linear", "easeIn", "easeOut", "easeInOut", "backOut"];

/** Engine/Animation/Timeline.cpp `Ease`. */
export function timelineCurve(curve: string | undefined, value: number): number {
  const t = Math.min(1, Math.max(0, value));
  switch (curve) {
    case "step": return 0;
    case "easeIn": return named.inQuad!(t);
    case "easeOut": return named.outQuad!(t);
    case "easeInOut": return named.inOutQuad!(t);
    case "backOut": return named.outBack!(t);
    default: return t;
  }
}

/** Bézier control points that look like each named curve, for converting a preset to an editable curve. */
export const curveAsBezier: Record<Exclude<MotionCurve, "step" | "cubicBezier">, Bezier> = {
  linear: {x1: 0.25, y1: 0.25, x2: 0.75, y2: 0.75},
  easeIn: {x1: 0.333, y1: 0, x2: 0.667, y2: 0.333},
  easeOut: {x1: 0.333, y1: 0.667, x2: 0.667, y2: 1},
  easeInOut: {x1: 0.45, y1: 0, x2: 0.55, y2: 1},
};

/** Bézier presets offered in the curve editor. */
export const bezierPresets: {id: string; bezier: Bezier}[] = [
  {id: "ease", bezier: {x1: 0.25, y1: 0.1, x2: 0.25, y2: 1}},
  {id: "snappy", bezier: {x1: 0.22, y1: 1, x2: 0.36, y2: 1}},
  {id: "anticipate", bezier: {x1: 0.6, y1: -0.4, x2: 0.7, y2: 0.4}},
  {id: "overshoot", bezier: {x1: 0.34, y1: 1.56, x2: 0.64, y2: 1}},
  {id: "spring", bezier: {x1: 0.2, y1: 2.2, x2: 0.4, y2: 0.8}},
  {id: "slowMiddle", bezier: {x1: 0.1, y1: 0.8, x2: 0.9, y2: 0.2}},
];
