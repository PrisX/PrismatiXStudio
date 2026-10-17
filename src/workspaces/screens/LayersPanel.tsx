import {useEffect, useMemo, useRef, useState} from "react";
import {ChevronRight, Database, Eye, EyeOff, Lock, LockOpen, ShieldCheck} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {useScreenEditor} from "@/lib/screens/editor";
import {acceptsChildren, nodeName, nodeSpecs, record, type StudioDocument, type StudioNode} from "@/lib/screens/model";
import {reparent, setEditorFlags, setProps} from "@/lib/screens/ops";
import type {ResolvedScene} from "@/lib/screens/resolve";
import {playerName} from "@/lib/screens/player-names";
import {SearchInput} from "@/components/studio/primitives";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {nodeIcons} from "./icons";

type DropPlace = "before" | "after" | "inside";

const layerMime = "application/x-prismatix-screen-layer";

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

export function LayersPanel({doc, scene, route, editable}: {doc: StudioDocument; scene: ResolvedScene; route?: string; editable: boolean}) {
  const t = useT(screens);
  const [query, setQuery] = useState("");
  const selection = useScreenEditor((state) => state.selection);
  const filter = useMemo(() => visibleIds(doc.nodes, query.trim().toLowerCase()), [doc.nodes, query]);
  const [drop, setDrop] = useState<{id: string; place: DropPlace} | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  // Collapsing is a view preference, not an edit (no undo step, nothing saved).
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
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

  const onDrop = (target: StudioNode, place: DropPlace, ids: string[]) => {
    if (!editable) return;
    const located = scene.byId.get(target.id);
    if (!located) return;
    if (place === "inside") {
      if (!acceptsChildren(target)) return;
      // Inside goes on top (end of the child list).
      update((current) => reparent(current, scene, ids, target.id));
      return;
    }
    const parentId = located.parentId;
    const siblings = parentId ? scene.byId.get(parentId)!.node.children : doc.nodes;
    const index = siblings.findIndex((node) => node.id === target.id);
    // The list is drawn top-first, so "before" in the list is after in paint order.
    update((current) => reparent(current, scene, ids, parentId, place === "before" ? index + 1 : index));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-2 pt-2 pb-1.5">
        <SearchInput value={query} onChange={setQuery} placeholder={t("layers.search")} />
      </div>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-1 pb-2" role="tree" aria-label={t("layers.title")}>
        {flat.length === 0 && <p className="px-3 py-6 text-center text-xs text-faint-foreground">{query ? t("layers.noMatch") : t("layers.empty")}</p>}
        {flat.map(({node, depth}) => {
          const Icon = nodeIcons[node.type];
          const box = scene.byId.get(node.id);
          const selected = selection.includes(node.id);
          const name = nodeName(node);
          const required = playerName(route, name);
          const bound = record(node.props.bind) !== undefined || typeof node.props.visibleWhen === "string" || typeof node.props.enabledWhen === "string" || typeof node.props.textKey === "string";
          const indicator = drop?.id === node.id ? drop.place : null;
          return (
            <div
              key={node.id}
              data-layer={node.id}
              role="treeitem"
              aria-selected={selected}
              aria-expanded={node.children.length > 0 ? !collapsed.has(node.id) : undefined}
              draggable={editable && renaming !== node.id && box?.placement !== "root"}
              onDragStart={(event) => {
                const ids = selected ? selection : [node.id];
                event.dataTransfer.setData(layerMime, JSON.stringify(ids));
                event.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes(layerMime)) return;
                event.preventDefault();
                const bounds = event.currentTarget.getBoundingClientRect();
                const ratio = (event.clientY - bounds.top) / bounds.height;
                const container = acceptsChildren(node);
                const place: DropPlace = container && ratio > 0.28 && ratio < 0.72 ? "inside" : ratio < 0.5 ? "before" : "after";
                if (box?.placement === "root" && place !== "inside") return;
                setDrop({id: node.id, place});
              }}
              onDragLeave={() => setDrop((current) => (current?.id === node.id ? null : current))}
              onDrop={(event) => {
                event.preventDefault();
                const raw = event.dataTransfer.getData(layerMime);
                const place = drop?.place;
                setDrop(null);
                if (!raw || !place) return;
                onDrop(node, place, JSON.parse(raw) as string[]);
              }}
              onClick={(event) => {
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
                (box?.editorHidden || node.props.visible === false) && "opacity-55",
                indicator === "inside" && "ring-1 ring-blue ring-inset",
              )}
              style={{paddingLeft: 4 + depth * 14}}
            >
              {indicator === "before" && <span className="absolute inset-x-1 top-0 h-0.5 rounded-full bg-blue" />}
              {indicator === "after" && <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-blue" />}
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
