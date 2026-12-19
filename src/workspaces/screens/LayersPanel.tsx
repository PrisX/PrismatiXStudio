import {useEffect, useMemo, useRef, useState} from "react";
import {ArrowLeft, ChevronRight, Database, Eye, EyeOff, Focus, ListTree, Lock, LockOpen, Rows3, ShieldCheck, TriangleAlert} from "lucide-react";
import {cn} from "@/lib/utils";
import {useLocale, useT, type Locale} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {useScreenEditor} from "@/lib/screens/editor";
import {sameHudState, type HudState} from "@/lib/screens/hud-states";
import {bandIssues, layerRole, layerRoot, layerSection, layerSections, sectionStates, topLayers, type LayerSection} from "@/lib/screens/layer-roles";
import {acceptsChildren, findNode, nodeName, nodeSpecs, record, type StudioDocument, type StudioNode} from "@/lib/screens/model";
import {reparent, setEditorFlags, setProps, topLevel} from "@/lib/screens/ops";
import type {Box, ResolvedScene} from "@/lib/screens/resolve";
import {playerName} from "@/lib/screens/player-names";
import {placeNames} from "@/lib/screens/ui-slots";
import {useProject} from "@/lib/project/store";

/** Player controls whose names mean nothing to an author, shown by what they do (the name stays in the tooltip). */
const readableNames: Record<string, "layers.named.noticePanel" | "layers.named.chapterNotice" | "layers.named.musicNotice"> = {
  NoticePanel: "layers.named.noticePanel", ChapterNotice: "layers.named.chapterNotice", MusicNotice: "layers.named.musicNotice",
};
import {SearchInput} from "@/components/studio/primitives";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {nodeIcons} from "./icons";
import {layerLabel} from "./layer-label";
import {hudStateLabel} from "./HudStateBar";
import {RoleBadge} from "./layer-ui";
import {LayerAiMark, useScreenAiMarks} from "./ScreenAiMark";

// Reordering by dragging rows. Pointer events, not HTML drag and drop: the
// desktop window takes OS file drops, which on Windows turns HTML drag and
// drop off inside the page (see drag.ts).

/** Where dragged layers land: under `parentId` at paint `index` (undefined: on top). */
interface LayerDrop {
  parentId: string | null;
  index?: number;
  /** A group that would take them, highlighted. */
  into: string | null;
  /** The insertion line, in list-content pixels. */
  line: {y: number; indent: number} | null;
}

const rowIndent = 14;
const dragThreshold = 4;

function matches(node: StudioNode, query: string, locale: Locale): boolean {
  const text = `${nodeName(node)} ${layerLabel(node, locale).label} ${node.type} ${typeof node.props.text === "string" ? node.props.text : ""}`.toLowerCase();
  return text.includes(query);
}

/** Ids to show while searching: matches and their ancestors. */
function visibleIds(nodes: StudioNode[], query: string, locale: Locale): Set<string> | null {
  if (!query) return null;
  const shown = new Set<string>();
  const visit = (node: StudioNode, trail: string[]) => {
    if (matches(node, query, locale)) for (const id of [...trail, node.id]) shown.add(id);
    for (const child of node.children) visit(child, [...trail, node.id]);
  };
  for (const node of nodes) visit(node, []);
  return shown;
}

type LayersView = "sections" | "tree";
const viewKey = "prismatix.screens.layersView";

function initialView(): LayersView {
  try {
    return localStorage.getItem(viewKey) === "tree" ? "tree" : "sections";
  } catch {
    return "sections";
  }
}

/** A row of the list: a layer, or (grouped by when they show) a section heading. */
type Row = {kind: "node"; node: StudioNode; depth: number} | {kind: "section"; section: LayerSection; count: number};

export function LayersPanel({doc, scene, route, editable, previewing = false, hud = false, hudState, onFocus, onExitFocus, onPreviewSection}: {
  doc: StudioDocument;
  scene: ResolvedScene;
  route?: string;
  editable: boolean;
  /** Drawn with sample data: layers not shown in it are dimmed. */
  previewing?: boolean;
  /** A HUD: top-level layers are grouped by when they show, with their roles. */
  hud?: boolean;
  /** The HUD state the canvas previews (its section is marked). */
  hudState?: HudState;
  onFocus?(id: string): void;
  onExitFocus?(): void;
  onPreviewSection?(section: LayerSection): void;
}) {
  const t = useT(screens);
  const locale = useLocale((state) => state.locale);
  const manifest = useProject((state) => state.manifest);
  const ownPlaceNames = useMemo(() => placeNames(manifest), [manifest]);
  const [query, setQuery] = useState("");
  const selection = useScreenEditor((state) => state.selection);
  const focus = useScreenEditor((state) => state.focus);
  const focusNode = focus ? findNode(doc.nodes, focus.id) ?? null : null;
  const filter = useMemo(() => visibleIds(focusNode ? [focusNode] : doc.nodes, query.trim().toLowerCase(), locale), [doc.nodes, focusNode, query, locale]);
  const [drop, setDrop] = useState<LayerDrop | null>(null);
  const [dragging, setDragging] = useState<string[] | null>(null);
  const suppressClick = useRef(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [view, setViewState] = useState<LayersView>(initialView);
  const setView = (next: LayersView) => {
    setViewState(next);
    try {
      localStorage.setItem(viewKey, next);
    } catch {
      // A view preference only.
    }
  };
  // Collapsing is a view preference, not an edit (no undo step, nothing saved).
  // A HUD opens with its layers closed, so the sections read as an overview.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(hud ? topLayers(doc).filter((node) => node.children.length > 0).map((node) => node.id) : []));
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;
  // The focused layer opens.
  useEffect(() => {
    if (focus && collapsedRef.current.has(focus.id)) setCollapsed((current) => new Set([...current].filter((id) => id !== focus.id)));
  }, [focus]);
  // What gets selected elsewhere (the canvas, a problem) opens the layers it is in.
  useEffect(() => {
    const open = new Set<string>();
    for (const id of selection) for (let cursor = scene.byId.get(id)?.parentId ?? null; cursor; cursor = scene.byId.get(cursor)?.parentId ?? null) open.add(cursor);
    if ([...open].some((id) => collapsedRef.current.has(id))) setCollapsed((current) => new Set([...current].filter((id) => !open.has(id))));
  }, [selection]); // eslint-disable-line react-hooks/exhaustive-deps
  const listRef = useRef<HTMLDivElement>(null);
  const layers = useMemo(() => (hud ? topLayers(doc) : []), [hud, doc]);
  const topIds = useMemo(() => new Set(layers.map((node) => node.id)), [layers]);
  const outOfBand = useMemo(() => new Set(hud ? bandIssues(doc).map((issue) => issue.nodeId) : []), [hud, doc]);
  const aiMarks = useScreenAiMarks();
  const sectioned = hud && view === "sections" && !focusNode;
  const rows = useMemo(() => {
    const list: Row[] = [];
    const visit = (node: StudioNode, depth: number) => {
      if (filter && !filter.has(node.id)) return;
      list.push({kind: "node", node, depth});
      if (!collapsed.has(node.id) || filter) for (const child of [...node.children].reverse()) visit(child, depth + 1);
    };
    if (focusNode) visit(focusNode, 0);
    else if (sectioned) {
      // The root, then its layers by when they show (each section top of the stack first).
      const root = doc.nodes.length === 1 && !topIds.has(doc.nodes[0]!.id) ? doc.nodes[0]! : null;
      if (root && (!filter || filter.has(root.id))) list.push({kind: "node", node: root, depth: 0});
      const depth = root ? 1 : 0;
      for (const section of layerSections) {
        const inSection = [...layers].reverse().filter((node) => layerSection(node, doc) === section && (!filter || filter.has(node.id)));
        if (inSection.length === 0) continue;
        list.push({kind: "section", section, count: inSection.length});
        for (const node of inSection) visit(node, depth);
      }
    } else {
      // Top of the list draws last (on top), as in design tools.
      for (const node of [...doc.nodes].reverse()) visit(node, 0);
    }
    return list;
  }, [doc, filter, collapsed, focusNode, sectioned, layers, topIds]);
  const flat = useMemo(() => rows.filter((row): row is Extract<Row, {kind: "node"}> => row.kind === "node"), [rows]);

  useEffect(() => {
    const id = selection[selection.length - 1];
    if (!id) return;
    listRef.current?.querySelector(`[data-layer="${CSS.escape(id)}"]`)?.scrollIntoView({block: "nearest"});
  }, [selection]);

  const update = useScreenEditor((state) => state.update);

  const isInside = (id: string, ancestors: readonly string[]) => {
    let cursor: string | null = id;
    while (cursor) {
      if (ancestors.includes(cursor)) return true;
      cursor = scene.byId.get(cursor)?.parentId ?? null;
    }
    return false;
  };

  /** The drop for a pointer position, or null where the layers cannot go (outside the focused layer, too). */
  const dropAt = (clientX: number, clientY: number, ids: readonly string[]): LayerDrop | null => {
    const found = dropTo(clientX, clientY, ids);
    if (!found || !focusNode) return found;
    return found.parentId && (found.parentId === focusNode.id || isInside(found.parentId, [focusNode.id])) ? found : null;
  };

  const dropTo = (clientX: number, clientY: number, ids: readonly string[]): LayerDrop | null => {
    const list = listRef.current;
    if (!list || flat.length === 0) return null;
    const listBounds = list.getBoundingClientRect();
    const rows = [...list.querySelectorAll<HTMLElement>("[data-layer]")];
    let index = rows.findIndex((row) => clientY < row.getBoundingClientRect().bottom);
    if (index < 0) index = rows.length - 1;
    const row = rows[index]!;
    const entry = flat.find((item) => item.node.id === row.dataset.layer);
    if (!entry) return null;
    const bounds = row.getBoundingClientRect();
    const top = bounds.top - listBounds.top + list.scrollTop;
    const ratio = Math.max(0, Math.min(1, (clientY - bounds.top) / bounds.height));
    const box = scene.byId.get(entry.node.id);
    if (!box) return null;
    const takes = (target: Box) => acceptsChildren(target.node) && !target.locked && !isInside(target.id, ids);
    const next = flat[flat.indexOf(entry) + 1];
    const expanded = !!next && next.depth > entry.depth;
    let place: "before" | "after" | "inside" = takes(box) && ratio > 0.28 && ratio < 0.72 ? "inside" : ratio < 0.5 ? "before" : "after";
    if (box.placement === "root") place = "inside";
    // Below an open group's row is the top of its children.
    if (place === "after" && expanded && takes(box)) {
      return {parentId: box.id, into: box.id, line: {y: top + bounds.height, indent: 4 + (entry.depth + 1) * rowIndent + 18}};
    }
    if (place === "inside") return takes(box) ? {parentId: box.id, into: box.id, line: null} : null;
    let target = box;
    let depth = entry.depth;
    if (place === "after" && !expanded) {
      // Below the last row of a group: the pointer's x picks how far out it goes.
      const floor = next ? next.depth : 1;
      const wanted = Math.max(floor, Math.min(entry.depth, Math.floor((clientX - listBounds.left - 4) / rowIndent)));
      while (depth > wanted && target.parentId) {
        const parent = scene.byId.get(target.parentId);
        if (!parent || parent.placement === "root") break;
        target = parent;
        depth -= 1;
      }
    }
    if (target.placement === "root" || target.parentId === null) return null;
    if (isInside(target.id, ids) && !ids.includes(target.id)) return null;
    const parent = scene.byId.get(target.parentId)!;
    if (!takesSiblings(parent, ids) || isInside(parent.id, ids)) return null;
    const siblings = parent.node.children;
    const at = siblings.findIndex((node) => node.id === target.id);
    // The list draws the top of the paint order first: "before" in the list is after in paint order.
    return {parentId: parent.id, index: place === "before" ? at + 1 : at, into: null, line: {y: place === "before" ? top : top + bounds.height, indent: 4 + depth * rowIndent + 18}};
  };

  /** A parent the layers may be placed in among its children (a list template takes one child). */
  const takesSiblings = (parent: Box, ids: readonly string[]) => {
    if (parent.locked || !nodeSpecs[parent.node.type].container) return false;
    if (nodeSpecs[parent.node.type].template) return ids.every((id) => parent.node.children.some((child) => child.id === id)) && ids.length === parent.node.children.length;
    return true;
  };

  // A drag outlives the render it started in: always use the current list.
  const dropAtRef = useRef(dropAt);
  dropAtRef.current = dropAt;

  const startDrag = (event: React.PointerEvent<HTMLDivElement>, node: StudioNode) => {
    if (event.button !== 0 || !editable || filter) return;
    if ((event.target as HTMLElement).closest("button, input")) return;
    const box = scene.byId.get(node.id);
    if (!box || box.placement === "root" || box.locked || box.id === focusNode?.id) return;
    const startX = event.clientX;
    const startY = event.clientY;
    let ids: string[] | null = null;
    let current: LayerDrop | null = null;
    let pointer = {x: startX, y: startY};
    let frame = 0;
    let expandTimer: ReturnType<typeof setTimeout> | undefined;
    let expandFor: string | null = null;
    const show = (next: LayerDrop | null) => {
      current = next;
      setDrop(next);
      // Hovering a closed group opens it.
      const into = next?.into ?? null;
      if (into !== expandFor) {
        clearTimeout(expandTimer);
        expandFor = into;
        if (into && collapsedRef.current.has(into)) {
          expandTimer = setTimeout(() => setCollapsed((set) => {
            const copy = new Set(set);
            copy.delete(into);
            return copy;
          }), 600);
        }
      }
    };
    const scroll = () => {
      frame = 0;
      const list = listRef.current;
      if (!list || !ids) return;
      const bounds = list.getBoundingClientRect();
      const edge = 28;
      const speed = pointer.y < bounds.top + edge ? -Math.ceil((bounds.top + edge - pointer.y) / 3) : pointer.y > bounds.bottom - edge ? Math.ceil((pointer.y - bounds.bottom + edge) / 3) : 0;
      if (speed === 0) return;
      const before = list.scrollTop;
      list.scrollTop += Math.max(-16, Math.min(16, speed));
      if (list.scrollTop !== before) show(dropAtRef.current(pointer.x, pointer.y, ids));
      frame = requestAnimationFrame(scroll);
    };
    const move = (moved: PointerEvent) => {
      pointer = {x: moved.clientX, y: moved.clientY};
      if (!ids) {
        if (Math.hypot(moved.clientX - startX, moved.clientY - startY) < dragThreshold) return;
        const editor = useScreenEditor.getState();
        const picked = editor.selection.includes(node.id) ? editor.selection : [node.id];
        if (!editor.selection.includes(node.id)) editor.select([node.id]);
        ids = topLevel(scene, picked).filter((id) => {
          const item = scene.byId.get(id);
          return item && item.placement !== "root" && !item.locked;
        });
        if (ids.length === 0) return stop();
        setDragging(ids);
        document.body.style.cursor = "grabbing";
      }
      moved.preventDefault();
      show(dropAtRef.current(moved.clientX, moved.clientY, ids));
      if (!frame) frame = requestAnimationFrame(scroll);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", stop);
      cancelAnimationFrame(frame);
      clearTimeout(expandTimer);
      document.body.style.cursor = "";
      if (ids) {
        // The click that ends a drag is not a selection.
        suppressClick.current = true;
        setTimeout(() => (suppressClick.current = false), 0);
      }
      setDrop(null);
      setDragging(null);
    };
    const up = () => {
      const target = current;
      const moving = ids;
      stop();
      if (!moving || !target) return;
      // One undo step; free layers keep where they are drawn.
      update((doc) => {
        const next = reparent(doc, scene, moving, target.parentId, target.index);
        return JSON.stringify(next.nodes) === JSON.stringify(doc.nodes) ? doc : next;
      }, {select: moving});
    };
    const key = (pressed: KeyboardEvent) => {
      if (pressed.key !== "Escape" || !ids) return;
      pressed.preventDefault();
      pressed.stopPropagation();
      stop();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", stop);
  };

  // A reorder that would put a layer under a lower band shows its line in amber.
  const dropOutOfBand = useMemo(() => {
    if (!hud || !drop || !dragging || drop.parentId === null || drop.parentId !== layerRoot(doc)?.id) return false;
    if (!dragging.some((id) => topIds.has(id))) return false;
    const next = reparent(doc, scene, dragging, drop.parentId, drop.index);
    return bandIssues(next).some((issue) => !outOfBand.has(issue.nodeId));
  }, [hud, drop, dragging, topIds, doc, scene, outOfBand]);

  const sectionActive = (section: LayerSection) => {
    const state = sectionStates[section];
    return !!state && !!hudState && previewing && sameHudState(state, hudState);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 px-2 pt-2 pb-1.5">
        <SearchInput value={query} onChange={setQuery} placeholder={t("layers.search")} className="min-w-0 flex-1" />
        {hud && !focusNode && (
          <div role="radiogroup" aria-label={t("layers.title")} className="flex shrink-0 items-center rounded-md border border-edge-strong bg-surface p-0.5">
            {([["sections", Rows3, t("layers.view.sections")], ["tree", ListTree, t("layers.view.tree")]] as const).map(([value, Icon, label]) => (
              <Tooltip key={value}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={view === value}
                    aria-label={label}
                    data-testid={`layers-view-${value}`}
                    onClick={() => setView(value)}
                    className={cn("flex size-6 items-center justify-center rounded-[4px] transition-colors duration-150", view === value ? "bg-[#262626] text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.5)]" : "text-faint-foreground hover:text-foreground")}
                  >
                    <Icon className="size-3.5" strokeWidth={1.75} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{label}</TooltipContent>
              </Tooltip>
            ))}
          </div>
        )}
      </div>
      {focusNode && (
        <div className="mx-2 mb-1 flex h-7 items-center gap-1.5 rounded-md bg-blue/[0.08] pr-1 pl-2 text-sm text-blue">
          <Focus className="size-3 shrink-0" strokeWidth={1.75} />
          <span className="min-w-0 flex-1 truncate">{t("layers.focusOnly", {name: nodeName(focusNode)})}</span>
          <button type="button" onClick={onExitFocus} title={t("focus.exitHint")} className="flex h-5 items-center gap-1 rounded px-1.5 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
            <ArrowLeft className="size-3" strokeWidth={1.75} />{t("focus.exit")}
          </button>
        </div>
      )}
      <div
        ref={listRef}
        className={cn("relative min-h-0 flex-1 overflow-y-auto px-1 pb-2", dragging && "select-none")}
        role="tree"
        aria-label={t("layers.title")}
        onKeyDown={(event) => {
          // F2 renames the selected layer (a double-click on a top-level HUD layer focuses it).
          if (event.key !== "F2" || !editable || renaming) return;
          const id = useScreenEditor.getState().selection.at(-1);
          if (id && flat.some((row) => row.node.id === id)) {
            event.preventDefault();
            setRenaming(id);
          }
        }}
      >
        {drop?.line && <span className={cn("pointer-events-none absolute right-1 z-10 h-0.5 -translate-y-1/2 rounded-full before:absolute before:-top-[3px] before:-left-1 before:size-2 before:rounded-full before:border-2 before:bg-background", dropOutOfBand ? "bg-warning before:border-warning" : "bg-blue before:border-blue")} style={{top: drop.line.y, left: drop.line.indent}} />}
        {flat.length === 0 && <p className="px-3 py-6 text-center text-xs text-faint-foreground">{query ? t("layers.noMatch") : t("layers.empty")}</p>}
        {rows.map((row) => {
          if (row.kind === "section") {
            const state = sectionStates[row.section];
            const active = sectionActive(row.section);
            return (
              <div key={`section:${row.section}`} data-section={row.section} className="group/section flex h-7 items-center gap-1.5 pt-1.5 pr-1 pl-2 first:pt-0">
                <span className={cn("size-1.5 shrink-0 rounded-full", active ? "bg-blue" : "bg-white/15")} />
                <span className={cn("truncate text-sm font-medium", active ? "text-foreground" : "text-muted-foreground")}>{t(`layers.section.${row.section}`)}</span>
                <span className="text-xs text-faint-foreground tabular-nums">{row.count}</span>
                {state && onPreviewSection && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label={t("layers.section.preview", {state: hudStateLabel(t, state)})}
                        onClick={() => onPreviewSection(row.section)}
                        className={cn("ml-auto flex size-5 items-center justify-center rounded text-faint-foreground hover:bg-white/[0.06] hover:text-foreground", !active && "opacity-0 group-hover/section:opacity-100 focus-visible:opacity-100")}
                      >
                        <Eye className="size-3" strokeWidth={1.75} />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="right">{t("layers.section.preview", {state: hudStateLabel(t, state)})}</TooltipContent>
                  </Tooltip>
                )}
              </div>
            );
          }
          const {node, depth} = row;
          const Icon = nodeIcons[node.type];
          const box = scene.byId.get(node.id);
          const selected = selection.includes(node.id);
          const name = nodeName(node);
          const shownName = layerLabel(node, locale, {route, names: ownPlaceNames});
          const required = playerName(route, name);
          const bound = record(node.props.bind) !== undefined || typeof node.props.visibleWhen === "string" || typeof node.props.enabledWhen === "string" || typeof node.props.textKey === "string";
          const into = drop?.into === node.id;
          const top = topIds.has(node.id);
          const focusable = top && !focusNode && !!onFocus;
          const role = top ? layerRole(node, doc) : null;
          return (
            <div
              key={node.id}
              data-layer={node.id}
              data-top-layer={top || undefined}
              role="treeitem"
              aria-selected={selected}
              aria-expanded={node.children.length > 0 ? !collapsed.has(node.id) : undefined}
              onPointerDown={(event) => renaming !== node.id && startDrag(event, node)}
              onClick={(event) => {
                if (suppressClick.current) return;
                const editor = useScreenEditor.getState();
                if (event.shiftKey && editor.selection.length > 0) {
                  const last = editor.selection[editor.selection.length - 1]!;
                  const from = flat.findIndex((row) => row.node.id === last);
                  const to = flat.findIndex((row) => row.node.id === node.id);
                  const [a, b] = from < to ? [from, to] : [to, from];
                  editor.select(flat.slice(a, b + 1).map((row) => row.node.id), "add");
                } else if (event.ctrlKey || event.metaKey) editor.select([node.id], "toggle");
                else editor.select([node.id]);
              }}
              onDoubleClick={(event) => {
                if ((event.target as HTMLElement).closest("button, input")) return;
                if (focusable) onFocus!(node.id);
                else if (editable) setRenaming(node.id);
              }}
              onPointerEnter={() => useScreenEditor.getState().setHover(node.id)}
              onPointerLeave={() => useScreenEditor.getState().setHover(null)}
              className={cn(
                "group/layer relative flex h-7 items-center gap-1 rounded-md pr-1 text-sm transition-colors",
                selected ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground",
                (box?.editorHidden || (previewing ? box && !box.shown : node.props.visible === false)) && "opacity-55",
                into && "bg-blue-soft ring-1 ring-blue ring-inset",
                dragging?.includes(node.id) && "opacity-40",
              )}
              style={{paddingLeft: 4 + depth * 14}}
            >
              <button
                type="button"
                aria-label={collapsed.has(node.id) ? t("layers.expand") : t("layers.collapse")}
                onClick={(event) => {
                  event.stopPropagation();
                  setCollapsed((current) => {
                    const next = new Set(current);
                    if (next.has(node.id)) next.delete(node.id);
                    else next.add(node.id);
                    return next;
                  });
                }}
                className={cn("flex size-4 shrink-0 items-center justify-center rounded text-faint-foreground hover:text-foreground", node.children.length === 0 && "invisible")}
              >
                <ChevronRight className={cn("size-3 transition-transform duration-150", !collapsed.has(node.id) && "rotate-90")} strokeWidth={2} />
              </button>
              <Icon className={cn("size-3.5 shrink-0", selected ? "text-foreground" : "text-faint-foreground")} strokeWidth={1.75} />
              {renaming === node.id ? (
                <input
                  autoFocus
                  defaultValue={name}
                  onClick={(event) => event.stopPropagation()}
                  onBlur={(event) => {
                    const value = event.target.value.trim();
                    setRenaming(null);
                    if (value && value !== name) update((current) => setProps(current, [node.id], {name: value}));
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") (event.target as HTMLInputElement).blur();
                    if (event.key === "Escape") setRenaming(null);
                    event.stopPropagation();
                  }}
                  className="h-5 min-w-0 flex-1 rounded bg-black/40 px-1 text-sm text-foreground outline-1 outline-blue"
                />
              ) : (
                <span className="min-w-0 flex-1 truncate" title={readableNames[name] ? name : shownName.stored}>{readableNames[name] ? t(readableNames[name]) : shownName.label}</span>
              )}
              {/* Status icons: hidden while the row's actions take their place on hover. */}
              <span className={cn("ml-1 flex shrink-0 items-center gap-1", !(node.editor?.hidden || node.editor?.locked) && "group-focus-within/layer:hidden group-hover/layer:hidden")}>
                {required && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <ShieldCheck className="size-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                    </TooltipTrigger>
                    <TooltipContent side="right">{t("layers.playerName")}</TooltipContent>
                  </Tooltip>
                )}
                {bound && <Database className="size-3 shrink-0 text-faint-foreground" strokeWidth={1.75} aria-label={t("layers.bound")} />}
                {top && outOfBand.has(node.id) && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <TriangleAlert className="size-3 shrink-0 text-warning" strokeWidth={1.75} aria-label={t("layers.outOfBand")} />
                    </TooltipTrigger>
                    <TooltipContent side="right">{t("layers.outOfBand")}</TooltipContent>
                  </Tooltip>
                )}
              </span>
              {nodeSpecs[node.type].template && <span className="sr-only">{t("layers.template")}</span>}
              {/* Row actions: on hover they take the status's place at the row's end, so nothing overlaps. */}
              <div className={cn("ml-1 flex shrink-0 items-center", !(node.editor?.hidden || node.editor?.locked) && "hidden group-focus-within/layer:flex group-hover/layer:flex")}>
                {focusable && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label={t("layers.focus")}
                        data-testid="layer-focus"
                        onClick={(event) => {
                          event.stopPropagation();
                          onFocus!(node.id);
                        }}
                        className="flex size-5 items-center justify-center rounded text-faint-foreground hover:text-foreground"
                      >
                        <Focus className="size-3" strokeWidth={1.75} />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="right">
                      <span className="block">{t("layers.focus")}</span>
                      <span className="block text-faint-foreground">{t("layers.focusHint")}</span>
                    </TooltipContent>
                  </Tooltip>
                )}
                <button
                  type="button"
                  aria-label={node.editor?.hidden ? t("layers.show") : t("layers.hide")}
                  title={node.editor?.hidden ? t("layers.show") : t("layers.hide")}
                  onClick={(event) => {
                    event.stopPropagation();
                    update((current) => setEditorFlags(current, [node.id], {hidden: !node.editor?.hidden}));
                  }}
                  className="flex size-5 items-center justify-center rounded text-faint-foreground hover:text-foreground"
                >
                  {node.editor?.hidden ? <EyeOff className="size-3" strokeWidth={1.75} /> : <Eye className="size-3" strokeWidth={1.75} />}
                </button>
                <button
                  type="button"
                  aria-label={node.editor?.locked ? t("layers.unlock") : t("layers.lock")}
                  title={node.editor?.locked ? t("layers.unlock") : t("layers.lock")}
                  onClick={(event) => {
                    event.stopPropagation();
                    update((current) => setEditorFlags(current, [node.id], {locked: !node.editor?.locked}));
                  }}
                  className="flex size-5 items-center justify-center rounded text-faint-foreground hover:text-foreground"
                >
                  {node.editor?.locked ? <Lock className="size-3" strokeWidth={1.75} /> : <LockOpen className="size-3" strokeWidth={1.75} />}
                </button>
              </div>
              <LayerAiMark id={node.id} marks={aiMarks} />
              {role && <RoleBadge role={role.role} explicit={role.explicit} className="ml-1" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
