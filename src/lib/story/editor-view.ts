// How wide the Story editor's writing column is and how tightly its rows sit:
// a per-user preference (Studio settings, not the project). No React or app
// imports so node can run it in tests.

export type WidthPreset = "narrow" | "medium" | "wide" | "full";
export type Density = "compact" | "comfortable" | "spacious";

export interface EditorView {
  /** The column's width in px; null fills the panel. */
  width: number | null;
  density: Density;
}

/** Medium (the default) is about 36 CJK characters of prose with the speaker gutter beside it. */
export const widthPresets: Record<Exclude<WidthPreset, "full">, number> = {narrow: 600, medium: 720, wide: 1100};
export const widthPresetOrder: WidthPreset[] = ["narrow", "medium", "wide", "full"];
export const densityOrder: Density[] = ["compact", "comfortable", "spacious"];
export const minWidth = 480;
export const maxWidth = 2400;

export const defaultView: EditorView = {width: widthPresets.medium, density: "comfortable"};

/**
 * Row padding (px at 100 % interface size) and prose line height per density
 * (CSS custom properties on the block list). Chinese prose needs at least 1.6.
 */
export const densityMetrics: Record<Density, {rowPadding: number; leading: number}> = {
  compact: {rowPadding: 1, leading: 1.6},
  comfortable: {rowPadding: 3, leading: 1.75},
  spacious: {rowPadding: 6, leading: 1.95},
};

export function clampWidth(width: number): number {
  return Math.round(Math.max(minWidth, Math.min(maxWidth, width)));
}

export function presetWidth(preset: WidthPreset): number | null {
  return preset === "full" ? null : widthPresets[preset];
}

/** The preset a width is, or "custom" for one dragged to its own size. */
export function presetOf(width: number | null): WidthPreset | "custom" {
  if (width === null) return "full";
  const hit = (Object.keys(widthPresets) as (keyof typeof widthPresets)[]).find((preset) => widthPresets[preset] === width);
  return hit ?? "custom";
}

/**
 * A step wider (1) or narrower (-1) through the presets from wherever the
 * width is now; null when already at that end.
 */
export function stepWidth(width: number | null, direction: 1 | -1): number | null | undefined {
  const sizes = [widthPresets.narrow, widthPresets.medium, widthPresets.wide, Number.POSITIVE_INFINITY];
  const current = width ?? Number.POSITIVE_INFINITY;
  const next = direction > 0 ? sizes.find((size) => size > current) : [...sizes].reverse().find((size) => size < current);
  if (next === undefined) return undefined;
  return next === Number.POSITIVE_INFINITY ? null : next;
}

/** A dragged edge: the column is centred, so it grows by twice what the edge moved. */
export function dragWidth(start: number, moved: number, edge: "left" | "right", available: number): number | null {
  const next = start + (edge === "right" ? moved : -moved) * 2;
  // Dragged out to the panel's edges: full width.
  if (next >= available - 8) return null;
  return clampWidth(next);
}

/** Reads the stored preference, keeping only what makes sense. */
export function readView(value: unknown): EditorView {
  if (value === null || typeof value !== "object") return defaultView;
  const record = value as Record<string, unknown>;
  const width = record.width === null ? null : typeof record.width === "number" && Number.isFinite(record.width) ? clampWidth(record.width) : defaultView.width;
  const density = densityOrder.includes(record.density as Density) ? record.density as Density : defaultView.density;
  return {width, density};
}
