import {useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent} from "react";
import {
  Background, BackgroundVariant, MiniMap, ReactFlow, applyNodeChanges, useNodesInitialized, useReactFlow,
  type FinalConnectionState, type NodeChange, type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import "../flow.css";
import {toast} from "sonner";
import {useT} from "@/lib/i18n";
import {flowMessages} from "@/lib/i18n/messages/flow";
import {undoLatest} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {buildLabelGraph, routeThrough, topKey, type FlowGraph} from "@/lib/flow/graph";
import {
  chapterKey, contains, layoutLabels, layoutScenes, placeMissing, unlistedChapter, type Point, type Rect,
} from "@/lib/flow/layout";
import type {ConnectionKind} from "@/lib/flow/story-edit";
import {useFlowUi, isExpanded} from "../ui";
import {sessionViewport, useSavedPositions} from "../persist";
import {connect, flowHistory, moveSceneTo, openInStory} from "../actions";
import type {VariableOption} from "../panels/ConditionInput";
import {
  buildLabelNodes, buildSceneGraph, chapterFrames, estimateSceneSize, labelKey, sceneKey, type Highlight,
} from "./build";
import {nodeTypes, type ChapterFlowNode, type CharacterFace, type FlowNode, type SceneNodeData} from "./nodes";
import {edgeTypes, type StoryFlowEdge} from "./edges";
import {ConnectPopover, type PendingConnection} from "./ConnectPopover";

// The graph canvas. Positions come from flow.json, then from the automatic
// layout for anything not placed yet; dragging saves them back. Connecting two
// nodes asks what to write; dropping a scene on another chapter's frame moves it.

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
  const route = useFlowUi((state) => state.route);
  const showLabels = useFlowUi((state) => state.showLabels);
  const expandedSet = useFlowUi((state) => state.expanded);
  const focus = useFlowUi((state) => state.focus);
  const select = useFlowUi((state) => state.select);
  const saved = useSavedPositions(root);
  const wrapper = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<PendingConnection | null>(null);
  const [dropChapter, setDropChapter] = useState<string | null>(null);
  const dataCache = useRef(new Map<string, SceneNodeData>());
  const fitted = useRef(false);
  /** The view follows the whole graph until the author pans or zooms. */
  const autoFit = useRef(false);
  const dropChapterRef = useRef<string | null>(null);
  const frameRects = useRef(new Map<string, Rect>());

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
    () => (labelScene || !structure ? new Map<string, Point>() : layoutScenes(graph, chapterOrder, sizeOf)),
    [structure], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const savedScenes = useMemo(() => {
    const result = new Map<string, Point>();
    for (const [key, point] of saved.positions) if (key.startsWith("scene:")) result.set(key.slice(6), point);
    return result;
  }, [saved.positions]);
  const order = useMemo(() => graph.scenes.map((scene) => scene.id), [graph]);
  const scenePositions = useMemo(
    () => (labelScene ? new Map<string, Point>() : placeMissing(order, savedScenes, autoScenes, sizeOf)),
    [labelScene, order, savedScenes, autoScenes], // eslint-disable-line react-hooks/exhaustive-deps
  );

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
    if (labelGraph) return buildLabelNodes(labelGraph.nodes, labelGraph.edges, labelPositions, selection, matches);
    return buildSceneGraph({
      graph, chapters, unlistedTitle: t("chapter.unlisted"), positions: scenePositions, expanded, selection, highlight,
      faces, uiEntries, missingFiles, cache: dataCache.current,
    });
  }, [saved.ready, ready, graph, labelGraph, labelPositions, chapters, scenePositions, expanded, selection, highlight, faces, uiEntries, missingFiles, matches, t]);

  const [nodes, setNodes] = useState<FlowNode[]>([]);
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

  useEffect(() => {
    setNodes((previous) => {
      const measured = new Map(previous.map((node) => [node.id, node.measured]));
      const next = built.nodes.map((node) => {
        const size = measured.get(node.id);
        return size ? {...node, measured: size} : node;
      });
      return framesFor(next, dropChapter);
    });
  }, [built, framesFor]); // eslint-disable-line react-hooks/exhaustive-deps

  const onNodesChange = useCallback((changes: NodeChange<FlowNode>[]) => {
    const relevant = changes.filter((change) => change.type === "position" || change.type === "dimensions");
    if (relevant.length === 0) return;
    setNodes((previous) => framesFor(applyNodeChanges(relevant, previous), dropChapterRef.current));
  }, [framesFor]);

  const persistPositions = useCallback((list: FlowNode[]) => {
    const next = new Map(saved.positions);
    for (const node of list) {
      if (node.type === "scene") next.set(sceneKey(node.id), node.position);
      else if (node.type === "label" && labelScene) next.set(labelKey(labelScene, node.id), node.position);
    }
    saved.save(next);
  }, [saved, labelScene]);

  // Canvas API for commands and the toolbar ------------------------------------------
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
    if (!toId) return;
    const target = flow.getNode(toId);
    if (!target || (target.type !== "scene" && target.type !== "label")) return;
    const box = wrapper.current.getBoundingClientRect();
    const fromHandle = state.fromHandle?.id ?? "out";
    const sourceSectionKey = fromHandle.startsWith("out:") ? fromHandle.slice(4) : null;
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
    const section = sourceSectionKey === null ? undefined : sourceSectionKey === topKey ? null : sourceSectionKey;
    const targetLabel = targetLabelKey && targetLabelKey !== topKey ? targetLabelKey : null;
    setPending({
      sourceScene: from.id, section, targetScene: target.id, targetLabel,
      from: `${sceneTitle(from.id)}${section ? ` *${section}` : ""}`,
      to: `${sceneTitle(target.id)}${targetLabel ? ` *${targetLabel}` : ""}`,
      x: point.clientX - box.left, y: point.clientY - box.top,
    });
  }, [flow, labelScene, sceneTitle, t]);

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
    // Insert by horizontal position among the target chapter's scenes.
    const targetChapter = drop === unlistedChapter ? null : drop;
    const members = flow.getNodes()
      .filter((item): item is FlowNode & {type: "scene"} => item.type === "scene" && item.id !== node.id && chapterKey(item.data.scene.chapterId) === drop)
      .sort((a, b) => a.data.scene.order - b.data.scene.order);
    let position = members.findIndex((item) => item.position.x > node.position.x);
    if (position < 0) position = members.length;
    const title = drop === unlistedChapter ? t("chapter.unlisted") : chapters.find((chapter) => chapter.id === drop)?.title ?? drop;
    droppedOnCanvas.current.add(node.id);
    void moveSceneTo(node.id, targetChapter, targetChapter === null ? undefined : position, title);
  }, [flow, persistPositions, index, chapters, framesFor, t]);

  const onKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, [contenteditable=true], [role=dialog]")) return;
    const current = useFlowUi.getState().selection;
    if (event.key === "Escape") {
      if (pending) setPending(null);
      else select(null);
      return;
    }
    if (event.key === "Enter" && current) {
      event.preventDefault();
      if (current.type === "scene") openInStory(current.id);
      else if (current.type === "label" && labelScene) openInStory(labelScene, {label: current.id === topKey ? undefined : current.id});
      else if (current.type === "edge") {
        const edge = graph.edgesById.get(current.id);
        if (edge) openInStory(edge.sceneId, {line: edge.line});
      }
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && current?.type === "edge" && graph.edgesById.has(current.id)) {
      event.preventDefault();
      useFlowUi.getState().openDialog({kind: "deleteEdge", edgeId: current.id});
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && current?.type === "scene" && graph.byId.has(current.id)) {
      event.preventDefault();
      useFlowUi.getState().openDialog({kind: "deleteScene", sceneId: current.id});
      return;
    }
    const directions: Record<string, Point> = {ArrowLeft: {x: -1, y: 0}, ArrowRight: {x: 1, y: 0}, ArrowUp: {x: 0, y: -1}, ArrowDown: {x: 0, y: 1}};
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    const candidates = flow.getNodes().filter((node) => node.type === (labelScene ? "label" : "scene"));
    const centre = (node: FlowNode) => ({x: node.position.x + (node.measured?.width ?? 248) / 2, y: node.position.y + (node.measured?.height ?? 100) / 2});
    const from = current && (current.type === "scene" || current.type === "label") ? candidates.find((node) => node.id === current.id) : undefined;
    let best: FlowNode | undefined;
    if (!from) best = candidates[0];
    else {
      const origin = centre(from);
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
    }
    if (best) {
      select({type: labelScene ? "label" : "scene", id: best.id});
      useFlowUi.getState().focusNode(best.id);
    }
  }, [flow, graph, labelScene, pending, select]);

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

  return (
    <div ref={wrapper} tabIndex={-1} className="flow-canvas relative min-h-0 flex-1 overflow-hidden bg-black outline-none" onKeyDown={onKeyDown}>
      <ReactFlow<FlowNode, StoryFlowEdge>
        nodes={nodes}
        edges={built.edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onConnectEnd={onConnectEnd}
        onNodeClick={(_event, node) => {
          if (node.type === "scene") select({type: "scene", id: node.id});
          else if (node.type === "label") select({type: "label", id: node.id});
          else if (node.type === "chapter") select({type: "chapter", id: node.data.id});
          if (node.type !== "ghost") useFlowUi.getState().setTab("inspector");
        }}
        onNodeDoubleClick={(_event, node) => {
          if (node.type === "scene") openInStory(node.id);
          else if (node.type === "label" && labelScene) openInStory(labelScene, {label: node.data.info.label ?? undefined, line: node.data.info.line});
        }}
        onEdgeClick={(_event, edge) => {
          if (edge.id.startsWith("fall:")) return;
          select({type: "edge", id: edge.id});
          useFlowUi.getState().setTab("inspector");
        }}
        onEdgeDoubleClick={(_event, edge) => {
          const graphEdge = graph.edgesById.get(edge.id);
          if (graphEdge) openInStory(graphEdge.sceneId, {line: graphEdge.line});
        }}
        onPaneClick={() => {
          select(null);
          setPending(null);
        }}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        onMoveEnd={onMoveEnd}
        onMoveStart={(event) => {
          if (event) autoFit.current = false;
          if (pending) setPending(null);
        }}
        minZoom={0.04}
        maxZoom={2}
        deleteKeyCode={null}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        zoomOnDoubleClick={false}
        connectionRadius={28}
        connectionLineStyle={{stroke: "var(--blue)", strokeWidth: 1.5}}
        onlyRenderVisibleElements={nodes.length > 120}
        proOptions={{hideAttribution: true}}
        colorMode="dark"
        nodesFocusable
        edgesFocusable
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="rgb(255 255 255 / 0.13)" />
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
      {pending && (
        <ConnectPopover
          pending={pending}
          variables={variables}
          bounds={{width: wrapper.current?.clientWidth ?? 800, height: wrapper.current?.clientHeight ?? 600}}
          onCancel={() => setPending(null)}
          onConfirm={confirmConnection}
        />
      )}
    </div>
  );
}

