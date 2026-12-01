import * as React from "react";
import {
  DndContext, PointerSensor, KeyboardSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import {SortableContext, rectSortingStrategy, sortableKeyboardCoordinates, useSortable} from "@dnd-kit/sortable";
import {CSS} from "@dnd-kit/utilities";
import {
  AlertTriangle, Copy, ExternalLink, FolderSearch, ImagePlus, Layers, Link2, Plus, Smile, Star, Trash2,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import {useNav} from "@/lib/nav";
import {join, useProject} from "@/lib/project/store";
import type {CharacterDocument, CharacterExpression} from "@/lib/project/types";
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {Button} from "@/components/ui/button";
import {EmptyState, Pill, SearchInput, Segmented} from "@/components/studio/primitives";
import {openExternally} from "@/components/studio/open-external";
import {defaultIndex, isPortrait, moveExpressions, sharedImages, type CastIssue} from "@/lib/cast/character";
import type {CharacterHandle} from "@/lib/cast/edit";
import type {CharacterUsage} from "@/lib/cast/usage";
import type {PortraitDocument} from "@/lib/cast/portrait";
import type {IncomingFile} from "@/lib/cast/host";
import {DropHint, ExpressionPicture, useFileDrop} from "./shared";
import {deleteExpressions, duplicateSelected, makeDefault} from "./actions";
import {selectedIndexes, useCastUi, type ThumbSize} from "./state";
import {shortcutKeys} from "@/lib/commands";

// The expressions of one character as a large thumbnail grid. Drag to
// reorder (the default expression stays the default), click to select,
// Ctrl/Shift-click for several, drop image files to add expressions.

const columns: Record<ThumbSize, number> = {s: 92, m: 136, l: 196};

export function ExpressionGrid({path, handle, usage, portraits, issues, onAddFiles, onAdd}: {
  path: string;
  handle: CharacterHandle & {doc: CharacterDocument};
  usage: CharacterUsage;
  portraits: Record<string, PortraitDocument | null>;
  issues: CastIssue[];
  onAddFiles(files: IncomingFile[]): void;
  onAdd(): void;
}) {
  const t = useT(cast);
  const ui = useCastUi();
  const {doc, update} = handle;
  const query = ui.expressionQuery.trim().toLowerCase();
  const shared = React.useMemo(() => sharedImages(doc), [doc]);
  const def = defaultIndex(doc);
  const selection = new Set(selectedIndexes(ui));
  const issueCount = React.useMemo(() => {
    const counts = new Map<number, "error" | "warning">();
    for (const issue of issues) {
      if (issue.expression === undefined) continue;
      if (issue.severity === "error" || !counts.has(issue.expression)) counts.set(issue.expression, issue.severity);
    }
    return counts;
  }, [issues]);
  const visible = doc.expressions
    .map((expression, index) => ({expression, index}))
    .filter(({expression}) => !query || `${expression.name} ${expression.aliases.join(" ")} ${expression.assetPath ?? ""}`.toLowerCase().includes(query));
  const drop = useFileDrop(onAddFiles, {enabled: !ui.bulkOpen && !ui.newCharacterOpen});
  const sensors = useSensors(
    useSensor(PointerSensor, {activationConstraint: {distance: 6}}),
    useSensor(KeyboardSensor, {coordinateGetter: sortableKeyboardCoordinates}),
  );
  const gridRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (ui.expression === null) return;
    gridRef.current?.querySelector(`[data-expression="${ui.expression}"]`)?.scrollIntoView({block: "nearest"});
  }, [ui.expression]);

  const onDragEnd = (event: DragEndEvent) => {
    const from = Number(String(event.active.id).slice(1));
    const to = event.over ? Number(String(event.over.id).slice(1)) : from;
    if (from === to) return;
    update((current) => moveExpressions(current, from, to));
    useCastUi.getState().selectExpression(to);
  };

  const usesOf = (expression: CharacterExpression) =>
    [expression.name, ...expression.aliases, ...(expression.id ? [expression.id] : [])].reduce((sum, key) => sum + (usage.expressions.get(key) ?? 0), 0);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.target !== event.currentTarget || visible.length === 0) return;
    const position = visible.findIndex((item) => item.index === ui.expression);
    const perRow = Math.max(1, Math.floor((gridRef.current?.clientWidth ?? 600) / (columns[ui.thumb] + 8)));
    const move = (delta: number) => {
      event.preventDefault();
      const next = visible[Math.min(visible.length - 1, Math.max(0, (position < 0 ? 0 : position + delta)))];
      if (next) useCastUi.getState().selectExpression(next.index, event.shiftKey ? "range" : "replace");
    };
    if (event.key === "ArrowRight") move(1);
    else if (event.key === "ArrowLeft") move(-1);
    else if (event.key === "ArrowDown") move(perRow);
    else if (event.key === "ArrowUp") move(-perRow);
    else if (event.key === "Home") move(-visible.length);
    else if (event.key === "End") move(visible.length);
    else if (event.key === "Enter" || event.key === "F2") {
      event.preventDefault();
      document.querySelector<HTMLInputElement>("[data-cast-focus='expression-name']")?.focus();
    }
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" ref={drop.ref} {...drop.props}>
      <div className="hairline-b flex h-10 shrink-0 items-center gap-2 px-3">
        <div data-cast-search className="min-w-0 shrink">
          <SearchInput value={ui.expressionQuery} onChange={(value) => ui.set({expressionQuery: value})} placeholder={t("expressions.search")} className="w-56 max-w-full" />
        </div>
        <span className="min-w-0 truncate whitespace-nowrap text-xs text-faint-foreground tabular-nums">
          {query ? t("expressions.filtered", {shown: visible.length, total: doc.expressions.length}) : t("expressions.count", {count: doc.expressions.length})}
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <Segmented size="xs" value={ui.thumb} onChange={(value) => ui.set({thumb: value})} options={[
            {value: "s", label: "S", title: t("thumb.small")}, {value: "m", label: "M", title: t("thumb.medium")}, {value: "l", label: "L", title: t("thumb.large")},
          ]} />
          <Button size="xs" data-help="cast-expressions" onClick={onAdd}><ImagePlus strokeWidth={1.75} />{t("action.addExpressions")}</Button>
        </div>
      </div>
      {doc.expressions.length === 0 ? (
        <EmptyState icon={Smile} title={t("expressions.emptyTitle")} description={t("expressions.emptyBody")}>
          <Button size="sm" onClick={onAdd}><ImagePlus strokeWidth={1.75} />{t("action.addExpressions")}</Button>
        </EmptyState>
      ) : (
        <div
          ref={gridRef}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onClick={(event) => {
            if (event.target === event.currentTarget) useCastUi.getState().selectExpression(null);
          }}
          className="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto p-3 outline-none"
          style={{gridTemplateColumns: `repeat(auto-fill, minmax(${columns[ui.thumb]}px, 1fr))`}}
        >
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={visible.map(({index}) => `e${index}`)} strategy={rectSortingStrategy} disabled={!!query}>
              {visible.map(({expression, index}) => (
                <ExpressionCard
                  key={`${index}:${expression.name}`}
                  index={index}
                  expression={expression}
                  portraits={portraits}
                  selected={selection.has(index)}
                  primary={ui.expression === index}
                  isDefault={index === def}
                  shared={expression.assetPath ? (shared.get(expression.assetPath)?.length ?? 0) > 1 : false}
                  issue={issueCount.get(index)}
                  uses={usesOf(expression)}
                  size={ui.thumb}
                  onSelect={(mode) => useCastUi.getState().selectExpression(index, mode)}
                  onDelete={() => deleteExpressions(path, doc, update, selection.has(index) ? undefined : [index])}
                  onDuplicate={() => {
                    if (!selection.has(index)) useCastUi.getState().selectExpression(index);
                    duplicateSelected(update);
                  }}
                  onMakeDefault={() => makeDefault(update, index)}
                />
              ))}
            </SortableContext>
          </DndContext>
          {!query && (
            <button
              type="button"
              onClick={onAdd}
              className="flex aspect-[3/4] flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-white/12 text-xs text-faint-foreground transition-colors hover:border-white/25 hover:text-foreground"
            >
              <Plus className="size-4" strokeWidth={1.75} />
              {t("expressions.addTile")}
            </button>
          )}
        </div>
      )}
      <DropHint active={drop.active} label={t("drop.expressions")} />
    </div>
  );
}

function ExpressionCard({index, expression, portraits, selected, primary, isDefault, shared, issue, uses, size, onSelect, onDelete, onDuplicate, onMakeDefault}: {
  index: number;
  expression: CharacterExpression;
  portraits: Record<string, PortraitDocument | null>;
  selected: boolean;
  primary: boolean;
  isDefault: boolean;
  shared: boolean;
  issue: "error" | "warning" | undefined;
  uses: number;
  size: ThumbSize;
  onSelect(mode: "replace" | "toggle" | "range"): void;
  onDelete(): void;
  onDuplicate(): void;
  onMakeDefault(): void;
}) {
  const t = useT(cast);
  const root = useProject((state) => state.root) ?? "";
  const sortable = useSortable({id: `e${index}`});
  const portrait = isPortrait(expression.assetPath);
  const aliases = expression.aliases.filter((alias) => alias !== "default");
  const absolute = expression.assetPath ? join(root, expression.assetPath) : undefined;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={sortable.setNodeRef}
          data-expression={index}
          style={{transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition, zIndex: sortable.isDragging ? 10 : undefined}}
          {...sortable.attributes}
          {...sortable.listeners}
          tabIndex={-1}
          onClick={(event) => {
            event.stopPropagation();
            onSelect(event.shiftKey ? "range" : event.ctrlKey || event.metaKey ? "toggle" : "replace");
          }}
          onDoubleClick={() => {
            if (portrait && absolute) useCastUi.getState().set({tab: "layers", portrait: absolute, layer: null, hiddenLayers: []});
            else document.querySelector<HTMLInputElement>("[data-cast-focus='expression-name']")?.focus();
          }}
          className={cn(
            "group relative flex cursor-default flex-col overflow-hidden card rounded-lg transition-[box-shadow,background-color] duration-150",
            "hover:bg-white/[0.045]",
            selected && "bg-blue/10 ring-blue/50",
            primary && "ring-2 ring-blue",
            sortable.isDragging && "opacity-80 shadow-[var(--shadow-float)]",
          )}
        >
          <div className="checker relative aspect-[3/4] overflow-hidden">
            <ExpressionPicture assetPath={expression.assetPath} portraits={portraits} />
            <div className="absolute top-1 left-1 flex gap-0.5">
              {isDefault && <Badge title={t("default.isDefault")}><Star className="size-3 fill-current text-warning" strokeWidth={1.75} /></Badge>}
            </div>
            <div className="absolute top-1 right-1 flex gap-0.5">
              {issue && <Badge title={t("badge.problem")}><AlertTriangle className={cn("size-3", issue === "error" ? "text-danger" : "text-warning")} strokeWidth={1.75} /></Badge>}
              {portrait && <Badge title={t("badge.layered")}><Layers className="size-3" strokeWidth={1.75} /></Badge>}
              {expression.facePath && <Badge title={t("badge.face")}><Smile className="size-3" strokeWidth={1.75} /></Badge>}
              {shared && <Badge title={t("badge.shared")}><Link2 className="size-3 text-warning" strokeWidth={1.75} /></Badge>}
            </div>
          </div>
          <div className={cn("flex min-w-0 items-start gap-1 px-2", size === "s" ? "py-1" : "py-1.5")}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-foreground" title={expression.name}>{expression.name}</p>
              {size !== "s" && (
                <p className="truncate font-mono text-xs text-faint-foreground" title={expression.aliases.join(", ")}>
                  {aliases.length > 0 ? aliases.join(" · ") : " "}
                </p>
              )}
            </div>
            {uses > 0 && size !== "s" && <Pill className="mt-0.5">{uses}</Pill>}
          </div>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        {!isDefault && <ContextMenuItem onSelect={onMakeDefault}><Star strokeWidth={1.75} />{t("action.makeDefault")}</ContextMenuItem>}
        {portrait && absolute && (
          <ContextMenuItem onSelect={() => useCastUi.getState().set({tab: "layers", portrait: absolute, layer: null, hiddenLayers: []})}>
            <Layers strokeWidth={1.75} />{t("action.editLayers")}
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={onDuplicate}><Copy strokeWidth={1.75} />{t("action.duplicate")}<ContextMenuShortcut>{shortcutKeys("mod+d").join("+")}</ContextMenuShortcut></ContextMenuItem>
        {absolute && (
          <>
            <ContextMenuItem onSelect={() => void openExternally(absolute)}><ExternalLink strokeWidth={1.75} />{t("action.openImage")}</ContextMenuItem>
            <ContextMenuItem onSelect={() => useNav.getState().show({workspace: "assets", path: absolute, item: absolute})}><FolderSearch strokeWidth={1.75} />{t("action.showInAssets")}</ContextMenuItem>
          </>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onSelect={onDelete}><Trash2 strokeWidth={1.75} />{t("action.delete")}<ContextMenuShortcut>Del</ContextMenuShortcut></ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

function Badge({children, title}: {children: React.ReactNode; title: string}) {
  return (
    <span title={title} className="flex size-5 items-center justify-center rounded-[5px] bg-black/55 text-muted-foreground backdrop-blur-sm">
      {children}
    </span>
  );
}
