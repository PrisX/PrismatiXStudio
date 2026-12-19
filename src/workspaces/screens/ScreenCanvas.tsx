import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {cn, isImeKey} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {fileUrl} from "@/lib/host/bridge";
import {useScreenEditor} from "@/lib/screens/editor";
import {contains, intersects, union, type Rect} from "@/lib/screens/layout";
import {acceptsChildren, keepsAspect, nodeSpecs, str, type StudioDocument} from "@/lib/screens/model";
import {duplicate, movable, reparent, setProps, setRects, topLevel} from "@/lib/screens/ops";
import {resolveScene, type Box, type ResolvedScene} from "@/lib/screens/resolve";
import {clickAt, type ClickContext, type ClickOutcome, type HitTree} from "@/lib/screens/hit-test";
import type {HudLayerKind} from "@/lib/screens/hud-layers";
import {measure, snapMove, snapResize, type Guide, type Handle, type Measurement, type Spacing} from "@/lib/screens/snap";
import {ContextMenu, ContextMenuTrigger} from "@/components/ui/context-menu";
import {registerInsertDrop, useInsertDrag} from "./drag";
import {SceneLayer, type RenderContext} from "./render";
import {rulerSize, useCanvasView} from "./view";
import {useMotionPreview} from "./motion-preview";
import {ClickLegend, ClickMapLayer, ClickReadout} from "./ClickMap";
import {CanvasAiMarks} from "./ScreenAiMark";

export type InsertPayload =
  | {kind: "node"; type: keyof typeof nodeSpecs}
  | {kind: "pattern"; id: string}
  | {kind: "image"; path: string}
  /** A ready-made HUD layer (hud-layers.ts); it goes in its band, not where it is dropped. */
  | {kind: "hudLayer"; id: HudLayerKind};


type Gesture =
  | {kind: "pan"; startX: number; startY: number; viewX: number; viewY: number}
  | {kind: "marquee"; start: {x: number; y: number}; additive: boolean; initial: string[]}
  | {kind: "move"; start: {x: number; y: number}; ids: string[]; rects: Map<string, Rect>; bounds: Rect; base: StudioDocument; baseScene: ResolvedScene; flow: Box | null; moved: boolean; parentId: string | null}
  | {kind: "resize"; handle: Handle; start: {x: number; y: number}; rects: Map<string, Rect>; bounds: Rect; base: StudioDocument; baseScene: ResolvedScene; keepRatio: boolean}
  | {kind: "press"; start: {x: number; y: number}; box: Box; shift: boolean; alt: boolean; clientX: number; clientY: number};

const handles: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const handleCursor: Record<Handle, string> = {n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", ne: "nesw-resize", sw: "nesw-resize", nw: "nwse-resize", se: "nwse-resize"};

function typingTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

/** Ancestors from `box` up to the root, nearest first. */
function chain(scene: ResolvedScene, box: Box): Box[] {
  const result: Box[] = [box];
  let parent = box.parentId ? scene.byId.get(box.parentId) : undefined;
  while (parent) {
    result.push(parent);
    parent = parent.parentId ? scene.byId.get(parent.parentId) : undefined;
  }
  return result;
}

function isDescendant(scene: ResolvedScene, id: string, ancestor: string): boolean {
  let cursor = scene.byId.get(id)?.parentId ?? null;
  while (cursor) {
    if (cursor === ancestor) return true;
    cursor = scene.byId.get(cursor)?.parentId ?? null;
  }
  return false;
}

export function ScreenCanvas({scene, context, editable, background, backdrop, menu, onInsert, onEditText, clicks, overlay, badge}: {
  scene: ResolvedScene;
  /**
   * A place's host screen, drawn dimmed behind a place's own screen: shifted so
   * the place (`at`, in the host's coordinates) starts where the place's
   * controls do, and outlined. Never picked.
   */
  backdrop?: {scene: ResolvedScene; at: Rect} | null;
  /** Says what the picture is (the Studio's sketch), at the screen's top-left corner. */
  badge?: ReactNode;
  /** Drawn over the screen in screen space (the engine view), under the grid and edit handles. */
  overlay?: ReactNode;
  context: RenderContext;
  /** The click-target view: the game's control tree and what a click does in this state. */
  clicks?: {tree: HitTree; context: ClickContext} | null;
  editable: boolean;
  background: string;
  menu: ReactNode;
  onInsert(payload: InsertPayload, at: {x: number; y: number}, parentId: string | null): void;
  onEditText(box: Box): boolean;
}) {
  const t = useT(screens);
  const viewportRef = useRef<HTMLDivElement>(null);
  const view = useCanvasView();
  const {zoom, x: panX, y: panY} = view;
  const selection = useScreenEditor((state) => state.selection);
  const hover = useScreenEditor((state) => state.hover);
  const scope = useScreenEditor((state) => state.scope);
  const settings = useScreenEditor((state) => state.settings);
  const [space, setSpace] = useState(false);
  const [alt, setAlt] = useState(false);
  const [gestureView, setGestureView] = useState<{guides: Guide[]; spacing: Spacing[]; marquee: Rect | null; drop: Box | null; insertion: {x1: number; y1: number; x2: number; y2: number} | null; ghost: Rect | null}>({guides: [], spacing: [], marquee: null, drop: null, insertion: null, ghost: null});
  const [editing, setEditing] = useState<string | null>(null);
  const [panning, setPanning] = useState(false);
  const [probe, setProbe] = useState<{x: number; y: number; outcome: ClickOutcome} | null>(null);
  const clicksRef = useRef(clicks);
  clicksRef.current = clicks;
  // Another state or an edit: the readout waits for the pointer to move.
  useEffect(() => setProbe(null), [clicks]);
  const gesture = useRef<Gesture | null>(null);
  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  // Track the viewport size for fitting.
  useLayoutEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) useCanvasView.getState().setViewport(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Space pans; Alt shows distances.
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.code === "Space" && !typingTarget(event.target) && !event.repeat) {
        setSpace(true);
        if (useCanvasView.getState().pointerInside) event.preventDefault();
      }
      if (event.key === "Alt") {
        setAlt(true);
        event.preventDefault();
      }
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === "Space") setSpace(false);
      if (event.key === "Alt") setAlt(false);
    };
    const blur = () => {
      setSpace(false);
      setAlt(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  // Escape during a drag puts things back (before the shortcut that deselects).
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      const current = gesture.current;
      if (event.key !== "Escape" || !current || current.kind === "pan" || current.kind === "press") return;
      event.preventDefault();
      event.stopPropagation();
      gesture.current = null;
      const editor = useScreenEditor.getState();
      if (current.kind === "marquee") editor.select(current.initial);
      else editor.cancel();
      setGestureView({guides: [], spacing: [], marquee: null, drop: null, insertion: null, ghost: null});
    };
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  }, []);

  // Ctrl/⌘+wheel zooms at the pointer; the wheel pans.
  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const bounds = element.getBoundingClientRect();
      const state = useCanvasView.getState();
      if (event.ctrlKey || event.metaKey) {
        const factor = Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.0022));
        state.zoomAt(factor, event.clientX - bounds.left, event.clientY - bounds.top);
      } else {
        const dx = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX;
        const dy = event.shiftKey && event.deltaX === 0 ? 0 : event.deltaY;
        state.set({x: state.x - dx, y: state.y - dy});
      }
    };
    element.addEventListener("wheel", wheel, {passive: false});
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  const toScene = useCallback((clientX: number, clientY: number) => {
    const bounds = viewportRef.current!.getBoundingClientRect();
    const state = useCanvasView.getState();
    return {x: (clientX - bounds.left - state.x) / state.zoom, y: (clientY - bounds.top - state.y) / state.zoom};
  }, []);

  /** In focus mode, whether a box is the focused layer or inside it (nothing else can be picked). */
  const inFocus = useCallback((id: string) => {
    const focus = useScreenEditor.getState().focus?.id;
    return !focus || id === focus || isDescendant(sceneRef.current, id, focus);
  }, []);

  /** Deepest drawn box under a point (item copies resolve to their template). */
  const hitDeepest = useCallback((point: {x: number; y: number}): Box | null => {
    const current = sceneRef.current;
    for (let index = current.boxes.length - 1; index >= 0; index -= 1) {
      const box = current.boxes[index]!;
      if (box.editorHidden || !box.shown || box.placement === "root" || !inFocus(box.id)) continue;
      if (!contains(box.rect, point.x, point.y)) continue;
      if (box.clip && !contains(box.clip, point.x, point.y)) continue;
      return current.byId.get(box.id) ?? null;
    }
    return null;
  }, [inFocus]);

  /** What a click selects: the node at the level the author is working in. */
  const pick = useCallback((deepest: Box | null, deep: boolean): Box | null => {
    if (!deepest) return null;
    const current = sceneRef.current;
    if (deep) return deepest.locked ? null : deepest;
    const state = useScreenEditor.getState();
    const contexts = new Set<string>();
    if (state.scope) contexts.add(state.scope);
    for (const id of state.selection) {
      const parent = current.byId.get(id)?.parentId;
      if (parent) contexts.add(parent);
    }
    const path = chain(current, deepest);
    const inContext = path.find((box) => box.parentId !== null && contexts.has(box.parentId) && current.byId.get(box.parentId)?.placement !== "root");
    const fallback = path.find((box) => box.depth === 1) ?? null;
    const chosen = inContext ?? fallback;
    if (!chosen || chosen.locked) return null;
    return chosen;
  }, []);

  /** Deepest container under the pointer that `moving` could be dropped into. */
  const dropTarget = useCallback((point: {x: number; y: number}, moving: readonly string[]): Box | null => {
    const current = sceneRef.current;
    for (let index = current.boxes.length - 1; index >= 0; index -= 1) {
      const box = current.boxes[index]!;
      if (box.ghost || box.editorHidden || !box.shown || box.locked || !inFocus(box.id)) continue;
      if (!contains(box.rect, point.x, point.y)) continue;
      if (!nodeSpecs[box.node.type].container || !acceptsChildren(box.node)) continue;
      if (moving.includes(box.id) || moving.some((id) => isDescendant(current, box.id, id))) continue;
      return box;
    }
    return null;
  }, [inFocus]);

  const snapTargets = useCallback((ids: readonly string[], base: ResolvedScene): Rect[] => {
    const moving = new Set(ids);
    const first = base.byId.get(ids[0]!);
    const parentId = first?.parentId ?? null;
    const targets: Rect[] = [];
    for (const box of base.boxes) {
      if (box.ghost || box.editorHidden || !box.shown || moving.has(box.id) || ids.some((id) => isDescendant(base, box.id, id))) continue;
      if (box.parentId === parentId || box.id === parentId) targets.push(box.rect);
    }
    return targets;
  }, []);

  const threshold = 6 / zoom;
  const canvasRect = useMemo(() => ({x: 0, y: 0, w: scene.width, h: scene.height}), [scene.width, scene.height]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (editing) return;
    const target = event.currentTarget;
    target.focus();
    // Working on the canvas ends an animation preview (it draws the controls elsewhere).
    if (useMotionPreview.getState().active) useMotionPreview.getState().stop();
    const point = toScene(event.clientX, event.clientY);
    if (event.button === 1 || (event.button === 0 && space)) {
      event.preventDefault();
      target.setPointerCapture(event.pointerId);
      const state = useCanvasView.getState();
      gesture.current = {kind: "pan", startX: event.clientX, startY: event.clientY, viewX: state.x, viewY: state.y};
      setPanning(true);
      return;
    }
    const editor = useScreenEditor.getState();
    const deepest = hitDeepest(point);
    const picked = pick(deepest, event.ctrlKey || event.metaKey);
    if (event.button === 2) {
      if (picked && !editor.selection.includes(picked.id)) editor.select([picked.id]);
      return;
    }
    if (event.button !== 0) return;
    target.setPointerCapture(event.pointerId);
    if (!picked) {
      gesture.current = {kind: "marquee", start: point, additive: event.shiftKey, initial: event.shiftKey ? editor.selection : []};
      if (!event.shiftKey) {
        editor.select([]);
        if (editor.scope && !(deepest && isDescendant(sceneRef.current, deepest.id, editor.scope))) editor.setScope(null);
      }
      return;
    }
    if (event.shiftKey) editor.select([picked.id], "toggle");
    else if (!editor.selection.includes(picked.id)) editor.select([picked.id]);
    gesture.current = {kind: "press", start: point, box: picked, shift: event.shiftKey, alt: event.altKey, clientX: event.clientX, clientY: event.clientY};
  };

  const startMove = (press: Extract<Gesture, {kind: "press"}>) => {
    const editor = useScreenEditor.getState();
    if (!editable || !editor.doc) return;
    let base = editor.doc;
    let baseScene = sceneRef.current;
    let ids = topLevel(baseScene, editor.selection.includes(press.box.id) ? editor.selection : [press.box.id]);
    if (press.alt) {
      // Alt-drag drags copies.
      const result = duplicate(base, baseScene, ids, 0);
      if (result.ids.length > 0) {
        editor.update(() => result.document, {select: result.ids});
        base = result.document;
        baseScene = resolveScene(base, {mock: context.mock});
        ids = result.ids;
      }
    }
    const boxes = ids.map((id) => baseScene.byId.get(id)).filter((box): box is Box => !!box && !box.locked);
    const flowBox = boxes.length === 1 && boxes[0]!.placement === "flow" ? boxes[0]! : null;
    const free = boxes.filter((box) => movable(box));
    if (!flowBox && free.length === 0) return;
    editor.begin();
    const used = flowBox ? [flowBox] : free;
    gesture.current = {
      kind: "move", start: press.start, ids: used.map((box) => box.id), rects: new Map(used.map((box) => [box.id, box.rect])),
      bounds: union(used.map((box) => box.rect))!, base, baseScene, flow: flowBox ? baseScene.byId.get(flowBox.parentId!) ?? null : null, moved: false,
      parentId: used[0]!.parentId,
    };
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    const point = toScene(event.clientX, event.clientY);
    if (!current) {
      if (space || editing) return;
      const picked = pick(hitDeepest(point), event.ctrlKey || event.metaKey);
      useScreenEditor.getState().setHover(picked?.id ?? null);
      const map = clicksRef.current;
      if (map) {
        const bounds = viewportRef.current!.getBoundingClientRect();
        const inside = point.x >= 0 && point.y >= 0 && point.x < map.tree.width && point.y < map.tree.height;
        setProbe(inside ? {x: event.clientX - bounds.left, y: event.clientY - bounds.top, outcome: clickAt(map.tree, point.x, point.y, map.context)} : null);
      }
      return;
    }
    if (current.kind === "pan") {
      useCanvasView.getState().set({x: current.viewX + event.clientX - current.startX, y: current.viewY + event.clientY - current.startY});
      return;
    }
    if (current.kind === "press") {
      if (Math.hypot(event.clientX - current.clientX, event.clientY - current.clientY) < 4) return;
      startMove(current);
      if (gesture.current?.kind !== "move") {
        gesture.current = null;
        return;
      }
    }
    const active = gesture.current!;
    if (active.kind === "marquee") {
      const rect = {x: Math.min(active.start.x, point.x), y: Math.min(active.start.y, point.y), w: Math.abs(point.x - active.start.x), h: Math.abs(point.y - active.start.y)};
      const editor = useScreenEditor.getState();
      const level = editor.scope ?? sceneRef.current.boxes.find((box) => box.placement === "root")?.id ?? null;
      const inside = sceneRef.current.boxes.filter((box) => !box.ghost && box.shown && !box.editorHidden && !box.locked && box.parentId === level && intersects(box.rect, rect)).map((box) => box.id);
      editor.select([...new Set([...active.initial, ...inside])]);
      setGestureView((state) => ({...state, marquee: rect}));
      return;
    }
    if (active.kind === "move") {
      let dx = point.x - active.start.x;
      let dy = point.y - active.start.y;
      if (event.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      active.moved = true;
      const editor = useScreenEditor.getState();
      if (active.flow) {
        // Reordering inside a box, list or grid: show where it would land.
        const parent = active.flow;
        const vertical = parent.node.type !== "HBox";
        const siblings = parent.node.children.map((child) => active.baseScene.byId.get(child.id)).filter((box): box is Box => !!box);
        const along = vertical ? point.y : point.x;
        let index = siblings.findIndex((box) => along < (vertical ? box.rect.y + box.rect.h / 2 : box.rect.x + box.rect.w / 2));
        if (index < 0) index = siblings.length;
        const before = siblings[index - 1];
        const after = siblings[index];
        const at = after ? (vertical ? after.rect.y : after.rect.x) - 2 : before ? (vertical ? before.rect.y + before.rect.h : before.rect.x + before.rect.w) + 2 : vertical ? parent.rect.y : parent.rect.x;
        const outside = !contains(parent.rect, point.x, point.y);
        const drop = outside ? dropTarget(point, active.ids) : null;
        const ghost = {...active.bounds, x: active.bounds.x + dx, y: active.bounds.y + dy};
        setGestureView({
          guides: [], spacing: [], marquee: null, drop: drop && drop.id !== parent.id ? drop : null, ghost,
          insertion: outside ? null : vertical ? {x1: parent.rect.x, y1: at, x2: parent.rect.x + parent.rect.w, y2: at} : {x1: at, y1: parent.rect.y, x2: at, y2: parent.rect.y + parent.rect.h},
        });
        (active as {index?: number}).index = index;
        return;
      }
      const moved = {...active.bounds, x: active.bounds.x + dx, y: active.bounds.y + dy};
      const snap = snapMove(moved, snapTargets(active.ids, active.baseScene), canvasRect, {threshold, grid: settings.snapGrid ? settings.grid : null, objects: settings.snapObjects && !event.ctrlKey});
      // Whole game pixels, as design tools place things.
      dx = Math.round(dx + snap.dx);
      dy = Math.round(dy + snap.dy);
      const rects = new Map([...active.rects].map(([id, rect]) => [id, {...rect, x: rect.x + dx, y: rect.y + dy}]));
      editor.live(() => setRects(active.base, active.baseScene, rects));
      // Dropping into another container keeps the node where it is drawn.
      const target = dropTarget(point, active.ids);
      const parent = active.parentId ? active.baseScene.byId.get(active.parentId) : undefined;
      let drop: Box | null = null;
      if (target && parent && target.id !== parent.id) {
        const leaving = isDescendant(active.baseScene, parent.id, target.id);
        const center = {x: moved.x + snap.dx + moved.w / 2, y: moved.y + snap.dy + moved.h / 2};
        drop = !leaving || !contains(parent.rect, center.x, center.y) ? target : null;
      }
      setGestureView({guides: snap.guides, spacing: snap.spacing, marquee: null, drop, insertion: null, ghost: null});
      return;
    }
    if (active.kind === "resize") {
      const dx = point.x - active.start.x;
      const dy = point.y - active.start.y;
      const b = active.bounds;
      let left = b.x;
      let top = b.y;
      let right = b.x + b.w;
      let bottom = b.y + b.h;
      if (active.handle.includes("w")) left += dx;
      if (active.handle.includes("e")) right += dx;
      if (active.handle.includes("n")) top += dy;
      if (active.handle.includes("s")) bottom += dy;
      if (event.altKey) {
        // From the centre: mirror the moving edges.
        if (active.handle.includes("w")) right = b.x + b.w - dx;
        if (active.handle.includes("e")) left = b.x - dx;
        if (active.handle.includes("n")) bottom = b.y + b.h - dy;
        if (active.handle.includes("s")) top = b.y - dy;
      }
      let rect = {x: Math.min(left, right), y: Math.min(top, bottom), w: Math.max(1, Math.abs(right - left)), h: Math.max(1, Math.abs(bottom - top))};
      let guides: Guide[] = [];
      // Shift flips the default: images keep their proportions, everything else resizes freely.
      if (event.shiftKey !== active.keepRatio && b.w > 0 && b.h > 0) {
        const ratio = b.w / b.h;
        const corner = active.handle.length === 2;
        if (corner || active.handle === "e" || active.handle === "w") rect.h = rect.w / ratio;
        else rect.w = rect.h * ratio;
        if (active.handle.includes("n")) rect.y = (event.altKey ? b.y + b.h / 2 + rect.h / 2 : b.y + b.h) - rect.h;
        if (active.handle.includes("w")) rect.x = (event.altKey ? b.x + b.w / 2 + rect.w / 2 : b.x + b.w) - rect.w;
        if (active.handle === "n" || active.handle === "s") rect.x = b.x + (b.w - rect.w) / 2;
        if (active.handle === "e" || active.handle === "w") rect.y = b.y + (b.h - rect.h) / 2;
      } else if (!event.altKey) {
        const snapped = snapResize(rect, active.handle, snapTargets([...active.rects.keys()], active.baseScene), canvasRect, {threshold, grid: settings.snapGrid ? settings.grid : null, objects: settings.snapObjects && !event.ctrlKey});
        rect = {...snapped.rect, w: Math.max(1, snapped.rect.w), h: Math.max(1, snapped.rect.h)};
        guides = snapped.guides;
      }
      const sx = rect.w / Math.max(1, b.w);
      const sy = rect.h / Math.max(1, b.h);
      const rects = new Map([...active.rects].map(([id, r]) => [id, {
        x: Math.round(rect.x + (r.x - b.x) * sx), y: Math.round(rect.y + (r.y - b.y) * sy), w: Math.max(1, Math.round(r.w * sx)), h: Math.max(1, Math.round(r.h * sy)),
      }]));
      useScreenEditor.getState().live(() => setRects(active.base, active.baseScene, rects));
      setGestureView({guides, spacing: [], marquee: null, drop: null, insertion: null, ghost: null});
    }
  };

  const finish = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    gesture.current = null;
    setPanning(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Not captured.
    }
    const editor = useScreenEditor.getState();
    if (current?.kind === "move") {
      const view = gestureView;
      if (current.flow && current.moved) {
        const index = (current as {index?: number}).index;
        if (view.drop) editor.live(() => reparent(current.base, current.baseScene, current.ids, view.drop!.id));
        else if (index !== undefined) editor.live(() => reparent(current.base, current.baseScene, current.ids, current.flow!.id, index));
      } else if (view.drop && editor.doc) {
        const doc = editor.doc;
        const live = resolveScene(doc, {mock: context.mock});
        editor.live(() => reparent(doc, live, current.ids, view.drop!.id));
      }
      editor.end();
    } else if (current?.kind === "resize") editor.end();
    else if (current?.kind === "press" && !current.shift) {
      // A click without a drag on an already selected node narrows to it.
      editor.select([current.box.id]);
    }
    setGestureView({guides: [], spacing: [], marquee: null, drop: null, insertion: null, ghost: null});
  };

  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const point = toScene(event.clientX, event.clientY);
    const editor = useScreenEditor.getState();
    const deepest = hitDeepest(point);
    const picked = pick(deepest, false);
    if (!picked) return;
    if (picked.node.children.length > 0 && deepest && deepest.id !== picked.id) {
      // Enter the group: select the child under the pointer.
      editor.setScope(picked.id);
      const inner = chain(sceneRef.current, deepest).find((box) => box.parentId === picked.id);
      if (inner) editor.select([inner.id]);
      return;
    }
    if (editable && onEditText(picked)) setEditing(picked.id);
  };

  const startResize = (handle: Handle, event: React.PointerEvent) => {
    event.stopPropagation();
    if (!editable) return;
    const editor = useScreenEditor.getState();
    if (!editor.doc) return;
    const boxes = topLevel(sceneRef.current, editor.selection).map((id) => sceneRef.current.byId.get(id)).filter((box): box is Box => !!box && !box.locked);
    if (boxes.length === 0) return;
    viewportRef.current?.setPointerCapture(event.pointerId);
    editor.begin();
    gesture.current = {
      kind: "resize", handle, start: toScene(event.clientX, event.clientY), rects: new Map(boxes.map((box) => [box.id, box.rect])),
      bounds: union(boxes.map((box) => box.rect))!, base: editor.doc, baseScene: sceneRef.current, keepRatio: boxes.every((box) => keepsAspect(box.node)),
    };
  };

  // Drags from the Insert panel (pointer-driven; see drag.ts): highlight the
  // container under the pointer, and insert there on release.
  const insertDrag = useInsertDrag((state) => state.drag);
  const insideViewport = useCallback((clientX: number, clientY: number) => {
    const bounds = viewportRef.current?.getBoundingClientRect();
    return !!bounds && clientX >= bounds.left && clientX < bounds.right && clientY >= bounds.top && clientY < bounds.bottom;
  }, []);
  useEffect(() => {
    if (!editable) return;
    if (!insertDrag || !insideViewport(insertDrag.x, insertDrag.y)) {
      setGestureView((state) => (state.drop ? {...state, drop: null} : state));
      return;
    }
    const target = dropTarget(toScene(insertDrag.x, insertDrag.y), []);
    setGestureView((state) => (state.drop?.id === target?.id ? state : {...state, drop: target}));
  }, [insertDrag, editable, insideViewport, dropTarget, toScene]);
  const onInsertRef = useRef(onInsert);
  onInsertRef.current = onInsert;
  useEffect(() => registerInsertDrop((payload, clientX, clientY) => {
    if (!editable || !insideViewport(clientX, clientY)) return false;
    const point = toScene(clientX, clientY);
    onInsertRef.current(payload, point, dropTarget(point, [])?.id ?? null);
    viewportRef.current?.focus();
    return true;
  }), [editable, insideViewport, dropTarget, toScene]);

  // Screen-space helpers for overlays.
  const sx = (value: number) => panX + value * zoom;
  const sy = (value: number) => panY + value * zoom;
  const screenRect = (rect: Rect) => ({x: sx(rect.x), y: sy(rect.y), w: rect.w * zoom, h: rect.h * zoom});

  const selectedBoxes = selection.map((id) => scene.byId.get(id)).filter((box): box is Box => !!box);
  const bounds = union(selectedBoxes.map((box) => box.rect));
  const hoverBox = hover && !selection.includes(hover) ? scene.byId.get(hover) : undefined;
  const scopeBox = scope ? scene.byId.get(scope) : undefined;
  const resizable = editable && selectedBoxes.length > 0 && selectedBoxes.every((box) => !box.locked && box.placement !== "root");
  const flowParents = [...new Set(selectedBoxes.filter((box) => box.placement === "flow").map((box) => box.parentId))].map((id) => id && scene.byId.get(id)).filter((box): box is Box => !!box);

  let measurements: Measurement[] = [];
  if (alt && bounds && !gesture.current) {
    const other = hover ? scene.byId.get(hover) : undefined;
    const reference = other && !selection.includes(other.id) ? other.rect : selectedBoxes[0]?.parentId ? scene.byId.get(selectedBoxes[0].parentId)?.rect : canvasRect;
    if (reference) measurements = measure(bounds, reference);
  }

  const editingBox = editing ? scene.byId.get(editing) : undefined;

  // Background behind the screen.
  const stageBackground = background === "checker" ? undefined : background === "light" ? "#F4F4F5" : background === "dark" ? "#000000" : undefined;
  const backgroundImage = background.includes("/") ? fileUrl(background) : undefined;
  const gridPx = settings.grid * zoom;
  // The framed area's corner on screen: the screen's, or its host's behind a place's own screen.
  const frameX = backdrop ? panX - backdrop.at.x * zoom : panX;
  const frameY = backdrop ? panY - backdrop.at.y * zoom : panY;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={viewportRef}
          tabIndex={0}
          data-screen-canvas
          className={cn("relative min-h-0 flex-1 overflow-hidden outline-none select-none", space || panning ? (panning ? "cursor-grabbing" : "cursor-grab") : insertDrag ? "cursor-copy" : "cursor-default")}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finish}
          onPointerCancel={finish}
          onPointerEnter={() => useCanvasView.setState({pointerInside: true})}
          onPointerLeave={() => {
            useCanvasView.setState({pointerInside: false});
            setProbe(null);
            if (!gesture.current) useScreenEditor.getState().setHover(null);
          }}
          onDoubleClick={onDoubleClick}
          onAuxClick={(event) => event.button === 1 && event.preventDefault()}
        >
          {backdrop && (
            <>
              <div
                className={cn("pointer-events-none absolute top-0 left-0 origin-top-left shadow-[0_0_0_1px_oklch(1_0_0/0.08),0_30px_80px_-20px_oklch(0_0_0/0.8)]", background === "checker" && "checker")}
                style={{width: backdrop.scene.width, height: backdrop.scene.height, transform: `translate(${panX - backdrop.at.x * zoom}px, ${panY - backdrop.at.y * zoom}px) scale(${zoom})`, background: stageBackground, contain: "layout paint"}}
                data-testid="place-host-backdrop"
              >
                <div className="size-full opacity-45"><SceneLayer scene={backdrop.scene} context={context} /></div>
              </div>
              <div className="pointer-events-none absolute rounded-sm border border-dashed border-blue" style={{left: panX, top: panY, width: Math.max(backdrop.at.w, 1) * zoom, height: Math.max(backdrop.at.h, 1) * zoom}} />
            </>
          )}
          {/* The screen at game resolution (a place's own screen: over its host, without a frame of its own). */}
          <div
            className={cn("absolute top-0 left-0 origin-top-left", !backdrop && "shadow-[0_0_0_1px_oklch(1_0_0/0.08),0_30px_80px_-20px_oklch(0_0_0/0.8)]", !backdrop && background === "checker" && "checker")}
            style={{width: scene.width, height: scene.height, transform: `translate(${panX}px, ${panY}px) scale(${zoom})`, background: backdrop ? undefined : stageBackground, contain: "layout paint"}}
          >
            {backgroundImage && <img src={backgroundImage} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full object-cover" />}
            <SceneLayer scene={scene} context={context} />
          </div>
          {overlay && (
            <div className="pointer-events-none absolute" style={{left: panX, top: panY, width: scene.width * zoom, height: scene.height * zoom}}>
              {overlay}
            </div>
          )}
          {clicks && <ClickMapLayer tree={clicks.tree} context={clicks.context} />}

          {/* Grid in screen space so lines stay one pixel. */}
          {settings.showGrid && gridPx >= 5 && (
            <div
              className="pointer-events-none absolute"
              style={{
                left: panX, top: panY, width: scene.width * zoom, height: scene.height * zoom,
                backgroundImage: `linear-gradient(to right, oklch(1 0 0 / ${gridPx >= 12 ? 0.09 : 0.05}) 1px, transparent 1px), linear-gradient(to bottom, oklch(1 0 0 / ${gridPx >= 12 ? 0.09 : 0.05}) 1px, transparent 1px)`,
                backgroundSize: `${gridPx}px ${gridPx}px`,
              }}
            />
          )}

          <svg className="pointer-events-none absolute inset-0 size-full overflow-visible">
            {settings.outlines && scene.boxes.filter((box) => !box.ghost && box.shown && !box.editorHidden && box.placement !== "root").map((box, index) => {
              const r = screenRect(box.rect);
              return <rect key={index} x={r.x + 0.5} y={r.y + 0.5} width={Math.max(0, r.w - 1)} height={Math.max(0, r.h - 1)} fill="none" stroke="oklch(1 0 0 / 0.16)" strokeDasharray="3 3" />;
            })}
            {scopeBox && (() => {
              const r = screenRect(scopeBox.rect);
              return <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke="var(--blue)" strokeOpacity={0.45} strokeDasharray="6 4" />;
            })()}
            {flowParents.map((box) => {
              const r = screenRect(box.rect);
              return <rect key={box.id} x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke="var(--blue)" strokeOpacity={0.5} strokeDasharray="4 3" />;
            })}
            {probe && !gesture.current && "target" in probe.outcome && probe.outcome.target && (() => {
              const r = screenRect(probe.outcome.target.rect);
              const color = probe.outcome.kind === "swallow" ? "var(--danger)" : probe.outcome.kind === "action" || probe.outcome.kind === "control" || probe.outcome.kind === "player" ? "var(--blue)" : "oklch(1 0 0 / 0.6)";
              return <rect x={r.x + 0.5} y={r.y + 0.5} width={Math.max(0, r.w - 1)} height={Math.max(0, r.h - 1)} fill="none" stroke={color} strokeWidth={1.5} strokeDasharray="5 3" />;
            })()}
            {hoverBox && !gesture.current && !clicks && (() => {
              const r = screenRect(hoverBox.rect);
              return <rect x={r.x + 0.5} y={r.y + 0.5} width={Math.max(0, r.w - 1)} height={Math.max(0, r.h - 1)} fill="none" stroke="var(--blue)" strokeWidth={1.5} />;
            })()}
            {selectedBoxes.map((box) => {
              const r = screenRect(box.rect);
              return <rect key={box.id} x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke="var(--blue)" strokeWidth={selectedBoxes.length > 1 ? 1 : 1.5} />;
            })}
            {gestureView.drop && (() => {
              const r = screenRect(gestureView.drop.rect);
              return <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="rgb(82 168 255 / 0.08)" stroke="var(--blue)" strokeWidth={2} strokeDasharray="6 4" />;
            })()}
            {gestureView.ghost && (() => {
              const r = screenRect(gestureView.ghost);
              return <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="rgb(82 168 255 / 0.12)" stroke="var(--blue)" strokeDasharray="3 3" />;
            })()}
            {gestureView.insertion && (
              <line x1={sx(gestureView.insertion.x1)} y1={sy(gestureView.insertion.y1)} x2={sx(gestureView.insertion.x2)} y2={sy(gestureView.insertion.y2)} stroke="var(--blue)" strokeWidth={2.5} strokeLinecap="round" />
            )}
            {gestureView.guides.map((guide, index) => guide.axis === "x"
              ? <line key={index} x1={sx(guide.at)} x2={sx(guide.at)} y1={sy(guide.from)} y2={sy(guide.to)} stroke="var(--guide)" strokeWidth={1} />
              : <line key={index} y1={sy(guide.at)} y2={sy(guide.at)} x1={sx(guide.from)} x2={sx(guide.to)} stroke="var(--guide)" strokeWidth={1} />)}
            {gestureView.spacing.map((spacing, index) => (
              <g key={index}>
                {spacing.segments.map((segment, part) => {
                  const horizontal = spacing.axis === "x";
                  const x1 = horizontal ? sx(segment.start) : sx(segment.across);
                  const x2 = horizontal ? sx(segment.end) : sx(segment.across);
                  const y1 = horizontal ? sy(segment.across) : sy(segment.start);
                  const y2 = horizontal ? sy(segment.across) : sy(segment.end);
                  return (
                    <g key={part}>
                      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--guide)" strokeWidth={1} />
                      <Label x={(x1 + x2) / 2} y={(y1 + y2) / 2} text={String(Math.round(spacing.gap))} />
                    </g>
                  );
                })}
              </g>
            ))}
            {measurements.map((item, index) => (
              <g key={index}>
                <line x1={sx(item.x1)} y1={sy(item.y1)} x2={sx(item.x2)} y2={sy(item.y2)} stroke="var(--guide)" strokeWidth={1} />
                <Label x={(sx(item.x1) + sx(item.x2)) / 2} y={(sy(item.y1) + sy(item.y2)) / 2} text={String(Math.round(item.value))} />
              </g>
            ))}
            {gestureView.marquee && (() => {
              const r = screenRect(gestureView.marquee);
              return <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="rgb(82 168 255 / 0.1)" stroke="var(--blue)" strokeWidth={1} />;
            })()}
          </svg>

          {/* What an AI assistant changed, waiting for Keep or Revert (not while a gesture is under way). */}
          {!gesture.current && !clicks && <CanvasAiMarks scene={scene} screenRect={screenRect} />}

          {/* Selection handles and size. */}
          {bounds && selectedBoxes.length > 0 && !editing && (() => {
            const r = screenRect(bounds);
            const points: Record<Handle, [number, number]> = {
              nw: [r.x, r.y], n: [r.x + r.w / 2, r.y], ne: [r.x + r.w, r.y], e: [r.x + r.w, r.y + r.h / 2],
              se: [r.x + r.w, r.y + r.h], s: [r.x + r.w / 2, r.y + r.h], sw: [r.x, r.y + r.h], w: [r.x, r.y + r.h / 2],
            };
            const small = r.w < 24 || r.h < 24;
            return (
              <>
                {resizable && handles.filter((handle) => !small || handle.length === 2).map((handle) => (
                  <div
                    key={handle}
                    onPointerDown={(event) => startResize(handle, event)}
                    className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-[2px] border border-blue bg-white shadow-sm"
                    style={{left: points[handle][0], top: points[handle][1], cursor: handleCursor[handle]}}
                  />
                ))}
                <div
                  className="pointer-events-none absolute -translate-x-1/2 rounded bg-blue px-1.5 py-px font-mono text-xs text-black tabular-nums"
                  style={{left: r.x + r.w / 2, top: r.y + r.h + 8}}
                >
                  {Math.round(bounds.w)} × {Math.round(bounds.h)}
                </div>
              </>
            );
          })()}

          {editingBox && (
            <InlineText
              box={editingBox}
              rect={screenRect(editingBox.rect)}
              zoom={zoom}
              onDone={(value) => {
                setEditing(null);
                if (value !== null && value !== str(editingBox.node.props.text)) {
                  useScreenEditor.getState().update((doc) => setProps(doc, [editingBox.id], {text: value}));
                }
                viewportRef.current?.focus();
              }}
            />
          )}

          {clicks && <ClickLegend />}
          {probe && !gesture.current && <ClickReadout outcome={probe.outcome} x={probe.x} y={probe.y} bounds={view.viewport} />}
          {settings.rulers && <Rulers scene={scene} bounds={bounds} />}
          {badge && (
            // Above the screen's corner when there is room, so it covers none of the screen; else inside it.
            // Its clicks are its own: the canvas would take the pointer for a selection.
            // A place's own screen: at its host's corner, clear of the place.
            <div className="absolute z-10" onPointerDown={(event) => event.stopPropagation()} style={{
              left: Math.max(frameX, settings.rulers ? 24 : 0) + (frameY - 32 >= (settings.rulers ? 24 : 0) ? 0 : 8),
              top: frameY - 32 >= (settings.rulers ? 24 : 0) ? frameY - 32 : Math.max(frameY, settings.rulers ? 24 : 0) + 8,
            }}>
              {badge}
            </div>
          )}
          {!editable && (
            <div className="pointer-events-none absolute right-3 bottom-3 rounded-md bg-black/50 px-2 py-1 text-sm text-muted-foreground backdrop-blur">
              {t("canvas.readOnly")}
            </div>
          )}
        </div>
      </ContextMenuTrigger>
      {menu}
    </ContextMenu>
  );
}

function Label({x, y, text}: {x: number; y: number; text: string}) {
  const width = text.length * 6.5 + 8;
  return (
    <g>
      <rect x={x - width / 2} y={y - 8} width={width} height={16} rx={3} fill="var(--guide)" />
      <text x={x} y={y + 3.5} textAnchor="middle" fontSize={10} fontFamily="var(--font-mono)" fill="white">{text}</text>
    </g>
  );
}

function InlineText({box, rect, zoom, onDone}: {box: Box; rect: Rect; zoom: number; onDone(value: string | null): void}) {
  const initial = str(box.node.props.text) ?? "";
  const [value, setValue] = useState(initial);
  const fontSize = (typeof box.node.props.fontSize === "number" ? box.node.props.fontSize : 18) * zoom;
  const multiline = box.node.type === "RichTextLabel" || box.node.props.wrap === true;
  return (
    <textarea
      autoFocus
      value={value}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => onDone(value)}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onDone(null);
        if (event.key === "Enter" && !isImeKey(event) && (!multiline || event.ctrlKey || event.metaKey) && !event.shiftKey) {
          event.preventDefault();
          onDone(value);
        }
      }}
      className="absolute z-10 resize-none rounded-[2px] bg-black/70 p-0 text-white outline-2 outline-blue"
      style={{left: rect.x, top: rect.y, width: Math.max(rect.w, 60), height: Math.max(rect.h, fontSize * 1.5), fontSize, lineHeight: 1.35}}
    />
  );
}

/** Pixel rulers along the top and left edges, with the selection's extent. */
function Rulers({scene, bounds}: {scene: ResolvedScene; bounds: Rect | null}) {
  const {zoom, x, y, viewport} = useCanvasView();
  const top = useRef<HTMLCanvasElement>(null);
  const left = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ratio = window.devicePixelRatio || 1;
    const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
    const step = steps.find((value) => value * zoom >= 56) ?? 2000;
    const draw = (canvas: HTMLCanvasElement | null, horizontal: boolean) => {
      if (!canvas) return;
      const length = horizontal ? viewport.w : viewport.h;
      canvas.width = Math.max(1, (horizontal ? length : rulerSize) * ratio);
      canvas.height = Math.max(1, (horizontal ? rulerSize : length) * ratio);
      const context = canvas.getContext("2d");
      if (!context) return;
      context.scale(ratio, ratio);
      // Draw as if horizontal; a vertical ruler swaps the axes.
      const rect = (along: number, across: number, size: number, thickness: number) =>
        horizontal ? context.fillRect(along, across, size, thickness) : context.fillRect(across, along, thickness, size);
      const offset = horizontal ? x : y;
      if (bounds) {
        const start = offset + (horizontal ? bounds.x : bounds.y) * zoom;
        const size = (horizontal ? bounds.w : bounds.h) * zoom;
        context.fillStyle = "rgb(82 168 255 / 0.22)";
        rect(start, 0, size, rulerSize);
      }
      const extent = horizontal ? scene.width : scene.height;
      context.fillStyle = "oklch(1 0 0 / 0.05)";
      rect(offset, rulerSize - 3, extent * zoom, 3);
      context.strokeStyle = "oklch(1 0 0 / 0.22)";
      context.fillStyle = "oklch(0.7 0.01 285)";
      context.font = "9px 'Geist Mono Variable', monospace";
      context.lineWidth = 1;
      const first = Math.floor(-offset / zoom / step) * step;
      context.beginPath();
      for (let value = first; offset + value * zoom < length; value += step / 5) {
        const position = Math.round(offset + value * zoom) + 0.5;
        const major = Math.abs(value % step) < 1e-6;
        const tick = major ? 8 : 4;
        if (horizontal) {
          context.moveTo(position, rulerSize);
          context.lineTo(position, rulerSize - tick);
        } else {
          context.moveTo(rulerSize, position);
          context.lineTo(rulerSize - tick, position);
        }
        if (major) {
          if (horizontal) context.fillText(String(Math.round(value)), position + 3, 10);
          else {
            context.save();
            context.translate(10, position - 3);
            context.rotate(-Math.PI / 2);
            context.fillText(String(Math.round(value)), 0, 0);
            context.restore();
          }
        }
      }
      context.stroke();
    };
    draw(top.current, true);
    draw(left.current, false);
  }, [zoom, x, y, viewport.w, viewport.h, scene.width, scene.height, bounds]);
  return (
    <>
      <canvas ref={top} className="pointer-events-none absolute top-0 left-0 border-b border-white/[0.06] bg-[oklch(0.15_0_0/0.92)]" style={{width: viewport.w, height: rulerSize}} />
      <canvas ref={left} className="pointer-events-none absolute top-0 left-0 border-r border-white/[0.06] bg-[oklch(0.15_0_0/0.92)]" style={{width: rulerSize, height: viewport.h}} />
      <div className="pointer-events-none absolute top-0 left-0 size-5 border-r border-b border-white/[0.06] bg-[oklch(0.15_0_0)]" />
    </>
  );
}
