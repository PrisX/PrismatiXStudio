import {memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {useVirtualizer} from "@tanstack/react-virtual";
import {
  ArrowDown, ArrowDownWideNarrow, ArrowUp, ArrowUpNarrowWide, BookMarked, Check, ChevronDown, ChevronRight, ClipboardCopy, Copy, CopyPlus,
  Download, ExternalLink, PackagePlus, FolderInput, FolderOpen, FolderPlus, FolderSearch, LayoutGrid, ListFilter, Pencil, Play, Rows3, Shapes, Tag,
  Trash2, Upload, UsersRound,
} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {formatNumber, useLocale, useT, type Translate} from "@/lib/i18n";
import {assets as messages, type AssetMessage} from "@/lib/i18n/messages/assets";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {categoriesForKind, isStoryCategory, libraryCategories, type MediaKind} from "@/lib/assets/classify";
import {usePreviewPlayer} from "@/lib/assets/audio";
import {formatBytes, formatDate, formatSeconds} from "@/lib/assets/format";
import {includedBy, type LibraryEntry} from "@/lib/assets/library";
import {useAssetMeta} from "@/lib/assets/meta";
import {useAssetScan} from "@/lib/assets/scan";
import {useContributedAssetTypes, useContributedImporters} from "@/lib/extensions/studio/host";
import {studioExtensions} from "@/lib/i18n/messages/studio-extensions";
import {openExternally} from "@/components/studio/open-external";
import {useHistoryHandle} from "@/lib/project/history";
import {HistoryButtons} from "@/lib/project/history-buttons";
import {EmptyState, IconButton, NewButton, Pill, SearchInput, Segmented, ToolbarDivider} from "@/components/studio/primitives";
import {Button} from "@/components/ui/button";
import {Slider} from "@/components/ui/slider";
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuSub, ContextMenuSubContent,
  ContextMenuSubTrigger, ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {CategoryGlyph, FolderGlyph, Thumb} from "./bits";
import {
  addToCatalog, changeCategory, copyText, duplicateKeys, moveKeys, relOf, requestDelete, revealKey, snippetFor, useAssetDialogs,
  assetsHistory,
} from "./actions";
import {useAssetsModel, useBrowserItems, type AssetsModel, type BrowserItem} from "./data";
import {beginPointerDrag, useDrag} from "./drag";
import {HealthView} from "./HealthView";
import {folderKey, folderOfKey, isFolderKey, useAssetsUi, type Collection, type SortKey} from "./state";
import {useUiScale} from "@/lib/ui-scale";

export function collectionTitle(t: Translate<AssetMessage>, collection: Collection, model: AssetsModel, displayName: (alias: string) => string): string {
  switch (collection.type) {
    case "all": return t("collection.all");
    case "category": {
      const base = t(`category.${collection.category}`);
      if (collection.group === undefined) return base;
      if (collection.group === "") return `${base} · ${t("collection.unassigned")}`;
      return `${base} · ${collection.category === "sprite" ? displayName(collection.group) : collection.group}`;
    }
    case "folder": return collection.rel || model.root.split("/").pop() || "/";
    case "tag": return `#${collection.tag}`;
    case "catalog": return t("collection.catalog");
    case "health": return t(`health.${collection.view}`);
  }
}

// Toolbar ----------------------------------------------------------------------

const kindOptions: MediaKind[] = ["image", "portrait", "audio", "video", "font", "other"];

function Toolbar({total, shown}: {total: number; shown: number}) {
  const t = useT(messages);
  const history = useHistoryHandle(assetsHistory);
  const model = useAssetsModel();
  const characters = useProject((state) => state.characters);
  const collection = useAssetsUi((state) => state.collection);
  const query = useAssetsUi((state) => state.query);
  const setQuery = useAssetsUi((state) => state.setQuery);
  const view = useAssetsUi((state) => state.view);
  const setView = useAssetsUi((state) => state.setView);
  const tileSize = useAssetsUi((state) => state.tileSize);
  const setTileSize = useAssetsUi((state) => state.setTileSize);
  const kinds = useAssetsUi((state) => state.kinds);
  const toggleKind = useAssetsUi((state) => state.toggleKind);
  const types = useAssetsUi((state) => state.types);
  const toggleType = useAssetsUi((state) => state.toggleType);
  const clearKinds = useAssetsUi((state) => state.clearKinds);
  const contributed = useContributedAssetTypes();
  const importers = useContributedImporters();
  const ts = useT(studioExtensions);
  const sort = useAssetsUi((state) => state.sort);
  const setSort = useAssetsUi((state) => state.setSort);
  const flatten = useAssetsUi((state) => state.flatten);
  const setFlatten = useAssetsUi((state) => state.setFlatten);
  const setCollection = useAssetsUi((state) => state.setCollection);
  const setDialogs = useAssetDialogs((state) => state.set);
  const displayName = (alias: string) => characters.find((character) => character.alias === alias)?.displayName ?? alias;
  const title = collectionTitle(t, collection, model, displayName);
  const crumbs = collection.type === "folder" && collection.rel ? collection.rel.split("/") : null;

  return (
    // A container: in a narrow panel the search shrinks, the tile slider steps
    // aside and the tools wrap under the title, so the toolbar never grows
    // wider than the browser beneath it.
    <header className="@container hairline-b flex min-h-11 min-w-0 shrink-0 flex-wrap items-center gap-x-1.5 gap-y-1 py-1.5 pr-2 pl-3">
      <div className="flex min-w-[8rem] flex-1 items-center gap-1 text-sm">
        {crumbs ? (
          <nav className="flex min-w-0 items-center gap-0.5 overflow-hidden" aria-label={t("toolbar.path")}>
            {crumbs.map((crumb, index) => {
              const rel = crumbs.slice(0, index + 1).join("/");
              const last = index === crumbs.length - 1;
              return (
                <span key={rel} className="flex min-w-0 items-center gap-0.5">
                  {index > 0 && <ChevronRight className="size-3 shrink-0 text-faint-foreground" />}
                  <button
                    type="button"
                    data-drop-folder={rel}
                    onClick={() => setCollection({type: "folder", rel})}
                    className={cn("truncate rounded px-1 py-0.5 hover:bg-white/[0.06]", last ? "font-medium text-foreground" : "text-muted-foreground")}
                  >
                    {crumb}
                  </button>
                </span>
              );
            })}
          </nav>
        ) : (
          <h2 className="truncate font-medium text-foreground">{title}</h2>
        )}
        <span className="shrink-0 pl-1 font-mono text-xs text-faint-foreground tabular-nums">
          {shown === total ? formatNumber(total, useLocale.getState().locale) : `${formatNumber(shown, useLocale.getState().locale)} / ${formatNumber(total, useLocale.getState().locale)}`}
        </span>
      </div>
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder={t("search.placeholder")}
        className="w-32 shrink-0 @2xl:w-48 @4xl:w-56"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            if (query) setQuery("");
            else (event.target as HTMLInputElement).blur();
          }
          if (event.key === "ArrowDown") {
            event.preventDefault();
            document.getElementById("assets-browser")?.focus();
          }
        }}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton icon={ListFilter} label={t("filter.title")} active={kinds.length > 0 || types.length > 0} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuLabel className="text-xs text-faint-foreground">{t("filter.kind")}</DropdownMenuLabel>
          {kindOptions.map((kind) => (
            <DropdownMenuCheckboxItem key={kind} checked={kinds.includes(kind)} onCheckedChange={() => toggleKind(kind)} onSelect={(event) => event.preventDefault()}>
              {t(`kind.${kind}`)}
            </DropdownMenuCheckboxItem>
          ))}
          {contributed.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs text-faint-foreground">{ts("assets.types")}</DropdownMenuLabel>
              {contributed.map((type) => (
                <DropdownMenuCheckboxItem key={type.qualifiedId} checked={types.includes(type.qualifiedId)} onCheckedChange={() => toggleType(type.qualifiedId)}
                  onSelect={(event) => event.preventDefault()} title={type.qualifiedId}>
                  <span className="truncate">{type.displayName}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </>
          )}
          {(kinds.length > 0 || types.length > 0) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem checked={false} onCheckedChange={clearKinds}>{t("filter.clear")}</DropdownMenuCheckboxItem>
            </>
          )}
          {collection.type === "folder" && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem checked={flatten} onCheckedChange={(value) => setFlatten(value === true)}>{t("filter.flatten")}</DropdownMenuCheckboxItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton icon={sort.dir === 1 ? ArrowUpNarrowWide : ArrowDownWideNarrow} label={t("sort.title")} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {(["name", "modified", "size", "type", "usage", "dimensions"] as SortKey[]).map((key) => (
            <DropdownMenuCheckboxItem key={key} checked={sort.key === key} onCheckedChange={() => setSort(key)} onSelect={(event) => event.preventDefault()}>
              {t(`sort.${key}`)}
              {sort.key === key && (sort.dir === 1
                ? <ArrowUp className="ml-auto size-3 text-muted-foreground" strokeWidth={1.75} aria-hidden />
                : <ArrowDown className="ml-auto size-3 text-muted-foreground" strokeWidth={1.75} aria-hidden />)}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {view === "grid" && (
        <Slider
          value={[tileSize]}
          min={96}
          max={280}
          step={4}
          onValueChange={([value]) => setTileSize(value ?? 148)}
          className="hidden w-20 @3xl:flex"
          aria-label={t("toolbar.tileSize")}
        />
      )}
      <Segmented
        value={view}
        onChange={setView}
        options={[
          {value: "grid", label: "", icon: LayoutGrid, title: t("view.grid")},
          {value: "list", label: "", icon: Rows3, title: t("view.list")},
        ]}
      />
      <ToolbarDivider />
      <HistoryButtons history={history} />
      <ToolbarDivider />
      <IconButton icon={FolderPlus} label={t("action.newFolder")} shortcut="mod+shift+n" onClick={() => setDialogs({newFolder: {parent: collection.type === "folder" ? collection.rel : "Assets"}})} />
      <NewButton
        icon={Download}
        data-help="assets-import"
        className={cn(importers.length > 0 && "rounded-r-none")}
        onClick={() => setDialogs({importRequest: {files: [], targetFolder: collection.type === "folder" && collection.rel ? collection.rel : undefined}})}
      >
        {t("action.import")}
      </NewButton>
      {importers.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="xs" className="-ml-1.5 h-7 rounded-l-none border-l border-black/15 px-1.5" aria-label={ts("import.menu")} data-testid="assets-import-menu">
              <ChevronDown className="size-3.5" strokeWidth={1.75} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem onSelect={() => setDialogs({importRequest: {files: [], targetFolder: collection.type === "folder" && collection.rel ? collection.rel : undefined}})}>
              <Download /> {ts("import.files")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {importers.map((importer) => (
              <DropdownMenuItem key={importer.qualifiedId} onSelect={() => setDialogs({extensionImport: {importer: importer.qualifiedId}})} className="items-start">
                <PackagePlus className="mt-0.5" />
                <span className="min-w-0">
                  <span className="block">{ts("import.add", {name: importer.displayName})}</span>
                  <span className="block truncate text-xs text-faint-foreground">{importer.extensionId}</span>
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </header>
  );
}

// Selection, keyboard and marquee ---------------------------------------------------

function useSelectionHandlers(items: BrowserItem[], columns: number) {
  const model = useAssetsModel();
  const index = useMemo(() => new Map(items.map((item, position) => [item.key, position])), [items]);

  const pointerDown = useCallback((event: React.PointerEvent, item: BrowserItem) => {
    const ui = useAssetsUi.getState();
    const selected = ui.selected;
    if (event.button === 2) {
      if (!selected.has(item.key)) ui.select([item.key]);
      return;
    }
    if (event.button !== 0) return;
    event.stopPropagation();
    const additive = event.ctrlKey || event.metaKey;
    if (event.shiftKey && ui.anchor && index.has(ui.anchor)) {
      const from = index.get(ui.anchor)!;
      const to = index.get(item.key)!;
      const range = items.slice(Math.min(from, to), Math.max(from, to) + 1).map((entry) => entry.key);
      ui.select(additive ? [...new Set([...selected, ...range])] : range, {anchor: ui.anchor, focus: item.key});
    } else if (additive) {
      const next = new Set(selected);
      if (next.has(item.key)) next.delete(item.key);
      else next.add(item.key);
      ui.select([...next], {anchor: item.key, focus: item.key});
    } else if (!selected.has(item.key)) {
      ui.select([item.key]);
    }
    // Dragging the selection onto a folder moves it.
    const pressedOnSelected = selected.has(item.key) && !additive && !event.shiftKey;
    let moved = false;
    beginPointerDrag(
      event,
      () => {
        moved = true;
        return [...useAssetsUi.getState().selected];
      },
      (count) => `${count}`,
      (folder, keys) => {
        if (folder !== null) void moveKeys(model, keys, folder);
      },
    );
    if (pressedOnSelected) {
      const release = () => {
        window.removeEventListener("pointerup", release);
        if (!moved && useAssetsUi.getState().selected.size > 1) useAssetsUi.getState().select([item.key]);
      };
      window.addEventListener("pointerup", release);
    }
  }, [index, items, model]);

  const open = useCallback((item: BrowserItem) => {
    if (item.type === "folder") useAssetsUi.getState().setCollection({type: "folder", rel: item.node.rel});
    else if (item.entry.kind === "audio") usePreviewPlayer.getState().toggle(item.entry.path, item.entry.mtime);
    else void openExternally(item.entry.path);
  }, []);

  const keyDown = useCallback((event: React.KeyboardEvent) => {
    const ui = useAssetsUi.getState();
    if (isImeKey(event)) return;
    const current = ui.focus && index.has(ui.focus) ? index.get(ui.focus)! : -1;
    let next = -1;
    const mod = event.ctrlKey || event.metaKey;
    switch (event.key) {
      case "ArrowRight": next = columns > 1 ? current + 1 : -1; break;
      case "ArrowLeft": next = columns > 1 ? Math.max(0, current - 1) : -1; break;
      case "ArrowDown": next = current < 0 ? 0 : current + columns; break;
      case "ArrowUp": next = current < 0 ? 0 : Math.max(0, current - columns); break;
      case "Home": next = 0; break;
      case "End": next = items.length - 1; break;
      case "PageDown": next = current + columns * 6; break;
      case "PageUp": next = Math.max(0, current - columns * 6); break;
      case "Enter": {
        const item = items[current];
        if (item) open(item);
        event.preventDefault();
        return;
      }
      case " ": {
        const item = items[current];
        if (item?.type === "file" && item.entry.kind === "audio") usePreviewPlayer.getState().toggle(item.entry.path, item.entry.mtime);
        event.preventDefault();
        return;
      }
      case "Escape":
        if (ui.selected.size > 0) {
          ui.select([]);
          event.preventDefault();
        }
        return;
      case "Backspace": {
        if (ui.collection.type === "folder" && ui.collection.rel) {
          const rel = ui.collection.rel;
          const parent = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
          ui.setCollection({type: "folder", rel: parent});
          ui.select([folderKey(rel)], {scroll: true});
          event.preventDefault();
        }
        return;
      }
      case "a":
      case "A":
        if (mod) {
          ui.select(items.map((item) => item.key), {anchor: items[0]?.key ?? null, focus: ui.focus});
          event.preventDefault();
        }
        return;
      default:
        return;
    }
    if (next < 0 || items.length === 0) return;
    event.preventDefault();
    next = Math.min(items.length - 1, next);
    const key = items[next]!.key;
    if (event.shiftKey && ui.anchor && index.has(ui.anchor)) {
      const from = index.get(ui.anchor)!;
      ui.select(items.slice(Math.min(from, next), Math.max(from, next) + 1).map((item) => item.key), {anchor: ui.anchor, focus: key, scroll: true});
    } else if (mod) ui.select([...ui.selected], {anchor: ui.anchor, focus: key, scroll: true});
    else ui.select([key], {scroll: true});
  }, [columns, index, items, open]);

  return {pointerDown, keyDown, open};
}

/** Rubber-band selection over a virtualized layout described by `hitTest`. */
function useMarquee(scrollRef: React.RefObject<HTMLDivElement | null>, hitTest: (rect: {left: number; top: number; right: number; bottom: number}) => string[]) {
  const [rect, setRect] = useState<{left: number; top: number; width: number; height: number} | null>(null);
  const start = useCallback((event: React.PointerEvent) => {
    if (event.button !== 0) return;
    const element = scrollRef.current;
    if (!element) return;
    const bounds = element.getBoundingClientRect();
    // Pressing the scrollbar is not a selection.
    if (event.clientX - bounds.left >= element.clientWidth) return;
    const origin = {x: event.clientX - bounds.left + element.scrollLeft, y: event.clientY - bounds.top + element.scrollTop};
    const additive = event.ctrlKey || event.metaKey || event.shiftKey;
    const base = additive ? [...useAssetsUi.getState().selected] : [];
    if (!additive) useAssetsUi.getState().select([]);
    let active = false;
    let last = {x: event.clientX, y: event.clientY};
    const update = () => {
      const x = last.x - bounds.left + element.scrollLeft;
      const y = last.y - bounds.top + element.scrollTop;
      const box = {left: Math.min(origin.x, x), top: Math.min(origin.y, y), right: Math.max(origin.x, x), bottom: Math.max(origin.y, y)};
      setRect({left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top});
      const hits = hitTest(box);
      useAssetsUi.getState().select([...new Set([...base, ...hits])], {anchor: hits[0] ?? null, focus: hits.at(-1) ?? null});
    };
    const move = (moveEvent: PointerEvent) => {
      last = {x: moveEvent.clientX, y: moveEvent.clientY};
      if (!active && Math.hypot(moveEvent.clientX - event.clientX, moveEvent.clientY - event.clientY) < 4) return;
      active = true;
      // Scroll when the band reaches the edge.
      if (moveEvent.clientY > bounds.bottom - 24) element.scrollTop += 24;
      else if (moveEvent.clientY < bounds.top + 24) element.scrollTop -= 24;
      update();
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setRect(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }, [hitTest, scrollRef]);
  return {rect, start};
}

// Context menu -------------------------------------------------------------------

/** Files a selection under another category (the choices every selected file can take). */
function CategoryMenu({entries}: {entries: LibraryEntry[]}) {
  const t = useT(messages);
  const allowed = libraryCategories.filter((category) => entries.every((entry) => categoriesForKind(entry.kind).includes(category)));
  if (allowed.length < 2) return null;
  const current = entries.every((entry) => entry.category === entries[0]!.category) ? entries[0]!.category : undefined;
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger className="gap-2">
        <Shapes /> {t("category.change")}
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className="glass-strong w-48 border-white/10 bg-popover">
        {allowed.map((category) => (
          <ContextMenuItem key={category} disabled={category === current} onSelect={() => void changeCategory(entries, category)}>
            <CategoryGlyph category={category} /> {t(`category.${category}`)}
            {category === current && <Check className="ml-auto" />}
          </ContextMenuItem>
        ))}
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}

function ItemMenu() {
  const t = useT(messages);
  const ts = useT(studioExtensions);
  const importers = useContributedImporters();
  const model = useAssetsModel();
  const selected = useAssetsUi((state) => state.selected);
  const keys = [...selected];
  const setDialogs = useAssetDialogs((state) => state.set);
  if (keys.length === 0) {
    const collection = useAssetsUi.getState().collection;
    const parent = collection.type === "folder" ? collection.rel : "Assets";
    return (
      <ContextMenuContent className="glass-strong w-56 border-white/10 bg-popover">
        <ContextMenuItem onSelect={() => setDialogs({importRequest: {files: [], targetFolder: collection.type === "folder" && collection.rel ? collection.rel : undefined}})}>
          <Download /> {t("action.import")}
        </ContextMenuItem>
        {importers.map((importer) => (
          <ContextMenuItem key={importer.qualifiedId} onSelect={() => setDialogs({extensionImport: {importer: importer.qualifiedId}})}>
            <PackagePlus /> {ts("import.add", {name: importer.displayName})}
          </ContextMenuItem>
        ))}
        <ContextMenuItem onSelect={() => setDialogs({newFolder: {parent}})}>
          <FolderPlus /> {t("action.newFolder")}<ContextMenuShortcut>Ctrl+Shift+N</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    );
  }
  const first = keys[0]!;
  const entry = isFolderKey(first) ? undefined : model.library.byPath.get(first);
  const entries = keys.map((key) => model.library.byPath.get(key)).filter((item): item is LibraryEntry => item !== undefined);
  const single = keys.length === 1;
  return (
    <ContextMenuContent className="glass-strong w-60 border-white/10 bg-popover">
      {single && isFolderKey(first) && (
        <ContextMenuItem onSelect={() => useAssetsUi.getState().setCollection({type: "folder", rel: folderOfKey(first)})}>
          <FolderOpen /> {t("action.openFolder")}
        </ContextMenuItem>
      )}
      {single && entry?.kind === "audio" && (
        <ContextMenuItem onSelect={() => usePreviewPlayer.getState().toggle(entry.path, entry.mtime)}>
          <Play /> {t("action.play")}<ContextMenuShortcut>Space</ContextMenuShortcut>
        </ContextMenuItem>
      )}
      {single && entry && (
        <ContextMenuItem onSelect={() => void openExternally(entry.path)}>
          <ExternalLink /> {t("action.openExternal")}<ContextMenuShortcut>Enter</ContextMenuShortcut>
        </ContextMenuItem>
      )}
      {single && (
        <ContextMenuItem onSelect={() => revealKey(model, first)}>
          <FolderSearch /> {t("action.reveal")}
        </ContextMenuItem>
      )}
      {single && entry?.owner && (
        <ContextMenuItem onSelect={() => useNav.getState().show({workspace: "cast", item: entry.owner})}>
          <UsersRound /> {t("action.editInCast")}
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      {entries.length > 0 && entries.some((item) => item.storyCategory) && (
        <ContextMenuItem onSelect={() => void copyText(entries.map((item) => snippetFor(model, item)).join("\n"))}>
          <ClipboardCopy /> {t("action.copySnippet")}<ContextMenuShortcut>Ctrl+Shift+C</ContextMenuShortcut>
        </ContextMenuItem>
      )}
      <ContextMenuItem onSelect={() => void copyText(keys.map((key) => relOf(model, key)).join("\n"))}>
        <Copy /> {t("action.copyPath")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      {single && (
        <ContextMenuItem onSelect={() => setDialogs({rename: {key: first}})}>
          <Pencil /> {t("action.rename")}<ContextMenuShortcut>F2</ContextMenuShortcut>
        </ContextMenuItem>
      )}
      <ContextMenuItem onSelect={() => setDialogs({moveTo: {keys}})}>
        <FolderInput /> {t("action.moveTo")}<ContextMenuShortcut>Ctrl+Shift+M</ContextMenuShortcut>
      </ContextMenuItem>
      {entries.length > 0 && (
        <ContextMenuItem onSelect={() => void duplicateKeys(model, keys)}>
          <CopyPlus /> {t("action.duplicate")}<ContextMenuShortcut>Ctrl+D</ContextMenuShortcut>
        </ContextMenuItem>
      )}
      {entries.length > 0 && <CategoryMenu entries={entries} />}
      {entries.some((item) => !model.catalog.has(item.rel)) && (
        <ContextMenuItem onSelect={() => void addToCatalog(model, entries)}>
          <BookMarked /> {t("action.addToCatalog")}
        </ContextMenuItem>
      )}
      {entries.length > 0 && (
        <ContextMenuItem onSelect={() => document.getElementById("assets-tag-input")?.focus()}>
          <Tag /> {t("action.addTag")}
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem variant="destructive" onSelect={() => requestDelete(model, keys)}>
        <Trash2 /> {t("action.delete")}<ContextMenuShortcut>Del</ContextMenuShortcut>
      </ContextMenuItem>
    </ContextMenuContent>
  );
}

// Grid ---------------------------------------------------------------------------

const GAP = 10;
const PAD = 12;
const LABEL = 40;

const Tile = memo(function Tile({item, selected, focused, size, onPointerDown, onDoubleClick, model, locale, usage}: {
  item: BrowserItem;
  selected: boolean;
  focused: boolean;
  size: number;
  onPointerDown(event: React.PointerEvent, item: BrowserItem): void;
  onDoubleClick(item: BrowserItem): void;
  model: AssetsModel;
  locale?: string;
  usage: number;
}) {
  const t = useT(messages);
  const dropOver = useDrag((state) => item.type === "folder" && state.active && state.over === item.node.rel);
  const meta = useAssetMeta((state) => (item.type === "file" ? state.meta.get(item.entry.path) : undefined));
  useEffect(() => {
    if (item.type === "file" && item.entry.kind === "image") useAssetMeta.getState().request([{path: item.entry.path, mtime: item.entry.mtime}]);
  }, [item]);
  const thumbHeight = Math.round(size * 0.72);
  return (
    <div
      role="option"
      aria-selected={selected}
      data-drop-folder={item.type === "folder" ? item.node.rel : undefined}
      onPointerDown={(event) => onPointerDown(event, item)}
      onDoubleClick={() => onDoubleClick(item)}
      className={cn(
        "group flex flex-col overflow-hidden rounded-lg border bg-surface-2 shadow-[var(--shadow-card)] transition-[border-color,background-color,box-shadow] duration-150",
        selected ? "border-blue bg-[#0d1520] shadow-[0_0_0_1px_var(--blue)]" : "border-edge hover:border-edge-hover",
        focused && !selected && "border-edge-hover",
        dropOver && "border-blue bg-blue/15",
      )}
      style={{width: size}}
    >
      <div className={cn("relative flex items-center justify-center overflow-hidden border-b border-edge bg-black", item.type === "file" && item.entry.kind === "image" && meta?.alpha && "checker")} style={{height: thumbHeight}}>
        {item.type === "folder" ? (
          <div className="flex flex-col items-center gap-1">
            <FolderGlyph className="size-8 text-muted-foreground/80" />
            <span className="font-mono text-xs text-faint-foreground tabular-nums">{item.node.count}</span>
          </div>
        ) : (
          <>
            <Thumb entry={item.entry} portrait={item.entry.kind === "portrait" ? model.portraits.get(item.entry.rel) : undefined} size={size} locale={locale} />
            {usage === 0 && item.entry.kind !== "other" && model.usage && (
              <span className="absolute top-1.5 left-1.5 size-1.5 rounded-full bg-white/30" title={t("tile.unused")} />
            )}
            {model.catalog.has(item.entry.rel) && (
              <BookMarked className="absolute top-1.5 right-1.5 size-3 text-cat-system/80" strokeWidth={1.75} />
            )}
          </>
        )}
      </div>
      <div className="flex min-h-0 flex-col justify-center px-2" style={{height: `${(LABEL - 2) / 16}rem`}}>
        <span className={cn("truncate text-sm font-medium", selected ? "text-foreground" : "text-foreground/90 group-hover:text-foreground")} title={item.type === "file" ? item.entry.rel : item.node.rel}>
          {item.type === "folder" ? item.node.name : item.entry.name}
        </span>
        {item.type === "file" && (
          <span className="flex items-center gap-1 truncate text-xs text-faint-foreground tabular-nums">
            <CategoryGlyph category={item.entry.category} className="size-3" />
            {item.entry.assetType && <span className="truncate text-muted-foreground" title={item.entry.assetType.id}>{item.entry.assetType.label} ·</span>}
            {meta?.width && meta.height ? `${meta.width}×${meta.height}` : meta?.duration !== undefined ? formatSeconds(meta.duration) : formatBytes(item.entry.size)}
          </span>
        )}
      </div>
    </div>
  );
});

function GridView({items}: {items: BrowserItem[]}) {
  const model = useAssetsModel();
  const tileSize = useAssetsUi((state) => state.tileSize);
  const selected = useAssetsUi((state) => state.selected);
  const focus = useAssetsUi((state) => state.focus);
  const scrollNonce = useAssetsUi((state) => state.scrollNonce);
  const locale = useProject((state) => state.manifest?.defaultLocale);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    setWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);
  // The label under each tile is text (in rem): its height follows the interface size.
  const scale = useUiScale((state) => state.scale);
  const columns = Math.max(1, Math.floor((width - PAD * 2 + GAP) / (tileSize + GAP)));
  const rowHeight = Math.round(tileSize * 0.72) + LABEL * scale + GAP + 2;
  const rows = Math.ceil(items.length / columns);
  const virtualizer = useVirtualizer({count: rows, getScrollElement: () => scrollRef.current, estimateSize: () => rowHeight, overscan: 4, paddingStart: PAD, paddingEnd: PAD});
  useEffect(() => virtualizer.measure(), [rowHeight, virtualizer]);
  const {pointerDown, keyDown, open} = useSelectionHandlers(items, columns);

  useEffect(() => {
    if (!focus) return;
    const position = items.findIndex((item) => item.key === focus);
    if (position >= 0) virtualizer.scrollToIndex(Math.floor(position / columns), {align: "auto"});
  }, [scrollNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const hitTest = useCallback((box: {left: number; top: number; right: number; bottom: number}) => {
    const hits: string[] = [];
    const firstRow = Math.max(0, Math.floor((box.top - PAD) / rowHeight));
    const lastRow = Math.min(rows - 1, Math.floor((box.bottom - PAD) / rowHeight));
    for (let row = firstRow; row <= lastRow; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const index = row * columns + column;
        if (index >= items.length) break;
        const left = PAD + column * (tileSize + GAP);
        const top = PAD + row * rowHeight;
        if (left < box.right && left + tileSize > box.left && top < box.bottom && top + rowHeight - GAP > box.top) hits.push(items[index]!.key);
      }
    }
    return hits;
  }, [columns, items, rowHeight, rows, tileSize]);
  const marquee = useMarquee(scrollRef, hitTest);

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          id="assets-browser"
          ref={scrollRef}
          tabIndex={0}
          role="listbox"
          aria-multiselectable
          onKeyDown={keyDown}
          onPointerDown={marquee.start}
          className="relative min-h-0 flex-1 overflow-y-auto outline-none"
        >
          <div style={{height: virtualizer.getTotalSize(), position: "relative"}}>
            {virtualizer.getVirtualItems().map((row) => (
              // items-start: a stretched tile would also fill the row's GAP below it.
              <div key={row.key} className="absolute left-0 flex w-full items-start" style={{top: row.start, height: rowHeight, paddingLeft: PAD, gap: GAP}}>
                {items.slice(row.index * columns, row.index * columns + columns).map((item) => (
                  <Tile
                    key={item.key}
                    item={item}
                    selected={selected.has(item.key)}
                    focused={focus === item.key}
                    size={tileSize}
                    onPointerDown={pointerDown}
                    onDoubleClick={open}
                    model={model}
                    locale={locale}
                    usage={item.type === "file" ? model.usage?.byRel.get(item.entry.rel)?.length ?? 0 : 0}
                  />
                ))}
              </div>
            ))}
          </div>
          {marquee.rect && <div className="pointer-events-none absolute rounded-sm border border-blue/70 bg-blue/10" style={marquee.rect} />}
        </div>
      </ContextMenuTrigger>
      <ItemMenu />
    </ContextMenu>
  );
}

// List ---------------------------------------------------------------------------

const ROW = 30;

const columnsDef: {key: SortKey | "story"; width: string; align?: "right"}[] = [
  {key: "name", width: "minmax(180px,2fr)"},
  {key: "story", width: "minmax(120px,1.3fr)"},
  {key: "type", width: "120px"},
  {key: "dimensions", width: "110px", align: "right"},
  {key: "size", width: "80px", align: "right"},
  {key: "modified", width: "130px", align: "right"},
  {key: "usage", width: "64px", align: "right"},
];
const template = columnsDef.map((column) => column.width).join(" ");

const ListRow = memo(function ListRow({item, selected, focused, onPointerDown, onDoubleClick, model, usage, top, locale}: {
  item: BrowserItem;
  selected: boolean;
  focused: boolean;
  onPointerDown(event: React.PointerEvent, item: BrowserItem): void;
  onDoubleClick(item: BrowserItem): void;
  model: AssetsModel;
  usage: number;
  top: number;
  locale: string;
}) {
  const t = useT(messages);
  const meta = useAssetMeta((state) => (item.type === "file" ? state.meta.get(item.entry.path) : undefined));
  const dropOver = useDrag((state) => item.type === "folder" && state.active && state.over === item.node.rel);
  useEffect(() => {
    if (item.type === "file") useAssetMeta.getState().request([{path: item.entry.path, mtime: item.entry.mtime}]);
  }, [item]);
  const entry = item.type === "file" ? item.entry : undefined;
  const shortName = entry?.storyCategory && isStoryCategory(entry.storyCategory) ? model.library.index.shortName(entry.storyCategory, entry.rel) : "";
  return (
    <div
      role="option"
      aria-selected={selected}
      data-drop-folder={item.type === "folder" ? item.node.rel : undefined}
      onPointerDown={(event) => onPointerDown(event, item)}
      onDoubleClick={() => onDoubleClick(item)}
      className={cn(
        "absolute left-0 grid w-full items-center gap-3 px-3 text-sm",
        selected ? "bg-blue/14 text-foreground" : "text-muted-foreground hover:bg-white/[0.04]",
        focused && "shadow-[inset_2px_0_0_var(--blue)]",
        dropOver && "bg-blue/25",
      )}
      style={{top, height: `${ROW / 16}rem`, gridTemplateColumns: template}}
    >
      <span className="flex min-w-0 items-center gap-2">
        {item.type === "folder" ? <FolderGlyph /> : <CategoryGlyph category={item.entry.category} />}
        <span className={cn("truncate", selected && "text-foreground")} title={item.type === "file" ? item.entry.rel : item.node.rel}>
          {item.type === "folder" ? item.node.name : item.entry.name}
        </span>
        {entry && model.catalog.has(entry.rel) && <BookMarked className="size-3 shrink-0 text-cat-system/80" strokeWidth={1.75} />}
      </span>
      <span className="truncate font-mono text-xs text-faint-foreground">{shortName && shortName !== entry?.rel ? shortName : ""}</span>
      <span className="truncate" title={entry?.assetType?.id}>{entry ? entry.assetType?.label ?? t(`category.${entry.category}`) : t("list.folder")}</span>
      <span className="text-right font-mono text-xs tabular-nums">
        {meta?.width && meta.height ? `${meta.width}×${meta.height}` : meta?.duration !== undefined ? formatSeconds(meta.duration) : meta?.family ?? ""}
      </span>
      <span className="text-right font-mono text-xs tabular-nums">{entry ? formatBytes(entry.size) : item.type === "folder" ? item.node.count : ""}</span>
      <span className="text-right font-mono text-xs tabular-nums text-faint-foreground">{entry ? formatDate(entry.mtime, locale) : ""}</span>
      <span className={cn("text-right font-mono text-xs tabular-nums", entry && usage === 0 ? "text-faint-foreground" : "")}>{entry ? (model.usage ? usage : "…") : ""}</span>
    </div>
  );
});

function ListView({items}: {items: BrowserItem[]}) {
  const t = useT(messages);
  const model = useAssetsModel();
  const selected = useAssetsUi((state) => state.selected);
  const focus = useAssetsUi((state) => state.focus);
  const scrollNonce = useAssetsUi((state) => state.scrollNonce);
  const sort = useAssetsUi((state) => state.sort);
  const setSort = useAssetsUi((state) => state.setSort);
  const uiLocale = useLocale((state) => state.locale);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Rows are ROW px at 100 %, in rem on screen.
  const scale = useUiScale((state) => state.scale);
  const row = ROW * scale;
  const virtualizer = useVirtualizer({count: items.length, getScrollElement: () => scrollRef.current, estimateSize: () => row, overscan: 12});
  useEffect(() => virtualizer.measure(), [row, virtualizer]);
  const {pointerDown, keyDown, open} = useSelectionHandlers(items, 1);
  useEffect(() => {
    if (!focus) return;
    const position = items.findIndex((item) => item.key === focus);
    if (position >= 0) virtualizer.scrollToIndex(position, {align: "auto"});
  }, [scrollNonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const hitTest = useCallback((box: {top: number; bottom: number}) => {
    const first = Math.max(0, Math.floor(box.top / row));
    const last = Math.min(items.length - 1, Math.floor(box.bottom / row));
    return items.slice(first, last + 1).map((item) => item.key);
  }, [items]);
  const marquee = useMarquee(scrollRef, hitTest);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="hairline-b grid h-7 shrink-0 items-center gap-3 px-3 pr-[calc(0.75rem+0.625rem)] text-xs text-faint-foreground" style={{gridTemplateColumns: template}}>
        {columnsDef.map((column) => (
          column.key === "story" ? <span key={column.key} className="truncate">{t("list.story")}</span> : (
            <button
              key={column.key}
              type="button"
              onClick={() => setSort(column.key as SortKey)}
              className={cn("flex items-center gap-1 truncate hover:text-foreground", column.align === "right" && "justify-end", sort.key === column.key && "text-foreground")}
            >
              {t(`sort.${column.key as SortKey}`)}
              {sort.key === column.key && (sort.dir === 1
                ? <ArrowUp className="size-3 shrink-0" strokeWidth={1.75} aria-hidden />
                : <ArrowDown className="size-3 shrink-0" strokeWidth={1.75} aria-hidden />)}
            </button>
          )
        ))}
      </div>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            id="assets-browser"
            ref={scrollRef}
            tabIndex={0}
            role="listbox"
            aria-multiselectable
            onKeyDown={keyDown}
            onPointerDown={marquee.start}
            className="relative min-h-0 flex-1 overflow-y-auto outline-none"
          >
            <div style={{height: virtualizer.getTotalSize(), position: "relative"}}>
              {virtualizer.getVirtualItems().map((row) => {
                const item = items[row.index]!;
                return (
                  <ListRow
                    key={item.key}
                    item={item}
                    top={row.start}
                    selected={selected.has(item.key)}
                    focused={focus === item.key}
                    onPointerDown={pointerDown}
                    onDoubleClick={open}
                    model={model}
                    locale={uiLocale === "en" ? "en" : "zh-TW"}
                    usage={item.type === "file" ? model.usage?.byRel.get(item.entry.rel)?.length ?? 0 : 0}
                  />
                );
              })}
            </div>
            {marquee.rect && <div className="pointer-events-none absolute rounded-sm border border-blue/70 bg-blue/10" style={marquee.rect} />}
          </div>
        </ContextMenuTrigger>
        <ItemMenu />
      </ContextMenu>
    </div>
  );
}

// Browser --------------------------------------------------------------------------

function HealthBanner({children}: {children: ReactNode}) {
  return <div className="hairline-b flex shrink-0 items-start gap-2 px-3 py-2 text-sm leading-relaxed text-muted-foreground">{children}</div>;
}

export function Browser() {
  const t = useT(messages);
  const model = useAssetsModel();
  const collection = useAssetsUi((state) => state.collection);
  const view = useAssetsUi((state) => state.view);
  const query = useAssetsUi((state) => state.query);
  const kinds = useAssetsUi((state) => state.kinds);
  const types = useAssetsUi((state) => state.types);
  const showIncluded = useAssetsUi((state) => state.showIncluded);
  const setShowIncluded = useAssetsUi((state) => state.setShowIncluded);
  const scanStatus = useAssetScan((state) => state.status);
  const manifest = useProject((state) => state.manifest);
  const transcode = Boolean((manifest?.distribution as {transcode?: unknown} | undefined)?.transcode);
  const {items, total} = useBrowserItems(model);
  const setDialogs = useAssetDialogs((state) => state.set);
  const health = collection.type === "health" && (collection.view === "missing" || collection.view === "conflicts");
  const includedCount = useMemo(() => {
    if (collection.type !== "health" || collection.view !== "unused" || !model.usage) return 0;
    return model.library.entries.filter((entry) => entry.kind !== "other" && !model.usage!.byRel.has(entry.rel) && !model.catalog.has(entry.rel) && includedBy(manifest, entry.rel) !== undefined).length;
  }, [collection, model, manifest]);

  let empty: ReactNode = null;
  if (!health && items.length === 0) {
    if (model.library.entries.length === 0) {
      empty = (
        <EmptyState icon={Upload} title={t("empty.library.title")} description={t("empty.library.body")}>
          <Button size="sm" onClick={() => setDialogs({importRequest: {files: []}})}><Download /> {t("action.import")}</Button>
        </EmptyState>
      );
    } else if (query || kinds.length > 0 || types.length > 0) {
      empty = <EmptyState icon={ListFilter} title={t("empty.search.title")} description={t("empty.search.body", {query})} />;
    } else if (collection.type === "health" && collection.view === "unused") {
      empty = <EmptyState icon={Check} title={scanStatus === "ready" ? t("empty.unused.title") : t("scan.running")} description={scanStatus === "ready" ? t("empty.unused.body") : undefined} />;
    } else if (collection.type === "health" && collection.view === "large") {
      empty = <EmptyState icon={Check} title={t("empty.large.title")} description={t("empty.large.body")} />;
    } else if (collection.type === "category") {
      empty = (
        <EmptyState icon={FolderInput} title={t("empty.category.title", {category: t(`category.${collection.category}`)})} description={t(`category.${collection.category}.hint`)}>
          <Button size="sm" variant="secondary" onClick={() => setDialogs({importRequest: {files: []}})}><Download /> {t("action.import")}</Button>
        </EmptyState>
      );
    } else if (collection.type === "folder") {
      empty = <EmptyState icon={FolderOpen} title={t("empty.folder.title")} description={t("empty.folder.body")} />;
    } else {
      empty = <EmptyState icon={Tag} title={t("empty.generic")} />;
    }
  }

  return (
    <>
      <Toolbar total={total} shown={items.length} />
      {collection.type === "health" && collection.view === "unused" && (
        <HealthBanner>
          <span className="flex-1">{t("health.unused.explain")}</span>
          {includedCount > 0 && (
            <button type="button" className="shrink-0 text-blue hover:underline" onClick={() => setShowIncluded(!showIncluded)}>
              {showIncluded ? t("health.unused.hideIncluded") : t("health.unused.showIncluded", {count: includedCount})}
            </button>
          )}
        </HealthBanner>
      )}
      {collection.type === "health" && collection.view === "large" && (
        <HealthBanner>
          <span className="flex-1">{transcode ? t("health.large.explainTranscode") : t("health.large.explain")}</span>
          {transcode && <Pill tone="success">transcode</Pill>}
        </HealthBanner>
      )}
      {health ? <HealthView view={collection.view as "missing" | "conflicts"} /> : empty ?? (view === "grid" ? <GridView items={items} /> : <ListView items={items} />)}
    </>
  );
}
