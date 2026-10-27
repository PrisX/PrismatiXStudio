import {memo, useCallback, useMemo, useRef, useState} from "react";
import {Asterisk, BookOpen, ChevronRight, FileText, PanelLeftClose, Plus, Split, Trash2} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {sceneMessages} from "@/lib/i18n/messages/scenes";
import {story} from "@/lib/i18n/messages/story";
import {useProject} from "@/lib/project/store";
import type {SceneInfo} from "@/lib/project/types";
import {readParam} from "@/lib/story/edit";
import {fuzzyScore} from "@/lib/story/editor-ops";
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {IconButton, PanelHeader, Pill, SearchInput, Segmented, ShortcutKeys} from "@/components/studio/primitives";
import {doc, revealLine, useEditor} from "./controller";
import {togglePanel} from "./commands";

// The left panel: chapters and their scenes (per locale), other Story files,
// and the open scene's outline (labels, chapter titles, choices) to jump to.
// A scene row deletes its scene from the hover trash, its context menu or
// the Delete key. Only the outline follows the cursor: the scene list (one
// row per scene, hundreds in a ported game) renders when its own data
// changes, and its rows share one context menu.

export function scenePath(scene: SceneInfo, locale: string | null): string {
  return (locale && scene.sources[locale]) || scene.path;
}

export interface OutlineItem {
  kind: "label" | "chapter" | "choice";
  title: string;
  line: number;
}

export function outlineOf(): OutlineItem[] {
  if (!doc) return [];
  const items: OutlineItem[] = [];
  doc.model.blocks.forEach((block, index) => {
    const line = (doc!.starts[index] ?? 0) + 1;
    if (block.kind === "label") items.push({kind: "label", title: block.name, line});
    else if (block.kind === "command" && block.name === "chapter") items.push({kind: "chapter", title: readParam(block, "title") ?? "", line});
    else if (block.kind === "choice") {
      const texts = block.items.filter((item) => item.option).map((item) => item.option!.text);
      items.push({kind: "choice", title: texts.join(" / "), line});
    }
  });
  return items;
}

export function Navigator({currentPath, locale, locales, onLocale, onOpen, onNewScene, onDeleteScene}: {
  currentPath: string | null;
  locale: string | null;
  locales: string[];
  onLocale(locale: string): void;
  onOpen(path: string): void;
  onNewScene(): void;
  /** Asks to delete a scene (hover trash, context menu, Delete on a focused row). */
  onDeleteScene(sceneId: string): void;
}) {
  const t = useT(story);
  const scenes = useProject((state) => state.scenes);
  const index = useProject((state) => state.storyIndex);
  const files = useProject((state) => state.files);
  const root = useProject((state) => state.root) ?? "";
  const diagnostics = useProject((state) => state.diagnostics);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const problemCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const diagnostic of diagnostics) {
      if (!diagnostic.file) continue;
      const key = diagnostic.file.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [diagnostics]);

  const groups = useMemo(() => {
    const trimmed = query.trim();
    const matches = (scene: SceneInfo) => !trimmed || fuzzyScore(trimmed, scene.title) >= 0 || fuzzyScore(trimmed, scene.id) >= 0;
    const result: {id: string; title: string; scenes: SceneInfo[]}[] = [];
    for (const chapter of index?.chapters ?? []) {
      const list = chapter.scenes.map((id) => scenes.find((scene) => scene.id === id)).filter((scene): scene is SceneInfo => !!scene && matches(scene));
      if (list.length > 0) result.push({id: chapter.id, title: chapter.title, scenes: list});
    }
    const loose = scenes.filter((scene) => !scene.chapterId && matches(scene));
    if (loose.length > 0) result.push({id: "", title: t("nav.unchaptered"), scenes: loose});
    return result;
  }, [scenes, index, query, t]);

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
        <IconButton icon={PanelLeftClose} label={t("nav.collapse")} shortcut="mod+b" onClick={() => togglePanel("navOpen")} />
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

const SceneList = memo(function SceneList({groups, others, query, collapsed, onToggle, currentPath, locale, problemCount, onOpen, onDeleteScene}: {
  groups: {id: string; title: string; scenes: SceneInfo[]}[];
  others: {path: string; rel: string}[];
  query: string;
  collapsed: Set<string>;
  onToggle(id: string): void;
  currentPath: string | null;
  locale: string | null;
  problemCount: Map<string, number>;
  onOpen(path: string): void;
  onDeleteScene(sceneId: string): void;
}) {
  const t = useT(story);
  const ts = useT(sceneMessages);
  // The scene row the shared context menu was opened on.
  const [menuScene, setMenuScene] = useState<{id: string; path: string} | null>(null);
  // Rows are memoised: hand them callbacks that never change.
  const handlers = useRef({onOpen, onDeleteScene});
  handlers.current = {onOpen, onDeleteScene};
  const open = useCallback((path: string) => handlers.current.onOpen(path), []);
  const remove = useCallback((id: string) => handlers.current.onDeleteScene(id), []);
  return (
    <ContextMenu onOpenChange={(open) => !open && setMenuScene(null)}>
      <ContextMenuTrigger asChild>
        <div
          className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2"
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
          {groups.map((group) => {
            const closed = collapsed.has(group.id) && !query;
            return (
              <div key={group.id || "loose"} className="mb-1">
                {(groups.length > 1 || group.id) && (
                  <button
                    type="button"
                    onClick={() => onToggle(group.id)}
                    className="flex h-7 w-full items-center gap-1 rounded-md px-1.5 text-left text-xs font-semibold text-foreground hover:text-foreground"
                  >
                    <ChevronRight className={cn("size-3 shrink-0 transition-transform duration-150", !closed && "rotate-90")} strokeWidth={2} />
                    <span className="truncate">{group.title}</span>
                    <span className="ml-auto font-mono text-[10px] text-faint-foreground normal-case">{group.scenes.length}</span>
                  </button>
                )}
                {!closed && group.scenes.map((scene) => {
                  const path = scenePath(scene, locale);
                  return (
                    <SceneRow
                      key={scene.id}
                      id={scene.id}
                      title={scene.title}
                      path={path}
                      active={currentPath?.toLowerCase() === path.toLowerCase()}
                      problems={problemCount.get(path.toLowerCase()) ?? 0}
                      deleteLabel={ts("delete.action")}
                      onOpen={open}
                      onDelete={remove}
                    />
                  );
                })}
              </div>
            );
          })}
          {others.length > 0 && (
            <div className="mt-2">
              <p className="flex h-7 items-center px-1.5 text-xs font-semibold text-foreground">{t("nav.otherFiles")}</p>
              {others.map((file) => {
                const active = currentPath?.toLowerCase() === file.path.toLowerCase();
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => onOpen(file.path)}
                    title={file.rel}
                    className={cn("flex h-7 w-full items-center gap-2 rounded-md pr-2 pl-5 text-left", active ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground")}
                  >
                    <FileText className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{file.rel}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </ContextMenuTrigger>
      {menuScene && (
        <ContextMenuContent className="glass-strong w-52 border-white/10">
          <ContextMenuItem onSelect={() => onOpen(menuScene.path)} className="gap-2 text-xs">
            <FileText className="size-3.5" strokeWidth={1.75} />{t("nav.open")}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => requestAnimationFrame(() => onDeleteScene(menuScene.id))} className="gap-2 text-xs text-danger focus:text-danger">
            <Trash2 className="size-3.5" strokeWidth={1.75} />{ts("delete.action")}
            <ContextMenuShortcut><ShortcutKeys shortcut="delete" /></ContextMenuShortcut>
          </ContextMenuItem>
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
});

/** One scene in the list; memoised, so a list of hundreds renders only the rows that changed. */
const SceneRow = memo(function SceneRow({id, title, path, active, problems, deleteLabel, onOpen, onDelete}: {
  id: string;
  title: string;
  path: string;
  active: boolean;
  problems: number;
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
        <span className="min-w-0 flex-1 truncate text-xs">{title}</span>
        {title !== id && <span className="hidden max-w-[40%] truncate font-mono text-[10px] text-faint-foreground group-hover/scene:inline">{id}</span>}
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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const outline = useMemo(() => outlineOf(), [text, currentPath]);
  const currentLine = (doc?.starts[focusIndex] ?? 0) + 1;
  const activeOutline = outline.reduce((found, item, at) => (item.line <= currentLine ? at : found), -1);
  return (
    <div className="hairline-t flex max-h-[42%] min-h-0 shrink-0 flex-col">
      <p className="flex h-8 shrink-0 items-center gap-2 px-3 text-xs font-semibold text-foreground">
        {t("nav.outline")}
        <ShortcutKeys shortcut="mod+l" className="ml-auto normal-case" />
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {outline.length === 0 && <p className="px-2 pb-2 text-2xs leading-relaxed text-faint-foreground">{t("nav.outlineEmpty")}</p>}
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
              <span className="font-mono text-[10px] tabular-nums text-faint-foreground">{item.line}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
