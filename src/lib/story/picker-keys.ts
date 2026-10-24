// The keyboard arithmetic behind the block editor's parameter pickers:
// stepping numbers, toggling booleans, durations typed with or without a
// unit, colours typed as hex, and moving the highlight through a list or a
// grid. No React or app imports so node can run it in tests.

export interface NumberRange {
  min?: number;
  max?: number;
  /** Arrow keys move by this; Shift+arrow by ten times it. */
  step?: number;
  integer?: boolean;
  /** Where stepping starts from an empty field (the default, else min, else 0). */
  start?: string;
}

function decimals(step: number): number {
  const text = String(step);
  const dot = text.indexOf(".");
  return dot < 0 ? 0 : text.length - dot - 1;
}

/** Arrow Up (1) / Down (-1) on a number: one step, or ten with Shift, kept in range. */
export function stepNumber(raw: string | undefined, range: NumberRange, direction: 1 | -1, big = false): string {
  const step = range.integer ? Math.max(1, Math.round(range.step ?? 1)) : range.step ?? 1;
  const parsed = Number((raw ?? "").trim());
  const base = (raw ?? "").trim() !== "" && Number.isFinite(parsed) ? parsed
    : Number.isFinite(Number(range.start)) && range.start !== undefined ? Number(range.start) : range.min ?? 0;
  let next = base + direction * step * (big ? 10 : 1);
  if (range.min !== undefined) next = Math.max(range.min, next);
  if (range.max !== undefined) next = Math.min(range.max, next);
  const places = range.integer ? 0 : Math.max(decimals(step), decimals(base));
  return String(Number(next.toFixed(Math.min(places, 6))));
}

/** Whether a typed number fits its range. */
export function numberProblem(raw: string, range: NumberRange): "notNumber" | "notInteger" | "belowMin" | "aboveMax" | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return "notNumber";
  if (range.integer && !Number.isInteger(value)) return "notInteger";
  if (range.min !== undefined && value < range.min) return "belowMin";
  if (range.max !== undefined && value > range.max) return "aboveMax";
  return null;
}

/** Space on a boolean: the other value (an empty field toggles its default). */
export function toggleBoolean(raw: string | undefined, fallback = "false"): "true" | "false" {
  const current = (raw ?? "").trim() || fallback;
  return current === "true" ? "false" : "true";
}

/** Durations as Story writes them: `500ms`, `1.5s`, or a bare number of milliseconds. */
export function durationMs(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = /^(\d+(?:\.\d*)?|\.\d+)(ms|s)?$/u.exec(value.trim());
  if (!match) return undefined;
  const amount = Number(match[1]);
  return match[2] === "s" ? amount * 1000 : amount;
}

export function formatMs(ms: number): string {
  if (ms >= 1000 && ms % 100 === 0) return `${Number((ms / 1000).toFixed(2))}s`;
  return `${Math.round(ms)}ms`;
}

/**
 * What a duration picker lists: for a bare number its readings in ms and in
 * seconds (those in range), for a written duration that one, then the
 * presets. Values are as Story writes them.
 */
export function durationChoices(typed: string, presets: readonly number[], range: {minMs?: number; maxMs?: number} = {}): string[] {
  const fits = (ms: number) => (range.minMs === undefined || ms >= range.minMs) && (range.maxMs === undefined || ms <= range.maxMs);
  const result: string[] = [];
  const add = (value: string) => {
    if (!result.includes(value)) result.push(value);
  };
  const trimmed = typed.trim();
  if (/^(\d+(?:\.\d*)?|\.\d+)$/u.test(trimmed)) {
    const amount = Number(trimmed);
    if (fits(amount) && Number.isInteger(amount)) add(`${amount}ms`);
    if (fits(amount * 1000)) add(`${trimmed}s`);
  } else {
    const ms = durationMs(trimmed);
    if (ms !== undefined && fits(ms)) add(trimmed);
  }
  for (const preset of presets) if (fits(preset)) add(formatMs(preset));
  return result;
}

/** A typed colour as `#RRGGBB` / `#RRGGBBAA` (3/4-digit shorthands expanded), or null. */
export function normalizeHex(typed: string, alpha = true): string | null {
  const body = typed.trim().replace(/^#/u, "");
  if (!/^[0-9a-f]+$/iu.test(body)) return null;
  const expanded = body.length === 3 || (alpha && body.length === 4) ? [...body].map((digit) => digit + digit).join("") : body;
  if (expanded.length !== 6 && !(alpha && expanded.length === 8)) return null;
  return `#${expanded.toUpperCase()}`;
}

/** `#RRGGBB(AA)` as an extension's colour argument: `[r,g,b,a]` (0-255), which is how the SDK reads one. */
export function hexToRgba(hex: string): string | null {
  const normalized = normalizeHex(hex);
  if (!normalized) return null;
  const body = normalized.slice(1).padEnd(8, "F");
  const channels = [0, 2, 4, 6].map((at) => Number.parseInt(body.slice(at, at + 2), 16));
  return `[${channels.join(",")}]`;
}

/** An extension colour `[r,g,b,a]` back as `#RRGGBB(AA)` (alpha left out when opaque), or null. */
export function rgbaToHex(value: string): string | null {
  const match = /^\[\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\]$/u.exec(value.trim());
  if (!match) return null;
  const channels = match.slice(1).map(Number);
  if (channels.some((channel) => channel > 255)) return null;
  const hex = channels.map((channel) => channel.toString(16).padStart(2, "0").toUpperCase());
  return `#${hex.slice(0, 3).join("")}${hex[3] === "FF" ? "" : hex[3]}`;
}

/**
 * Up/Down (and Left/Right in a grid) on a list of `count` items laid out in
 * `columns`: the next highlight. -1 means nothing is highlighted yet; the
 * first press lands on the first (Down/Right) or last (Up/Left) item. A list
 * wraps; a grid stops at its edges.
 */
export function moveHighlight(active: number, key: string, count: number, columns = 1): number {
  if (count <= 0) return -1;
  const grid = columns > 1;
  const delta = key === "ArrowDown" ? columns : key === "ArrowUp" ? -columns
    : grid && key === "ArrowRight" ? 1 : grid && key === "ArrowLeft" ? -1 : 0;
  if (delta === 0) return active;
  if (active < 0) return delta > 0 ? 0 : count - 1;
  if (!grid) return (active + delta + count) % count;
  const next = active + delta;
  return next < 0 || next >= count ? active : next;
}

/** The nine anchors of a 3×3 grid, as `x,y` pairs (0 left/top, 1 right/bottom), row by row. */
export const anchorPresets: readonly {value: string; key: string}[] = [
  {value: "0,0", key: "topLeft"}, {value: "0.5,0", key: "top"}, {value: "1,0", key: "topRight"},
  {value: "0,0.5", key: "left"}, {value: "0.5,0.5", key: "center"}, {value: "1,0.5", key: "right"},
  {value: "0,1", key: "bottomLeft"}, {value: "0.5,1", key: "bottom"}, {value: "1,1", key: "bottomRight"},
];

/** Stage slots: what Story accepts for a position, and the number keys that pick them. */
export function positionOf(typed: string): "left" | "center" | "right" | undefined {
  const lower = typed.trim().toLowerCase();
  if (lower === "left" || lower === "1" || lower === "l") return "left";
  if (lower === "center" || lower === "centre" || lower === "2" || lower === "c") return "center";
  if (lower === "right" || lower === "3" || lower === "r") return "right";
  return undefined;
}
