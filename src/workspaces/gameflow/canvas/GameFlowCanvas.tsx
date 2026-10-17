import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {
  Background, BackgroundVariant, MarkerType, MiniMap, ReactFlow, applyNodeChanges, useNodesInitialized, useReactFlow,
  type FinalConnectionState, type NodeChange, type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import "../../flow/flow.css";
import {toast} from "sonner";
import {X} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {gameflowMessages} from "@/lib/i18n/messages/gameflow";
import {useRegisterCommands} from "@/lib/commands";
import {undoLatest} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {layoutGameFlow, type FlowNode, type GameFlow, type Point} from "@/lib/gameflow/model";
import {ContextMenu, ContextMenuTrigger} from "@/components/ui/context-menu";
import {ShortcutKeys} from "@/components/studio/primitives";
import {sessionViewport, useSavedPositions} from "../../flow/persist";
import {useGameflowUi} from "../ui";
import {gameflowHistory, openScene, openScreen, playGame, playScene, previewScreen, removeSplash} from "../actions";
import {connectRowTo, resetRow, rowOf} from "../connect";
import {estimateHeight, nodeTypes, nodeWidth, type CardFlowNode} from "./nodes";
import {edgeTypes, markerColor, type NavFlowEdge} from "./edges";
import {CanvasMenu, type CanvasOps, type MenuTarget} from "./menus";

// The game-flow canvas. Positions come from gameflow.json, then from the
// automatic layout (columns in the order a player meets the screens);
// dragging saves them back. Dragging from a row's handle to a node points
// that button, key or setting there; dropping on the empty canvas makes a
// new screen for it. Right-click opens the menu of what is under the
// pointer; the keys are commands (see the cheatsheet).

const fitOptions = {padding: 0.12, duration: 250, maxZoom: 1.1};
const positionsFile = "gameflow.json";

/** Keyboard focus is on the canvas itself, not a field or a popover on it. */
function canvasKeys(): boolean {
  const active = document.activeElement;
  return active instanceof HTMLElement && active.closest(".gameflow-canvas") !== null && active.closest("input, textarea, [role=dialog]") === null;
}

/** Plays from a node: the real game from launch or the title, one screen in Preview, the Story from a scene. */
export function playNode(node: FlowNode | undefined) {
  if (!node) return;
  if (node.kind === "launch") playGame();
  else if (node.kind === "screen") {
    if (node.start) playGame();
    else if (node.screen.status !== "missing") previewScreen(node.screen.route);
  } else if (node.kind === "splash" && node.route) previewScreen(node.route);
  else if (node.kind === "story" && node.entryScene) playScene(node.entryScene);
  else if (node.kind === "scene") playScene(node.scene);
}

export function openNode(node: FlowNode | undefined) {
  if (!node) return;
  if (node.kind === "screen" && node.screen.status !== "stock" && node.screen.status !== "missing") openScreen(node.screen.route);
  else if (node.kind === "splash" && node.route) openScreen(node.route);
  else if (node.kind === "story") openScene(node.entryScene);
  else if (node.kind === "scene") openScene(node.scene);
}

export function GameFlowCanvas({flow, ready: readyNow}: {flow: GameFlow; ready: boolean}) {
  // Once every screen has been read, later changes never blank the canvas.
  const everReady = useRef(false);
  if (readyNow) everReady.current = true;
  const ready = everReady.current;
  const t = useT(gameflowMessages);
  const reactFlow = useReactFlow<CardFlowNode, NavFlowEdge>();
  const root = useProject((state) => state.root);
  const selection = useGameflowUi((state) => state.selection);
  const picking = useGameflowUi((state) => state.picking);
  const placements = useGameflowUi((state) => state.placements);
  const focus = useGameflowUi((state) => state.focus);
  const saved = useSavedPositions(root, positionsFile);
  const wrapper = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const menuTarget = useRef<MenuTarget | null>(null);
  const fitted = useRef(false);
  const autoFit = useRef(false);

  // Re-run the automatic layout only when the structure changes.
  const structure = useMemo(
    () => `${flow.nodes.map((node) => `${node.id}:${estimateHeight(node)}`).join(",")}|${flow.edges.map((edge) => `${edge.source}>${edge.target}`).join(",")}`,
    [flow],
  );
  const auto = useMemo(() => layoutGameFlow(flow, estimateHeight), [structure]); // eslint-disable-line react-hooks/exhaustive-deps
  // Where each node sat this session: an edit that changes the structure
  // never moves the nodes already on screen; a newcomer takes its automatic
  // place, pushed down past any node already there.
  const shown = useRef(new Map<string, Point>());
  const positionOf = useCallback((id: string): Point => {
    const fixed = saved.positions.get(id) ?? placements.get(id) ?? shown.current.get(id);
    if (fixed) return fixed;
    const node = flow.byId.get(id);
    const point = {...(auto.get(id) ?? {x: 0, y: 0})};
    if (node) {
      const width = nodeWidth[node.kind];
      const height = estimateHeight(node);
      const others = flow.nodes.flatMap((other) => {
        const at = other.id === id ? undefined : saved.positions.get(other.id) ?? placements.get(other.id) ?? shown.current.get(other.id);
        return at ? [{...at, width: nodeWidth[other.kind], height: estimateHeight(other)}] : [];
      });
      for (let guard = 0; guard < 50; guard += 1) {
        const hit = others.find((box) => point.x < box.x + box.width && point.x + width > box.x && point.y < box.y + box.height && point.y + height > box.y);
        if (!hit) break;
        point.y = hit.y + hit.height + 36;
      }
    }
    shown.current.set(id, point);
    return point;
  }, [saved.positions, placements, auto, flow]);

  // A placement is kept in gameflow.json once its node exists.
  useEffect(() => {
    if (!saved.ready || placements.size === 0) return;
    const arrived = [...placements].filter(([id]) => flow.byId.has(id));
    if (arrived.length === 0) return;
    const next = new Map(saved.positions);
    for (const [id, point] of arrived) next.set(id, point);
    saved.save(next, {history: false});
    for (const [id] of arrived) useGameflowUi.getState().forget(id);
  }, [placements, flow, saved]);

  // What the selection touches stays bright while the rest dims.
  const related = useMemo(() => {
    if (!selection) return null;
    if (selection.type === "edge") {
      const edge = flow.edges.find((item) => item.id === selection.id);
      return edge ? {nodes: new Set([edge.source, edge.target]), edges: new Set([edge.id])} : null;
    }
    const edges = flow.edges.filter((edge) => edge.source === selection.id || edge.target === selection.id);
    return {nodes: new Set([selection.id, ...edges.flatMap((edge) => [edge.source, edge.target])]), edges: new Set(edges.map((edge) => edge.id))};
  }, [selection, flow]);

  const problemNodes = useMemo(() => new Set(flow.problems.flatMap((problem) => (problem.node ? [problem.node] : []))), [flow]);
  const built = useMemo(() => {
    if (!saved.ready || !ready) return {nodes: [] as CardFlowNode[], edges: [] as NavFlowEdge[]};
    const linked = new Map<string, Set<string>>();
    for (const edge of flow.edges) linked.set(edge.source, (linked.get(edge.source) ?? new Set()).add(edge.sourceHandle));
    const nodes: CardFlowNode[] = flow.nodes.map((node) => ({
      id: node.id,
      type: "card",
      position: positionOf(node.id),
      data: {node, linked: linked.get(node.id) ?? new Set(), problem: problemNodes.has(node.id), emphasis: related && !related.nodes.has(node.id) ? "dim" : "normal"},
      selected: selection?.type === "node" && selection.id === node.id,
      width: nodeWidth[node.kind],
    }));
    const edges: NavFlowEdge[] = flow.edges.map((edge) => {
      const data = {edge, dim: related !== null && !related.edges.has(edge.id), active: related !== null && related.edges.has(edge.id)};
      return {
        id: edge.id, source: edge.source, sourceHandle: edge.sourceHandle, target: edge.target, targetHandle: "in",
        type: "nav", data, selected: selection?.type === "edge" && selection.id === edge.id,
        markerEnd: {type: MarkerType.ArrowClosed, width: 14, height: 14, color: markerColor(data)},
      };
    });
    return {nodes, edges};
  }, [saved.ready, ready, flow, positionOf, related, selection, problemNodes]);

  const [nodes, setNodes] = useState<CardFlowNode[]>([]);
  useEffect(() => {
    setNodes((previous) => {
      const measured = new Map(previous.map((node) => [node.id, node.measured]));
      return built.nodes.map((node) => {
        const size = measured.get(node.id);
        return size ? {...node, measured: size} : node;
      });
    });
  }, [built]);

  const onNodesChange = useCallback((changes: NodeChange<CardFlowNode>[]) => {
    const relevant = changes.filter((change) => change.type === "position" || change.type === "dimensions");
    if (relevant.length > 0) setNodes((previous) => applyNodeChanges(relevant, previous));
  }, []);

  const autoLayout = useCallback(() => {
    shown.current = new Map();
    saved.save(new Map(), {immediate: true});
    toast(t("toolbar.autoLayout.done"), {action: {label: t("toast.undo"), onClick: () => undoLatest(gameflowHistory, t("history.positions"))}});
    setTimeout(() => void reactFlow.fitView(fitOptions), 60);
  }, [saved, reactFlow, t]);

  const newScreenAt = useCallback((point?: Point) => {
    const at = point ? {x: point.x - 136, y: point.y - 24} : undefined;
    useGameflowUi.getState().openNewScreen({at});
  }, []);

  const ops: CanvasOps = useMemo(() => ({fit: () => void reactFlow.fitView(fitOptions), autoLayout, newScreenAt}), [reactFlow, autoLayout, newScreenAt]);

  useEffect(() => {
    useGameflowUi.setState({
      canvas: {
        fit: () => void reactFlow.fitView(fitOptions),
        autoLayout,
        zoomIn: () => void reactFlow.zoomIn({duration: 150}),
        zoomOut: () => void reactFlow.zoomOut({duration: 150}),
      },
    });
    return () => useGameflowUi.setState({canvas: null});
  }, [reactFlow, autoLayout]);

  // First view: the last viewport of this session, or everything.
  const initialized = useNodesInitialized();
  useEffect(() => {
    if (fitted.current || !ready || !saved.ready || nodes.length === 0 || !initialized) return;
    fitted.current = true;
    const last = root ? sessionViewport.get(`${root}#gameflow`) : undefined;
    requestAnimationFrame(() => {
      if (last) void reactFlow.setViewport(last);
      else {
        autoFit.current = true;
        void reactFlow.fitView({...fitOptions, duration: 0});
      }
    });
  }, [ready, saved.ready, nodes.length, initialized, reactFlow, root]);

  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (autoFit.current) void reactFlow.fitView({...fitOptions, duration: 0});
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [reactFlow]);

  useEffect(() => {
    if (!focus) return;
    const node = reactFlow.getNode(focus.id);
    if (!node) return;
    const zoom = Math.max(reactFlow.getZoom(), 0.85);
    void reactFlow.setCenter(node.position.x + (node.measured?.width ?? 260) / 2, node.position.y + (node.measured?.height ?? 120) / 2, {zoom, duration: 250});
  }, [focus, reactFlow]);

  // Interaction -------------------------------------------------------------------------

  const selectedNode = useCallback(() => {
    const current = useGameflowUi.getState().selection;
    return current?.type === "node" ? flow.byId.get(current.id) : undefined;
  }, [flow]);

  /** Delete: a startup screen goes; a transition goes back to the Player's default (a button loses its action). */
  const remove = useCallback(() => {
    const current = useGameflowUi.getState().selection;
    if (!current) return;
    if (current.type === "node") {
      const node = flow.byId.get(current.id);
      if (node?.kind === "splash") void removeSplash(node.index);
      return;
    }
    const edge = flow.edges.find((item) => item.id === current.id);
    if (!edge) return;
    const row = rowOf(flow, edge.source, edge.sourceHandle);
    if (row.kind === "button" && !row.editable) toast(t("toast.readOnly"));
    else void resetRow(row);
  }, [flow, t]);

  /** ←/→ follow transitions out of and into the selected node, ↑/↓ the nearest node above or below. */
  const navigate = useCallback((direction: "left" | "right" | "up" | "down") => {
    const ui = useGameflowUi.getState();
    const all = reactFlow.getNodes();
    const current = ui.selection?.type === "node" ? all.find((node) => node.id === ui.selection!.id) : undefined;
    let next: string | undefined;
    if (!current) next = "launch";
    else if (direction === "right") next = flow.edges.find((edge) => edge.source === current.id && edge.target !== current.id)?.target;
    else if (direction === "left") next = flow.edges.find((edge) => edge.target === current.id && edge.source !== current.id)?.source;
    else {
      const sign = direction === "down" ? 1 : -1;
      const candidates = all.filter((node) => node.id !== current.id && (node.position.y - current.position.y) * sign > 1);
      next = candidates.sort((a, b) => (Math.abs(a.position.x - current.position.x) * 2 + Math.abs(a.position.y - current.position.y)) -
        (Math.abs(b.position.x - current.position.x) * 2 + Math.abs(b.position.y - current.position.y)))[0]?.id;
    }
    if (!next) return;
    ui.select({type: "node", id: next});
    ui.focusNode(next);
  }, [flow, reactFlow]);

  useRegisterCommands(() => {
    const group = t("cmd.group");
    return [
      {id: "gameflow.open", title: t("cmd.open"), group, shortcut: "enter", enabled: () => canvasKeys() && selectedNode() !== undefined, run: () => openNode(selectedNode())},
      // Shift+F5 plays from the Story cursor everywhere else; here, from the node selected on the canvas.
      {id: "gameflow.play", title: t("cmd.play"), group, shortcut: "shift+f5", enabled: () => canvasKeys() && selectedNode() !== undefined, run: () => playNode(selectedNode())},
      {id: "gameflow.delete", title: t("cmd.delete"), group, shortcut: "delete", enabled: () => canvasKeys() && useGameflowUi.getState().selection !== null, run: remove},
      {id: "gameflow.delete.backspace", title: t("cmd.delete"), group, shortcut: "backspace", hidden: true, enabled: () => canvasKeys() && useGameflowUi.getState().selection !== null, run: remove},
      {
        id: "gameflow.retarget", title: t("cmd.retarget"), group, shortcut: "r",
        enabled: () => canvasKeys() && useGameflowUi.getState().selection?.type === "edge",
        run: () => {
          const current = useGameflowUi.getState().selection;
          const edge = current?.type === "edge" ? flow.edges.find((item) => item.id === current.id) : undefined;
          if (edge) useGameflowUi.getState().pick({source: edge.source, handle: edge.sourceHandle});
        },
      },
      {id: "gameflow.next", title: t("cmd.next"), group, shortcut: "arrowright", hidden: true, enabled: () => canvasKeys() && !useGameflowUi.getState().picking, run: () => navigate("right")},
      {id: "gameflow.previous", title: t("cmd.previous"), group, shortcut: "arrowleft", hidden: true, enabled: () => canvasKeys() && !useGameflowUi.getState().picking, run: () => navigate("left")},
      {id: "gameflow.up", title: t("cmd.previous"), group, shortcut: "arrowup", hidden: true, enabled: () => canvasKeys() && !useGameflowUi.getState().picking, run: () => navigate("up")},
      {id: "gameflow.down", title: t("cmd.next"), group, shortcut: "arrowdown", hidden: true, enabled: () => canvasKeys() && !useGameflowUi.getState().picking, run: () => navigate("down")},
    ];
  }, [t, flow, selectedNode, remove, navigate]);

  const onConnectEnd = useCallback((event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
    const point = "changedTouches" in event ? event.changedTouches[0]! : event;
    const from = state.fromNode;
    const handle = state.fromHandle?.id;
    if (!from || !handle) return;
    let toId = state.toNode?.id ?? null;
    if (!toId) {
      const element = document.elementFromPoint(point.clientX, point.clientY);
      toId = element?.closest<HTMLElement>(".react-flow__node")?.dataset.id ?? null;
    }
    if (toId) {
      if (toId !== from.id) void connectRowTo(flow, from.id, handle, toId);
      return;
    }
    // Dropped on the empty canvas: a new screen there, which this row goes to.
    const element = document.elementFromPoint(point.clientX, point.clientY);
    const row = rowOf(flow, from.id, handle);
    if (!element?.closest(".react-flow__pane") || row.kind === "fixed" || (row.kind === "button" && !row.editable)) return;
    const drop = reactFlow.screenToFlowPosition({x: point.clientX, y: point.clientY});
    const label = row.kind === "button" ? row.name : row.kind === "after" ? t("node.ending") : row.kind === "rightClick" ? t("key.rightClick") : t("key.menu");
    useGameflowUi.getState().openNewScreen({at: {x: drop.x, y: drop.y - 24}, connect: {source: from.id, handle, label}});
  }, [flow, reactFlow, t]);

  const finishPick = useCallback((nodeId: string) => {
    const ui = useGameflowUi.getState();
    const current = ui.picking;
    if (!current) return;
    ui.pick(null);
    void connectRowTo(flow, current.source, current.handle, nodeId);
  }, [flow]);

  const onMoveEnd = useCallback((_event: unknown, viewport: Viewport) => {
    if (root) sessionViewport.set(`${root}#gameflow`, viewport);
  }, [root]);

  const openMenu = (target: MenuTarget | null) => {
    useGameflowUi.getState().pick(null);
    menuTarget.current = target;
    setMenu(target);
  };

  const minimapColor = useCallback((node: CardFlowNode) => {
    if (node.selected) return "#52a8ff";
    const kind = node.data.node.kind;
    if (kind === "launch") return "oklch(0.8 0.12 165 / 0.8)";
    if (kind === "splash") return "oklch(0.77 0.11 300 / 0.8)";
    if (kind === "story" || kind === "scene") return "oklch(0.84 0.12 80 / 0.8)";
    if (kind === "ending" || kind === "quit") return "oklch(0.77 0.13 350 / 0.75)";
    return "oklch(1 0 0 / 0.3)";
  }, []);

  return (
    <ContextMenu onOpenChange={(open) => {
      if (!open) menuTarget.current = null;
    }}>
      <ContextMenuTrigger asChild>
        <div
          ref={wrapper}
          tabIndex={-1}
          className={cn("flow-canvas gameflow-canvas relative min-h-0 flex-1 overflow-hidden bg-black outline-none", picking && "flow-picking")}
          onKeyDown={(event) => {
            if ((event.target as HTMLElement).closest("input, textarea, [contenteditable=true], [role=dialog]")) return;
            if (event.key === "Escape") {
              const ui = useGameflowUi.getState();
              if (ui.picking) ui.pick(null);
              else ui.select(null);
            }
          }}
          onPointerDown={(event) => {
            const element = wrapper.current;
            if (!element || element.contains(document.activeElement)) return;
            if (event.target instanceof Element && event.target.closest("input, textarea, button, [role=dialog]")) return;
            element.focus({preventScroll: true});
          }}
          onContextMenu={(event) => {
            if (!menuTarget.current) event.preventDefault();
          }}
        >
          <ReactFlow<CardFlowNode, NavFlowEdge>
            nodes={nodes}
            edges={built.edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={onNodesChange}
            onConnectEnd={onConnectEnd}
            onNodeClick={(_event, node) => {
              if (useGameflowUi.getState().picking) {
                finishPick(node.id);
                return;
              }
              useGameflowUi.getState().select({type: "node", id: node.id});
              requestAnimationFrame(() => {
                if (!wrapper.current?.contains(document.activeElement)) wrapper.current?.focus({preventScroll: true});
              });
            }}
            onNodeDoubleClick={(_event, node) => openNode(node.data.node)}
            onEdgeClick={(_event, edge) => {
              useGameflowUi.getState().pick(null);
              useGameflowUi.getState().select({type: "edge", id: edge.id});
            }}
            onPaneClick={() => {
              useGameflowUi.getState().pick(null);
              useGameflowUi.getState().select(null);
            }}
            onNodeContextMenu={(_event, node) => {
              useGameflowUi.getState().select({type: "node", id: node.id});
              openMenu({kind: "node", id: node.id});
            }}
            onEdgeContextMenu={(_event, edge) => {
              useGameflowUi.getState().select({type: "edge", id: edge.id});
              openMenu({kind: "edge", id: edge.id});
            }}
            onPaneContextMenu={(event) => openMenu({kind: "pane", point: reactFlow.screenToFlowPosition({x: event.clientX, y: event.clientY})})}
            onNodeDragStop={(_event, _node, dragged) => {
              const next = new Map(saved.positions);
              // Every node keeps where it is now, so the automatic layout no longer moves the others around it.
              for (const item of reactFlow.getNodes()) next.set(item.id, item.position);
              for (const item of dragged) next.set(item.id, item.position);
              saved.save(next);
            }}
            onMoveEnd={onMoveEnd}
            onMoveStart={(event) => {
              if (event) autoFit.current = false;
            }}
            minZoom={0.05}
            maxZoom={2}
            deleteKeyCode={null}
            selectionKeyCode={null}
            multiSelectionKeyCode={null}
            disableKeyboardA11y
            zoomOnDoubleClick={false}
            connectionRadius={28}
            connectionLineStyle={{stroke: "var(--blue)", strokeWidth: 1.5}}
            proOptions={{hideAttribution: true}}
            colorMode="dark"
            nodesFocusable
            edgesFocusable
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} color="rgb(255 255 255 / 0.2)" />
            <MiniMap<CardFlowNode>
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
          {picking && (
            <div className="glass-strong pointer-events-auto absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full py-1 pr-1 pl-3 text-xs text-foreground animate-in fade-in-0 duration-150">
              <span className="size-1.5 rounded-full bg-blue" aria-hidden />
              {t("pick.retarget")}
              <span className="flex items-center gap-1 text-2xs text-faint-foreground"><ShortcutKeys shortcut="escape" />{t("pick.cancel")}</span>
              <button type="button" aria-label={t("pick.cancel")} onClick={() => useGameflowUi.getState().pick(null)} className="flex size-5 items-center justify-center rounded-full text-faint-foreground hover:bg-white/10 hover:text-foreground">
                <X className="size-3" strokeWidth={1.75} />
              </button>
            </div>
          )}
        </div>
      </ContextMenuTrigger>
      <CanvasMenu target={menu} flow={flow} ops={ops} />
    </ContextMenu>
  );
}
