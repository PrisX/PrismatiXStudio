import {memo, useCallback, useEffect, useMemo, useRef, useState} from "react";
import {useVirtualizer} from "@tanstack/react-virtual";
import {Asterisk, BookOpen, ChevronRight, FileText, PanelLeftClose, Pin, Plus, Split, Trash2, X} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {sceneMessages} from "@/lib/i18n/messages/scenes";
import {story} from "@/lib/i18n/messages/story";
import {useProblemCounts} from "@/lib/project/diagnostics";
import {useProject} from "@/lib/project/store";
import type {SceneInfo} from "@/lib/project/types";
import {fuzzyScore} from "@/lib/story/editor-ops";
import {storyFacts} from "@/lib/story/analyze";
import {outlineOf} from "@/lib/story/outline";
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {IconButton, PanelHeader, Pill, SearchInput, Segmented, ShortcutKeys} from "@/components/studio/primitives";
import {keepFocusedRange, trackFocusedRow} from "@/components/studio/virtual-list";
import {revealLine, setNavPinned, useEditor} from "./controller";
import {ReachMark, ReachPill, useSceneReach} from "./scene-reach";
import {reachOf, type SceneReachKind} from "@/lib/project/scene-reach";
import {useUiScale} from "@/lib/ui-scale";
import {useTutorial} from "@/lib/story/tutorial/store";

// The left panel: chapters and their scenes (per locale), other Story files,
// and the open scene's outline (labels, chapter titles, choices) to jump to.
// A scene row deletes its scene from the hover trash, its context menu or
// the Delete key. Only the outline follows the cursor: the scene list (one
// row per scene, hundreds in a ported game) renders when its own data
// changes, draws only the rows on screen, and its rows share one context menu.

export function scenePath(scene: SceneInfo, locale: string | null): string {
  return (locale && scene.sources[locale]) || scene.path;
}

export function Navigator({currentPath, locale, locales, onLocale, onOpen, onNewScene, onDeleteScene, overlay = false}: {
  currentPath: string | null;
  locale: string | null;
  locales: string[];
  onLocale(locale: string): void;
  onOpen(path: string): void;
  onNewScene(): void;
  /** Asks to delete a scene (hover trash, context menu, Delete on a focused row). */
  onDeleteScene(sceneId: string): void;
  /** Shown as an overlay over the rail (pin and close), else pinned as a panel (unpin). */
  overlay?: boolean;
}) {
  const t = useT(story);
  const scenes = useProject((state) => state.scenes);
  const index = useProject((state) => state.storyIndex);
  const files = useProject((state) => state.files);
  const root = useProject((state) => state.root) ?? "";
  const problemCount = useProblemCounts();
  const practiceScene = useTutorial((state) => state.practice?.sceneId ?? null);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const groups = useMemo(() => {
    const trimmed = query.trim();
    const matches = (scene: SceneInfo) => !trimmed || fuzzyScore(trimmed, scene.title) >= 0 || fuzzyScore(trimmed, scene.id) >= 0;
    const result: {id: string; title: string; scenes: SceneInfo[]}[] = [];
    for (const chapter of index?.chapters ?? []) {
      const list = chapter.scenes.map((id) => scenes.find((scene) => scene.id === id)).filter((scene): scene is SceneInfo => !!scene && matches(scene));
      if (list.length > 0) result.push({id: chapter.id, title: chapter.title, scenes: list});
    }
    // The tutorial's practice scene is the tutorial's, not the author's: it is not listed (and adds no "No chapter" group).
    const loose = scenes.filter((scene) => !scene.chapterId && scene.id !== practiceScene && matches(scene));
    if (loose.length > 0) result.push({id: "", title: t("nav.unchaptered"), scenes: loose});
    return result;
  }, [scenes, index, query, t, practiceScene]);

  const others = useMemo(() => {
    const known = new Set(scenes.flatMap((scene) => Object.values(scene.sources).map((path) => path.toLowerCase())));
    const trimmed = query.trim();
    return files
      .filter((file) => file.kind === "file" && file.path.endsWith(".pxstory") && !known.has(file.path.toLowerCase()))
      .filter((file) => !trimmed || fuzzyScore(trimmed, file.name) >= 0)
      .map((file) => ({path: file.path, rel: file.path.startsWith(`${root}/`) ? file.path.slice(root.length + 1) : file.path}));
  }, [files, scenes, query, root]);

  const toggle = useCallback((id: string) => setCollapsed((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  }), []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHeader title={t("nav.title")}>
        <IconButton icon={Plus} label={t("nav.newScene")} onClick={onNewScene} />
        {overlay ? (
          <>
            {useEditor.getState().size !== "compact" && <IconButton icon={Pin} label={t("nav.pin")} onClick={() => setNavPinned(true)} />}
            <IconButton icon={X} label={t("nav.close")} shortcut="mod+b" onClick={() => useEditor.setState({navOverlay: false})} />
          </>
        ) : (
          <IconButton icon={PanelLeftClose} label={t("nav.collapse")} shortcut="mod+b" onClick={() => setNavPinned(false)} />
        )}
      </PanelHeader>
      <div className="space-y-2 px-2.5 pt-2.5 pb-2">
        <SearchInput value={query} onChange={setQuery} placeholder={t("nav.filter")} />
        {locales.length > 1 && (
          <Segmented size="xs" className="w-full" value={locale ?? locales[0]} onChange={onLocale} options={locales.map((item) => ({value: item, label: item}))} />
        )}
      </div>
      <SceneList
        groups={groups}
        others={others}
        query={query}
        collapsed={collapsed}
        onToggle={toggle}
        currentPath={currentPath}
        locale={locale}
        problemCount={problemCount}
        onOpen={onOpen}
        onDeleteScene={onDeleteScene}
      />
      {currentPath && <Outline currentPath={currentPath} />}
    </div>
  );
}

type NavRow =
  | {kind: "group"; key: string; group: {id: string; title: string; scenes: SceneInfo[]}; closed: boolean; first: boolean}
  | {kind: "scene"; key: string; scene: SceneInfo; path: string}
  | {kind: "othersHeading"; key: string}
  | {kind: "file"; key: string; file: {path: string; rel: string}};

/** Row heights in px, matching their classes (h-7 / h-8, plus the margin above a heading). */
function navRowHeight(row: NavRow): number {
  switch (row.kind) {
    case "group":
      return row.first ? 28 : 32;
    case "scene":
      return 32;
    case "othersHeading":
      return 36;
    case "file":
      return 28;
  }
}

const SceneList = memo(function SceneList({groups, others, query, collapsed, onToggle, currentPath, locale, problemCount, onOpen, onDeleteScene}: {
  groups: {id: string; title: string; scenes: SceneInfo[]}[];
  others: {path: string; rel: string}[];
  query: string;
  collapsed: Set<string>;
  onToggle(id: string): void;
  currentPath: string | null;
  locale: string | null;
  problemCount: Readonly<Record<string, number>>;
  onOpen(path: string): void;
  onDeleteScene(sceneId: string): void;
}) {
  const t = useT(story);
  const ts = useT(sceneMessages);
  const reach = useSceneReach();
  // The scene row the shared context menu was opened on.
  const [menuScene, setMenuScene] = useState<{id: string; path: string} | null>(null);
  // Rows are memoised: hand them callbacks that never change.
  const handlers = useRef({onOpen, onDeleteScene});
  handlers.current = {onOpen, onDeleteScene};
  const open = useCallback((path: string) => handlers.current.onOpen(path), []);
  const remove = useCallback((id: string) => handlers.current.onDeleteScene(id), []);

  // One flat list of rows, so only those on screen are drawn.
  const rows = useMemo(() => {
    const list: NavRow[] = [];
    groups.forEach((group, at) => {
      const closed = collapsed.has(group.id) && !query;
      if (groups.length > 1 || group.id) list.push({kind: "group", key: `group:${group.id}`, group, closed, first: at === 0});
      if (!closed) for (const scene of group.scenes) list.push({kind: "scene", key: `scene:${scene.id}`, scene, path: scenePath(scene, locale)});
    });
    if (others.length > 0) {
      list.push({kind: "othersHeading", key: "others"});
      for (const file of others) list.push({kind: "file", key: `file:${file.path}`, file});
    }
    return list;
  }, [groups, others, collapsed, query, locale]);

  const scrollRef = useRef<HTMLDivElement>(null);
  // Row heights are px at 100 % (their classes are rem).
  const scale = useUiScale((state) => state.scale);
  // The row holding keyboard focus stays drawn while scrolled away, so focus is not lost.
  const focused = useRef<number | null>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => navRowHeight(rows[index]!) * scale,
    getItemKey: (index) => rows[index]!.key,
    overscan: 10,
    paddingEnd: 8,
    rangeExtractor: keepFocusedRange(focused),
  });
  useEffect(() => virtualizer.measure(), [scale, virtualizer]);

  return (
    <ContextMenu onOpenChange={(open) => !open && setMenuScene(null)}>
      <ContextMenuTrigger asChild>
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto px-1.5"
          {...trackFocusedRow(focused)}
          onContextMenu={(event) => {
            const row = (event.target as HTMLElement).closest<HTMLElement>("[data-scene-id]");
            if (!row) {
              event.preventDefault();
              return;
            }
            setMenuScene({id: row.dataset.sceneId!, path: row.dataset.scenePath!});
          }}
        >
          {groups.length === 0 && others.length === 0 && query && (
            <p className="px-3 py-6 text-center text-xs text-faint-foreground">{t("nav.noMatch", {query})}</p>
          )}
          <div className="relative w-full" style={{height: virtualizer.getTotalSize()}}>
            {virtualizer.getVirtualItems().map((virtual) => {
              const row = rows[virtual.index]!;
              return (
                <div
                  key={virtual.key}
                  data-index={virtual.index}
                  className="absolute inset-x-0 top-0"
                  style={{transform: `translateY(${virtual.start}px)`, height: virtual.size}}
                >
                  {row.kind === "group" ? (
                    <button
                      type="button"
                      onClick={() => onToggle(row.group.id)}
                      className={cn("flex h-7 w-full items-center gap-1 rounded-md px-1.5 text-left text-sm font-semibold text-foreground hover:text-foreground", !row.first && "mt-1")}
                    >
                      <ChevronRight className={cn("size-3 shrink-0 transition-transform duration-150", !row.closed && "rotate-90")} strokeWidth={2} />
                      <span className="truncate">{row.group.title}</span>
                      <span className="ml-auto font-mono text-xs text-faint-foreground normal-case">{row.group.scenes.length}</span>
                    </button>
                  ) : row.kind === "scene" ? (
                    <SceneRow
                      id={row.scene.id}
                      title={row.scene.title}
                      path={row.path}
                      active={currentPath?.toLowerCase() === row.path.toLowerCase()}
                      problems={problemCount[row.path.toLowerCase()] ?? 0}
                      reach={reachOf(reach, row.path, row.scene.id)}
                      deleteLabel={ts("delete.action")}
                      onOpen={open}
                      onDelete={remove}
                    />
                  ) : row.kind === "othersHeading" ? (
                    <p className="mt-2 flex h-7 items-center px-1.5 text-sm font-semibold text-foreground">{t("nav.otherFiles")}</p>
                  ) : (
                    <div
                      className={cn(
                        "group/file flex h-7 w-full items-center gap-2 rounded-md pr-1 pl-5",
                        currentPath?.toLowerCase() === row.file.path.toLowerCase()
                          ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong"
                          : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground",
                      )}
                    >
                      <button type="button" onClick={() => onOpen(row.file.path)} title={row.file.rel} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                        <FileText className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
                        <span className="min-w-0 flex-1 truncate font-mono text-xs">{row.file.rel}</span>
                      </button>
                      {reachOf(reach, row.file.path) && <ReachMark kind={reachOf(reach, row.file.path)!} path={row.file.path} addable actionClassName="hidden group-focus-within/file:inline-flex group-hover/file:inline-flex" />}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </ContextMenuTrigger>
      {menuScene && (
        <ContextMenuContent className="glass-strong w-52 border-white/10">
          <ContextMenuItem onSelect={() => onOpen(menuScene.path)} className="gap-2 text-sm">
            <FileText className="size-3.5" strokeWidth={1.75} />{t("nav.open")}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => requestAnimationFrame(() => onDeleteScene(menuScene.id))} className="gap-2 text-sm text-danger focus:text-danger">
            <Trash2 className="size-3.5" strokeWidth={1.75} />{ts("delete.action")}
            <ContextMenuShortcut><ShortcutKeys shortcut="delete" /></ContextMenuShortcut>
          </ContextMenuItem>
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
});

/** One scene in the list; memoised, so a list of hundreds renders only the rows that changed. */
const SceneRow = memo(function SceneRow({id, title, path, active, problems, reach, deleteLabel, onOpen, onDelete}: {
  id: string;
  title: string;
  path: string;
  active: boolean;
  problems: number;
  reach: SceneReachKind | null;
  deleteLabel: string;
  onOpen(path: string): void;
  onDelete(id: string): void;
}) {
  return (
    <div className="group/scene relative" data-scene-id={id} data-scene-path={path}>
      <button
        type="button"
        onClick={() => onOpen(path)}
        onKeyDown={(event) => {
          if (event.key !== "Delete" && event.key !== "Backspace") return;
          event.preventDefault();
          event.stopPropagation();
          onDelete(id);
        }}
        title={id}
        className={cn(
          "flex h-8 w-full items-center gap-2 rounded-md pr-2 pl-5 text-left transition-colors group-focus-within/scene:pr-8 group-hover/scene:pr-8",
          active ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground",
        )}
      >
        <FileText className={cn("size-3.5 shrink-0", active ? "text-foreground" : "text-faint-foreground")} strokeWidth={1.75} />
        <span className="min-w-0 flex-1 truncate text-sm">{title}</span>
        {title !== id && <span className="hidden max-w-[40%] truncate font-mono text-xs text-faint-foreground group-hover/scene:inline">{id}</span>}
        {reach && <ReachPill kind={reach} />}
        {problems > 0 && <Pill tone="warning">{problems}</Pill>}
      </button>
      <button
        type="button"
        aria-label={deleteLabel}
        title={deleteLabel}
        onClick={() => onDelete(id)}
        className="absolute top-1/2 right-1 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-faint-foreground opacity-0 transition-[opacity,color,background-color] duration-100 group-focus-within/scene:opacity-100 group-hover/scene:opacity-100 hover:bg-danger/15 hover:text-danger focus-visible:opacity-100"
      >
        <Trash2 className="size-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );
});

/** The open scene's labels, chapter titles and choices; the one at the cursor is lit. */
function Outline({currentPath}: {currentPath: string}) {
  const t = useT(story);
  const text = useProject((state) => state.documents[currentPath]?.text);
  const focusIndex = useEditor((state) => state.focus);
  // From the text itself (storyFacts caches the parse the editor binds), not
  // the editor's bound document, which this panel can render before.
  const {items: outline, starts} = useMemo(() => outlineOf(text === undefined ? [] : storyFacts(currentPath, text).model.blocks), [text, currentPath]);
  const currentLine = (starts[focusIndex] ?? 0) + 1;
  const activeOutline = outline.reduce((found, item, at) => (item.line <= currentLine ? at : found), -1);
  return (
    <div className="hairline-t flex max-h-[42%] min-h-0 shrink-0 flex-col">
      <p className="flex h-8 shrink-0 items-center gap-2 px-3 text-sm font-semibold text-foreground">
        {t("nav.outline")}
        <ShortcutKeys shortcut="mod+l" className="ml-auto normal-case" />
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {outline.length === 0 && <p className="px-2 pb-2 text-xs leading-relaxed text-faint-foreground">{t("nav.outlineEmpty")}</p>}
        {outline.map((item, at) => {
          const Icon = item.kind === "label" ? Asterisk : item.kind === "chapter" ? BookOpen : Split;
          return (
            <button
              key={`${item.line}-${at}`}
              type="button"
              onClick={() => revealLine(item.line)}
              className={cn(
                "flex h-7 w-full items-center gap-2 rounded-md px-2 text-left transition-colors",
                at === activeOutline ? "bg-white/[0.06] text-foreground" : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground",
                item.kind === "choice" && "pl-5",
              )}
            >
              <Icon className={cn("size-3 shrink-0", item.kind === "chapter" ? "text-cat-flow" : "text-cat-flow/70")} strokeWidth={1.75} />
              <span className={cn("min-w-0 flex-1 truncate text-xs", item.kind === "label" && "font-mono")}>{item.title}</span>
              <span className="font-mono text-xs tabular-nums text-faint-foreground">{item.line}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
