import dagre from "@dagrejs/dagre";
import type {FlowGraph, LabelEdgeInfo, LabelNodeInfo} from "./graph";

// Automatic placement. Each chapter is laid out on its own, left to right in
// layers (dagre), and chapters are stacked top to bottom in reading order.
// Scenes without any connection inside their chapter go in a grid below.

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Point, Size {}

export const sceneWidth = 248;
export const labelNodeWidth = 208;
export const labelNodeHeight = 64;
/** A label node without badges is its header alone (37px plus borders). */
export const labelHeaderHeight = 39;

/** Whether a label node shows its badge row (entry, ending, unreachable). */
export function labelHasBadges(info: Pick<LabelNodeInfo, "first" | "endings" | "unreachable">): boolean {
  return info.first || info.endings.length > 0 || info.unreachable;
}

/** The height of a label node: header, plus the badge row when it has badges. */
export function labelHeight(info: Pick<LabelNodeInfo, "first" | "endings" | "unreachable">): number {
  return labelHasBadges(info) ? labelNodeHeight : labelHeaderHeight;
}
export const framePadding = {top: 46, side: 22, bottom: 22};
const chapterGap = 64;
/** Horizontal gap between layers: room for a choice label between two nodes, with clearance. */
export const rankGap = 150;
const rowHeight = 26;

/**
 * The node height the layout plans for (the canvas measures the real one):
 * 48px header, 34px stats row, a 30px footer when there are chips, and one
 * 26px row per section (plus 8px padding and a divider) when expanded.
 */
export function sceneHeight(sections: number, expanded: boolean, extras: {chips: boolean}): number {
  const base = 2 + 48 + 34 + (extras.chips ? 30 : 0);
  return expanded ? base + 9 + Math.max(1, sections) * rowHeight : base;
}

export const unlistedChapter = "@unlisted";

export function chapterKey(chapterId: string | null): string {
  return chapterId ?? unlistedChapter;
}

/** Chapters in reading order, each with its scenes in order. */
export function chapterGroups(graph: FlowGraph, chapterOrder: readonly string[]): {id: string; scenes: string[]}[] {
  const groups = new Map<string, string[]>(chapterOrder.map((id) => [id, []]));
  for (const scene of graph.scenes) {
    const key = chapterKey(scene.chapterId);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(scene.id);
  }
  return [...groups.entries()].map(([id, scenes]) => ({id, scenes}));
}

function layeredLayout(ids: readonly string[], edges: readonly [string, string][], size: (id: string) => Size): Map<string, Point> {
  const result = new Map<string, Point>();
  const connected = new Set<string>();
  for (const [a, b] of edges) {
    connected.add(a);
    connected.add(b);
  }
  const linked = ids.filter((id) => connected.has(id));
  const loose = ids.filter((id) => !connected.has(id));
  let bottom = 0;
  if (linked.length > 0) {
    const graph = new dagre.graphlib.Graph({multigraph: false});
    graph.setGraph({rankdir: "LR", nodesep: 26, ranksep: rankGap, marginx: 0, marginy: 0});
    graph.setDefaultEdgeLabel(() => ({}));
    for (const id of linked) graph.setNode(id, size(id));
    for (const [a, b] of edges) if (a !== b) graph.setEdge(a, b);
    dagre.layout(graph);
    let minX = Infinity;
    let minY = Infinity;
    for (const id of linked) {
      const node = graph.node(id);
      const box = size(id);
      minX = Math.min(minX, node.x - box.width / 2);
      minY = Math.min(minY, node.y - box.height / 2);
    }
    for (const id of linked) {
      const node = graph.node(id);
      const box = size(id);
      const point = {x: node.x - box.width / 2 - minX, y: node.y - box.height / 2 - minY};
      result.set(id, point);
      bottom = Math.max(bottom, point.y + box.height);
    }
  }
  if (loose.length > 0) {
    const columns = Math.max(4, Math.min(8, Math.ceil(Math.sqrt(loose.length * 2))));
    const top = linked.length > 0 ? bottom + 48 : 0;
    let rowTop = top;
    for (let start = 0; start < loose.length; start += columns) {
      const row = loose.slice(start, start + columns);
      let height = 0;
      row.forEach((id, column) => {
        const box = size(id);
        result.set(id, {x: column * (box.width + 26), y: rowTop});
        height = Math.max(height, box.height);
      });
      rowTop += height + 26;
    }
  }
  return result;
}

/** One chapter's layout on its own (before it is stacked), and what it was made from. */
export interface ChapterLayout {
  key: string;
  local: Map<string, Point>;
}

/**
 * Positions (top-left) for every scene, chapters stacked in reading order.
 * With `cache`, a chapter whose scenes, sizes and connections are what they
 * were keeps its earlier layout: expanding one scene, or adding a jump in
 * one chapter, lays out that chapter again and only moves the ones below it.
 */
export function layoutScenes(graph: FlowGraph, chapterOrder: readonly string[], size: (id: string) => Size, cache?: Map<string, ChapterLayout>): Map<string, Point> {
  const positions = new Map<string, Point>();
  const chapterOf = new Map<string, string>();
  const groups = chapterGroups(graph, chapterOrder);
  for (const group of groups) for (const id of group.scenes) chapterOf.set(id, group.id);
  // Each chapter's own connections, in the graph's order.
  const chapterEdges = new Map<string, [string, string][]>();
  for (const edge of graph.edges) {
    if (edge.target === null || edge.internal || edge.broken === "scene") continue;
    const chapter = chapterOf.get(edge.sceneId);
    if (chapter === undefined || chapterOf.get(edge.target) !== chapter) continue;
    const list = chapterEdges.get(chapter);
    if (list) list.push([edge.sceneId, edge.target]);
    else chapterEdges.set(chapter, [[edge.sceneId, edge.target]]);
  }
  const used = new Set<string>();
  let top = 0;
  for (const group of groups) {
    if (group.scenes.length === 0) {
      top += framePadding.top + framePadding.bottom + 80 + chapterGap;
      continue;
    }
    const edges = chapterEdges.get(group.id) ?? [];
    let local: Map<string, Point>;
    if (cache) {
      const key = `${group.scenes.map((id) => {
        const box = size(id);
        return `${id}:${box.width}x${box.height}`;
      }).join(";")}|${edges.map(([a, b]) => `${a}>${b}`).join(";")}`;
      const kept = cache.get(group.id);
      if (kept?.key === key) local = kept.local;
      else {
        local = layeredLayout(group.scenes, edges, size);
        cache.set(group.id, {key, local});
      }
      used.add(group.id);
    } else local = layeredLayout(group.scenes, edges, size);
    let height = 0;
    for (const [id, point] of local) {
      positions.set(id, {x: point.x + framePadding.side, y: top + framePadding.top + point.y});
      height = Math.max(height, point.y + size(id).height);
    }
    top += framePadding.top + height + framePadding.bottom + chapterGap;
  }
  // Chapters that are gone take their layouts with them.
  if (cache) for (const chapter of [...cache.keys()]) if (!used.has(chapter)) cache.delete(chapter);
  return positions;
}

/** Positions for nodes the author has not placed yet, next to the scene before them. */
export function placeMissing(order: readonly string[], saved: ReadonlyMap<string, Point>, auto: ReadonlyMap<string, Point>, size: (id: string) => Size): Map<string, Point> {
  const result = new Map<string, Point>();
  if (saved.size === 0) {
    for (const id of order) {
      const point = auto.get(id);
      if (point) result.set(id, point);
    }
    return result;
  }
  const placed: Rect[] = [];
  for (const id of order) {
    const point = saved.get(id);
    if (point) {
      result.set(id, point);
      placed.push({...point, ...size(id)});
    }
  }
  const overlaps = (rect: Rect) => placed.some((other) =>
    rect.x < other.x + other.width + 12 && rect.x + rect.width + 12 > other.x &&
    rect.y < other.y + other.height + 12 && rect.y + rect.height + 12 > other.y);
  order.forEach((id, index) => {
    if (result.has(id)) return;
    const box = size(id);
    const previous = index > 0 ? result.get(order[index - 1]!) : undefined;
    const start = previous ? {x: previous.x + size(order[index - 1]!).width + rankGap, y: previous.y} : auto.get(id) ?? {x: 0, y: 0};
    const rect = {...start, ...box};
    for (let attempt = 0; attempt < 200 && overlaps(rect); attempt += 1) rect.y += box.height + 24;
    result.set(id, {x: rect.x, y: rect.y});
    placed.push(rect);
  });
  return result;
}

/** The frame drawn around a chapter's scenes. */
export function frameAround(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const rect of rects) {
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width);
    maxY = Math.max(maxY, rect.y + rect.height);
  }
  return {
    x: minX - framePadding.side,
    y: minY - framePadding.top,
    width: maxX - minX + framePadding.side * 2,
    height: maxY - minY + framePadding.top + framePadding.bottom,
  };
}

export function layoutLabels(nodes: readonly LabelNodeInfo[], edges: readonly LabelEdgeInfo[]): Map<string, Point> {
  const pairs: [string, string][] = [];
  for (const edge of edges) if (edge.target && edge.target !== edge.source) pairs.push([edge.source, edge.target]);
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  return layeredLayout(nodes.map((node) => node.key), pairs, (id) => {
    const node = byKey.get(id);
    return {width: labelNodeWidth, height: node ? labelHeight(node) : labelNodeHeight};
  });
}

export function contains(rect: Rect, point: Point): boolean {
  return point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
}
