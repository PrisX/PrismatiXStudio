import {memo, useEffect, useMemo, useRef, useState} from "react";
import {DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent} from "@dnd-kit/core";
import {SortableContext, useSortable, verticalListSortingStrategy} from "@dnd-kit/sortable";
import {CSS} from "@dnd-kit/utilities";
import {ChevronRight, CircleSlash, Flag, GripVertical, OctagonAlert, Play, Plus, Trash2} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {flowMessages} from "@/lib/i18n/messages/flow";
import {sceneMessages} from "@/lib/i18n/messages/scenes";
import {useProject} from "@/lib/project/store";
import {IconButton, SearchInput} from "@/components/studio/primitives";
import type {FlowGraph, GraphScene} from "@/lib/flow/graph";
import {unlistedChapter} from "@/lib/flow/layout";
import {outlineAfterMove, type OutlineRow} from "@/lib/flow/outline";
import {useFlowUi} from "../ui";
import {openInStory, reorder} from "../actions";

// Chapters and scenes in reading order. Dragging a row changes the order in
// story.pxindex (and so where [jump scene=next] goes); clicking centres the
// scene on the canvas; a scene row's hover trash asks to delete it. A long
// story (hundreds of scenes, each a sortable row) opens with its chapters
// folded, the selected scene's chapter open.

const rowKey = (row: OutlineRow) => `${row.kind === "chapter" ? "c" : "s"}:${row.id}`;

/** Above this many scenes the chapters start folded. */
const foldAbove = 80;

const SceneRow = memo(function SceneRow({scene, selected, dim, problem, sortable, deletable}: {
  scene: GraphScene;
  selected: boolean;
  dim: boolean;
  problem: "error" | "warning" | null;
  sortable: boolean;
  /** Shows a trash button on hover (only scenes of a story index can be deleted). */
  deletable: boolean;
}) {
  const ts = useT(sceneMessages);
  const {attributes, listeners, setNodeRef, transform, transition, isDragging} = useSortable({id: `s:${scene.id}`, disabled: !sortable});
  return (
    <div
      ref={setNodeRef}
      style={{transform: CSS.Translate.toString(transform), transition}}
      data-outline-scene={scene.id}
      className={cn(
        "group/row relative flex h-7 items-center gap-1.5 rounded-md pr-2 pl-5 text-left",
        selected ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground",
        dim && !selected && "opacity-45",
        isDragging && "z-10 bg-white/[0.09] shadow-[var(--shadow-float)]",
      )}
      onClick={() => {
        const ui = useFlowUi.getState();
        ui.select({type: "scene", id: scene.id});
        ui.focusNode(scene.id);
        ui.setTab("inspector");
      }}
      onDoubleClick={() => openInStory(scene.id)}
    >
      {sortable && (
        <span {...attributes} {...listeners} className="absolute left-0.5 flex h-full w-4 cursor-grab items-center justify-center text-faint-foreground opacity-0 group-hover/row:opacity-100 active:cursor-grabbing" aria-hidden>
          <GripVertical className="size-3" strokeWidth={1.75} />
        </span>
      )}
      {scene.entry ? <Play className="size-3 shrink-0 fill-current text-blue" strokeWidth={1.75} /> : <span className="size-3 shrink-0" />}
      <span className="min-w-0 flex-1 truncate text-xs">{scene.title}</span>
      {scene.endsStory && <Flag className="size-3 shrink-0 text-cat-effect" strokeWidth={1.75} />}
      {problem === "error" && <OctagonAlert className="size-3 shrink-0 text-danger" strokeWidth={1.75} />}
      {problem === "warning" && <CircleSlash className="size-3 shrink-0 text-warning" strokeWidth={1.75} />}
      {deletable && (
        <IconButton
          icon={Trash2}
          label={ts("delete.action")}
          className="hidden size-5 hover:bg-danger/15 hover:text-danger group-hover/row:inline-flex"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            useFlowUi.getState().openDialog({kind: "deleteScene", sceneId: scene.id});
          }}
        />
      )}
    </div>
  );
});

function ChapterRow({id, title, count, collapsed, unlisted, selected, onToggle, sortable}: {
  id: string;
  title: string;
  count: number;
  collapsed: boolean;
  unlisted: boolean;
  selected: boolean;
  onToggle(): void;
  sortable: boolean;
}) {
  const t = useT(flowMessages);
  const {attributes, listeners, setNodeRef, transform, transition, isDragging} = useSortable({id: `c:${id}`, disabled: !sortable || unlisted});
  return (
    <div
      ref={setNodeRef}
      style={{transform: CSS.Translate.toString(transform), transition}}
      className={cn(
        "group/chapter mt-1 flex h-7 items-center gap-1 rounded-md pr-1 pl-0.5",
        selected ? "bg-white/[0.07]" : "hover:bg-white/[0.04]",
        isDragging && "z-10 bg-white/[0.09] shadow-[var(--shadow-float)]",
      )}
      {...(sortable && !unlisted ? {...attributes, ...listeners} : {})}
    >
      <button type="button" aria-label={title} onClick={onToggle} className="flex size-5 items-center justify-center rounded text-faint-foreground hover:text-foreground">
        <ChevronRight className={cn("size-3 transition-transform duration-150", !collapsed && "rotate-90")} strokeWidth={2} />
      </button>
      <button
        type="button"
        onClick={() => {
          const ui = useFlowUi.getState();
          ui.select({type: "chapter", id});
          ui.setTab("inspector");
        }}
        className={cn("min-w-0 flex-1 truncate text-left text-xs font-semibold", unlisted ? "text-faint-foreground" : "text-muted-foreground")}
      >
        {title}
      </button>
      <span className="text-[10px] tabular-nums text-faint-foreground group-hover/chapter:hidden">{count}</span>
      {!unlisted && (
        <IconButton
          icon={Plus}
          label={t("chapter.newScene")}
          className="hidden size-5 group-hover/chapter:inline-flex"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => useFlowUi.getState().openDialog({kind: "newScene", chapterId: id})}
        />
      )}
    </div>
  );
}

export function Outline({graph, matches}: {graph: FlowGraph; matches: Set<string> | null}) {
  const t = useT(flowMessages);
  const index = useProject((state) => state.storyIndex);
  const selection = useFlowUi((state) => state.selection);
  const [collapsed, setCollapsed] = useState<Set<string>>(() =>
    new Set(graph.scenes.length > foldAbove ? [...(index?.chapters ?? []).map((chapter) => chapter.id), unlistedChapter] : []));
  const [filter, setFilter] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, {activationConstraint: {distance: 4}}));
  const problems = useMemo(() => {
    const result = new Map<string, "error" | "warning">();
    for (const problem of graph.problems) {
      if (problem.severity === "error") result.set(problem.sceneId, "error");
      else if (!result.has(problem.sceneId) && problem.kind !== "unreachable") result.set(problem.sceneId, "warning");
    }
    return result;
  }, [graph.problems]);

  const lowered = filter.trim().toLowerCase();
  const sortable = !!index && lowered === "";
  const chapters = useMemo(() => {
    const list = (index?.chapters ?? []).map((chapter) => ({id: chapter.id, title: chapter.title || chapter.id, unlisted: false, scenes: [] as GraphScene[]}));
    const byId = new Map(list.map((chapter) => [chapter.id, chapter]));
    const unlisted = {id: unlistedChapter, title: t("chapter.unlisted"), unlisted: true, scenes: [] as GraphScene[]};
    for (const scene of graph.scenes) (scene.chapterId ? byId.get(scene.chapterId) ?? unlisted : unlisted).scenes.push(scene);
    if (unlisted.scenes.length > 0 || !index) list.push(unlisted);
    return list;
  }, [graph.scenes, index, t]);

  const rows = useMemo(() => {
    const result: OutlineRow[] = [];
    for (const chapter of chapters) {
      const scenes = lowered ? chapter.scenes.filter((scene) => `${scene.id} ${scene.title}`.toLowerCase().includes(lowered)) : chapter.scenes;
      if (lowered && scenes.length === 0) continue;
      if (index) result.push({kind: "chapter", id: chapter.id, unlisted: chapter.unlisted});
      if (collapsed.has(chapter.id) && !lowered) continue;
      for (const scene of scenes) result.push({kind: "scene", id: scene.id, chapter: chapter.unlisted ? null : chapter.id});
    }
    return result;
  }, [chapters, collapsed, lowered, index]);

  // Keep the selected scene in view, unfolding its chapter.
  useEffect(() => {
    if (selection?.type !== "scene") return;
    const chapter = graph.byId.get(selection.id)?.chapterId ?? unlistedChapter;
    setCollapsed((current) => {
      if (!current.has(chapter)) return current;
      const next = new Set(current);
      next.delete(chapter);
      return next;
    });
    requestAnimationFrame(() => scroller.current?.querySelector(`[data-outline-scene="${globalThis.CSS.escape(selection.id)}"]`)?.scrollIntoView({block: "nearest"}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection]);

  const onDragEnd = (event: DragEndEvent) => {
    if (!event.over || !index) return;
    const next = outlineAfterMove(
      rows,
      index.chapters.map((chapter) => ({id: chapter.id, scenes: [...chapter.scenes]})),
      collapsed,
      String(event.active.id),
      String(event.over.id),
    );
    if (next) void reorder(next);
  };

  const chapterInfo = useMemo(() => new Map(chapters.map((chapter) => [chapter.id, chapter])), [chapters]);
  // A new array each render would make every sortable row re-render.
  const sortableIds = useMemo(() => rows.map(rowKey), [rows]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="p-2">
        <SearchInput value={filter} onChange={setFilter} placeholder={t("outline.filter")} />
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
            {rows.map((row) => {
              if (row.kind === "chapter") {
                const chapter = chapterInfo.get(row.id)!;
                return (
                  <ChapterRow
                    key={rowKey(row)}
                    id={row.id}
                    title={chapter.title}
                    count={chapter.scenes.length}
                    unlisted={!!row.unlisted}
                    collapsed={collapsed.has(row.id) && !lowered}
                    selected={selection?.type === "chapter" && selection.id === row.id}
                    sortable={sortable}
                    onToggle={() => setCollapsed((current) => {
                      const next = new Set(current);
                      if (next.has(row.id)) next.delete(row.id);
                      else next.add(row.id);
                      return next;
                    })}
                  />
                );
              }
              const scene = graph.byId.get(row.id)!;
              return (
                <SceneRow
                  key={rowKey(row)}
                  scene={scene}
                  selected={selection?.type === "scene" && selection.id === row.id}
                  dim={matches !== null && !matches.has(row.id)}
                  problem={problems.get(row.id) ?? (scene.unreachable ? "warning" : null)}
                  sortable={sortable}
                  deletable={!!index}
                />
              );
            })}
          </SortableContext>
        </DndContext>
      </div>
      {sortable && <p className="hairline-t px-3 py-1.5 text-2xs text-faint-foreground">{t("outline.dragHint")}</p>}
    </div>
  );
}
