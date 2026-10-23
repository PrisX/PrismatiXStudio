import {useEffect, useMemo, useRef, useState} from "react";
import {ChevronRight, Database, Eye, EyeOff, Lock, LockOpen, ShieldCheck} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {useScreenEditor} from "@/lib/screens/editor";
import {acceptsChildren, nodeName, nodeSpecs, record, type StudioDocument, type StudioNode} from "@/lib/screens/model";
import {reparent, setEditorFlags, setProps, topLevel} from "@/lib/screens/ops";
import type {Box, ResolvedScene} from "@/lib/screens/resolve";
import {playerName} from "@/lib/screens/player-names";
import {SearchInput} from "@/components/studio/primitives";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {nodeIcons} from "./icons";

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

function matches(node: StudioNode, query: string): boolean {
  const text = `${nodeName(node)} ${node.type} ${typeof node.props.text === "string" ? node.props.text : ""}`.toLowerCase();
  return text.includes(query);
}

/** Ids to show while searching: matches and their ancestors. */
function visibleIds(nodes: StudioNode[], query: string): Set<string> | null {
  if (!query) return null;
  const shown = new Set<string>();
  const visit = (node: StudioNode, trail: string[]) => {
    if (matches(node, query)) for (const id of [...trail, node.id]) shown.add(id);
    for (const child of node.children) visit(child, [...trail, node.id]);
  };
  for (const node of nodes) visit(node, []);
  return shown;
}

export function LayersPanel({doc, scene, route, editable, previewing = false}: {
  doc: StudioDocument;
  scene: ResolvedScene;
  route?: string;
  editable: boolean;
  /** Drawn with sample data: layers not shown in it are dimmed. */
  previewing?: boolean;
}) {
  const t = useT(screens);
  const [query, setQuery] = useState("");
  const selection = useScreenEditor((state) => state.selection);
  const filter = useMemo(() => visibleIds(doc.nodes, query.trim().toLowerCase()), [doc.nodes, query]);
  const [drop, setDrop] = useState<LayerDrop | null>(null);
  const [dragging, setDragging] = useState<string[] | null>(null);
  const suppressClick = useRef(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  // Collapsing is a view preference, not an edit (no undo step, nothing saved).
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;
  const listRef = useRef<HTMLDivElement>(null);
  const flat = useMemo(() => {
    const rows: {node: StudioNode; depth: number}[] = [];
    const visit = (node: StudioNode, depth: number) => {
      if (filter && !filter.has(node.id)) return;
      rows.push({node, depth});
      if (!collapsed.has(node.id) || filter) for (const child of [...node.children].reverse()) visit(child, depth + 1);
    };
    // Top of the list draws last (on top), as in design tools.
    for (const node of [...doc.nodes].reverse()) visit(node, 0);
    return rows;
  }, [doc.nodes, filter, collapsed]);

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

  /** The drop for a pointer position, or null where the layers cannot go. */
  const dropAt = (clientX: number, clientY: number, ids: readonly string[]): LayerDrop | null => {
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
    if (!box || box.placement === "root" || box.locked) return;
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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-2 pt-2 pb-1.5">
        <SearchInput value={query} onChange={setQuery} placeholder={t("layers.search")} />
      </div>
      <div ref={listRef} className={cn("relative min-h-0 flex-1 overflow-y-auto px-1 pb-2", dragging && "select-none")} role="tree" aria-label={t("layers.title")}>
        {drop?.line && <span className="pointer-events-none absolute right-1 z-10 h-0.5 -translate-y-1/2 rounded-full bg-blue before:absolute before:-top-[3px] before:-left-1 before:size-2 before:rounded-full before:border-2 before:border-blue before:bg-background" style={{top: drop.line.y, left: drop.line.indent}} />}
        {flat.length === 0 && <p className="px-3 py-6 text-center text-xs text-faint-foreground">{query ? t("layers.noMatch") : t("layers.empty")}</p>}
        {flat.map(({node, depth}) => {
          const Icon = nodeIcons[node.type];
          const box = scene.byId.get(node.id);
          const selected = selection.includes(node.id);
          const name = nodeName(node);
          const required = playerName(route, name);
          const bound = record(node.props.bind) !== undefined || typeof node.props.visibleWhen === "string" || typeof node.props.enabledWhen === "string" || typeof node.props.textKey === "string";
          const into = drop?.into === node.id;
          return (
            <div
              key={node.id}
              data-layer={node.id}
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
              onDoubleClick={() => editable && setRenaming(node.id)}
              onPointerEnter={() => useScreenEditor.getState().setHover(node.id)}
              onPointerLeave={() => useScreenEditor.getState().setHover(null)}
              className={cn(
                "group/layer relative flex h-7 items-center gap-1 rounded-md pr-1 text-xs transition-colors",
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
                  className="h-5 min-w-0 flex-1 rounded bg-black/40 px-1 text-xs text-foreground outline-1 outline-blue"
                />
              ) : (
                <span className="min-w-0 flex-1 truncate">{name}</span>
              )}
              {required && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ShieldCheck className="size-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                  </TooltipTrigger>
                  <TooltipContent side="right">{t("layers.playerName")}</TooltipContent>
                </Tooltip>
              )}
              {bound && <Database className="size-3 shrink-0 text-faint-foreground" strokeWidth={1.75} aria-label={t("layers.bound")} />}
              {nodeSpecs[node.type].template && <span className="sr-only">{t("layers.template")}</span>}
              <div className={cn("flex items-center", !(node.editor?.hidden || node.editor?.locked) && "opacity-0 group-hover/layer:opacity-100")}>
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
            </div>
          );
        })}
      </div>
    </div>
  );
}
