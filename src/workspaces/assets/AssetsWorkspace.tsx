import {useEffect, useRef, useState} from "react";
import {
  BookMarked, CircleAlert, FolderInput, ClipboardCopy, CopyPlus, Download, FolderPlus, FolderSearch, LayoutGrid, Loader2, PackagePlus, Pencil, RefreshCw, Search, Settings2, Trash2, X,
} from "lucide-react";
import {useT} from "@/lib/i18n";
import {assets as messages} from "@/lib/i18n/messages/assets";
import {studioExtensions} from "@/lib/i18n/messages/studio-extensions";
import {useContributedImporters} from "@/lib/extensions/studio/host";
import {useRegisterCommands} from "@/lib/commands";
import {isTauri, onFileDrop} from "@/lib/host/native";
import {useNav} from "@/lib/nav";
import {useEditHistory} from "@/lib/project/history";
import {useDocumentTextsWhere} from "@/lib/project/document-texts";
import {useProject} from "@/lib/project/store";
import {libraryCategories, type LibraryCategory} from "@/lib/assets/classify";
import {formatBytes} from "@/lib/assets/format";
import {filesFromDataTransfer} from "@/lib/assets/importer";
import {usePreviewPlayer} from "@/lib/assets/audio";
import {useAssetScan} from "@/lib/assets/scan";
import {useAssetTags} from "@/lib/assets/tags";
import {useStatusText} from "@/components/shell/status-slot";
import {IconButton, Panel} from "@/components/studio/primitives";
import {dockedSides, useViewportWidth} from "@/lib/use-width";
import {useUiScale} from "@/lib/ui-scale";
import {useFocusTrap} from "@/lib/focus-trap";
import {common as commonMessages} from "@/lib/i18n/messages/common";
import {
  addToCatalog, assetsHistory, copyText, duplicateKeys, relOf, requestDelete, revealKey, snippetFor, useAssetDialogs,
} from "./actions";
import {Browser} from "./Browser";
import {AssetsProvider, useBuildModel, type AssetsModel} from "./data";
import {AssetDialogs} from "./Dialogs";
import {useDrag} from "./drag";
import {ExtensionImportDialog} from "./ExtensionImportDialog";
import {ImportDialog} from "./ImportDialog";
import {Inspector} from "./Inspector";
import {Sidebar} from "./Sidebar";
import {isFolderKey, useAssetsUi} from "./state";

// Assets: every picture, sound, video and font in the project, filed the way
// authors think (backgrounds, sprites, music, voice...), with bulk import,
// safe renames and moves, and a health check of what Story uses.

const isStory = (path: string) => path.endsWith(".pxstory");

function useScanTriggers() {
  const root = useProject((state) => state.root);
  const revision = useProject((state) => state.revision);
  const storyTexts = useDocumentTextsWhere(isStory);
  useEffect(() => {
    if (useAssetScan.getState().root && useAssetScan.getState().root !== root) useAssetScan.getState().reset();
    void useAssetTags.getState().load();
  }, [root]);
  useEffect(() => {
    const timer = setTimeout(() => void useAssetScan.getState().scan(), useAssetScan.getState().status === "idle" ? 50 : 900);
    return () => clearTimeout(timer);
  }, [root, revision, storyTexts]);
}

// The last reveal handled, kept across mounts so returning to the workspace
// does not replay an old request.
let handledReveal: number | null = null;

function useReveal(model: AssetsModel | null) {
  const reveal = useNav((state) => state.reveal);
  useEffect(() => {
    if (!model || !reveal || reveal.workspace !== "assets" || handledReveal === reveal.nonce) return;
    handledReveal = reveal.nonce;
    const ui = useAssetsUi.getState();
    const target = reveal.path ?? (reveal.item && !libraryCategories.includes(reveal.item as LibraryCategory) ? `${model.root}/${reveal.item.replace(/^\/+/u, "")}` : undefined);
    if (reveal.item && libraryCategories.includes(reveal.item as LibraryCategory)) {
      ui.setCollection({type: "category", category: reveal.item as LibraryCategory});
      return;
    }
    if (reveal.item === "missing" || reveal.item === "unused") {
      ui.setCollection({type: "health", view: reveal.item});
      return;
    }
    if (!target) return;
    const normalized = target.replaceAll("\\", "/");
    const entry = model.library.byPath.get(normalized);
    const rel = relOf(model, normalized);
    if (entry) {
      ui.setCollection({type: "folder", rel: entry.dir});
      ui.expandTo(entry.dir);
      ui.select([entry.path], {scroll: true});
    } else if (model.library.folders.has(rel)) {
      ui.setCollection({type: "folder", rel});
      ui.expandTo(rel);
    }
  }, [model, reveal]);
}

function useCommands(model: AssetsModel | null, searchRef: React.RefObject<HTMLDivElement | null>) {
  const t = useT(messages);
  const ts = useT(studioExtensions);
  const importers = useContributedImporters();
  const selected = useAssetsUi((state) => state.selected);
  const view = useAssetsUi((state) => state.view);
  useRegisterCommands(() => {
    if (!model) return [];
    const group = t("ws.title");
    const keys = () => [...useAssetsUi.getState().selected];
    const files = () => keys().map((key) => model.library.byPath.get(key)).filter((entry) => entry !== undefined);
    const collection = useAssetsUi.getState().collection;
    return [
      {id: "assets.import", title: t("command.import"), icon: Download, shortcut: "mod+i", group,
        run: () => useAssetDialogs.getState().set({importRequest: {files: [], targetFolder: collection.type === "folder" && collection.rel ? collection.rel : undefined}})},
      {id: "assets.newFolder", title: t("action.newFolder"), icon: FolderPlus, shortcut: "mod+shift+n", group,
        run: () => useAssetDialogs.getState().set({newFolder: {parent: useAssetsUi.getState().collection.type === "folder" ? (useAssetsUi.getState().collection as {rel: string}).rel : "Assets"}})},
      {id: "assets.rename", title: t("action.rename"), icon: Pencil, shortcut: "f2", group,
        enabled: () => useAssetsUi.getState().selected.size === 1,
        run: () => useAssetDialogs.getState().set({rename: {key: keys()[0]!}})},
      {id: "assets.moveTo", title: t("action.moveTo"), icon: FolderInput, shortcut: "mod+shift+m", group,
        enabled: () => useAssetsUi.getState().selected.size > 0,
        run: () => useAssetDialogs.getState().set({moveTo: {keys: keys()}})},
      {id: "assets.delete", title: t("action.delete"), icon: Trash2, shortcut: "delete", group,
        enabled: () => useAssetsUi.getState().selected.size > 0,
        run: () => requestDelete(model, keys())},
      {id: "assets.duplicate", title: t("action.duplicate"), icon: CopyPlus, shortcut: "mod+d", group,
        enabled: () => keys().some((key) => !isFolderKey(key)),
        run: () => void duplicateKeys(model, keys())},
      {id: "assets.copySnippet", title: t("action.copySnippet"), icon: ClipboardCopy, shortcut: "mod+shift+c", group,
        enabled: () => files().length > 0,
        run: () => void copyText(files().map((entry) => snippetFor(model, entry)).join("\n"))},
      {id: "assets.toggleView", title: view === "grid" ? t("view.list") : t("view.grid"), icon: LayoutGrid, shortcut: "mod+shift+l", group,
        run: () => useAssetsUi.getState().setView(useAssetsUi.getState().view === "grid" ? "list" : "grid")},
      {id: "assets.search", title: t("command.search"), icon: Search, shortcut: "mod+f", allowInInput: true, group,
        run: () => searchRef.current?.querySelector("input")?.focus()},
      {id: "assets.reveal", title: t("action.reveal"), icon: FolderSearch, group,
        enabled: () => useAssetsUi.getState().selected.size === 1,
        run: () => revealKey(model, keys()[0]!)},
      {id: "assets.catalog", title: t("action.addToCatalog"), icon: BookMarked, group,
        enabled: () => files().length > 0,
        run: () => void addToCatalog(model, files())},
      {id: "assets.roots", title: t("roots.title"), icon: Settings2, group, run: () => useAssetDialogs.getState().set({roots: true})},
      {id: "assets.missing", title: t("health.missing"), icon: CircleAlert, group, run: () => useAssetsUi.getState().setCollection({type: "health", view: "missing"})},
      {id: "assets.rescan", title: t("command.rescan"), icon: RefreshCw, group, run: () => void useAssetScan.getState().scan()},
      ...importers.map((importer) => ({id: `assets.importer.${importer.qualifiedId}`, title: ts("import.add", {name: importer.displayName}), icon: PackagePlus, group,
        run: () => useAssetDialogs.getState().set({extensionImport: {importer: importer.qualifiedId}})})),
    ];
  }, [model, t, ts, view, selected, importers]);
}

function DragGhost() {
  const {active, x, y, label, over} = useDrag();
  const t = useT(messages);
  if (!active) return null;
  return (
    <div className="glass-strong pointer-events-none fixed z-50 flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-foreground" style={{left: x + 14, top: y + 10}}>
      <span className="font-mono tabular-nums">{label}</span>
      <span className="text-muted-foreground">{over !== null ? t("drag.into", {folder: over || "/"}) : t("drag.hint")}</span>
    </div>
  );
}

function DropOverlay({folder}: {folder: string | null}) {
  const t = useT(messages);
  return (
    <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center rounded-lg border-2 border-dashed border-blue/60 bg-blue/[0.06]">
      <div className="glass-strong flex flex-col items-center gap-1.5 rounded-xl px-6 py-4 text-center">
        <Download className="size-5 text-blue" strokeWidth={1.75} />
        <p className="text-sm text-foreground">{folder ? t("drop.into", {folder}) : t("drop.title")}</p>
        <p className="text-sm text-muted-foreground">{t("drop.hint")}</p>
      </div>
    </div>
  );
}

function folderAtPoint(x: number, y: number): string | null {
  const element = document.elementFromPoint(x, y);
  const target = element instanceof HTMLElement ? element.closest<HTMLElement>("[data-drop-folder]") : null;
  return target?.dataset.dropFolder ?? null;
}

export default function AssetsWorkspace() {
  const t = useT(messages);
  const model = useBuildModel();
  const scanStatus = useAssetScan((state) => state.status);
  const scanProgress = useAssetScan((state) => state.progress);
  const importRequest = useAssetDialogs((state) => state.importRequest);
  const extensionImport = useAssetDialogs((state) => state.extensionImport);
  const selected = useAssetsUi((state) => state.selected);
  const searchRef = useRef<HTMLDivElement>(null);
  const [dropping, setDropping] = useState<{folder: string | null} | null>(null);

  useScanTriggers();
  useReveal(model);
  useCommands(model, searchRef);
  useEditHistory(assetsHistory, {
    group: t("ws.title"),
    describe: (path) => (path.endsWith("/.prismatix-studio/assets.json") ? t("history.tags") : undefined),
  });

  // Stop previews when leaving the workspace.
  useEffect(() => () => usePreviewPlayer.getState().stop(), []);

  // Files and folders dropped from the OS (desktop app).
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let alive = true;
    void onFileDrop(
      (paths, position) => {
        const scale = window.devicePixelRatio || 1;
        const folder = folderAtPoint(position.x / scale, position.y / scale);
        setDropping(null);
        if (paths.length > 0) useAssetDialogs.getState().set({importRequest: {files: [], paths, targetFolder: folder ?? undefined}});
      },
      (active) => setDropping(active ? {folder: null} : null),
    ).then((unlisten) => {
      if (alive) dispose = unlisten;
      else unlisten();
    });
    return () => {
      alive = false;
      dispose?.();
    };
  }, []);

  const selectedBytes = model ? [...selected].reduce((sum, key) => sum + (model.library.byPath.get(key)?.size ?? 0), 0) : 0;
  useStatusText(
    model ? (
      <span className="flex items-center gap-3">
        {scanStatus === "scanning" && (
          <span className="flex items-center gap-1"><Loader2 className="size-3 animate-spin" />{t("scan.progress", {done: scanProgress.done, total: scanProgress.total})}</span>
        )}
        {selected.size > 0 && <span>{t("status.selection", {count: selected.size, size: formatBytes(selectedBytes)})}</span>}
      </span>
    ) : null,
    [model, selected, selectedBytes, scanStatus, scanProgress, t],
  );

  const tc = useT(commonMessages);
  const docked = dockedSides(useViewportWidth(), useUiScale((state) => state.scale));
  // Narrow: a new selection opens the inspector over the browser.
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const inspectorRef = useRef<HTMLElement>(null);
  useEffect(() => setInspectorOpen(selected.size > 0), [selected]);
  useFocusTrap(inspectorRef, !docked.right && inspectorOpen && selected.size > 0, () => setInspectorOpen(false));

  if (!model) {
    return (
      <Panel className="flex-1 items-center justify-center">
        <Loader2 className="size-4 animate-spin text-faint-foreground" />
      </Panel>
    );
  }

  const browserDrop = !isTauri();
  const inspectorShown = inspectorOpen && selected.size > 0;
  return (
    <AssetsProvider value={model}>
      <Panel className={docked.left ? "w-[13rem] xl:w-[17.5rem] shrink-0" : "w-[11rem] shrink-0"}>
        <Sidebar />
      </Panel>
      <Panel
        className="relative min-w-0 flex-1"
        onDragOver={browserDrop ? (event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          const folder = folderAtPoint(event.clientX, event.clientY);
          if (dropping?.folder !== folder) setDropping({folder});
        } : undefined}
        onDragLeave={browserDrop ? (event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(null);
        } : undefined}
        onDrop={browserDrop ? (event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          const folder = folderAtPoint(event.clientX, event.clientY);
          setDropping(null);
          void filesFromDataTransfer(event.dataTransfer).then((files) => {
            if (files.length === 0) return;
            useAssetDialogs.getState().set({importRequest: {
              files: files.map((file) => ({rel: file.rel, size: file.file.size, source: {type: "file", file: file.file}})),
              targetFolder: folder ?? undefined,
            }});
          });
        } : undefined}
      >
        <div ref={searchRef} className="contents">
          <Browser />
        </div>
        {dropping && <DropOverlay folder={dropping.folder} />}
        {/* Narrow: the inspector opens over the browser when something is selected; Esc or × closes it (lib/use-width.ts dockedSides). */}
        {!docked.right && inspectorShown && (
          <Panel ref={inspectorRef} role="dialog" aria-label={t("inspector.title")} className="glass-strong absolute top-0 right-0 bottom-0 z-40 w-[min(18.75rem,92%)] shadow-2xl ring-1 ring-white/10">
            <div className="flex shrink-0 justify-end px-1.5 pt-1.5"><IconButton icon={X} label={tc("window.close")} onClick={() => setInspectorOpen(false)} /></div>
            <Inspector />
          </Panel>
        )}
      </Panel>
      {docked.right && (
        <Panel className="w-[16.25rem] xl:w-80 shrink-0">
          <Inspector />
        </Panel>
      )}
      <AssetDialogs />
      {importRequest && <ImportDialog key={JSON.stringify(importRequest.paths ?? importRequest.files.length)} request={importRequest} />}
      {extensionImport && <ExtensionImportDialog key={extensionImport.importer} qualifiedId={extensionImport.importer} picked={extensionImport.picked} />}
      <DragGhost />
    </AssetsProvider>
  );
}

