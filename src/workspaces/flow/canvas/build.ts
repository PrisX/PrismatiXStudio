import {MarkerType} from "@xyflow/react";
import type {FlowGraph, GraphEdge, GraphScene, LabelEdgeInfo, LabelNodeInfo} from "@/lib/flow/graph";
import {sectionKey, topKey} from "@/lib/flow/graph";
import {
  chapterKey, frameAround, labelHeight, labelNodeHeight, labelNodeWidth, sceneHeight, sceneWidth, unlistedChapter,
  type Point, type Rect, type Size,
} from "@/lib/flow/layout";
import type {Selection} from "../ui";
import {markerColor, type EdgeEmphasis, type StoryEdgeData, type StoryFlowEdge} from "./edges";
import type {
  ChapterFlowNode, CharacterFace, Emphasis, FlowNode, GhostFlowNode, LabelFlowNode, SceneFlowNode, SceneNodeData, SectionRow,
} from "./nodes";

// Graph -> React Flow nodes and edges. Kept free of React so it can be
// reasoned about (and re-run on every change) cheaply.

export const sceneKey = (id: string) => `scene:${id}`;
export const labelKey = (sceneId: string, key: string) => `label:${sceneId}#${key}`;

export function sceneRows(scene: GraphScene): SectionRow[] {
  const required = new Set(scene.requiredLabels);
  return scene.sections
    .filter((section) => section.label !== null || section.hasContent)
    .map((section) => ({key: sectionKey(section.label), label: section.label, line: section.line, required: section.label !== null && required.has(section.label)}));
}

export function hasChips(scene: GraphScene, missingFile: boolean): boolean {
  return scene.requiredLabels.length > 0 || scene.unreachable || scene.runsOff || missingFile;
}

export function estimateSceneSize(scene: GraphScene, expanded: boolean, missingFile: boolean): Size {
  return {width: sceneWidth, height: sceneHeight(sceneRows(scene).length, expanded, {chips: hasChips(scene, missingFile)})};
}

export interface Highlight {
  route: {scenes: Set<string>; edges: Set<string>} | null;
  matches: Set<string> | null;
}

export interface SceneBuildContext {
  graph: FlowGraph;
  chapters: readonly {id: string; title: string}[];
  unlistedTitle: string;
  positions: ReadonlyMap<string, Point>;
  expanded(id: string): boolean;
  selection: Selection | null;
  /** Every selected scene (the selection plus Shift/Ctrl-clicked and marquee-selected ones). */
  group: ReadonlySet<string>;
  highlight: Highlight;
  faces(speakers: readonly string[]): {faces: CharacterFace[]; extra: number};
  uiEntries: ReadonlySet<string>;
  missingFiles: ReadonlySet<string>;
  /** Data objects from the previous build, reused when nothing changed (fewer re-renders). */
  cache: Map<string, SceneNodeData>;
}

function sceneEmphasis(id: string, highlight: Highlight, selected: boolean): Emphasis {
  if (selected) return "normal";
  if (highlight.route) return highlight.route.scenes.has(id) ? "route" : "dim";
  if (highlight.matches) return highlight.matches.has(id) ? "match" : "dim";
  return "normal";
}

function sameData(a: SceneNodeData, b: SceneNodeData): boolean {
  return a.scene === b.scene && a.expanded === b.expanded && a.emphasis === b.emphasis && a.uiEntry === b.uiEntry &&
    a.missingFile === b.missingFile && a.extraFaces === b.extraFaces && a.faces.length === b.faces.length &&
    a.faces.every((face, index) => face.name === b.faces[index]!.name && face.color === b.faces[index]!.color);
}

function marker(color: string, faint: boolean) {
  return {type: MarkerType.ArrowClosed, color, width: faint ? 10 : 13, height: faint ? 10 : 13, strokeWidth: 1};
}

function edgeEmphasis(edge: GraphEdge, selection: Selection | null, highlight: Highlight): EdgeEmphasis {
  if (highlight.route) return highlight.route.edges.has(edge.id) ? "route" : "dim";
  if (highlight.matches) {
    const source = highlight.matches.has(edge.sceneId);
    const target = edge.target !== null && highlight.matches.has(edge.target);
    if (!source && !target) return "dim";
  }
  if (selection?.type === "scene" && (edge.sceneId === selection.id || edge.target === selection.id)) return "active";
  return "normal";
}

/** Chapter frames around their scenes' current rectangles. */
export function chapterFrames(
  nodes: readonly FlowNode[],
  chapters: readonly {id: string; title: string}[],
  unlistedTitle: string,
  previous: ReadonlyMap<string, ChapterFlowNode>,
  dropTarget: string | null,
  emphasisOf: (chapter: string) => Emphasis,
  selection: Selection | null,
): ChapterFlowNode[] {
  const rects = new Map<string, Rect[]>();
  let bottom = 0;
  let left = Infinity;
  for (const node of nodes) {
    if (node.type !== "scene") continue;
    const key = chapterKey(node.data.scene.chapterId);
    const size = {
      width: node.measured?.width ?? sceneWidth,
      height: node.measured?.height ?? sceneHeight(sceneRows(node.data.scene).length, node.data.expanded, {chips: hasChips(node.data.scene, node.data.missingFile)}),
    };
    const rect = {...node.position, ...size};
    bottom = Math.max(bottom, rect.y + rect.height);
    left = Math.min(left, rect.x);
    const list = rects.get(key);
    if (list) list.push(rect);
    else rects.set(key, [rect]);
  }
  if (!Number.isFinite(left)) left = 0;
  const ordered = [...chapters.map((chapter) => ({id: chapter.id, title: chapter.title, unlisted: false}))];
  if (rects.has(unlistedChapter)) ordered.push({id: unlistedChapter, title: unlistedTitle, unlisted: true});
  const frames: ChapterFlowNode[] = [];
  let emptyTop = bottom + 90;
  for (const chapter of ordered) {
    const members = rects.get(chapter.id) ?? [];
    let frame = frameAround(members);
    if (!frame) {
      frame = {x: left - 22, y: emptyTop, width: 320, height: 96};
      emptyTop += 96 + 40;
    }
    const id = `chapter:${chapter.id}`;
    const data = {
      id: chapter.id, title: chapter.title, count: members.length, unlisted: chapter.unlisted,
      emphasis: emphasisOf(chapter.id), dropTarget: dropTarget === chapter.id,
    };
    const old = previous.get(id);
    if (old && old.position.x === frame.x && old.position.y === frame.y && old.width === frame.width && old.height === frame.height &&
      old.data.title === data.title && old.data.count === data.count && old.data.emphasis === data.emphasis &&
      old.data.dropTarget === data.dropTarget && old.selected === (selection?.type === "chapter" && selection.id === chapter.id)) {
      frames.push(old);
      continue;
    }
    frames.push({
      id, type: "chapter", position: {x: frame.x, y: frame.y}, width: frame.width, height: frame.height,
      data, draggable: false, connectable: false, focusable: false, selectable: false, zIndex: -1,
      selected: selection?.type === "chapter" && selection.id === chapter.id,
    });
  }
  return frames;
}

export function buildSceneGraph(context: SceneBuildContext): {nodes: FlowNode[]; edges: StoryFlowEdge[]} {
  const {graph, positions, selection, highlight} = context;
  const sceneNodes: SceneFlowNode[] = [];
  const nextCache = new Map<string, SceneNodeData>();
  for (const scene of graph.scenes) {
    const position = positions.get(scene.id) ?? {x: 0, y: 0};
    const selected = context.group.has(scene.id);
    const {faces, extra} = context.faces(scene.speakers);
    const data: SceneNodeData = {
      scene, expanded: context.expanded(scene.id), emphasis: sceneEmphasis(scene.id, highlight, selected),
      rows: sceneRows(scene), faces, extraFaces: extra, uiEntry: context.uiEntries.has(scene.id),
      missingFile: context.missingFiles.has(scene.path),
    };
    const previous = context.cache.get(scene.id);
    const reused = previous && sameData(previous, data) ? previous : data;
    nextCache.set(scene.id, reused);
    sceneNodes.push({id: scene.id, type: "scene", position, data: reused, selected, zIndex: selected ? 2 : 1});
  }
  context.cache.clear();
  for (const [id, data] of nextCache) context.cache.set(id, data);

  const expandedOf = new Map(sceneNodes.map((node) => [node.id, node.data]));
  const ghosts = new Map<string, GhostFlowNode>();
  const ghostCount = new Map<string, number>();
  const edges: StoryFlowEdge[] = [];
  for (const edge of graph.edges) {
    if (edge.endsStory) continue;
    const source = expandedOf.get(edge.sceneId);
    if (!source) continue;
    const sourceRow = source.expanded && source.rows.some((row) => row.key === sectionKey(edge.sourceSection))
      ? `out:${sectionKey(edge.sourceSection)}` : "out";
    let target: string;
    let targetHandle = "in";
    let loop = false;
    if (edge.broken === "scene" || edge.broken === "after-last") {
      const ghostId = edge.broken === "scene" ? `ghost:${edge.brokenName}` : `ghost-next:${edge.sceneId}`;
      if (!ghosts.has(ghostId)) {
        const origin = positions.get(edge.sceneId) ?? {x: 0, y: 0};
        const count = ghostCount.get(edge.sceneId) ?? 0;
        ghostCount.set(edge.sceneId, count + 1);
        ghosts.set(ghostId, {
          id: ghostId, type: "ghost", position: {x: origin.x + sceneWidth + 90, y: origin.y + 8 + count * 48},
          data: {name: edge.brokenName ?? "next", reason: edge.broken}, draggable: false, connectable: false, selectable: false,
        });
      }
      target = ghostId;
    } else {
      target = edge.target!;
      const targetData = expandedOf.get(target);
      if (edge.internal) {
        if (!source.expanded) continue;
        const rowKey = edge.targetLabel ?? source.rows[0]?.key ?? topKey;
        if (!source.rows.some((row) => row.key === rowKey)) continue;
        targetHandle = `rin:${rowKey}`;
        loop = sourceRow !== "out";
        if (!loop) targetHandle = `in:${rowKey}`;
      } else if (targetData?.expanded && edge.targetLabel && targetData.rows.some((row) => row.key === edge.targetLabel)) {
        targetHandle = `in:${edge.targetLabel}`;
      }
    }
    const data: StoryEdgeData = {
      kind: edge.kind, next: edge.next, text: edge.text, condition: edge.condition, conditional: edge.conditional,
      broken: edge.broken !== null, loop, emphasis: edgeEmphasis(edge, selection, highlight),
    };
    const color = markerColor(data);
    edges.push({
      id: edge.id, type: "story", source: edge.sceneId, target, sourceHandle: sourceRow, targetHandle, data,
      markerEnd: marker(color, edge.next), selected: selection?.type === "edge" && selection.id === edge.id,
      zIndex: data.emphasis === "route" || data.emphasis === "active" ? 1 : 0,
    });
  }
  return {nodes: [...sceneNodes, ...ghosts.values()], edges};
}

// Label mode (a single Story without an index) ------------------------------------

export function buildLabelNodes(
  infos: readonly LabelNodeInfo[],
  edges: readonly LabelEdgeInfo[],
  positions: ReadonlyMap<string, Point>,
  selection: Selection | null,
  highlight: Set<string> | null,
  group: ReadonlySet<string>,
): {nodes: FlowNode[]; edges: StoryFlowEdge[]} {
  const nodes: FlowNode[] = infos.map((info): LabelFlowNode => ({
    id: info.key, type: "label", position: positions.get(info.key) ?? {x: 0, y: 0},
    data: {info, emphasis: highlight ? (highlight.has(info.key) ? "match" : "dim") : "normal"},
    selected: group.has(info.key),
  }));
  const ghosts = new Map<string, GhostFlowNode>();
  const flowEdges: StoryFlowEdge[] = [];
  for (const edge of edges) {
    let target = edge.target;
    if (target === null) {
      const name = edge.edge?.brokenName ?? edge.edge?.target ?? "?";
      const ghostId = `ghost:${name}`;
      if (!ghosts.has(ghostId)) {
        const origin = positions.get(edge.source) ?? {x: 0, y: 0};
        const sourceInfo = infos.find((info) => info.key === edge.source);
        const sourceHeight = sourceInfo ? labelHeight(sourceInfo) : labelNodeHeight;
        ghosts.set(ghostId, {
          id: ghostId, type: "ghost", position: {x: origin.x + labelNodeWidth + 90, y: origin.y + sourceHeight / 2 - 18 + ghosts.size * 44},
          data: {name, reason: edge.edge?.broken === "after-last" ? "after-last" : "scene"}, draggable: false, connectable: false, selectable: false,
        });
      }
      target = ghostId;
    }
    const graphEdge = edge.edge;
    const data: StoryEdgeData = {
      kind: edge.kind, next: graphEdge?.next ?? false, text: graphEdge?.text, condition: graphEdge?.condition ?? null,
      conditional: graphEdge?.conditional ?? false, broken: edge.target === null, loop: false,
      emphasis: selection?.type === "label" && (edge.source === selection.id || edge.target === selection.id) ? "active" : "normal",
    };
    flowEdges.push({
      id: edge.id, type: "story", source: edge.source, target, sourceHandle: "out", targetHandle: "in", data,
      markerEnd: marker(markerColor(data), edge.kind === "fall"), selected: selection?.type === "edge" && selection.id === edge.id,
      selectable: edge.kind !== "fall",
    });
  }
  return {nodes: [...nodes, ...ghosts.values()], edges: flowEdges};
}
