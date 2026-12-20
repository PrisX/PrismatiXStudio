// Text that fits its box (engine dff69300): `minFontSize` shrinks a text a
// pixel at a time down to that size, `textOverflow` ("clip" or "ellipsis")
// says how what still does not fit is cut, and `maxLines` caps its lines.
// On Text, RichTextLabel, Button and TextureButton. The editor's checks and
// its schematic canvas use this to show what the Player draws.
//
// This module has no React or app imports so node can run it in tests.

import {num, paddingSides, type JsonValue} from "./model.ts";

export type TextOverflow = "clip" | "ellipsis";

export const fitTypes = new Set(["Text", "RichTextLabel", "Button", "TextureButton"]);
const buttonTypes = new Set(["Button", "TextureButton"]);

/** The control's fit settings, or null when it has none (the text keeps its size and is cut at the edge). */
export function fitPolicy(type: string, props: Record<string, JsonValue | undefined>): {minFontSize: number; textOverflow: TextOverflow; maxLines: number} | null {
  if (!fitTypes.has(type)) return null;
  const min = props.minFontSize;
  const overflow = props.textOverflow;
  const lines = props.maxLines;
  if (min === undefined && overflow === undefined && lines === undefined) return null;
  return {
    minFontSize: typeof min === "number" && min > 0 ? Math.floor(min) : 0,
    textOverflow: overflow === "ellipsis" ? "ellipsis" : "clip",
    maxLines: typeof lines === "number" && lines > 0 ? Math.floor(lines) : 0,
  };
}

export interface FitResult {
  /** The size the text is drawn at. */
  fontSize: number;
  /** Still too long at that size: cut at the edge, or ended with an ellipsis. */
  cut: boolean;
  /** Whether it is laid out on several lines (wrap, or a button with a fit policy and more than one line). */
  wraps: boolean;
  maxLines: number;
  textOverflow: TextOverflow;
}

type Measure = (text: string, fontSize: number) => {w: number; h: number};

/**
 * How the Player fits `text` in a box `width` × `height` (the box's inner
 * area): the largest size from the control's own down to `minFontSize` at
 * which it fits; one line always counts as fitting the height.
 */
export function fitText(type: string, props: Record<string, JsonValue | undefined>, text: string, width: number, height: number, measure: Measure, fallbackSize = 18): FitResult {
  const base = num(props.fontSize, fallbackSize);
  const policy = fitPolicy(type, props);
  const wraps = props.wrap === true || (policy !== null && buttonTypes.has(type) && policy.maxLines !== 1);
  const maxLines = policy?.maxLines ?? 0;
  const textOverflow = policy?.textOverflow ?? "clip";
  const least = policy && policy.minFontSize > 0 ? Math.min(base, policy.minFontSize) : base;
  // The measure pads 4 px; a pixel or two of difference is the font's, not the layout's.
  const slack = 2;
  const fits = (size: number) => {
    const paragraphs = text.split("\n");
    if (props.vertical === true) {
      const columns = paragraphs.reduce((sum, line) => sum + Math.max(1, Math.ceil((measure(line, size).w - 4) / height)), 0);
      return columns * size * 1.35 <= width + Math.max(slack, size * 0.2);
    }
    if (wraps) {
      let lines = 0;
      for (const line of paragraphs) lines += Math.max(1, Math.ceil((measure(line, size).w - 4) / width));
      if (maxLines > 0 && lines > maxLines) return false;
      return lines <= 1 || lines * size * 1.35 <= height + Math.max(slack, size * 0.2);
    }
    if (maxLines > 0 && paragraphs.length > maxLines) return false;
    return Math.max(...paragraphs.map((line) => measure(line, size).w)) - 4 <= width + slack;
  };
  for (let size = base; size >= least; size -= 1) {
    if (fits(size)) return {fontSize: size, cut: false, wraps, maxLines, textOverflow};
  }
  return {fontSize: least, cut: true, wraps, maxLines, textOverflow};
}

/** The inner width and height a control's text is laid out in (its box less its content padding). */
export function textArea(props: Record<string, JsonValue | undefined>, width: number, height: number): {width: number; height: number} {
  const padding = paddingSides(props.contentPadding) ?? [0, 0, 0, 0];
  return {width: width - padding[0] - padding[2], height: height - padding[1] - padding[3]};
}
