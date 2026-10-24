// Text effects on a Text or RichTextLabel, as the SDK's TextProps write them:
//
//   textShadow    {color, x?, y?, blur?}           x/y 2 px, blur 0..8 px
//   textGradient  [from, to] or [from, to, "vertical" | "horizontal"]
//   bold          true (about 4% of the font size, at least 1 px) or 0..4 px
//   italic        true (12°) or -20..20 degrees, leaning right on the baseline
//
// They lower to flat runtime properties (textShadowColor, textShadowOffsetX/Y,
// textShadowBlur, textGradientFrom/To/Direction, fauxBold, fauxItalic). The
// Player draws shadow, then outline, then fill; bold and italic apply to all
// three. A character's nameStyle uses the same forms.
//
// No React or app imports so node can run it in tests.

import {num, record, type JsonValue} from "./model.ts";

export const shadowDefaults = {x: 2, y: 2, blur: 0};
export const maxShadowBlur = 8;
export const maxOutlineSize = 12;
export const maxFauxBold = 4;
export const maxFauxItalic = 20;
export const autoItalic = 12;

const colorPattern = /^#(?:[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/u;
export const isEffectColor = (value: unknown): value is string => typeof value === "string" && colorPattern.test(value);

export interface TextShadow {
  color: string;
  x: number;
  y: number;
  blur: number;
}

export interface TextGradient {
  from: string;
  to: string;
  direction: "vertical" | "horizontal";
}

/** A `textShadow` value with its defaults filled in, or undefined. */
export function textShadowOf(value: JsonValue | undefined): TextShadow | undefined {
  const shadow = record(value);
  if (!shadow || !isEffectColor(shadow.color)) return undefined;
  return {
    color: shadow.color,
    x: num(shadow.x, shadowDefaults.x),
    y: num(shadow.y, shadowDefaults.y),
    blur: Math.min(maxShadowBlur, Math.max(0, num(shadow.blur, shadowDefaults.blur))),
  };
}

/** A `textGradient` value, or undefined. */
export function textGradientOf(value: JsonValue | undefined): TextGradient | undefined {
  if (!Array.isArray(value) || value.length < 2 || value.length > 3) return undefined;
  const [from, to, direction] = value;
  if (!isEffectColor(from) || !isEffectColor(to)) return undefined;
  if (direction !== undefined && direction !== "vertical" && direction !== "horizontal") return undefined;
  return {from, to, direction: direction ?? "vertical"};
}

/** The `textGradient` value for a gradient; the default direction is left out. */
export function gradientValue(gradient: TextGradient): JsonValue {
  return gradient.direction === "horizontal" ? [gradient.from, gradient.to, gradient.direction] : [gradient.from, gradient.to];
}

/** Extra stroke (px outward) for faux bold: `true` follows the font size. */
export function fauxBoldPx(value: JsonValue | undefined, fontSize: number): number {
  if (value === true) return Math.max(1, fontSize * 0.04);
  if (typeof value === "number" && Number.isFinite(value)) return Math.min(maxFauxBold, Math.max(0, value));
  return 0;
}

/** Slant in degrees for faux italic (positive leans right). */
export function fauxItalicDegrees(value: JsonValue | undefined): number {
  if (value === true) return autoItalic;
  if (typeof value === "number" && Number.isFinite(value)) return Math.min(maxFauxItalic, Math.max(-maxFauxItalic, value));
  return 0;
}

/** `#RRGGBB(AA)` scaled toward black, keeping alpha (a gradient's second colour). */
export function darker(color: string, factor = 0.72): string {
  const hex = color.replace("#", "");
  const channel = (at: number) => Math.round(Number.parseInt(hex.slice(at, at + 2), 16) * factor).toString(16).padStart(2, "0");
  return `#${channel(0)}${channel(2)}${channel(4)}${hex.slice(6, 8) || "FF"}`.toUpperCase();
}
