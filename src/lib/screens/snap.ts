// Smart guides: while a box moves or resizes, its edges and centre snap to
// the canvas, to other boxes and to the grid, and equal gaps between
// neighbours snap and are shown. All values are game pixels; the threshold
// is passed already divided by the zoom so it feels the same at any zoom.

import type {Rect} from "./layout.ts";

export interface Guide {
  axis: "x" | "y";
  /** Position of the guide line on its axis. */
  at: number;
  /** Extent of the line on the other axis. */
  from: number;
  to: number;
}

export interface Spacing {
  axis: "x" | "y";
  gap: number;
  /** Gap segments: start and end on `axis`, and where to draw them across. */
  segments: {start: number; end: number; across: number}[];
}

export interface SnapOptions {
  threshold: number;
  grid?: number | null;
  /** Snap to boxes and the canvas. */
  objects: boolean;
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: Guide[];
  spacing: Spacing[];
}

const edges = (rect: Rect, axis: "x" | "y") =>
  axis === "x" ? [rect.x, rect.x + rect.w / 2, rect.x + rect.w] : [rect.y, rect.y + rect.h / 2, rect.y + rect.h];

function bestLine(values: number[], lines: number[], threshold: number): {delta: number; line: number} | null {
  let best: {delta: number; line: number} | null = null;
  for (const value of values) {
    for (const line of lines) {
      const delta = line - value;
      if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) best = {delta, line};
    }
  }
  return best;
}

function guideLines(rect: Rect, targets: readonly Rect[], canvas: Rect, axis: "x" | "y"): Guide[] {
  const values = edges(rect, axis);
  const guides: Guide[] = [];
  const add = (at: number, other: Rect) => {
    const from = axis === "x" ? Math.min(rect.y, other.y) : Math.min(rect.x, other.x);
    const to = axis === "x" ? Math.max(rect.y + rect.h, other.y + other.h) : Math.max(rect.x + rect.w, other.x + other.w);
    guides.push({axis, at, from, to});
  };
  for (const target of [canvas, ...targets]) {
    for (const line of edges(target, axis)) {
      if (values.some((value) => Math.abs(value - line) < 0.5)) add(line, target === canvas ? (axis === "x" ? {...rect, y: canvas.y, h: canvas.h} : {...rect, x: canvas.x, w: canvas.w}) : target);
    }
  }
  return dedupe(guides);
}

function dedupe(guides: Guide[]): Guide[] {
  const merged = new Map<string, Guide>();
  for (const guide of guides) {
    const key = `${guide.axis}:${Math.round(guide.at * 2) / 2}`;
    const existing = merged.get(key);
    if (existing) {
      existing.from = Math.min(existing.from, guide.from);
      existing.to = Math.max(existing.to, guide.to);
    } else merged.set(key, {...guide});
  }
  return [...merged.values()];
}

/** Neighbours on each side that overlap `rect` across the axis. */
function neighbours(rect: Rect, targets: readonly Rect[], axis: "x" | "y") {
  const overlaps = (target: Rect) => axis === "x"
    ? target.y < rect.y + rect.h && target.y + target.h > rect.y
    : target.x < rect.x + rect.w && target.x + target.w > rect.x;
  const start = (target: Rect) => axis === "x" ? target.x : target.y;
  const end = (target: Rect) => axis === "x" ? target.x + target.w : target.y + target.h;
  const before = targets.filter((target) => overlaps(target) && end(target) <= start(rect) + 0.5).sort((a, b) => end(b) - end(a))[0];
  const after = targets.filter((target) => overlaps(target) && start(target) >= end(rect) - 0.5).sort((a, b) => start(a) - start(b))[0];
  return {before, after, start, end};
}

function equalSpacing(rect: Rect, targets: readonly Rect[], axis: "x" | "y", threshold: number): {delta: number; spacing: Spacing} | null {
  const {before, after, start, end} = neighbours(rect, targets, axis);
  if (!before || !after) return null;
  const size = axis === "x" ? rect.w : rect.h;
  const free = start(after) - end(before) - size;
  if (free < 0) return null;
  const ideal = end(before) + free / 2;
  const delta = ideal - start(rect);
  if (Math.abs(delta) > threshold) return null;
  const across = (a: Rect, b: Rect) => {
    const low = axis === "x" ? Math.max(a.y, b.y) : Math.max(a.x, b.x);
    const high = axis === "x" ? Math.min(a.y + a.h, b.y + b.h) : Math.min(a.x + a.w, b.x + b.w);
    return (low + high) / 2;
  };
  const moved = axis === "x" ? {...rect, x: rect.x + delta} : {...rect, y: rect.y + delta};
  return {
    delta,
    spacing: {
      axis, gap: free / 2,
      segments: [
        {start: end(before), end: start(moved), across: across(before, moved)},
        {start: end(moved), end: start(after), across: across(moved, after)},
      ],
    },
  };
}

export function snapMove(rect: Rect, targets: readonly Rect[], canvas: Rect, options: SnapOptions): SnapResult {
  let dx = 0;
  let dy = 0;
  const spacing: Spacing[] = [];
  if (options.objects) {
    const lines = (axis: "x" | "y") => [canvas, ...targets].flatMap((target) => edges(target, axis));
    const x = bestLine(edges(rect, "x"), lines("x"), options.threshold);
    const y = bestLine(edges(rect, "y"), lines("y"), options.threshold);
    const ex = equalSpacing(rect, targets, "x", options.threshold);
    const ey = equalSpacing(rect, targets, "y", options.threshold);
    if (ex && (!x || Math.abs(ex.delta) <= Math.abs(x.delta))) {
      dx = ex.delta;
      spacing.push(ex.spacing);
    } else if (x) dx = x.delta;
    if (ey && (!y || Math.abs(ey.delta) <= Math.abs(y.delta))) {
      dy = ey.delta;
      spacing.push(ey.spacing);
    } else if (y) dy = y.delta;
  }
  if (options.grid && options.grid > 1) {
    if (dx === 0) dx = Math.round(rect.x / options.grid) * options.grid - rect.x;
    if (dy === 0) dy = Math.round(rect.y / options.grid) * options.grid - rect.y;
  }
  const moved = {...rect, x: rect.x + dx, y: rect.y + dy};
  const guides = options.objects ? [...guideLines(moved, targets, canvas, "x"), ...guideLines(moved, targets, canvas, "y")] : [];
  return {dx, dy, guides, spacing};
}

export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** Snaps the edges a resize handle moves; returns the adjusted rectangle. */
export function snapResize(rect: Rect, handle: Handle, targets: readonly Rect[], canvas: Rect, options: SnapOptions): {rect: Rect; guides: Guide[]} {
  const next = {...rect};
  const lines = (axis: "x" | "y") => [canvas, ...targets].flatMap((target) => edges(target, axis));
  const snapEdge = (value: number, axis: "x" | "y") => {
    if (options.objects) {
      const hit = bestLine([value], lines(axis), options.threshold);
      if (hit) return value + hit.delta;
    }
    if (options.grid && options.grid > 1) return Math.round(value / options.grid) * options.grid;
    return value;
  };
  if (handle.includes("e")) next.w = snapEdge(rect.x + rect.w, "x") - rect.x;
  if (handle.includes("w")) {
    const left = snapEdge(rect.x, "x");
    next.w = rect.x + rect.w - left;
    next.x = left;
  }
  if (handle.includes("s")) next.h = snapEdge(rect.y + rect.h, "y") - rect.y;
  if (handle.includes("n")) {
    const top = snapEdge(rect.y, "y");
    next.h = rect.y + rect.h - top;
    next.y = top;
  }
  const guides = options.objects ? [...guideLines(next, targets, canvas, "x"), ...guideLines(next, targets, canvas, "y")]
    .filter((guide) => (guide.axis === "x" ? [handle.includes("w") ? next.x : null, handle.includes("e") ? next.x + next.w : null] : [handle.includes("n") ? next.y : null, handle.includes("s") ? next.y + next.h : null])
      .some((value) => value !== null && Math.abs(value - guide.at) < 0.5)) : [];
  return {rect: next, guides};
}

export interface Measurement {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  value: number;
}

/** Red distance lines from `a` to `b` (Alt held): to its edges when inside, else the gaps. */
export function measure(a: Rect, b: Rect): Measurement[] {
  const result: Measurement[] = [];
  const midY = a.y + a.h / 2;
  const midX = a.x + a.w / 2;
  const inside = a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
  if (inside) {
    result.push({x1: b.x, y1: midY, x2: a.x, y2: midY, value: a.x - b.x});
    result.push({x1: a.x + a.w, y1: midY, x2: b.x + b.w, y2: midY, value: b.x + b.w - a.x - a.w});
    result.push({x1: midX, y1: b.y, x2: midX, y2: a.y, value: a.y - b.y});
    result.push({x1: midX, y1: a.y + a.h, x2: midX, y2: b.y + b.h, value: b.y + b.h - a.y - a.h});
    return result.filter((item) => item.value > 0.4);
  }
  if (b.x >= a.x + a.w) result.push({x1: a.x + a.w, y1: midY, x2: b.x, y2: midY, value: b.x - a.x - a.w});
  else if (b.x + b.w <= a.x) result.push({x1: b.x + b.w, y1: midY, x2: a.x, y2: midY, value: a.x - b.x - b.w});
  if (b.y >= a.y + a.h) result.push({x1: midX, y1: a.y + a.h, x2: midX, y2: b.y, value: b.y - a.y - a.h});
  else if (b.y + b.h <= a.y) result.push({x1: midX, y1: b.y + b.h, x2: midX, y2: a.y, value: a.y - b.y - b.h});
  if (result.length === 0) {
    // Overlapping: distances between matching edges.
    result.push({x1: Math.min(a.x, b.x), y1: midY, x2: Math.max(a.x, b.x), y2: midY, value: Math.abs(a.x - b.x)});
    result.push({x1: midX, y1: Math.min(a.y, b.y), x2: midX, y2: Math.max(a.y, b.y), value: Math.abs(a.y - b.y)});
  }
  return result.filter((item) => item.value > 0.4);
}
