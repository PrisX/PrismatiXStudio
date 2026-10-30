import {useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent} from "react";
import {
  Background, BackgroundVariant, MiniMap, ReactFlow, SelectionMode, applyNodeChanges, useNodesInitialized, useReactFlow, useStore, useUpdateNodeInternals,
  type FinalConnectionState, type NodeChange, type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import "../flow.css";
import {toast} from "sonner";
import {ArrowRight, Asterisk, ClipboardPaste, FilePlus2, FileText, Flag, FolderPlus, Play, X} from "lucide-react";
import {cn} from "@/lib/utils";
import {isLowDetail} from "@/lib/flow/lod";
import {useT} from "@/lib/i18n";
import {flowMessages} from "@/lib/i18n/messages/flow";
import {shortcutKeys, useRegisterCommands} from "@/lib/commands";
import {undoLatest} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {buildLabelGraph, routeThrough, topKey, type FlowGraph} from "@/lib/flow/graph";
import {
  chapterKey, contains, layoutLabels, layoutScenes, placeMissing, sceneWidth, unlistedChapter, type ChapterLayout, type Point, type Rect,
} from "@/lib/flow/layout";
import type {ConnectionKind} from "@/lib/flow/story-edit";
import {ContextMenu, ContextMenuTrigger} from "@/components/ui/context-menu";
import {ShortcutKeys} from "@/components/studio/primitives";
import {NodeSearch, bothLanguages, type NodeSearchEntry, type NodeSearchGroup} from "@/components/studio/node-search";
import {slugify, uniqueId} from "@/lib/flow/index-edit";
import {useFlowUi, isExpanded} from "../ui";
import {sessionViewport, useSavedPositions} from "../persist";
import {
  connect, copyIdsFor, createChapterWithScene, createConnectedScene, createLabel, createScene, deleteChapter, duplicateScenes, editEdge,
  flowHistory, moveSceneTo, moveScenesTo, openInStory,
} from "../actions";
import type {VariableOption} from "../panels/ConditionInput";
import {
  buildLabelNodes, buildSceneGraph, chapterFrames, estimateSceneSize, labelKey, lowDetailEdges, sceneKey, stableEdges, stableNodes,
  type Highlight,
} from "./build";
import {nodeTypes, type ChapterFlowNode, type CharacterFace, type FlowNode, type SceneNodeData} from "./nodes";
import {edgeTypes, type StoryFlowEdge} from "./edges";
import {ConnectPopover, type PendingConnection} from "./ConnectPopover";
import {CanvasMenu, type CanvasOps, type MenuTarget} from "./menus";

// The graph canvas. Positions come from flow.json, then from the automatic
// layout for anything not placed yet; dragging saves them back. Connecting two
// nodes asks what to write; dropping a scene on another chapter's frame moves
// it; dropping a connection on the empty canvas, a double-click there or
// Tab opens the node search (new scenes, chapters or labels, and the ones
// that exist). Click, Shift/Ctrl-click and Shift-drag select; right-click
// opens the menu of what is under the pointer; the keys are commands (see
// the cheatsheet).

export interface CanvasProps {
  graph: FlowGraph;
  /** Show one Story's labels instead of scenes (project without a story index). */
  labelScene: string | null;
  matches: Set<string> | null;
  faces(speakers: readonly string[]): {faces: CharacterFace[]; extra: number};
  uiEntries: ReadonlySet<string>;
  missingFiles: ReadonlySet<string>;
  variables: readonly VariableOption[];
  ready: boolean;
}

const fitOptions = {padding: 0.14, duration: 250, maxZoom: 1.1};
const multiKeys = ["Shift", "Control", "Meta"];

/** The node search: where it opened, and the connection it continues (one dropped on the empty canvas). */
interface SearchRequest {
  /** Canvas-relative position of the popup. */
  x: number;
  y: number;
  /** Where a new node goes (flow coordinates). */
  point: Point;
  from?: {node: string; section?: string | null; label: string};
}

/** A label name a jump can name (`*name`). */
const labelName = /^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u;

/** Where a new node's top-left goes: centred under the pointer, or just right of a dropped connection's end. */
function placeFor(request: SearchRequest, width: number, header: number): Point {
  return request.from ? {x: request.point.x, y: request.point.y - header} : {x: request.point.x - width / 2, y: request.point.y - header};
}

/** Keyboard focus is on the canvas itself (a node, an edge or the pane), not a field or a popover on it. */
function canvasKeys(): boolean {
  const active = document.activeElement;
  return active instanceof HTMLElement && active.closest(".flow-canvas") !== null && active.closest("input, textarea, [role=dialog]") === null;
}

function centre(node: FlowNode): Point {
  return {x: node.position.x + (node.measured?.width ?? 248) / 2, y: node.position.y + (node.measured?.height ?? 100) / 2};
}

/** The candidate nearest `from` in `direction`, favouring ones straight ahead. */
function nearestToward(from: FlowNode, candidates: readonly FlowNode[], direction: Point): FlowNode | undefined {
  const origin = centre(from);
  let best: FlowNode | undefined;
  let bestScore = Infinity;
  for (const node of candidates) {
    if (node.id === from.id) continue;
    const point = centre(node);
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    const along = dx * direction.x + dy * direction.y;
    if (along <= 1) continue;
    const across = Math.abs(dx * direction.y) + Math.abs(dy * direction.x);
    const score = along + across * 2.5;
    if (score < bestScore) {
      bestScore = score;
      best = node;
    }
  }
  return best;
}

export function FlowCanvas({graph, labelScene, matches, faces, uiEntries, missingFiles, variables, ready: readyNow}: CanvasProps) {
  // Once everything has been read, later additions (a new scene) never blank the canvas.
  const everReady = useRef(false);
  if (readyNow) everReady.current = true;
  const ready = everReady.current;
  const t = useT(flowMessages);
  const flow = useReactFlow<FlowNode, StoryFlowEdge>();
  const root = useProject((state) => state.root);
  const index = useProject((state) => state.storyIndex);
  const selection = useFlowUi((state) => state.selection);
  const group = useFlowUi((state) => state.group);
  const picking = useFlowUi((state) => state.picking);
  const placements = useFlowUi((state) => state.placements);
  const route = useFlowUi((state) => state.route);
  const showLabels = useFlowUi((state) => state.showLabels);
  const expandedSet = useFlowUi((state) => state.expanded);
  const focus = useFlowUi((state) => state.focus);
  const select = useFlowUi((state) => state.select);
  const saved = useSavedPositions(root);
  const wrapper = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<PendingConnection | null>(null);
  const [dropChapter, setDropChapter] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const [search, setSearch] = useState<SearchRequest | null>(null);
  const clipboard = useFlowUi((state) => state.clipboard);
  /** Set by the node, edge or pane handler of the right-click that is opening the menu. */
  const menuTarget = useRef<MenuTarget | null>(null);
  /** Where the pointer last was on the canvas (flow coordinates): Ctrl+V pastes there. */
  const pointer = useRef<Point | null>(null);
  /** The same in screen coordinates: Tab opens the node search there. */
  const pointerClient = useRef<Point | null>(null);
  /** The last step taken along a connection, so the opposite arrow goes back the same way. */
  const trail = useRef<{from: string; to: string; forward: boolean} | null>(null);
  const dataCache = useRef(new Map<string, SceneNodeData>());
  // The last build's nodes and edges, handed back where nothing changed (build.ts stableNodes, stableEdges).
  const nodeCache = useRef(new Map<string, FlowNode>());
  const edgeCache = useRef(new Map<string, StoryFlowEdge>());
  const lowDetailCache = useRef(new WeakMap<StoryFlowEdge, StoryFlowEdge>());
  /** Each chapter's automatic layout, kept while its scenes, sizes and connections stay the same. */
  const layoutCache = useRef(new Map<string, ChapterLayout>());
  const fitted = useRef(false);
  /** The view follows the whole graph until the author pans or zooms. */
  const autoFit = useRef(false);
  const dropChapterRef = useRef<string | null>(null);
  const frameRects = useRef(new Map<string, Rect>());
  const nodeType = labelScene ? "label" : "scene";

  const expanded = useCallback((id: string) => isExpanded({showLabels, expanded: expandedSet}, id), [showLabels, expandedSet]);
  const chapters = useMemo(() => (index?.chapters ?? []).map((chapter) => ({id: chapter.id, title: chapter.title || chapter.id})), [index]);
  const chapterOrder = useMemo(() => chapters.map((chapter) => chapter.id), [chapters]);

  // Scene mode ---------------------------------------------------------------------
  const sizeOf = useCallback((id: string) => {
    const scene = graph.byId.get(id);
    return scene ? estimateSceneSize(scene, expanded(id), missingFiles.has(scene.path)) : {width: 248, height: 104};
  }, [graph, expanded, missingFiles]);

  // Re-run the automatic layout only when the structure changes.
  const structure = useMemo(() => {
    if (labelScene || !ready) return "";
    const parts: string[] = [];
    for (const scene of graph.scenes) parts.push(`${scene.id}@${chapterKey(scene.chapterId)}:${sizeOf(scene.id).height}`);
    for (const edge of graph.edges) if (edge.target && !edge.internal) parts.push(`${edge.sceneId}>${edge.target}`);
    return `${chapterOrder.join(",")}|${parts.join(";")}`;
  }, [graph, sizeOf, chapterOrder, labelScene, ready]);
  const autoScenes = useMemo(
    () => (labelScene || !structure ? new Map<string, Point>() : layoutScenes(graph, chapterOrder, sizeOf, layoutCache.current)),
    [structure], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Placed by the author, then where a new, duplicated or pasted scene was asked to go.
  const savedScenes = useMemo(() => {
    const result = new Map<string, Point>();
    for (const [key, point] of saved.positions) if (key.startsWith("scene:")) result.set(key.slice(6), point);
    for (const [id, point] of placements) result.set(id, point);
    return result;
  }, [saved.positions, placements]);
  const order = useMemo(() => graph.scenes.map((scene) => scene.id), [graph]);
  const scenePositions = useMemo(
    () => (labelScene ? new Map<string, Point>() : placeMissing(order, savedScenes, autoScenes, sizeOf)),
    [labelScene, order, savedScenes, autoScenes], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // A placement is kept in flow.json once its scene exists (part of making it, not a move of its own).
  useEffect(() => {
    if (labelScene || !saved.ready || placements.size === 0) return;
    const arrived = [...placements].filter(([id]) => graph.byId.has(id));
    if (arrived.length === 0) return;
    const next = new Map(saved.positions);
    for (const [id, point] of arrived) next.set(sceneKey(id), point);
    saved.save(next, {history: false});
    useFlowUi.setState((state) => {
      const rest = new Map(state.placements);
      for (const [id] of arrived) rest.delete(id);
      return {placements: rest};
    });
  }, [placements, graph, saved, labelScene]);

  // A scene moved to another chapter from the outline or inspector forgets its
  // placed position, so it is placed again beside its new neighbours.
  const lastChapters = useRef<Map<string, string> | null>(null);
  const droppedOnCanvas = useRef(new Set<string>());
  useEffect(() => {
    if (labelScene || !saved.ready) return;
    const current = new Map(graph.scenes.map((scene) => [scene.id, chapterKey(scene.chapterId)]));
    const previous = lastChapters.current;
    lastChapters.current = current;
    if (!previous) return;
    const forget: string[] = [];
    for (const [id, chapter] of current) {
      const before = previous.get(id);
      if (before !== undefined && before !== chapter && !droppedOnCanvas.current.has(id) && saved.positions.has(sceneKey(id))) forget.push(id);
    }
    droppedOnCanvas.current.clear();
    if (forget.length === 0) return;
    const next = new Map(saved.positions);
    for (const id of forget) next.delete(sceneKey(id));
    // Follows the move (or its undo); not an edit of its own.
    saved.save(next, {history: false});
  }, [graph, labelScene, saved]);

  const routeSets = useMemo(
    () => (selection?.type === "scene" && !labelScene ? routeThrough(graph, selection.id, route) : null),
    [graph, selection, route, labelScene],
  );
  const highlight: Highlight = useMemo(() => ({route: routeSets, matches}), [routeSets, matches]);

  // Label mode ---------------------------------------------------------------------
  const labelGraph = useMemo(() => (labelScene ? buildLabelGraph(graph, labelScene) : null), [graph, labelScene]);
  const labelPositions = useMemo(() => {
    if (!labelGraph || !labelScene) return new Map<string, Point>();
    const auto = layoutLabels(labelGraph.nodes, labelGraph.edges);
    const savedLabels = new Map<string, Point>();
    for (const node of labelGraph.nodes) {
      const point = saved.positions.get(labelKey(labelScene, node.key));
      if (point) savedLabels.set(node.key, point);
    }
    return placeMissing(labelGraph.nodes.map((node) => node.key), savedLabels, auto, () => ({width: 208, height: 64}));
  }, [labelGraph, labelScene, saved.positions]);

  // Nodes and edges -------------------------------------------------------------------
  const built = useMemo(() => {
    // Wait for every scene and the saved positions, so nothing jumps into place.
    if (!saved.ready || !ready) return {nodes: [] as FlowNode[], edges: [] as StoryFlowEdge[]};
    const result = labelGraph
      ? buildLabelNodes(labelGraph.nodes, labelGraph.edges, labelPositions, selection, matches, group)
      : buildSceneGraph({
        graph, chapters, unlistedTitle: t("chapter.unlisted"), positions: scenePositions, expanded, selection, group, highlight,
        faces, uiEntries, missingFiles, cache: dataCache.current,
      });
    return {nodes: stableNodes(result.nodes, nodeCache.current), edges: stableEdges(result.edges, edgeCache.current)};
  }, [saved.ready, ready, graph, labelGraph, labelPositions, chapters, scenePositions, expanded, selection, group, highlight, faces, uiEntries, missingFiles, matches, t]);

  const [nodes, setNodes] = useState<FlowNode[]>([]);

  // Far zoomed out, scenes are drawn as title and colour only (lib/flow/lod.ts) and
  // connect at their own in/out; the per-label handles of an expanded one are not drawn.
  const lowDetail = useStore((state) => isLowDetail(state.transform[2]));
  const updateNodeInternals = useUpdateNodeInternals();
  const edges = useMemo(
    () => (!lowDetail || labelScene ? built.edges : lowDetailEdges(built.edges, lowDetailCache.current)),
    [built.edges, lowDetail, labelScene],
  );
  const lowDetailSeen = useRef(lowDetail);
  useEffect(() => {
    if (lowDetailSeen.current === lowDetail) return;
    lowDetailSeen.current = lowDetail;
    // A node that never showed its other face has not measured that face's handles.
    const frame = requestAnimationFrame(() => updateNodeInternals(nodes.filter((node) => node.type === "scene").map((node) => node.id)));
    return () => cancelAnimationFrame(frame);
  }, [lowDetail]); // eslint-disable-line react-hooks/exhaustive-deps

  const framesFor = useCallback((list: FlowNode[], drop: string | null) => {
    if (labelScene) return list;
    const previous = new Map<string, ChapterFlowNode>();
    const others: FlowNode[] = [];
    for (const node of list) {
      if (node.type === "chapter") previous.set(node.id, node);
      else others.push(node);
    }
    const dimChapters = highlight.route || highlight.matches;
    const frames = chapterFrames(others, chapters, t("chapter.unlisted"), previous, drop, (chapter) => {
      if (!dimChapters) return "normal";
      const wanted = highlight.route?.scenes ?? highlight.matches!;
      return others.some((node) => node.type === "scene" && chapterKey(node.data.scene.chapterId) === chapter && wanted.has(node.id)) ? "normal" : "dim";
    }, selection);
    return [...frames, ...others];
  }, [labelScene, chapters, highlight, selection, t]);

  // The nodes on the canvas also carry what React Flow measured. A node the
  // build handed back unchanged stays the very object on the canvas (with its
  // size), so React Flow does not draw it again.
  const lastBuilt = useRef(new Map<string, FlowNode>());
  useEffect(() => {
    const before = lastBuilt.current;
    lastBuilt.current = new Map(built.nodes.map((node) => [node.id, node]));
    setNodes((previous) => {
      const shown = new Map(previous.map((node) => [node.id, node]));
      const next = built.nodes.map((node) => {
        const current = shown.get(node.id);
        if (!current) return node;
        if (before.get(node.id) === node && current.position.x === node.position.x && current.position.y === node.position.y) return current;
        return current.measured ? {...node, measured: current.measured} : node;
      });
      return framesFor(next, dropChapter);
    });
  }, [built, framesFor]); // eslint-disable-line react-hooks/exhaustive-deps

  const onNodesChange = useCallback((changes: NodeChange<FlowNode>[]) => {
    // Selection: React Flow reports clicks, Shift/Ctrl-clicks and the marquee; the store keeps it.
    const ui = useFlowUi.getState();
    if (!ui.picking) {
      let next: Set<string> | null = null;
      for (const change of changes) {
        if (change.type !== "select" || flow.getNode(change.id)?.type !== nodeType) continue;
        next ??= new Set(ui.group);
        if (change.selected) next.add(change.id);
        else next.delete(change.id);
      }
      if (next && (next.size !== ui.group.size || [...next].some((id) => !ui.group.has(id)))) ui.selectNodes(nodeType, next);
    }
    const relevant = changes.filter((change) => change.type === "position" || change.type === "dimensions");
    if (relevant.length === 0) return;
    setNodes((previous) => framesFor(applyNodeChanges(relevant, previous), dropChapterRef.current));
  }, [framesFor, flow, nodeType]);

  const persistPositions = useCallback((list: FlowNode[]) => {
    const next = new Map(saved.positions);
    for (const node of list) {
      if (node.type === "scene") next.set(sceneKey(node.id), node.position);
      else if (node.type === "label" && labelScene) next.set(labelKey(labelScene, node.id), node.position);
    }
    saved.save(next);
  }, [saved, labelScene]);

  // Canvas API for commands, menus and the toolbar ------------------------------------
  const autoLayout = useCallback(() => {
    const next = new Map([...saved.positions].filter(([key]) => (labelScene ? !key.startsWith(`label:${labelScene}#`) : !key.startsWith("scene:"))));
    saved.save(next, {immediate: true});
    toast(t("toolbar.autoLayout.done"), {action: {label: t("toast.undo"), onClick: () => undoLatest(flowHistory, t("history.positions"))}});
    setTimeout(() => void flow.fitView(fitOptions), 60);
  }, [saved, labelScene, flow, t]);

  useEffect(() => {
    useFlowUi.setState({
      canvas: {
        fit: () => void flow.fitView(fitOptions),
        autoLayout,
        zoomIn: () => void flow.zoomIn({duration: 150}),
        zoomOut: () => void flow.zoomOut({duration: 150}),
      },
    });
    return () => useFlowUi.setState({canvas: null});
  }, [flow, autoLayout]);

  // First view: the last viewport of this session, or everything. Wait until
  // React Flow has measured the nodes, so the fit uses their real size and the
  // graph is centred instead of sitting off to one side of an empty canvas.
  const initialized = useNodesInitialized();
  // Large graphs render only what is visible, so not every node gets measured.
  const measured = initialized || nodes.length > 120;
  useEffect(() => {
    if (fitted.current || !ready || !saved.ready || nodes.length === 0 || !measured) return;
    fitted.current = true;
    const last = root ? sessionViewport.get(`${root}#${labelScene ?? ""}`) : undefined;
    requestAnimationFrame(() => {
      if (last) void flow.setViewport(last);
      else {
        autoFit.current = true;
        void flow.fitView({...fitOptions, duration: 0});
      }
    });
  }, [ready, saved.ready, nodes.length, measured, flow, root, labelScene]);

  // Until the author pans or zooms, keep the whole graph in view while the
  // canvas settles (side panels opening, the window resizing).
  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (autoFit.current) void flow.fitView({...fitOptions, duration: 0});
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [flow]);

  // Centre on a node when asked (outline, problems, search).
  useEffect(() => {
    if (!focus) return;
    const node = flow.getNode(focus.id);
    if (!node) return;
    const width = node.measured?.width ?? 248;
    const height = node.measured?.height ?? 104;
    const zoom = Math.max(flow.getZoom(), 0.85);
    void flow.setCenter(node.position.x + width / 2, node.position.y + height / 2, {zoom, duration: 250});
  }, [focus, flow]);

  // Interaction ------------------------------------------------------------------------
  const sceneTitle = useCallback((id: string) => graph.byId.get(id)?.title ?? id, [graph]);

  /** The chapter whose frame holds `point` (null: none, or the unlisted frame). */
  const chapterAt = useCallback((point: Point): string | null => {
    for (const node of flow.getNodes()) {
      if (node.type !== "chapter" || node.data.unlisted) continue;
      if (contains({...node.position, width: node.width ?? 0, height: node.height ?? 0}, point)) return node.data.id;
    }
    return null;
  }, [flow]);

  /**
   * Keeps every scene where it is now while scenes are added at chosen spots:
   * otherwise the automatic layout of the ones never placed by hand reflows
   * around the newcomers.
   */
  const pinLayout = useCallback((extra: ReadonlyMap<string, Point> = new Map()) => {
    const placed = new Map<string, Point>();
    for (const node of flow.getNodes()) if (node.type === "scene" && !saved.positions.has(sceneKey(node.id))) placed.set(node.id, node.position);
    for (const [id, point] of extra) placed.set(id, point);
    useFlowUi.getState().place(placed);
  }, [flow, saved.positions]);

  const selectedScenes = useCallback(() => [...useFlowUi.getState().group].filter((id) => graph.byId.has(id)), [graph]);

  const newSceneAt = useCallback((point: Point) => {
    if (!index) {
      useFlowUi.getState().openDialog({kind: "createIndex"});
      return;
    }
    pinLayout();
    useFlowUi.getState().openDialog({kind: "newScene", chapterId: chapterAt(point) ?? undefined, at: {x: point.x - sceneWidth / 2, y: point.y - 24}});
  }, [index, chapterAt, pinLayout]);

  /** Copies of `ids`, placed by `offset` from the originals (or around `at`). */
  const placeCopies = useCallback((ids: string[], where: {offset?: Point; at?: Point}) => {
    if (!index || ids.length === 0) return;
    const originals = ids.map((id) => flow.getNode(id)).filter((node) => node !== undefined);
    const left = Math.min(...originals.map((node) => node.position.x));
    const top = Math.min(...originals.map((node) => node.position.y));
    // Below the originals unless told where (they would hide the originals' handles otherwise).
    const bottom = Math.max(...originals.map((node) => node.position.y + (node.measured?.height ?? 104)));
    const shift = where.at ? {x: where.at.x - left, y: where.at.y - top} : where.offset ?? {x: 0, y: bottom - top + 40};
    const copies = copyIdsFor(ids);
    const placed = new Map<string, Point>();
    originals.forEach((node) => placed.set(copies[ids.indexOf(node.id)]!, {x: node.position.x + shift.x, y: node.position.y + shift.y}));
    pinLayout(placed);
    void duplicateScenes(ids).then((made) => {
      if (made.length > 0) useFlowUi.getState().selectNodes("scene", made, made[0]);
    });
  }, [index, flow, pinLayout]);

  const copyScenes = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    useFlowUi.setState({clipboard: ids});
    void navigator.clipboard?.writeText(ids.join("\n")).catch(() => undefined);
    toast(t("toast.copiedScenes", {count: ids.length, keys: shortcutKeys("mod+v").join("+")}));
  }, [t]);

  const paste = useCallback((point?: Point) => {
    const ids = useFlowUi.getState().clipboard.filter((id) => graph.byId.has(id));
    const at = point ?? pointer.current;
    placeCopies(ids, at ? {at} : {});
  }, [graph, placeCopies]);

  /** Delete: the given scenes, or what is selected (scenes, a connection, an empty chapter). */
  const remove = useCallback((ids: string[]) => {
    const ui = useFlowUi.getState();
    let scenes = ids.filter((id) => graph.byId.has(id));
    if (ids.length === 0) {
      const current = ui.selection;
      if (current?.type === "edge" && graph.edgesById.has(current.id)) {
        ui.openDialog({kind: "deleteEdge", edgeId: current.id});
        return;
      }
      if (current?.type === "chapter") {
        if (current.id === unlistedChapter || !index?.chapters.some((chapter) => chapter.id === current.id)) return;
        if (graph.scenes.some((scene) => scene.chapterId === current.id)) toast(t("chapter.deleteBlocked"));
        else {
          void deleteChapter(current.id);
          ui.select(null);
        }
        return;
      }
      scenes = selectedScenes();
    }
    if (labelScene || !index || scenes.length === 0) return;
    ui.openDialog(scenes.length === 1 ? {kind: "deleteScene", sceneId: scenes[0]!} : {kind: "deleteScenes", sceneIds: scenes});
  }, [graph, index, labelScene, selectedScenes, t]);

  const selectAll = useCallback(() => {
    const ids = flow.getNodes().filter((node) => node.type === nodeType).map((node) => node.id);
    useFlowUi.getState().selectNodes(nodeType, ids);
  }, [flow, nodeType]);

  const ops: CanvasOps = useMemo(() => ({
    fit: () => void flow.fitView(fitOptions),
    fitNodes: (ids) => void flow.fitView({...fitOptions, nodes: ids.map((id) => ({id}))}),
    autoLayout,
    selectAll,
    newSceneAt,
    duplicate: (ids) => placeCopies(ids, {}),
    copy: copyScenes,
    paste,
    remove,
  }), [flow, autoLayout, selectAll, newSceneAt, placeCopies, copyScenes, paste, remove]);

  const openSelection = useCallback(() => {
    const current = useFlowUi.getState().selection;
    if (!current) return;
    if (current.type === "scene") openInStory(current.id);
    else if (current.type === "label" && labelScene) openInStory(labelScene, {label: current.id === topKey ? undefined : current.id});
    else if (current.type === "edge") {
      const edge = graph.edgesById.get(current.id);
      if (edge) openInStory(edge.sceneId, {line: edge.line});
    }
  }, [graph, labelScene]);

  /** Arrow keys: ←/→ follow connections back and forth (or the nearest node that way), ↑/↓ the nearest node. */
  const navigate = useCallback((direction: "left" | "right" | "up" | "down") => {
    const ui = useFlowUi.getState();
    const candidates = flow.getNodes().filter((node) => node.type === nodeType);
    const current = ui.selection;
    const from = current?.type === nodeType ? candidates.find((node) => node.id === current.id) : undefined;
    const vectors = {left: {x: -1, y: 0}, right: {x: 1, y: 0}, up: {x: 0, y: -1}, down: {x: 0, y: 1}};
    let best: FlowNode | undefined;
    let followed = false;
    if (!from) best = candidates.find((node) => node.type === "scene" && node.data.scene.entry) ?? candidates[0];
    else if (direction === "left" || direction === "right") {
      const forward = direction === "right";
      const linked = new Set(built.edges.filter((edge) => (forward ? edge.source : edge.target) === from.id).map((edge) => (forward ? edge.target : edge.source)));
      linked.delete(from.id);
      const back = trail.current && trail.current.to === from.id && trail.current.forward !== forward ? trail.current.from : null;
      const options = candidates.filter((node) => linked.has(node.id));
      if (back && linked.has(back)) best = options.find((node) => node.id === back);
      else if (options.length > 0) {
        const origin = centre(from);
        const score = (node: FlowNode) => {
          const point = centre(node);
          const dx = (point.x - origin.x) * (forward ? 1 : -1);
          return (dx > 0 ? dx : 5000 - dx) + Math.abs(point.y - origin.y) * 1.5;
        };
        best = options.reduce((a, b) => (score(b) < score(a) ? b : a));
      }
      followed = best !== undefined;
      best ??= nearestToward(from, candidates, vectors[direction]);
      if (followed && best) trail.current = {from: from.id, to: best.id, forward};
    } else best = nearestToward(from, candidates, vectors[direction]);
    if (!followed) trail.current = null;
    if (!best) return;
    ui.select({type: nodeType, id: best.id});
    ui.focusNode(best.id);
  }, [flow, nodeType, built.edges]);

  // Node search ------------------------------------------------------------------------

  const openSearch = useCallback((client: Point, from?: SearchRequest["from"]) => {
    const box = wrapper.current?.getBoundingClientRect();
    if (!box) return;
    useFlowUi.getState().pick(null);
    setPending(null);
    setSearch({x: client.x - box.left, y: client.y - box.top, point: flow.screenToFlowPosition(client), from});
  }, [flow]);

  const closeSearch = useCallback(() => {
    setSearch(null);
    // Keep the canvas's keys unless the press that closed it went to a field elsewhere.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) wrapper.current?.focus({preventScroll: true});
    });
  }, []);

  /**
   * Selects a node once it is on the canvas (a new one appears after the
   * project reloads), bringing it into view when it is partly off screen.
   */
  const selectWhenShown = useCallback((type: "scene" | "label", id: string, then?: () => void) => {
    let tries = 0;
    const attempt = () => {
      const node = flow.getNode(id);
      const box = wrapper.current?.getBoundingClientRect();
      if (node && box) {
        useFlowUi.getState().select({type, id});
        const start = flow.flowToScreenPosition(node.position);
        const end = flow.flowToScreenPosition({x: node.position.x + (node.measured?.width ?? 248), y: node.position.y + (node.measured?.height ?? 100)});
        if (start.x < box.left || start.y < box.top || end.x > box.right || end.y > box.bottom) useFlowUi.getState().focusNode(id);
        then?.();
      } else if (tries++ < 30) setTimeout(attempt, 100);
    };
    attempt();
  }, [flow]);

  /** The chapter a new scene at `point` joins: the frame it is in, else the nearest one. */
  const chapterNear = useCallback((point: Point): string | null => {
    const inside = chapterAt(point);
    if (inside) return inside;
    let best: string | null = null;
    let distance = Infinity;
    for (const node of flow.getNodes()) {
      if (node.type !== "chapter" || node.data.unlisted) continue;
      const right = node.position.x + (node.width ?? 0);
      const bottom = node.position.y + (node.height ?? 0);
      const away = Math.hypot(Math.max(node.position.x - point.x, 0, point.x - right), Math.max(node.position.y - point.y, 0, point.y - bottom));
      if (away < distance) {
        distance = away;
        best = node.data.id;
      }
    }
    return best ?? index?.chapters.at(-1)?.id ?? null;
  }, [chapterAt, flow, index]);

  /** The scene of `chapter` a new one at `point` follows in reading order: the last one to its left. */
  const sceneBefore = useCallback((chapter: string | null, point: Point): string | undefined => {
    if (!chapter) return undefined;
    let best: {id: string; order: number} | undefined;
    for (const node of flow.getNodes()) {
      if (node.type !== "scene" || node.data.scene.chapterId !== chapter || node.position.x > point.x) continue;
      if (!best || node.data.scene.order > best.order) best = {id: node.id, order: node.data.scene.order};
    }
    return best?.id;
  }, [flow]);

  /** A new scene where the search was opened; without a title it gets a default one and is renamed in place. */
  const newSceneFromSearch = useCallback((request: SearchRequest, title: string | null) => {
    const state = useProject.getState();
    if (!state.storyIndex) return;
    const taken = new Set(state.scenes.map((scene) => scene.id));
    const id = uniqueId(slugify(title ?? "", uniqueId(`scene-${state.scenes.length + 1}`, taken)), taken);
    const source = request.from ? graph.byId.get(request.from.node) : undefined;
    const chapter = source ? chapterAt(request.point) ?? source.chapterId ?? chapterNear(request.point) : chapterNear(request.point);
    const after = source && source.chapterId === chapter ? source.id : sceneBefore(chapter, request.point);
    pinLayout(new Map([[id, placeFor(request, sceneWidth, 24)]]));
    const options = {id, title: title ?? t("search.newScene"), chapterId: chapter, after};
    const made = request.from ? createConnectedScene(options, {sceneId: request.from.node, section: request.from.section}) : createScene(options);
    void made.then((ok) => {
      if (ok) selectWhenShown("scene", id, () => title === null && useFlowUi.getState().rename({type: "scene", id}));
    });
  }, [graph, chapterAt, chapterNear, sceneBefore, pinLayout, selectWhenShown, t]);

  /** A new chapter whose first scene sits where the search was opened; its title is edited next. */
  const newChapterFromSearch = useCallback((request: SearchRequest) => {
    const state = useProject.getState();
    if (!state.storyIndex) return;
    const chapterId = uniqueId(`chapter-${state.storyIndex.chapters.length + 1}`, state.storyIndex.chapters.map((chapter) => chapter.id));
    const sceneId = uniqueId(`scene-${state.scenes.length + 1}`, state.scenes.map((scene) => scene.id));
    pinLayout(new Map([[sceneId, placeFor(request, sceneWidth, 24)]]));
    const from = request.from ? {sceneId: request.from.node, section: request.from.section} : undefined;
    void createChapterWithScene({id: chapterId, title: t("search.newChapter")}, {id: sceneId, title: t("search.newScene")}, from).then((ok) => {
      if (ok) selectWhenShown("scene", sceneId, () => useFlowUi.getState().rename({type: "chapter", id: chapterId}));
    });
  }, [pinLayout, selectWhenShown, t]);

  /** A new label of the single Story (no story index), placed where the search was opened. */
  const newLabelFromSearch = useCallback((request: SearchRequest, name: string | null) => {
    const scene = labelScene ? graph.byId.get(labelScene) : undefined;
    if (!labelScene || !scene) return;
    const taken = scene.sections.flatMap((section) => (section.label ? [section.label] : []));
    const label = name ?? uniqueId(`label-${taken.length + 1}`, taken);
    // Every label keeps its place, so the automatic layout does not reflow around the newcomer.
    const next = new Map(saved.positions);
    for (const node of flow.getNodes()) if (node.type === "label" && !next.has(labelKey(labelScene, node.id))) next.set(labelKey(labelScene, node.id), node.position);
    next.set(labelKey(labelScene, label), placeFor(request, 208, 19));
    saved.save(next, {history: false});
    void createLabel(labelScene, label, request.from ? {section: request.from.section ?? null} : undefined).then((ok) => {
      if (ok) selectWhenShown("label", label);
    });
  }, [labelScene, graph, saved, flow, selectWhenShown]);

  const searchGroups: NodeSearchGroup[] = useMemo(() => [
    {id: "create", title: t("search.group.create")},
    {id: "nodes", title: t(search?.from ? (labelScene ? "search.group.connectLabels" : "search.group.connectScenes") : (labelScene ? "search.group.labels" : "search.group.scenes"))},
  ], [t, search?.from, labelScene]);

  const searchEntries = useMemo((): NodeSearchEntry[] => {
    if (!search) return [];
    const request = search;
    const from = request.from;
    const tint = "var(--cat-flow)";
    const jumpHint = from ? t("search.jump.hint", {from: from.label}) : undefined;
    const entries: NodeSearchEntry[] = [];
    const goTo = (type: "scene" | "label", id: string) => {
      const ui = useFlowUi.getState();
      ui.select({type, id});
      ui.focusNode(id);
      ui.setTab("inspector");
    };
    if (labelScene) {
      entries.push({
        id: "label.new", group: "create", icon: Asterisk, tint, label: t("search.newLabel"), hint: jumpHint ?? t("search.newLabel.hint"),
        keywords: `${bothLanguages(flowMessages, "search.newLabel")} label anchor`, remember: true,
        run: () => newLabelFromSearch(request, null),
      });
      if (!from) {
        entries.push({
          id: "index.create", group: "create", icon: FolderPlus, label: t("noIndex.create"), hint: t("search.createIndex.hint"),
          keywords: `${bothLanguages(flowMessages, "noIndex.create")} index chapter scene 章節 場景`, remember: true,
          run: () => useFlowUi.getState().openDialog({kind: "createIndex"}),
        });
      }
      for (const node of labelGraph?.nodes ?? []) {
        const name = node.label ? `*${node.label}` : t("node.top");
        entries.push({
          id: `label:${node.key}`, group: "nodes", icon: node.first ? Play : Asterisk, label: name, detail: `L${node.line}`,
          hint: node.first ? t("search.entry") : undefined, keywords: node.label ?? "top",
          run: () => {
            if (!from) goTo("label", node.key);
            else setPending({
              sourceScene: labelScene, section: from.section ?? null, targetScene: labelScene, targetLabel: node.label,
              from: from.label, to: name, x: request.x, y: request.y,
            });
          },
        });
      }
      return entries;
    }
    if (!index) {
      // Several Stories and no index: only going to them.
      if (!from) for (const scene of graph.scenes) entries.push({id: `scene:${scene.id}`, group: "nodes", icon: FileText, label: scene.title, detail: scene.id, run: () => goTo("scene", scene.id)});
      return entries;
    }
    const chapterId = from ? chapterAt(request.point) ?? graph.byId.get(from.node)?.chapterId ?? chapterNear(request.point) : chapterNear(request.point);
    const chapterTitle = index.chapters.find((chapter) => chapter.id === chapterId)?.title || chapterId;
    entries.push({
      id: "scene.new", group: "create", icon: FilePlus2, tint, label: t("search.newScene"), shortcut: from ? undefined : "n",
      hint: [chapterTitle ? t("search.newScene.in", {chapter: chapterTitle}) : null, jumpHint].filter(Boolean).join(" · "),
      keywords: `${bothLanguages(flowMessages, "search.newScene")} scene add 新增`, remember: true,
      run: () => newSceneFromSearch(request, null),
    });
    entries.push({
      id: "chapter.new", group: "create", icon: FolderPlus, tint, label: t("search.newChapter"), shortcut: from ? undefined : "shift+n",
      hint: jumpHint ?? t("search.newChapter.hint"),
      keywords: `${bothLanguages(flowMessages, "search.newChapter")} chapter add 新增`, remember: true,
      run: () => newChapterFromSearch(request),
    });
    const copies = clipboard.filter((id) => graph.byId.has(id));
    if (!from && copies.length > 0) {
      entries.push({
        id: "scene.paste", group: "create", icon: ClipboardPaste, label: t("menu.paste"), hint: t("search.paste.hint", {count: copies.length}),
        shortcut: "mod+v", keywords: `${bothLanguages(flowMessages, "menu.paste")} paste copy duplicate 副本`, remember: true,
        run: () => paste(request.point),
      });
    }
    const chapterTitles = new Map(index.chapters.map((chapter) => [chapter.id, chapter.title || chapter.id]));
    for (const scene of graph.scenes) {
      entries.push({
        id: `scene:${scene.id}`, group: "nodes", icon: scene.entry ? Flag : FileText, label: scene.title, detail: scene.id,
        hint: [scene.entry ? t("search.entry") : null, scene.chapterId ? chapterTitles.get(scene.chapterId) : t("chapter.unlisted")].filter(Boolean).join(" · "),
        run: () => {
          if (!from) goTo("scene", scene.id);
          else setPending({
            sourceScene: from.node, section: from.section, targetScene: scene.id, targetLabel: null,
            from: from.label, to: scene.title, x: request.x, y: request.y,
          });
        },
      });
    }
    return entries;
  }, [search, labelScene, labelGraph, index, graph, clipboard, chapterAt, chapterNear, newSceneFromSearch, newChapterFromSearch, newLabelFromSearch, paste, t]);

  /** "New scene “…”" (or a label of that name) from what is typed. */
  const searchExtra = useCallback((query: string): NodeSearchEntry[] => {
    if (!search) return [];
    const request = search;
    if (labelScene) {
      const taken = graph.byId.get(labelScene)?.sections.some((section) => section.label === query);
      if (!labelName.test(query) || taken) return [];
      return [{id: "label.named", group: "create", icon: Asterisk, tint: "var(--cat-flow)", label: t("search.newLabelNamed", {label: query}), run: () => newLabelFromSearch(request, query)}];
    }
    if (!index) return [];
    return [{id: "scene.named", group: "create", icon: FilePlus2, tint: "var(--cat-flow)", label: t("search.newSceneNamed", {title: query}), run: () => newSceneFromSearch(request, query)}];
  }, [search, labelScene, graph, index, newLabelFromSearch, newSceneFromSearch, t]);

  useRegisterCommands(() => {
    const group_ = t("cmd.group");
    const hasScenes = () => !labelScene && index !== null && selectedScenes().length > 0;
    return [
      {id: "flow.open", title: t("cmd.open"), group: group_, shortcut: "enter", enabled: () => canvasKeys() && useFlowUi.getState().selection !== null, run: openSelection},
      {
        id: "flow.rename", title: t("cmd.rename"), group: group_, shortcut: "f2",
        enabled: () => {
          const current = useFlowUi.getState().selection;
          return canvasKeys() && index !== null && (current?.type === "scene" || (current?.type === "chapter" && current.id !== unlistedChapter));
        },
        run: () => {
          const current = useFlowUi.getState().selection;
          if (current?.type === "scene" || current?.type === "chapter") useFlowUi.getState().rename({type: current.type, id: current.id});
        },
      },
      {id: "flow.delete", title: t("cmd.delete"), group: group_, shortcut: "delete", enabled: () => canvasKeys() && useFlowUi.getState().selection !== null, run: () => remove([])},
      {id: "flow.delete.backspace", title: t("cmd.delete"), group: group_, shortcut: "backspace", hidden: true, enabled: () => canvasKeys() && useFlowUi.getState().selection !== null, run: () => remove([])},
      {id: "flow.duplicate", title: t("cmd.duplicate"), group: group_, shortcut: "mod+d", enabled: () => canvasKeys() && hasScenes(), run: () => ops.duplicate(selectedScenes())},
      {id: "flow.copy", title: t("cmd.copy"), group: group_, shortcut: "mod+c", enabled: () => canvasKeys() && hasScenes(), run: () => copyScenes(selectedScenes())},
      {id: "flow.paste", title: t("cmd.paste"), group: group_, shortcut: "mod+v", enabled: () => canvasKeys() && !labelScene && index !== null && useFlowUi.getState().clipboard.length > 0, run: () => paste()},
      {id: "flow.selectAll", title: t("cmd.selectAll"), group: group_, shortcut: "mod+a", enabled: canvasKeys, run: selectAll},
      {id: "flow.next", title: t("cmd.follow"), group: group_, shortcut: "arrowright", hidden: true, enabled: () => canvasKeys() && !useFlowUi.getState().picking, run: () => navigate("right")},
      {id: "flow.previous", title: t("cmd.follow"), group: group_, shortcut: "arrowleft", hidden: true, enabled: () => canvasKeys() && !useFlowUi.getState().picking, run: () => navigate("left")},
      {id: "flow.up", title: t("cmd.move"), group: group_, shortcut: "arrowup", hidden: true, enabled: () => canvasKeys() && !useFlowUi.getState().picking, run: () => navigate("up")},
      {id: "flow.down", title: t("cmd.move"), group: group_, shortcut: "arrowdown", hidden: true, enabled: () => canvasKeys() && !useFlowUi.getState().picking, run: () => navigate("down")},
      {
        id: "flow.addNode", title: t("cmd.addNode"), group: group_, shortcut: "tab", enabled: () => canvasKeys() && !useFlowUi.getState().picking,
        run: () => {
          const box = wrapper.current?.getBoundingClientRect();
          if (box) openSearch(pointerClient.current ?? {x: box.left + box.width / 2, y: box.top + box.height / 2});
        },
      },
    ];
  }, [t, labelScene, index, selectedScenes, openSelection, remove, ops, copyScenes, paste, selectAll, navigate, openSearch]);

  const onConnectEnd = useCallback((event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
    const point = "changedTouches" in event ? event.changedTouches[0]! : event;
    const from = state.fromNode;
    if (!from || !wrapper.current) return;
    let toId = state.toNode?.id ?? null;
    let toHandle = state.toHandle?.id ?? null;
    if (!state.isValid || !toId) {
      // Dropped on a node body rather than its handle: connect to that node (or the label row under the pointer).
      const element = document.elementFromPoint(point.clientX, point.clientY);
      const nodeElement = element?.closest<HTMLElement>(".react-flow__node");
      toId = nodeElement?.dataset.id ?? null;
      const row = element?.closest<HTMLElement>("[data-flow-label]");
      toHandle = row ? `in:${row.dataset.flowLabel || topKey}` : "in";
    }
    const box = wrapper.current.getBoundingClientRect();
    const fromHandle = state.fromHandle?.id ?? "out";
    const sourceSectionKey = fromHandle.startsWith("out:") ? fromHandle.slice(4) : null;
    const section = sourceSectionKey === null ? undefined : sourceSectionKey === topKey ? null : sourceSectionKey;
    if (!toId) {
      // Dropped on the empty canvas: the node search, for a new scene (or label) there with a jump to it, or one that exists.
      const drop = flow.screenToFlowPosition({x: point.clientX, y: point.clientY});
      const start = state.from;
      const far = start ? Math.hypot(drop.x - start.x, drop.y - start.y) > 40 : true;
      const element = document.elementFromPoint(point.clientX, point.clientY);
      if (!far || !element?.closest(".react-flow__pane")) return;
      const client = {x: point.clientX, y: point.clientY};
      if (labelScene) {
        openSearch(client, {node: from.id, section: from.id === topKey ? null : from.id, label: from.id === topKey ? t("node.top") : `*${from.id}`});
        return;
      }
      if (!index || !graph.byId.has(from.id)) return;
      openSearch(client, {node: from.id, section, label: `${sceneTitle(from.id)}${section ? ` *${section}` : ""}`});
      return;
    }
    const target = flow.getNode(toId);
    if (!target || (target.type !== "scene" && target.type !== "label")) return;
    const targetLabelKey = toHandle?.startsWith("in:") ? toHandle.slice(3) : null;

    if (labelScene) {
      const sourceKey = from.id;
      setPending({
        sourceScene: labelScene, section: sourceKey === topKey ? null : sourceKey,
        targetScene: labelScene, targetLabel: target.id === topKey ? null : target.id,
        from: sourceKey === topKey ? t("node.top") : `*${sourceKey}`, to: target.id === topKey ? t("node.top") : `*${target.id}`,
        x: point.clientX - box.left, y: point.clientY - box.top,
      });
      return;
    }
    const targetLabel = targetLabelKey && targetLabelKey !== topKey ? targetLabelKey : null;
    setPending({
      sourceScene: from.id, section, targetScene: target.id, targetLabel,
      from: `${sceneTitle(from.id)}${section ? ` *${section}` : ""}`,
      to: `${sceneTitle(target.id)}${targetLabel ? ` *${targetLabel}` : ""}`,
      x: point.clientX - box.left, y: point.clientY - box.top,
    });
  }, [flow, graph, labelScene, index, sceneTitle, openSearch, t]);

  /** A click while picking: the target of a new connection, or an edge's new target. */
  const finishPick = useCallback((event: React.MouseEvent, node: FlowNode) => {
    const ui = useFlowUi.getState();
    const picking_ = ui.picking;
    if (!picking_ || !wrapper.current || node.type !== nodeType) return;
    ui.pick(null);
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-flow-label]") : null;
    const rowLabel = row?.dataset.flowLabel || null;
    if (picking_.kind === "retarget") {
      const edge = graph.edgesById.get(picking_.edgeId);
      if (!edge) return;
      const target = labelScene
        ? {scene: null, label: node.id === topKey ? null : node.id}
        : {scene: node.id === edge.sceneId ? null : node.id, label: rowLabel};
      void editEdge(edge, {target});
      return;
    }
    const box = wrapper.current.getBoundingClientRect();
    const at = {x: event.clientX - box.left, y: event.clientY - box.top, kind: picking_.connection as ConnectionKind};
    const source = picking_.source;
    if (labelScene) {
      setPending({
        sourceScene: labelScene, section: source === topKey ? null : source, targetScene: labelScene, targetLabel: node.id === topKey ? null : node.id,
        from: source === topKey ? t("node.top") : `*${source}`, to: node.id === topKey ? t("node.top") : `*${node.id}`, ...at,
      });
      return;
    }
    setPending({
      sourceScene: source, targetScene: node.id, targetLabel: rowLabel,
      from: sceneTitle(source), to: `${sceneTitle(node.id)}${rowLabel ? ` *${rowLabel}` : ""}`, ...at,
    });
  }, [graph, labelScene, nodeType, sceneTitle, t]);

  const confirmConnection = useCallback((choice: {kind: ConnectionKind; text: string; condition: string}) => {
    if (!pending) return;
    const sameScene = pending.targetScene === pending.sourceScene;
    void connect({
      kind: choice.kind, section: pending.section, sourceScene: pending.sourceScene,
      target: {scene: sameScene ? null : pending.targetScene, label: pending.targetLabel},
      text: choice.text, condition: choice.condition || null,
    }, {from: pending.from, to: pending.to});
    setPending(null);
  }, [pending]);

  const onNodeDrag = useCallback((_event: unknown, node: FlowNode) => {
    if (node.type !== "scene" || !index) return;
    const center = {x: node.position.x + (node.measured?.width ?? 248) / 2, y: node.position.y + 30};
    const own = chapterKey(node.data.scene.chapterId);
    let found: string | null = null;
    for (const [chapter, rect] of frameRects.current) if (chapter !== own && contains(rect, center)) found = chapter;
    if (found !== dropChapterRef.current) {
      dropChapterRef.current = found;
      setDropChapter(found);
      setNodes((previous) => framesFor(previous, found));
    }
  }, [index, framesFor]);

  const onNodeDragStart = useCallback(() => {
    frameRects.current = new Map();
    for (const node of flow.getNodes()) {
      if (node.type === "chapter") frameRects.current.set(node.data.id, {...node.position, width: node.width ?? 0, height: node.height ?? 0});
    }
  }, [flow]);

  const onNodeDragStop = useCallback((_event: unknown, node: FlowNode, dragged: FlowNode[]) => {
    const moved = new Map(dragged.map((item) => [item.id, item]));
    persistPositions(flow.getNodes().map((item) => moved.get(item.id) ?? item));
    const drop = dropChapterRef.current;
    dropChapterRef.current = null;
    setDropChapter(null);
    setNodes((previous) => framesFor(previous, null));
    if (!drop || node.type !== "scene" || !index) return;
    // Insert by horizontal position among the target chapter's scenes (every dragged scene goes).
    const targetChapter = drop === unlistedChapter ? null : drop;
    const ids = dragged.filter((item) => item.type === "scene").map((item) => item.id);
    const members = flow.getNodes()
      .filter((item): item is FlowNode & {type: "scene"} => item.type === "scene" && !moved.has(item.id) && chapterKey(item.data.scene.chapterId) === drop)
      .sort((a, b) => a.data.scene.order - b.data.scene.order);
    let position = members.findIndex((item) => item.position.x > node.position.x);
    if (position < 0) position = members.length;
    const title = drop === unlistedChapter ? t("chapter.unlisted") : chapters.find((chapter) => chapter.id === drop)?.title ?? drop;
    for (const id of ids) droppedOnCanvas.current.add(id);
    if (ids.length > 1) void moveScenesTo(ids, targetChapter, title, targetChapter === null ? undefined : position);
    else void moveSceneTo(node.id, targetChapter, targetChapter === null ? undefined : position, title);
  }, [flow, persistPositions, index, chapters, framesFor, t]);

  const onKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, [contenteditable=true], [role=dialog]")) return;
    if (event.key === "Escape") {
      const ui = useFlowUi.getState();
      if (ui.picking) ui.pick(null);
      else if (pending) setPending(null);
      else select(null);
    }
  }, [pending, select]);

  const onMoveEnd = useCallback((_event: unknown, viewport: Viewport) => {
    if (root) sessionViewport.set(`${root}#${labelScene ?? ""}`, viewport);
  }, [root, labelScene]);

  const minimapColor = useCallback((node: FlowNode) => {
    if (node.type === "chapter") return "rgb(255 255 255 / 0.04)";
    if (node.type === "ghost") return "oklch(0.68 0.19 22 / 0.8)";
    if (node.type === "label") return node.selected ? "#52a8ff" : node.data.info.first ? "oklch(0.84 0.12 80 / 0.8)" : "oklch(1 0 0 / 0.32)";
    const scene = node.data.scene;
    if (node.selected) return "#52a8ff";
    if (scene.missingRequired.length > 0) return "oklch(0.68 0.19 22)";
    if (scene.entry) return "oklch(0.84 0.12 80 / 0.8)";
    if (scene.endsStory) return "oklch(0.77 0.13 350 / 0.75)";
    if (node.data.emphasis === "dim") return "oklch(1 0 0 / 0.1)";
    if (node.data.emphasis === "match" || node.data.emphasis === "route") return "oklch(0.83 0.13 80 / 0.8)";
    return "oklch(1 0 0 / 0.3)";
  }, []);

  /** Right-click: what the menu is for, set before the menu opens (see the trigger's handler). */
  const openMenu = (target: MenuTarget | null) => {
    useFlowUi.getState().pick(null);
    menuTarget.current = target;
    setMenu(target);
  };

  const pickHint = picking
    ? picking.kind === "retarget" ? t("pick.retarget") : t(`${labelScene ? "pick.label" : "pick.connect"}.${picking.connection}` as const)
    : null;

  return (
    <ContextMenu onOpenChange={(open) => {
      if (!open) menuTarget.current = null;
    }}>
      <ContextMenuTrigger asChild>
        <div
          ref={wrapper}
          tabIndex={-1}
          className={cn("flow-canvas relative min-h-0 flex-1 overflow-hidden bg-black outline-none", picking && "flow-picking")}
          onKeyDown={onKeyDown}
          onPointerDown={(event) => {
            // Keep the keys working after a click anywhere on the canvas (a modifier-click does not move focus by itself).
            const element = wrapper.current;
            if (!element || element.contains(document.activeElement)) return;
            if (event.target instanceof Element && event.target.closest("input, textarea, button, [role=dialog]")) return;
            element.focus({preventScroll: true});
          }}
          onPointerMove={(event) => {
            pointer.current = flow.screenToFlowPosition({x: event.clientX, y: event.clientY});
            pointerClient.current = {x: event.clientX, y: event.clientY};
          }}
          onPointerLeave={() => {
            pointer.current = null;
            pointerClient.current = null;
          }}
          onDoubleClick={(event) => {
            // On the empty canvas only (the pane itself): a node, an edge or a chapter's title keeps its own double-click.
            if (event.target instanceof Element && event.target.classList.contains("react-flow__pane")) openSearch({x: event.clientX, y: event.clientY});
          }}
          onContextMenu={(event) => {
            // Only over a node, an edge or the empty canvas (not the minimap or a popover).
            if (!menuTarget.current) event.preventDefault();
          }}
        >
          <ReactFlow<FlowNode, StoryFlowEdge>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={onNodesChange}
            onConnectEnd={onConnectEnd}
            onNodeClick={(event, node) => {
              const ui = useFlowUi.getState();
              if (ui.picking) {
                finishPick(event, node);
                return;
              }
              if (node.type === "scene" || node.type === "label") {
                if (event.shiftKey || event.ctrlKey || event.metaKey) {
                  // React Flow has toggled it in the selection (onNodesChange); the inspector follows the click.
                  if (ui.group.has(node.id)) ui.selectNodes(node.type, ui.group, node.id);
                } else ui.select({type: node.type, id: node.id});
              } else if (node.type === "chapter") ui.select({type: "chapter", id: node.data.id});
              if (node.type !== "ghost") ui.setTab("inspector");
              // React Flow blurs a node a modifier-click deselects (in the next frame): keep the canvas's keys.
              requestAnimationFrame(() => {
                if (!wrapper.current?.contains(document.activeElement)) wrapper.current?.focus({preventScroll: true});
              });
            }}
            onNodeDoubleClick={(_event, node) => {
              if (node.type === "scene") openInStory(node.id);
              else if (node.type === "label" && labelScene) openInStory(labelScene, {label: node.data.info.label ?? undefined, line: node.data.info.line});
              else if (node.type === "chapter" && index && !node.data.unlisted) useFlowUi.getState().rename({type: "chapter", id: node.data.id});
            }}
            onEdgeClick={(_event, edge) => {
              if (edge.id.startsWith("fall:")) return;
              useFlowUi.getState().pick(null);
              select({type: "edge", id: edge.id});
              useFlowUi.getState().setTab("inspector");
            }}
            onEdgeDoubleClick={(_event, edge) => {
              const graphEdge = graph.edgesById.get(edge.id);
              if (graphEdge) openInStory(graphEdge.sceneId, {line: graphEdge.line});
            }}
            onPaneClick={() => {
              useFlowUi.getState().pick(null);
              select(null);
              setPending(null);
            }}
            onNodeContextMenu={(_event, node) => {
              const ui = useFlowUi.getState();
              if (node.type === "scene" || node.type === "label") {
                // On a node of a multi-selection the menu acts on all of them.
                const inGroup = ui.group.has(node.id) && ui.group.size > 1;
                if (!inGroup) ui.select({type: node.type, id: node.id});
                openMenu({kind: "nodes", type: node.type, ids: inGroup ? [...ui.group] : [node.id]});
              } else if (node.type === "chapter") {
                ui.select({type: "chapter", id: node.data.id});
                openMenu({kind: "chapter", id: node.data.id});
              } else openMenu(null);
            }}
            onSelectionContextMenu={(_event, selected) => {
              const ids = selected.filter((node) => node.type === nodeType).map((node) => node.id);
              openMenu(ids.length > 0 ? {kind: "nodes", type: nodeType, ids} : null);
            }}
            onEdgeContextMenu={(_event, edge) => {
              if (!graph.edgesById.has(edge.id)) {
                openMenu(null);
                return;
              }
              select({type: "edge", id: edge.id});
              openMenu({kind: "edge", id: edge.id});
            }}
            onPaneContextMenu={(event) => {
              openMenu({kind: "pane", point: flow.screenToFlowPosition({x: event.clientX, y: event.clientY})});
            }}
            onNodeDragStart={onNodeDragStart}
            onNodeDrag={onNodeDrag}
            onNodeDragStop={onNodeDragStop}
            onMoveEnd={onMoveEnd}
            onMoveStart={(event) => {
              if (event) autoFit.current = false;
              if (pending) setPending(null);
              if (event && search) setSearch(null);
            }}
            minZoom={0.04}
            maxZoom={2}
            deleteKeyCode={null}
            selectionKeyCode="Shift"
            multiSelectionKeyCode={multiKeys}
            selectionMode={SelectionMode.Partial}
            disableKeyboardA11y
            zoomOnDoubleClick={false}
            connectionRadius={28}
            connectionLineStyle={{stroke: "var(--blue)", strokeWidth: 1.5}}
            onlyRenderVisibleElements={nodes.length > 120}
            proOptions={{hideAttribution: true}}
            colorMode="dark"
            nodesFocusable
            edgesFocusable
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} color="rgb(255 255 255 / 0.2)" />
            <MiniMap<FlowNode>
              pannable
              zoomable
              nodeColor={minimapColor}
              nodeStrokeWidth={0}
              nodeBorderRadius={6}
              maskColor="rgb(0 0 0 / 0.6)"
              style={{width: 176, height: 120}}
              ariaLabel={null}
            />
          </ReactFlow>
          {pickHint && (
            <div className="glass-strong pointer-events-auto absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full py-1 pr-1 pl-3 text-xs text-foreground animate-in fade-in-0 duration-150">
              <span className="size-1.5 rounded-full bg-blue" aria-hidden />
              {pickHint}
              <span className="flex items-center gap-1 text-2xs text-faint-foreground"><ShortcutKeys shortcut="escape" />{t("pick.cancel")}</span>
              <button type="button" aria-label={t("dialog.cancel")} onClick={() => useFlowUi.getState().pick(null)} className="flex size-5 items-center justify-center rounded-full text-faint-foreground hover:bg-white/10 hover:text-foreground">
                <X className="size-3" strokeWidth={1.75} />
              </button>
            </div>
          )}
          {!pickHint && group.size > 1 && (
            <div className="glass-strong absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full py-1 pr-1 pl-3 text-xs text-muted-foreground">
              <span className="tabular-nums text-foreground">{t(labelScene ? "selection.labels" : "selection.count", {count: group.size})}</span>
              <button type="button" aria-label={t("selection.clear")} title={`${t("selection.clear")} (Esc)`} onClick={() => select(null)} className="flex size-5 items-center justify-center rounded-full text-faint-foreground hover:bg-white/10 hover:text-foreground">
                <X className="size-3" strokeWidth={1.75} />
              </button>
            </div>
          )}
          {search && (
            <NodeSearch
              at={{x: search.x, y: search.y}}
              bounds={{width: wrapper.current?.clientWidth ?? 800, height: wrapper.current?.clientHeight ?? 600}}
              scope={labelScene ? "flow.labels" : "flow"}
              groups={searchGroups}
              entries={searchEntries}
              extra={searchExtra}
              context={search.from && (
                <>
                  <ArrowRight className="size-3 shrink-0 text-blue" strokeWidth={1.75} />
                  <span className="truncate">{t("search.connect", {from: search.from.label})}</span>
                </>
              )}
              onClose={closeSearch}
            />
          )}
          {pending && (
            <div onContextMenu={(event) => event.stopPropagation()}>
              <ConnectPopover
                pending={pending}
                variables={variables}
                bounds={{width: wrapper.current?.clientWidth ?? 800, height: wrapper.current?.clientHeight ?? 600}}
                onCancel={() => setPending(null)}
                onConfirm={confirmConnection}
              />
            </div>
          )}
        </div>
      </ContextMenuTrigger>
      <CanvasMenu target={menu} graph={graph} labelScene={labelScene} ops={ops} />
    </ContextMenu>
  );
}
