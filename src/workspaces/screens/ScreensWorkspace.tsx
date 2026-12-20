import {useCallback, useDeferredValue, useEffect, useMemo, useRef, useState} from "react";
import {shownName} from "./layer-label";
import {showError} from "@/components/studio/error-toast";
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter, AlignStartHorizontal,
  AlignStartVertical, AlignVerticalDistributeCenter, ArrowLeft, ArrowRightLeft, ArrowUpRight, CircleAlert, ClipboardPaste, Code2, Copy, Crosshair,
  Database, Eye, Focus, Grid2x2, Group, Layers, LayoutTemplate, Loader2, Lock, Magnet, Maximize, MousePointerClick, PenLine, Play, Plus,
  Library, Paintbrush, PaintbrushVertical, Puzzle, RefreshCw, Ruler, Scissors, Shapes, ShieldAlert, SlidersHorizontal, Trash2, Type, TriangleAlert, Ungroup, Wrench, X, ZoomIn, ZoomOut,
} from "lucide-react";
import {dockedSides, useViewportWidth} from "@/lib/use-width";
import {useUiScale} from "@/lib/ui-scale";
import {useFocusTrap} from "@/lib/focus-trap";
import {common as commonMessages} from "@/lib/i18n/messages/common";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {DiagnosticDetails, diagnosticHeadline, diagnosticHint} from "@/components/studio/diagnostic-text";
import {localeName, useLocale, useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {fs} from "@/lib/host/bridge";
import {imageSize} from "@/lib/cast/host";
import {useRegisterCommands} from "@/lib/commands";
import {useNav} from "@/lib/nav";
import {openLibrary} from "@/components/library/store";
import {onFileDrop} from "@/lib/host/native";
import {useAssetDialogs} from "@/workspaces/assets/actions";
import {usePlay} from "@/lib/play";
import {useEditHistory, useHistoryHandle, type EditHistoryHandle} from "@/lib/project/history";
import {HistoryButtons} from "@/lib/project/history-buttons";
import {basename, useDocument, useProject} from "@/lib/project/store";
import {isRestrictedScreen, uiDataOf, useCompiledScreens, useScreenContract, type ScreenDiagnostic} from "@/lib/screens/client";
import {shownDiagnostics} from "@/lib/project/trust";
import {appBasics} from "@/lib/i18n/messages/app";
import {PausedState} from "@/components/studio/paused-state";
import {screenClipboard, useScreenEditor} from "@/lib/screens/editor";
import {listScreens, packScreens, screenStatus, tsxPathFor, usesAuthoredAnimation, type ScreenEntry, type ScreenStatus} from "@/lib/screens/files";
import {useExtensions} from "@/lib/extensions/discover";
import {newPlaceNode, placeLabel, placeNames, placeOfName, splitSlot, withPlaceContent} from "@/lib/screens/ui-slots";
import {PlacesSection, slotLocale} from "./PlacesSection";
import {placeContentOf, withPlaceLayout} from "./place-layout";
import {generateTsx} from "@/lib/screens/generate";
import {importCanonical} from "@/lib/screens/import";
import {createNode, createPattern, type PatternId} from "@/lib/screens/library";
import {conditionPaths, parseCondition} from "@/lib/screens/conditions";
import {defaultMock, type MockState} from "@/lib/screens/mock";
import {acceptsChildren, cloneWithNewIds, findNode, isStudioDocument, nodeName, nodeSpecs, record, str, walk, type JsonValue, type StudioDocument, type StudioNode} from "@/lib/screens/model";
import {
  addNodes, align, arrange, arrangeable, distribute, duplicate, group, insertionParent, modalPanel, moveBy, remove, setEditorFlags, setProps, topLevel, ungroup,
  type AlignEdge, type Arrange,
} from "@/lib/screens/ops";
import {contentLocale, regenerate, registerScreen, serializeStudio, syncSplashEntry, writeStudioScreen} from "@/lib/screens/project";
import {resolveScene, type Box, type ResolvedScene} from "@/lib/screens/resolve";
import {applyHudState, checkedHudStates, defaultHudState, hudFlags, hudOverlays, isHudScreen, sameHudState, toggleOverlay, type HudState} from "@/lib/screens/hud-states";
import {buildHitTree, type ClickContext} from "@/lib/screens/hit-test";
import {hudChecks, type HudIssue} from "@/lib/screens/hud-checks";
import {layoutChecks, type LayoutIssue} from "@/lib/screens/layout-checks";
import {copyStyle, pasteStyle, styleClipboard} from "@/lib/screens/style-copy";
import {addHudLayer, buildHudLayer, existingHudLayer, type HudLayerKind} from "@/lib/screens/hud-layers";
import {
  bandInsertIndex, bandIssues, derivedRole, isTopLayer, layerRoot, layerSection, putInBand, roleBand, sectionStates, topLayers, type LayerSection,
} from "@/lib/screens/layer-roles";
import {routeConfirmations} from "@/lib/library/pieces";
import {copyLibraryAssets} from "@/components/library/apply";
import {EmptyState, IconButton, IconTile, NewButton, Panel, PanelHeader, Pill, Segmented, ToolbarDivider} from "@/components/studio/primitives";
import {SwitchInput} from "@/components/studio/fields";
import {OpenExternalButton, openExternally} from "@/components/studio/open-external";
import {OverflowItem, OverflowMenu, useToolbarFits} from "@/components/studio/toolbar-overflow";
import {DropdownMenuSeparator} from "@/components/ui/dropdown-menu";
import {Button} from "@/components/ui/button";
import {ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut} from "@/components/ui/context-menu";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {ShortcutKeys} from "@/components/studio/primitives";
import {ConvertDialog, NewScreenDialog, convertWithUndo, screensHistory} from "./Dialogs";
import {InfoTip} from "@/components/studio/info-tip";
import {historyStep} from "@/lib/project/history";
import {customizePackScreen, ejectStock} from "@/lib/screens/project";
import {ejectableStockRoutes, stockRoutes, type StockRoute} from "@/lib/screens/files";
import {diagnosticElement, nodeForElement, nodeNamed, type DiagnosticElement} from "@/lib/screens/diagnostic-element";
import {arrangeCommands} from "./icons";
import {InsertPanel} from "./InsertPanel";
import {Inspector} from "./Inspector";
import {LayersPanel} from "./LayersPanel";
import {StockTextPanel} from "./StockTextPanel";
import {ScreenCanvas, type InsertPayload} from "./ScreenCanvas";
import {EngineOverlay, type EngineState} from "./EngineOverlay";
import {ViewSwitch, engineOnScreen, type ScreenView} from "./ViewSwitch";
import {engineSampleData, engineScreenFallback, engineScreenOf} from "@/lib/screens/engine-sample";
import {SamplePopover, useSampleData} from "./sample-data";
import {RestoreStockButton} from "./RestoreStock";
import {ScreenSource} from "./ScreenSource";
import {elementAt, inPlaceProps, offsetAt, sourceEdits, type Refusal} from "@/lib/screens/jsx-source";
import {dropInsert} from "./drag";
import {ScreenThumbnail} from "./Thumbnail";
import {useCanvasView} from "./view";
import {useProjectFont, type RenderContext} from "./render";
import {AnimationTimeline, MotionPlayer} from "./AnimationTimeline";
import {buildShowTimeline} from "@/lib/screens/motion";
import {usePlaybackContext, useScreenClips} from "./screen-animation";
import {splashEntryFor} from "@/lib/screens/screen-motion";
import {issueText, revealSource} from "./ActionField";
import {actionProblems} from "@/lib/screens/action-catalog";
import {useActionCatalog} from "@/lib/screens/use-action-catalog";
import {HiddenInStateNotice, HudStateBar, hudStateLabel} from "./HudStateBar";
import {FocusBar, clickViewKey, hudModeKeys, hudOverlayKeys} from "./layer-ui";
import {usePieceVariables, useScannedVariables, useVariableSamples} from "./variable-data";
import {variableSampleValues} from "@/lib/variables/sample-values";
import {bindingChecks} from "@/lib/screens/binding-checks";
import {variables as variableWords} from "@/lib/i18n/messages/variables";
import {createVariablePiece, freeSpot, variablePieceIds, type VariablePieceId} from "@/lib/screens/variable-pieces";
import {saveDeclaration} from "@/lib/variables/store";

type LeftTab = "layers" | "insert" | "screens";

const statusTone: Record<ScreenStatus, "blue" | "neutral" | "warning" | "danger"> = {
  studio: "blue", detached: "warning", code: "neutral", canonical: "neutral", missing: "danger",
};

function useScreenEntries() {
  const root = useProject((state) => state.root) ?? "";
  const manifest = useProject((state) => state.manifest);
  const files = useProject((state) => state.files);
  // Screens the project's extensions bring (manifest ui.routes, engine 502af7c0).
  const extensions = useExtensions();
  const packs = useMemo(() => packScreens(extensions), [extensions]);
  // A place's controls are listed by the place's name ("畫面右上角").
  const locale = useLocale((state) => state.locale);
  const entries = useMemo(() => listScreens(root, manifest, files, packs, (slot) => placeLabel(slot, slotLocale(locale), placeNames(manifest))), [root, manifest, files, packs, locale]);
  // The first line of each TSX says whether the Studio owns it.
  const [heads, setHeads] = useState<Record<string, string | null>>({});
  // Hand-written screens using animate/exit/states (the Studio keeps them as code).
  const [animated, setAnimated] = useState<Record<string, boolean>>({});
  const [layouts, setLayouts] = useState<Record<string, StudioDocument | null>>({});
  const revision = useProject((state) => state.revision);
  useEffect(() => {
    const tsx = entries.filter((entry) => entry.exists && /\.[jt]sx$/iu.test(entry.path)).map((entry) => entry.path);
    const studio = entries.filter((entry) => entry.hasStudio).map((entry) => entry.studioPath);
    if (tsx.length + studio.length === 0) return;
    let cancelled = false;
    void fs.readMany([...tsx, ...studio]).then((texts) => {
      if (cancelled) return;
      setHeads(Object.fromEntries(tsx.map((path) => [path, texts[path]?.slice(0, 200) ?? null])));
      setAnimated(Object.fromEntries(tsx.map((path) => [path, usesAuthoredAnimation(texts[path])])));
      setLayouts(Object.fromEntries(studio.map((path) => {
        try {
          const parsed = JSON.parse(texts[path] ?? "null") as unknown;
          return [path, isStudioDocument(parsed) ? parsed : null];
        } catch {
          return [path, null];
        }
      })));
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [entries, revision]);
  const status = useCallback((entry: ScreenEntry): ScreenStatus => screenStatus(entry, /\.[jt]sx$/iu.test(entry.path) ? heads[entry.path] : undefined), [heads]);
  const animatedOf = useCallback((entry: ScreenEntry) => animated[entry.path] === true, [animated]);
  return {entries, status, layouts, animatedOf};
}

/**
 * Undo in Screens: the open layout's own history first (every canvas and
 * inspector edit), then the workspace's (new screens, conversions, routes).
 */
const layoutEditor = {
  canUndo: () => useScreenEditor.getState().editable && useScreenEditor.getState().past.length > 0,
  canRedo: () => useScreenEditor.getState().editable && useScreenEditor.getState().future.length > 0,
  undo: () => {
    if (!layoutEditor.canUndo()) return false;
    useScreenEditor.getState().undo();
    return true;
  },
  redo: () => {
    if (!layoutEditor.canRedo()) return false;
    useScreenEditor.getState().redo();
    return true;
  },
};

const screenViewKey = "prismatix.screens.view";

/**
 * Which picture the canvas shows: the engine's frame (the default; the
 * sketch shows through wherever the engine view cannot draw) or the Studio's
 * sketch. Remembered per computer.
 */
function useScreenViewSetting(): [ScreenView, (view: ScreenView) => void] {
  const [view, setView] = useState<ScreenView>(() => {
    try {
      return localStorage.getItem(screenViewKey) === "sketch" ? "sketch" : "engine";
    } catch {
      return "engine";
    }
  });
  const set = (next: ScreenView) => {
    setView(next);
    try {
      localStorage.setItem(screenViewKey, next);
    } catch {
      // Not remembered; harmless.
    }
  };
  return [view, set];
}

/** The Undo/Redo state for the editor toolbar (layout edits first, then the workspace's). */
function useScreensHistory(): EditHistoryHandle {
  const workspace = useHistoryHandle(screensHistory);
  useScreenEditor((state) => `${state.editable}|${state.past.length}|${state.future.length}`);
  return {
    canUndo: layoutEditor.canUndo() || workspace.canUndo,
    canRedo: layoutEditor.canRedo() || workspace.canRedo,
    undoLabel: layoutEditor.canUndo() ? null : workspace.undoLabel,
    redoLabel: layoutEditor.canRedo() ? null : workspace.redoLabel,
    undo: () => layoutEditor.undo() || workspace.undo(),
    redo: () => layoutEditor.redo() || workspace.redo(),
  };
}

const imageFile = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/iu;

/**
 * Files dropped from the OS onto the canvas. Images already in the project go
 * straight onto the screen at the drop point; anything from outside goes
 * through the import dialog first, and the images it brings in land where
 * they were dropped, at their own size.
 */
function useFileDropOnCanvas() {
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let alive = true;
    void onFileDrop((paths, position) => {
      if (paths.length === 0) return;
      const ratio = window.devicePixelRatio || 1;
      const x = position.x / ratio;
      const y = position.y / ratio;
      const root = useProject.getState().root ?? "";
      const within = (path: string) => path.toLowerCase().startsWith(`${root.toLowerCase()}/`);
      const place = (absolute: string[]) => {
        absolute.filter((path) => imageFile.test(path) && within(path)).forEach((path, order) => {
          dropInsert({kind: "image", path: path.slice(root.length + 1)}, x + order * 24, y + order * 24);
        });
      };
      if (paths.every(within)) place(paths);
      else useAssetDialogs.getState().set({importRequest: {files: [], paths, onImported: place}});
    }).then((unlisten) => {
      if (alive) dispose = unlisten;
      else unlisten();
    });
    return () => {
      alive = false;
      dispose?.();
    };
  }, []);
}

/** Bindings the engine leaves out with a warning instead of stopping: list items' (PXUISTUDIO) and other controls' (PXUI). */
const leftOutCodes = new Set(["PXUISTUDIO2146", "PXUISTUDIO2147", "PXUI2117", "PXUI2118", "PXUI2119"]);

export default function ScreensWorkspace() {
  const t = useT(screens);
  useEditHistory(screensHistory, {group: t("cmd.group"), editor: layoutEditor});
  useFileDropOnCanvas();
  const root = useProject((state) => state.root) ?? "";
  const {entries, status, layouts, animatedOf} = useScreenEntries();
  const [activeKey, setActiveKey] = useState<string | null>(() => {
    try {
      return localStorage.getItem(`prismatix.screens.active:${root}`);
    } catch {
      return null;
    }
  });
  const [creating, setCreating] = useState(false);
  const [converting, setConverting] = useState<ScreenEntry | null>(null);
  // An extension's own screen is never opened to edit in place (its files are the package's): Customize a copy.
  const active = entries.find((entry) => entry.key === activeKey && !entry.pack) ?? null;
  const loadContract = useScreenContract((state) => state.load);

  useEffect(() => {
    if (root) void loadContract(root);
  }, [root, loadContract]);

  const open = useCallback((key: string | null) => {
    setActiveKey(key);
    try {
      if (key) localStorage.setItem(`prismatix.screens.active:${root}`, key);
      else localStorage.removeItem(`prismatix.screens.active:${root}`);
    } catch {
      // A convenience only.
    }
  }, [root]);

  // Other workspaces can ask to show a screen (by route, or a file and line).
  const reveal = useNav((state) => state.reveal);
  const [revealLine, setRevealLine] = useState<{line?: number; element?: {name?: string; index?: number}; nonce: number} | null>(null);
  // A screen made a moment ago (a new extension's) joins the list after the files do: the request waits for it.
  const revealed = useRef<number | null>(null);
  useEffect(() => {
    if (!reveal || reveal.workspace !== "screens" || revealed.current === reveal.nonce) return;
    // A card of the screens home (`home:<test id>`): a new extension's screen or the place it fills.
    if (reveal.item?.startsWith("home:")) {
      const testId = reveal.item.slice(5);
      open(null);
      revealed.current = reveal.nonce;
      // The card shows once the home has drawn the new extension (a few frames after its files).
      let tries = 0;
      const find = () => {
        const card = document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(testId)}"]`);
        if (card) card.scrollIntoView({block: "center", behavior: "smooth"});
        else if ((tries += 1) < 40) setTimeout(find, 100);
      };
      find();
      return;
    }
    const entry = entries.find((item) => (reveal.item && (item.key === reveal.item || item.route === reveal.item)) ||
      (reveal.path && (item.path === reveal.path || item.studioPath === reveal.path || tsxPathFor(item.path) === tsxPathFor(reveal.path))));
    if (entry) {
      revealed.current = reveal.nonce;
      open(entry.key);
      if (reveal.line || reveal.element?.name || reveal.element?.index !== undefined)
        setRevealLine({...(reveal.line ? {line: reveal.line} : {}), ...(reveal.element ? {element: reveal.element} : {}), nonce: reveal.nonce});
    }
  }, [reveal, entries]); // eslint-disable-line react-hooks/exhaustive-deps

  const onCreated = useCallback((path: string, convert: boolean) => {
    void useProject.getState().reload().then(async () => {
      const state = useProject.getState();
      const created = listScreens(state.root!, state.manifest, state.files).find((entry) => entry.path === path);
      if (!created) return;
      if (convert) {
        try {
          await convertWithUndo(created, t("history.converted", {name: created.route ?? created.label}));
        } catch (error) {
          showError(t("convert.failed"), error);
        }
      }
      open(created.key);
      toast.success(t("new.created", {file: basename(path)}));
      void useProject.getState().validate();
    });
  }, [open, t]);

  return (
    <>
      {active ? (
        <ScreenEditorView
          key={active.key}
          entry={active}
          entries={entries}
          layouts={layouts}
          status={status(active)}
          statusOf={status}
          animated={animatedOf(active)}
          onOpen={open}
          onNew={() => setCreating(true)}
          onConvert={() => setConverting(active)}
          revealLine={revealLine}
        />
      ) : (
        <ScreensHome entries={entries} status={status} layouts={layouts} onOpen={open} onNew={() => setCreating(true)} onCreated={onCreated} />
      )}
      {creating && <NewScreenDialog onClose={() => setCreating(false)} onCreated={onCreated} />}
      {converting && <ConvertDialog entry={converting} animated={animatedOf(converting)} onClose={() => setConverting(null)} onConverted={() => setActiveKey(converting.key)} />}
    </>
  );
}

// The screens list ------------------------------------------------------------------

function StatusPill({status}: {status: ScreenStatus}) {
  const t = useT(screens);
  return <Pill tone={statusTone[status]}>{t(`status.${status}`)}</Pill>;
}

function EntryThumbnail({entry, status, layout}: {entry: ScreenEntry; status: ScreenStatus; layout: StudioDocument | null | undefined}) {
  const tp = useT(appBasics);
  const root = useProject((state) => state.root) ?? "";
  const revision = useProject((state) => state.revision);
  const compiled = useCompiledScreens((state) => state.entries[entry.path]);
  const compile = useCompiledScreens((state) => state.compile);
  const needsCompile = status !== "studio" && status !== "missing";
  useEffect(() => {
    if (needsCompile) void compile(root, entry.path, revision);
  }, [needsCompile, root, entry.path, revision, compile]);
  const doc = useMemo(() => {
    if (status === "studio" && layout) return layout;
    const document = compiled?.result?.document;
    return document ? importCanonical(document).document : null;
  }, [status, layout, compiled]);
  if (doc) return <ScreenThumbnail doc={doc} />;
  // Not trusted: drawn once it is (the screen opens on the paused line), not a broken screen.
  const paused = !compiled?.loading && isRestrictedScreen(compiled?.result);
  return (
    <div className="checker flex aspect-video w-full items-center justify-center" title={paused ? tp("restricted.screen") : undefined}>
      {compiled?.loading ? <Loader2 className="size-4 animate-spin text-faint-foreground" />
        : paused ? <ShieldAlert className="size-4 text-faint-foreground" strokeWidth={1.75} />
        : <TriangleAlert className="size-4 text-faint-foreground" strokeWidth={1.75} />}
    </div>
  );
}

/** A built-in screen the project does not have yet: one click makes it the project's own (`prismatix eject ui <route>`). */
function BuiltinCard({route, onCreated}: {route: StockRoute; onCreated(path: string, convert: boolean): void}) {
  const t = useT(screens);
  const [busy, setBusy] = useState(false);
  const customize = async () => {
    setBusy(true);
    try {
      const result = await historyStep(screensHistory, t("history.created", {route}), () => ejectStock(route));
      if (result.error) throw new Error(result.error);
      onCreated(result.path, true);
    } catch (failure) {
      showError(t("convert.failed"), failure);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card flex flex-col overflow-hidden rounded-lg">
      <div className="flex h-12 w-full items-center gap-2.5 border-b border-edge px-3">
        <IconTile icon={LayoutTemplate} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm leading-[1.125rem] font-semibold tracking-[-0.01em] text-foreground">{t(`stock.${route}` as "stock.title")}</span>
          <span className="block truncate font-mono text-xs leading-[0.875rem] text-faint-foreground">{route}</span>
        </span>
        <Pill>{t("home.builtin.pill")}</Pill>
      </div>
      <div className="flex items-center justify-center p-3">
        {ejectableStockRoutes.includes(route) ? (
          <Button size="sm" variant="secondary" className="w-full" disabled={busy} onClick={() => void customize()}>
            {busy ? <Loader2 className="animate-spin" /> : <PenLine />}
            {busy ? t("home.customizing") : t("home.customize")}
          </Button>
        ) : (
          // The Licenses screen reads the game's Notices/ folder; it is the Player's own and opens from the title and settings.
          <span className="flex h-8 w-full items-center gap-1 text-sm text-muted-foreground">
            {t("stock.licenses.note")}
            <InfoTip label={t("stock.licenses")}>{t("stock.licenses.hint")}</InfoTip>
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * A screen an installed extension brings (Map select's map): drawn as the
 * extension ships it, never edited in place (its files are the package's);
 * Customize a copy makes it the project's own for the same route.
 */
function PackScreenCard({entry, status, onCreated}: {entry: ScreenEntry; status: ScreenStatus; onCreated(path: string, convert: boolean): void}) {
  const t = useT(screens);
  const [busy, setBusy] = useState(false);
  const customize = async () => {
    setBusy(true);
    try {
      const path = await historyStep(screensHistory, t("history.packCopied", {route: entry.route ?? entry.label}), () => customizePackScreen(entry));
      onCreated(path, true);
    } catch (failure) {
      showError(t("convert.failed"), failure);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card flex flex-col overflow-hidden rounded-lg" data-testid={`pack-screen-${entry.route}`}>
      <div className="flex h-12 w-full items-center gap-2.5 border-b border-edge px-3">
        <IconTile icon={Puzzle} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm leading-[1.125rem] font-semibold tracking-[-0.01em] text-foreground">{entry.route}</span>
          <span className="block truncate font-mono text-xs leading-[0.875rem] text-faint-foreground" title={entry.source}>{t("home.packs.from", {id: entry.pack?.id ?? ""})}</span>
        </span>
        <Pill>{t("home.packs.pill")}</Pill>
      </div>
      <div className="w-full overflow-hidden bg-black">
        {entry.exists ? <EntryThumbnail entry={entry} status={status} layout={undefined} /> : <div className="checker aspect-video" />}
      </div>
      <div className="flex items-center justify-center p-3">
        <Button size="sm" variant="secondary" className="w-full" disabled={busy || !entry.exists} onClick={() => void customize()}>
          {busy ? <Loader2 className="animate-spin" /> : <PenLine />}
          {busy ? t("home.customizing") : t("home.packs.customize")}
        </Button>
      </div>
    </div>
  );
}

function ScreensHome({entries, status, layouts, onOpen, onNew, onCreated}: {
  entries: ScreenEntry[];
  status(entry: ScreenEntry): ScreenStatus;
  layouts: Record<string, StudioDocument | null>;
  onOpen(key: string): void;
  onNew(): void;
  onCreated(path: string, convert: boolean): void;
}) {
  const t = useT(screens);
  const manifest = useProject((state) => state.manifest);
  const registered = Object.keys(manifest?.uiEntryPoints ?? {});
  const builtin = stockRoutes.filter((route) => !registered.includes(route));
  // None while checks are paused (not trusted): no count from before.
  const diagnostics = useProject((state) => shownDiagnostics(state));
  const routes = entries.filter((entry) => entry.route && !entry.pack);
  const packs = entries.filter((entry) => entry.pack);
  const components = entries.filter((entry) => entry.component);
  // Startup screens play through player.splashes, without a route.
  const startup = entries.filter((entry) => entry.startup && !entry.route && !entry.component);
  const others = entries.filter((entry) => !entry.registered);
  const card = (entry: ScreenEntry) => {
    const state = status(entry);
    const problems = diagnostics.filter((item) => item.file === entry.path || item.file === tsxPathFor(entry.path));
    const errors = problems.filter((item) => item.severity === "error").length;
    return (
      <button
        key={entry.key}
        type="button"
        onClick={() => onOpen(entry.key)}
        className="card group flex flex-col overflow-hidden rounded-lg text-left transition-[border-color,background-color] duration-150 hover:border-edge-hover"
      >
        <div className="flex h-12 w-full items-center gap-2.5 border-b border-edge px-3">
          <IconTile icon={entry.component ? Puzzle : LayoutTemplate} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm leading-[1.125rem] font-semibold tracking-[-0.01em] text-foreground">{entry.route ? t(`stock.${entry.route}` as "stock.title") === `stock.${entry.route}` ? entry.label : t(`stock.${entry.route}` as "stock.title") : entry.label}</span>
            <span className="block truncate font-mono text-xs leading-[0.875rem] text-faint-foreground">{entry.route ?? entry.source}</span>
          </span>
          <StatusPill status={state} />
        </div>
        <div className="w-full overflow-hidden bg-black">
          {entry.exists ? <EntryThumbnail entry={entry} status={state} layout={withPlaceLayout(layouts[entry.studioPath], entry.route, entries, layouts)} /> : <div className="checker aspect-video" />}
        </div>
        {problems.length > 0 && (
          <div className="flex h-9 w-full items-center gap-2 border-t border-edge bg-surface px-3 text-xs text-faint-foreground">
            {errors > 0 && <Pill tone="danger"><CircleAlert className="size-3" />{errors}</Pill>}
            {errors === 0 && problems.length > 0 && <Pill tone="warning"><TriangleAlert className="size-3" />{problems.length}</Pill>}
          </div>
        )}
      </button>
    );
  };
  return (
    <Panel className="flex-1">
      <PanelHeader title={t("home.title")} icon={LayoutTemplate} subtitle={t("home.count", {count: entries.length})}>
        <Button size="sm" variant="ghost" className="h-7 gap-1.5 text-sm" onClick={() => openLibrary({category: "sets"})}>
          <Library className="size-3.5" strokeWidth={1.75} />{t("library.screens")}
        </Button>
        <NewButton onClick={onNew}>{t("home.new")}</NewButton>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {entries.length === 0 ? (
          <EmptyState icon={LayoutTemplate} title={t("home.emptyTitle")} description={t("home.emptyBody")}>
            <Button size="sm" onClick={onNew}><Plus />{t("home.new")}</Button>
            <Button size="sm" variant="secondary" onClick={() => openLibrary({category: "sets"})}><Library />{t("library.screens")}</Button>
          </EmptyState>
        ) : (
          <div className="mx-auto max-w-6xl space-y-8 px-6 py-6">
            {routes.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center gap-1">
                  <h2 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{t("home.routes")}</h2>
                  <InfoTip label={t("home.routes")}>{t("home.intro")}</InfoTip>
                </div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] items-start gap-3">{routes.map(card)}</div>
              </section>
            )}
            <PlacesSection entries={entries} status={status} layouts={layouts} onOpen={onOpen} />
            {builtin.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center gap-1">
                  <h2 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{t("home.builtin")}</h2>
                  <InfoTip label={t("home.builtin")}>{t("home.builtin.hint")}</InfoTip>
                  {/* The built-in screens' words, per language: the default and the project's own version. */}
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button size="sm" variant="ghost" className="ml-auto"><Type />{t("tab.text")}</Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="glass-strong flex h-[min(32rem,70vh)] w-80 flex-col border-white/10 p-0">
                      <StockTextPanel />
                    </PopoverContent>
                  </Popover>
                </div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] items-start gap-3">
                  {builtin.map((route) => <BuiltinCard key={route} route={route} onCreated={onCreated} />)}
                </div>
              </section>
            )}
            {packs.length > 0 && (
              <section className="space-y-3" data-testid="pack-screens">
                <div className="flex items-center gap-1">
                  <h2 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{t("home.packs")}</h2>
                  <InfoTip label={t("home.packs")}>{t("home.packs.hint")}</InfoTip>
                </div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] items-start gap-3">
                  {packs.map((entry) => <PackScreenCard key={entry.key} entry={entry} status={status(entry)} onCreated={onCreated} />)}
                </div>
              </section>
            )}
            {startup.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{t("home.startup")}</h2>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] items-start gap-3">{startup.map(card)}</div>
              </section>
            )}
            {components.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{t("home.components")}</h2>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] items-start gap-3">{components.map(card)}</div>
              </section>
            )}
            {others.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{t("home.unregistered")}</h2>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] items-start gap-3">{others.map(card)}</div>
              </section>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}

function ScreenList({entries, status, active, onOpen, onNew}: {entries: ScreenEntry[]; status(entry: ScreenEntry): ScreenStatus; active: string; onOpen(key: string): void; onNew(): void}) {
  const t = useT(screens);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-1">
        {entries.map((entry) => (
          <button
            key={entry.key}
            type="button"
            onClick={() => onOpen(entry.key)}
            className={cn("flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors", entry.key === active ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground")}
          >
            <LayoutTemplate className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
            {/* A stock screen by its name, as on the home cards (not its route id). */}
            <span className="min-w-0 flex-1 truncate">{entry.route && t(`stock.${entry.route}` as "stock.title") !== `stock.${entry.route}` ? t(`stock.${entry.route}` as "stock.title") : entry.label}</span>
            <span className={cn("size-1.5 shrink-0 rounded-full", {studio: "bg-success", detached: "bg-warning", code: "bg-white/30", canonical: "bg-white/30", missing: "bg-danger"}[status(entry)])} title={t(`status.${status(entry)}`)} />
          </button>
        ))}
      </div>
      <div className="hairline-t p-2">
        <NewButton className="w-full" onClick={onNew}>{t("home.new")}</NewButton>
      </div>
    </div>
  );
}

// The editor ----------------------------------------------------------------------------

const easeKeys = ["left", "hcenter", "right", "top", "vcenter", "bottom"] as const;

function measureText(text: string, fontSize: number) {
  const canvas = measureText as unknown as {canvas?: HTMLCanvasElement};
  canvas.canvas ??= document.createElement("canvas");
  const context = canvas.canvas.getContext("2d")!;
  context.font = `${fontSize}px "Noto Sans TC", "Microsoft JhengHei UI", sans-serif`;
  const lines = text.split("\n");
  return {w: Math.max(...lines.map((line) => context.measureText(line).width)) + 4, h: lines.length * fontSize * 1.35};
}

function ScreenEditorView({entry, entries, layouts, status, statusOf, animated, onOpen, onNew, onConvert, revealLine}: {
  entry: ScreenEntry;
  entries: ScreenEntry[];
  /** Every Studio layout of the project, by path: the place controls drawn on their host, and a place's host behind it. */
  layouts: Record<string, StudioDocument | null>;
  status: ScreenStatus;
  statusOf(entry: ScreenEntry): ScreenStatus;
  /** A hand-written screen using animate/exit/states: kept as code. */
  animated: boolean;
  onOpen(key: string | null): void;
  onNew(): void;
  onConvert(): void;
  revealLine: {line?: number; element?: {name?: string; index?: number}; nonce: number} | null;
}) {
  const t = useT(screens);
  const tv = useT(variableWords);
  const ta = useT(appBasics);
  const locale = useLocale((state) => state.locale);
  const root = useProject((state) => state.root) ?? "";
  const manifest = useProject((state) => state.manifest);
  const revision = useProject((state) => state.revision);
  const projectDiagnostics = useProject((state) => shownDiagnostics(state));
  const contract = useScreenContract((state) => state.contract);
  const editor = useScreenEditor();
  const {doc, editable, selection, settings} = editor;
  const history = useScreensHistory();
  const [left, setLeft] = useState<LeftTab>("layers");
  const [screenView, setScreenView] = useScreenViewSetting();
  const [engineState, setEngineState] = useState<EngineState | null>(null);
  const trusted = useProject((state) => state.codeTrust === "trusted");
  // A button state is previewed in the sketch only (the engine draws the normal state).
  const statePreview = settings.interaction !== "none";
  const engineShown = status !== "missing" && engineOnScreen(screenView, engineState, trusted, statePreview);
  const tsxPath = tsxPathFor(entry.path);
  const owned = status === "studio";
  // Timers and compiles finish after renders; they must see the screen's status now.
  const ownedRef = useRef(owned);
  ownedRef.current = owned;
  const studioDocument = useDocument(owned ? entry.studioPath : null);
  // How the Player shows this screen (a startup screen or not), for its own animations.
  const sources = [entry.source, tsxPath.startsWith(`${root}/`) ? tsxPath.slice(root.length + 1) : tsxPath];
  const playback = usePlaybackContext(sources);
  // A startup screen's sound (player.splashes `audio` after `audioDelay`): the preview plays it as the Player does.
  const splashSettings = useProject((state) => state.manifest?.settings) as Record<string, unknown> | undefined;
  const startupSound = useMemo(() => {
    const found = splashEntryFor(splashSettings, sources)?.entry;
    if (typeof found?.audio !== "string" || !found.audio) return null;
    const at = typeof found.audioDelay === "number" && found.audioDelay > 0 ? found.audioDelay : 0;
    return {at, sound: {path: found.audio, volume: 1, delay: 0}};
  }, [splashSettings, sources.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastWritten = useRef<string | null>(null);
  const [drift, setDrift] = useState(false);
  const [compileState, setCompileState] = useState<{loading: boolean; diagnostics: ScreenDiagnostic[]; sources: Record<number, {line: number}>; indexOf: Map<string, number>; byIndex: Map<number, string>}>({loading: false, diagnostics: [], sources: {}, indexOf: new Map(), byIndex: new Map()});
  const compile = useCompiledScreens((state) => state.compile);
  // A hand-written TSX screen is edited in place: each change is written into its file (lib/screens/jsx-source.ts).
  const inPlace = status === "code" && /\.(?:tsx|jsx)$/iu.test(entry.path);
  const inPlaceRef = useRef(inPlace);
  inPlaceRef.current = inPlace;
  /** The compiled tree the file's text stands for, and that text: edits are written relative to them. */
  const committed = useRef<StudioDocument | null>(null);
  const compiledText = useRef<string | null>(null);
  const takeCompiled = useCallback((document: StudioDocument) => {
    committed.current = document;
    const loaded = useProject.getState().documents[entry.path];
    compiledText.current = loaded ? loaded.saved : null;
    if (!loaded) void fs.read(entry.path).then((text) => {
      if (committed.current === document) compiledText.current = text;
    }).catch(() => undefined);
  }, [entry.path]);
  // 原始碼 beside the canvas.
  const [sourceOpen, setSourceOpen] = useState(false);
  const [sourceGoto, setSourceGoto] = useState<{line: number; nonce: number; focus?: boolean} | null>(null);
  const fromSource = useRef(false);
  // The canvas gets narrower or wider: the screen is fitted to it again.
  const refit = useRef(false);
  useEffect(() => {
    refit.current = true;
  }, [sourceOpen]);
  const viewportWidth = useCanvasView((state) => state.viewport.w);
  useEffect(() => {
    if (!refit.current || viewportWidth < 50) return;
    refit.current = false;
    useCanvasView.getState().fit();
  }, [viewportWidth]);
  const showSource = useCallback((line?: number) => {
    setSourceOpen(true);
    if (line) setSourceGoto({line, nonce: Date.now(), focus: true});
  }, []);

  // Load the screen: the Studio layout, or the compiled tree of a hand-written one.
  useEffect(() => {
    let cancelled = false;
    const store = useScreenEditor.getState();
    if (owned) {
      void useProject.getState().loadText(entry.studioPath).then(async (text) => {
        if (cancelled) return;
        try {
          const parsed = JSON.parse(text) as unknown;
          if (!isStudioDocument(parsed)) throw new Error("format");
          lastWritten.current = text;
          store.load(entry.path, parsed, true);
          // The TSX must still be what the layout generates; otherwise someone edited it.
          const current = await fs.read(tsxPath).catch(() => null);
          const generated = generateTsx(parsed, basename(entry.studioPath)).text;
          if (!cancelled) setDrift(current !== null && current.replaceAll("\r\n", "\n") !== generated);
        } catch {
          store.load(entry.path, null, false);
          toast.error(t("editor.badLayout"));
        }
      });
    } else if (status !== "missing") {
      store.load(entry.path, null, false);
      setCompileState((state) => ({...state, loading: true}));
      void compile(root, entry.path, revision, true).then((result) => {
        if (cancelled || ownedRef.current) return;
        if (result?.document) {
          const imported = importCanonical(result.document, {seeds: result.seeds, documentIdentity: result.documentIdentity, stableStudioIds: true});
          takeCompiled(imported.document);
          store.load(entry.path, imported.document, inPlaceRef.current);
          setCompileState({loading: false, diagnostics: result.diagnostics, sources: result.sources, indexOf: imported.indexOf, byIndex: imported.byIndex});
        } else setCompileState({loading: false, diagnostics: result?.diagnostics ?? [], sources: {}, indexOf: new Map(), byIndex: new Map()});
      });
    } else store.load(entry.path, null, false);
    return () => {
      cancelled = true;
    };
  }, [entry.path, entry.studioPath, owned, status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hand-written screens follow their file: recompile when the project changes.
  useEffect(() => {
    if (owned || status === "missing") return;
    const timer = setTimeout(() => {
      if (ownedRef.current) return;
      void compile(root, entry.path, revision).then((result) => {
        // Converted to a Studio layout meanwhile: the layout is the truth now.
        if (ownedRef.current) return;
        if (!result?.document) {
          if (result) setCompileState((state) => ({...state, diagnostics: result.diagnostics}));
          return;
        }
        const imported = importCanonical(result.document, {seeds: result.seeds, documentIdentity: result.documentIdentity, stableStudioIds: true});
        // A drag in progress keeps its own picture; the file's next compile catches up.
        if (useScreenEditor.getState().gesture) return;
        takeCompiled(imported.document);
        useScreenEditor.getState().load(entry.path, imported.document, inPlaceRef.current);
        setCompileState({loading: false, diagnostics: result.diagnostics, sources: result.sources, indexOf: imported.indexOf, byIndex: imported.byIndex});
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [revision]); // eslint-disable-line react-hooks/exhaustive-deps

  // The project check's findings on this screen are from before its file last changed: check again, so a fixed
  // problem leaves the list without reopening the project. Once per change (the check's time passes the file's).
  const fileTime = useProject((state) => Math.max(0, ...[tsxPath, entry.path].flatMap((path) =>
    [state.files.find((file) => file.path === path)?.mtime ?? 0, state.documents[path]?.mtime ?? 0])));
  const checkedAt = useProject((state) => state.validation.at);
  const checkRunning = useProject((state) => state.validation.state === "running");
  const checkedHere = useProject((state) => shownDiagnostics(state).some((item) => item.file === tsxPath || item.file === entry.path));
  useEffect(() => {
    if (!checkedHere || checkRunning || checkedAt === null || fileTime <= checkedAt) return;
    const timer = setTimeout(() => void useProject.getState().validate(), 1500);
    return () => clearTimeout(timer);
  }, [checkedHere, checkRunning, checkedAt, fileTime]);

  // Edits are saved: the layout and its generated TSX, through the project store.
  const editorRevision = useScreenEditor((state) => state.revision);
  const firstRevision = useRef(editorRevision);
  useEffect(() => {
    if (!owned && inPlace && doc && editable && editorRevision !== firstRevision.current && !useScreenEditor.getState().gesture) {
      writeInPlace(doc);
      return;
    }
    if (!owned || !doc || !editable || editorRevision === firstRevision.current) return;
    if (useScreenEditor.getState().gesture) return;
    // The layout editor keeps its own undo for these writes.
    const written = writeStudioScreen(entry.studioPath, doc, {history: false});
    lastWritten.current = written.studio;
    setDrift(false);
    // A startup screen's entry names the enter/exit states the layout has (undo included).
    void syncSplashEntry(doc, sources);
  }, [editorRevision]); // eslint-disable-line react-hooks/exhaustive-deps

  // The layout file changed outside the Studio (VS Code, git): take it in.
  useEffect(() => {
    const text = studioDocument?.text;
    if (!owned || text === undefined || text === lastWritten.current) return;
    try {
      const parsed = JSON.parse(text) as unknown;
      if (!isStudioDocument(parsed)) return;
      lastWritten.current = text;
      const store = useScreenEditor.getState();
      if (store.doc && serializeStudio(store.doc) !== text) store.external(parsed);
    } catch {
      // Half-written JSON: wait for the next change.
    }
  }, [studioDocument?.text, owned]);

  // Preview data.
  const uiData = useMemo(() => uiDataOf(manifest?.settings as Record<string, unknown> | undefined), [manifest?.settings]);
  const mockOverrides = useScreenEditor((state) => state.mockOverrides);
  // A HUD previews one of the Player's states (remembered per screen for the session).
  const hud = useMemo(() => !!doc && isHudScreen(doc, entry.route), [doc, entry.route]);
  const gameplay = entry.route === "hud" || (!entry.route && hud);
  const hudState = useScreenEditor((state) => state.hudStates[entry.path]) ?? defaultHudState;
  // Sample data in the game's language (the project's, not the Studio's), as the author chose it.
  const sampleData = useSampleData();
  const sampleLanguage = sampleData.language;
  // The Story's variables at their starting values (and the screen's texts with variables in them).
  const variableData = useVariableSamples(sampleLanguage);
  const scannedVariables = useScannedVariables();
  const variableChoice = useScreenEditor((state) => state.sample.variables);
  const engineVariables = useMemo(() => variableSampleValues(scannedVariables, variableChoice), [scannedVariables, variableChoice]);
  const baseMock = useMemo(() => defaultMock(sampleLanguage, {...variableData, ...uiData}, sampleData.options), [sampleLanguage, uiData, variableData, sampleData.options]);
  // Locale strings for textKey: the chosen language's own, else the default locale's.
  const textStrings = useMemo(() => (Object.keys(sampleData.strings).length > 0 ? sampleData.strings : contract.strings), [sampleData.strings, contract.strings]);
  // The sample data in the state being previewed: what the sketch draws in 範例資料, and what the engine view always shows.
  const sampleMock = useMemo<MockState>(() => {
    // The state follows the author's sample data (a sample plate shows its plate).
    const sample = {...baseMock, values: {...baseMock.values, ...mockOverrides}};
    const base = hud ? applyHudState(sample, hudState, sampleLanguage) : sample;
    return {...base, values: {...base.values, ...mockOverrides}};
  }, [baseMock, hud, hudState, sampleLanguage, mockOverrides]);
  const mock = settings.preview === "data" ? sampleMock : null;
  // The engine view: this screen of the Player, on the same sample data, in the sample language.
  const engineScreen = useMemo(() => engineScreenOf(entry.route, hud ? hudState : null), [entry.route, hud, hudState]);
  const engineFallback = useMemo(() => engineScreenFallback(entry.route, hud ? hudState : null), [entry.route, hud, hudState]);
  const engineSample = useMemo(() => engineSampleData(sampleMock, {locale: sampleLanguage, languages: sampleData.languages, nvl: hud ? hudState.mode === "nvl" : undefined,
    variables: engineVariables}), [sampleMock, sampleLanguage, sampleData.languages, hud, hudState.mode, engineVariables]);
  const hudHidden = hud && settings.preview === "data" && hudState.overlays.includes("hidden");
  // The project's controls in this screen's places (uiSlots), drawn where the game puts them.
  const placeContent = useMemo(() => placeContentOf(entries, layouts, entry.route), [entries, layouts, entry.route]);
  // A place's own screen: its host screen behind it, the place where its controls go.
  const placeHost = useMemo(() => {
    const parts = entry.slot ? splitSlot(entry.slot) : null;
    if (!parts) return null;
    const host = entries.find((item) => item.route === parts.route && !item.pack && item.hasStudio);
    const hostDoc = host ? layouts[host.studioPath] : null;
    if (!hostDoc) return null;
    const others = placeContentOf(entries, layouts, parts.route).filter((content) => content.slot !== entry.slot || content.key !== entry.key);
    const hostScene = resolveScene(withPlaceContent(hostDoc, parts.route, others), {mock, strings: textStrings, measure: measureText});
    const place = hostScene.boxes.find((box) => !box.ghost && placeOfName(box.node.props.name) === parts.place);
    return place ? {scene: hostScene, at: place.rect} : null;
  }, [entry.slot, entry.key, entries, layouts, mock, textStrings]);
  const scene = useMemo(() => {
    if (!doc) return null;
    const resolved = resolveScene(placeContent.length > 0 ? withPlaceContent(doc, entry.route, placeContent) : doc, {mock, strings: textStrings, measure: measureText});
    // The player hid the HUD: nothing of it is drawn.
    if (hudHidden) for (const box of resolved.boxes) box.shown = false;
    return resolved;
  }, [doc, mock, textStrings, hudHidden, placeContent, entry.route]);
  const pickHudState = useCallback((next: HudState) => {
    const store = useScreenEditor.getState();
    store.setHudState(entry.path, next);
    if (store.settings.preview !== "data") store.setSettings({preview: "data"});
  }, [entry.path]);
  // Where clicks go, in the previewed state.
  const clickView = useScreenEditor((state) => state.clickView);
  const clickContext = useMemo<ClickContext>(() => ({gameplay, ...(hud ? hudFlags(hudState) : {})}), [gameplay, hud, hudState]);
  const clicks = useMemo(() => (clickView && scene && mock ? {tree: buildHitTree(scene, {mock, route: entry.route}), context: clickContext} : null),
    [clickView, scene, mock, entry.route, clickContext]);
  const toggleClickView = () => {
    const store = useScreenEditor.getState();
    if (!store.clickView && store.settings.preview !== "data") store.setSettings({preview: "data"});
    store.setClickView(!store.clickView);
  };
  // The selected layer is not on screen in this state: where would it be?
  const hiddenSelection = useMemo(() => {
    if (!hud || !doc || !scene || settings.preview !== "data" || selection.length !== 1) return null;
    const box = scene.byId.get(selection[0]!);
    if (!box || box.shown || box.editorHidden) return null;
    // The notice plate: the Player slides it in for a [notice], a new chapter or song, in any state.
    for (let cursor: typeof box | undefined = box; cursor; cursor = cursor.parentId ? scene.byId.get(cursor.parentId) : undefined)
      if (layerSection(cursor.node, doc) === "notice") return {name: shownName(box.node), showing: null, bySample: false, byPlayer: true};
    const candidates = [hudState, ...checkedHudStates, {mode: "adv", overlays: ["choices", "confirm"]} as HudState];
    const showing = candidates.find((state) => !state.overlays.includes("hidden") && !sameHudState(state, hudState) &&
      resolveScene(doc, {mock: applyHudState(baseMock, state, sampleLanguage), strings: textStrings, measure: measureText}).byId.get(box.id)?.shown) ?? null;
    // Hidden by a condition on the Story's variables: the sample values decide, not the HUD state.
    let bySample = false;
    for (let cursor: typeof box | undefined = box; cursor; cursor = cursor.parentId ? scene.byId.get(cursor.parentId) : undefined)
      if (conditionPaths(str(cursor.node.props.visibleWhen)).some((path) => path.startsWith("vars."))) bySample = true;
    return {name: shownName(box.node), showing, bySample, byPlayer: false};
  }, [hud, doc, scene, settings.preview, selection, hudState, baseMock, sampleLanguage, textStrings]);

  // Focus mode: one top-level layer, previewed in a state where it shows.
  const focus = useScreenEditor((state) => state.focus);
  const focusNode = focus && doc ? findNode(doc.nodes, focus.id) ?? null : null;
  /** A state the layer shows in: the one its section stands for, else the current one, else any. */
  const stateShowing = useCallback((id: string): HudState | null => {
    if (!doc) return null;
    const layer = findNode(doc.nodes, id);
    const preferred = layer ? sectionStates[layerSection(layer, doc)] : null;
    const current = settings.preview === "data" ? [hudState] : [];
    const candidates = [...(preferred ? [preferred] : []), ...current, ...checkedHudStates, {mode: "adv", overlays: ["choices", "confirm"]} as HudState];
    return candidates.find((state) => !state.overlays.includes("hidden") &&
      resolveScene(doc, {mock: applyHudState(baseMock, state, sampleLanguage), strings: textStrings, measure: measureText}).byId.get(id)?.shown) ?? null;
  }, [doc, settings.preview, hudState, baseMock, sampleLanguage, textStrings]);
  const enterFocus = useCallback((id: string) => {
    const store = useScreenEditor.getState();
    if (!doc || !findNode(doc.nodes, id)) return;
    const showing = hud ? stateShowing(id) : null;
    const change = !!showing && !(settings.preview === "data" && sameHudState(showing, hudState));
    store.setFocus({id, previous: change && settings.preview === "data" ? hudState : null});
    if (change) pickHudState(showing!);
    store.select([id]);
  }, [doc, hud, stateShowing, settings.preview, hudState, pickHudState]);
  const exitFocus = useCallback(() => {
    const store = useScreenEditor.getState();
    const current = store.focus;
    if (!current) return;
    store.setFocus(null);
    if (current.previous) store.setHudState(entry.path, current.previous);
  }, [entry.path]);
  // The layer went away (undo, a file change): nothing to focus on.
  useEffect(() => {
    if (focus && doc && !focusNode) useScreenEditor.getState().setFocus(null);
  }, [focus, doc, focusNode]);

  // A move that puts a layer under a lower band is flagged at once, with the way back.
  const bands = useRef<{ids: Set<string>; out: Set<string>} | null>(null);
  useEffect(() => {
    const store = useScreenEditor.getState();
    if (!doc || !hud || store.gesture) return;
    const issues = bandIssues(doc);
    const before = bands.current;
    bands.current = {ids: new Set(topLayers(doc).map((node) => node.id)), out: new Set(issues.map((issue) => issue.nodeId))};
    if (!before || store.cause !== "edit") return;
    // Only layers that were already there: a new one is placed in its band when inserted.
    const moved = issues.find((issue) => !before.out.has(issue.nodeId) && before.ids.has(issue.nodeId));
    if (!moved) return;
    // Name the layer right above it (lower in the stack's order of bands).
    const other = moved.over[0]!;
    toast.warning(t("band.moved", {name: moved.name, role: t(`layerRole.${moved.role}`), other: other.name, otherRole: t(`layerRole.${other.role}`)}), {
      id: "layer-band", description: t("band.movedDetail"),
      action: {label: t("layerRole.putBack"), onClick: () => useScreenEditor.getState().update((current) => putInBand(current, moved.nodeId), {select: [moved.nodeId]})},
    });
  }, [doc, hud, editorRevision]); // eslint-disable-line react-hooks/exhaustive-deps
  const themeFontPath = (manifest?.assets ?? []).find((asset) => asset.kind === "font")?.source;
  // Text without its own font is drawn in the project's font, as the game's theme does.
  const themeFont = useProjectFont(themeFontPath);
  const context: RenderContext = {root, mock, themeFont, hover: editor.hover, interaction: settings.interaction, selected: selection, design: settings.preview === "design", revision, focus: focusNode?.id ?? null};

  // A place's own screen frames its host behind it (the place's controls start at the place).
  const frame = placeHost ? {w: placeHost.scene.width, h: placeHost.scene.height, x: -placeHost.at.x, y: -placeHost.at.y} : doc ? {w: doc.scene.width, h: doc.scene.height, x: 0, y: 0} : null;
  useEffect(() => {
    if (frame) useCanvasView.getState().setScene(frame.w, frame.h, {x: frame.x, y: frame.y});
  }, [frame?.w, frame?.h, frame?.x, frame?.y]); // eslint-disable-line react-hooks/exhaustive-deps
  const fitted = useRef<string | null>(null);
  const viewport = useCanvasView((state) => state.viewport);
  useEffect(() => {
    if (!doc || fitted.current === entry.path || viewport.w < 50) return;
    fitted.current = entry.path;
    requestAnimationFrame(() => useCanvasView.getState().fit());
  }, [doc, entry.path, viewport.w]);

  // Diagnostics for this screen.
  const generatedLines = useMemo(() => (doc && owned ? generateTsx(doc, basename(entry.studioPath)).lines : new Map<string, number>()), [doc, owned, entry.studioPath]);
  /** The node a finding's element is: on a Studio-made screen by its place in the layout, else through the compiled document. */
  const elementNode = (element: DiagnosticElement): string | undefined => {
    if (!doc) return undefined;
    if (owned) return nodeForElement(doc.nodes, element);
    return (element.index !== undefined ? compileState.byIndex.get(element.index) : undefined) ?? (element.name ? nodeNamed(doc.nodes, element.name) : undefined);
  };
  const nodeAtLine = useCallback((line: number | undefined): string | undefined => {
    if (!line) return undefined;
    if (owned) {
      let best: [string, number] | undefined;
      for (const [id, start] of generatedLines) if (start <= line && (!best || start > best[1])) best = [id, start];
      return best?.[0];
    }
    let bestIndex: number | undefined;
    let bestLine = -1;
    for (const [index, source] of Object.entries(compileState.sources)) if (source.line <= line && source.line > bestLine) {
      bestLine = source.line;
      bestIndex = Number(index);
    }
    return bestIndex === undefined ? undefined : compileState.byIndex.get(bestIndex);
  }, [owned, generatedLines, compileState]);
  // Actions checked live, as the SDK checks them at build (extension and host Action arguments).
  const actionCatalog = useActionCatalog();
  const actionItems = useMemo((): ProblemItem[] => {
    if (!doc) return [];
    return actionProblems(doc, actionCatalog, contract.playerActions, actionCatalog.playerNamespaces).map((problem) => {
      const {action, issue, status} = problem;
      const node = action.node;
      const index = compileState.indexOf.get(node.id);
      const line = owned ? generatedLines.get(node.id) : index === undefined ? undefined : compileState.sources[index]?.line;
      const where = `${shownName(node)}${action.prop === "backdropAction" ? " (backdrop)" : ""}`;
      const namespace = action.id.includes(".") ? action.id.slice(0, action.id.indexOf(".")) : action.id;
      const message = issue
        ? issueText(t, issue, problem.declaration?.parameters.find((parameter) => parameter.name === issue.parameter))
        : status.kind === "unregistered" ? t("action.status.unregistered", {file: status.action.source.kind === "extension" ? status.action.source.rel : "", id: action.id})
        : status.kind === "notPlayer" ? t("action.status.notPlayer", {id: action.id, namespace})
        : t("action.status.unknown", {id: action.id});
      const source = problem.declaration?.source;
      return {
        severity: problem.severity, code: problem.code, message, line, nodeId: node.id,
        details: issue ? `${where}: ${action.id}.${issue.parameter}` : `${where}: ${action.id}`,
        reveal: status.kind === "notPlayer" ? undefined : () => revealSource(source, action.id),
      };
    });
  }, [doc, actionCatalog, contract.playerActions, owned, generatedLines, compileState.indexOf, compileState.sources, t]);
  // Where clicks go, checked in every HUD state (deferred: drags change the layout each frame).
  const checkedDoc = useDeferredValue(doc);
  const hudIssues = useMemo((): HudIssue[] => (checkedDoc ? hudChecks(checkedDoc, {
    route: entry.route, base: baseMock, locale: sampleLanguage, strings: textStrings, measure: measureText,
    isPlayerAction: (id) => actionCatalog.playerNamespaces.has(id.slice(0, Math.max(0, id.indexOf(".")))),
  }) : []), [checkedDoc, entry.route, baseMock, sampleLanguage, textStrings, actionCatalog.playerNamespaces]);
  // Layout: missing files, controls off the screen, text that does not fit in a language, controls too small to tap.
  const files = useProject((state) => state.files);
  const projectFiles = useMemo(() => new Set(files.filter((file) => file.kind === "file" && file.path.startsWith(`${root}/`)).map((file) => file.path.slice(root.length + 1))), [files, root]);
  const touch = useMemo(() => {
    const distribution = record(manifest?.distribution as JsonValue | undefined);
    return manifest?.settings?.["player.touchProfile"] === "on" || !!distribution?.android || !!distribution?.ios;
  }, [manifest]);
  const characters = useProject((state) => state.characters);
  const layoutIssues = useMemo((): LayoutIssue[] => {
    if (!checkedDoc) return [];
    const design = resolveScene(checkedDoc, {mock: null, strings: textStrings, measure: measureText});
    // Each language with long names and four options: what has to fit. The speaker is the project's longest character name in that language, when it has characters.
    const languages = sampleData.languages.map((language) => {
      const own = sampleData.stringsOf[language] ?? {};
      const strings = Object.keys(own).length > 0 ? own : language === sampleData.languages[0] ? contract.strings : own;
      let mock = defaultMock(language, uiData, {language, names: "long", choices: 4, strings, pictures: []});
      const names = characters.map((character) => character.doc?.displayNames?.[language] ?? character.doc?.displayName ?? character.displayName).filter((name) => !!name?.trim());
      const longest = names.reduce<string | null>((best, name) => (!best || measureText(name, 30).w > measureText(best, 30).w ? name : best), null);
      if (longest) mock = {...mock, values: {...mock.values, "dialogue.speaker": longest}};
      if (hud) mock = applyHudState(mock, {mode: "adv", overlays: ["choices"]}, language);
      return {locale: language, scene: resolveScene(checkedDoc, {mock, strings, measure: measureText})};
    });
    return layoutChecks(checkedDoc, {design, languages, files: projectFiles.size > 0 ? projectFiles : undefined, touch, measure: measureText});
  }, [checkedDoc, textStrings, sampleData.languages, sampleData.stringsOf, contract.strings, uiData, hud, projectFiles, touch, characters]);
  // Problems name layers as the layers panel shows them (an identifier a library gave is shown in words).
  const nameLabels = useMemo(() => {
    const labels = new Map<string, string>();
    if (checkedDoc) walk(checkedDoc.nodes, (node) => {
      const name = nodeName(node);
      if (!labels.has(name)) labels.set(name, shownName(node, locale));
    });
    return labels;
  }, [checkedDoc, locale]);
  const label = useCallback((name: string) => nameLabels.get(name) ?? name, [nameLabels]);
  const layoutItems = useMemo((): ProblemItem[] => layoutIssues.map((issue) => {
    const separator = t("check.listSeparator");
    const message = issue.kind === "missingFile" ? t("check.missingFile", {name: label(issue.name), file: issue.file ?? ""})
      : issue.kind === "outside" ? t("check.outside", {name: label(issue.name)})
      : issue.kind === "partlyOutside" ? t("check.partlyOutside", {name: label(issue.name)})
      : issue.kind === "overflow" ? t("check.overflow", {name: label(issue.name), languages: (issue.languages ?? []).map((item) => localeName(item)).join(separator)})
      : t("check.touchSmall", {name: label(issue.name), actual: issue.size?.actual ?? 0, least: issue.size?.least ?? 0});
    const move = issue.move;
    return {
      severity: issue.severity, code: issue.code, message, hint: t(`check.${issue.kind}.hint`), nodeId: issue.nodeId,
      line: owned ? generatedLines.get(issue.nodeId) : undefined,
      fix: move && editable ? {label: t("check.fix.moveIn"), run: () => {
        const store = useScreenEditor.getState();
        store.update((current) => moveBy(current, resolveScene(current, {mock: null, measure: measureText}), [issue.nodeId], move.dx, move.dy), {select: [issue.nodeId]});
        toast.success(t("check.movedIn", {name: label(issue.name)}));
      }} : undefined,
    };
  }), [layoutIssues, owned, generatedLines, editable, t, label]);
  // A control showing a variable the Story does not declare, or bound to a bare word (lib/screens/binding-checks.ts).
  const bindingItems = useMemo((): ProblemItem[] => {
    if (!checkedDoc) return [];
    const declared = new Map(scannedVariables.map((variable) => [variable.name, variable.type] as const));
    return bindingChecks(checkedDoc, declared).map((issue) => ({
      severity: "error", code: issue.code, nodeId: issue.nodeId, line: owned ? generatedLines.get(issue.nodeId) : undefined,
      message: issue.kind === "missingVariable" ? tv("screen.missingVariable", {element: issue.name, name: issue.variable ?? ""}) : tv("screen.missingPath", {element: issue.name, path: issue.path}),
      hint: tv("screen.missingHint"),
      fix: issue.fix && editable ? {label: tv("screen.bindVariable", {name: issue.path.replace(/^!/u, "")}), run: () => {
        const fix = issue.fix!;
        useScreenEditor.getState().update((current) => setProps(current, [issue.nodeId], (props) => fix.key === "visibleWhen" || fix.key === "enabledWhen"
          ? {...props, [fix.key]: fix.path}
          : {...props, bind: {...(record(props.bind) ?? {}), [fix.key]: fix.path}}), {select: [issue.nodeId]});
      }} : undefined,
    }));
  }, [checkedDoc, scannedVariables, owned, generatedLines, editable, tv]);
  const hudItems = useMemo((): ProblemItem[] => hudIssues.map((issue) => {
    const separator = t("check.listSeparator");
    const issueNames = issue.names.map(label);
    const states = issue.states.map((state) => hudStateLabel(t, state)).join(separator);
    const names = issueNames.length > 2
      ? t("check.namesMore", {names: issueNames.slice(0, 2).join(separator), count: issueNames.length, more: issueNames.length - 2})
      : t("check.names", {names: issueNames.join(separator)});
    const message = issue.kind === "swallow" ? t("check.swallow", {name: issueNames[0]!, states})
      : issue.kind === "covered" ? t("check.covered", {names, cover: issue.cover ? label(issue.cover.name) : ""})
      : issue.kind === "trap" ? t("check.trap", {name: issueNames[0]!})
      : issue.kind === "role" ? t("check.role", {name: issueNames[0]!, role: t(`layerRole.${issue.role ?? "base"}`), keys: (issue.keys ?? []).join(separator)})
      : issue.kind === "order" ? t("check.order", {name: issueNames[0]!, role: t(`layerRole.${issue.role ?? "base"}`), names: t("check.names", {names: (issue.keys ?? []).map(label).join(separator)})})
      : t("check.noAccept", {name: issueNames[0]!});
    const fix = issue.fix;
    const fixName = fix && (fix.nodeId === issue.cover?.nodeId ? label(issue.cover.name) : issueNames[0]!);
    const fixKind = fix?.kind ?? "ignore";
    return {
      severity: issue.severity, code: issue.code, message, nodeId: issue.nodeId, nodeIds: issue.nodeIds,
      line: owned ? generatedLines.get(issue.nodeId) : undefined,
      details: hud && states ? `${issueNames.join(separator)} · ${states}` : issueNames.join(separator),
      state: hud && issue.kind !== "order" && issue.kind !== "role" ? issue.states[0] : undefined,
      clickView: issue.kind === "swallow" || issue.kind === "covered",
      fix: fix && editable ? {label: t(`check.fix.${fixKind}`), run: () => {
        useScreenEditor.getState().update((current) => (fixKind === "band" ? putInBand(current, fix.nodeId) : setProps(current, [fix.nodeId], fix.props)), {select: [fix.nodeId]});
        toast.success(t(fixKind === "band" ? "check.fixedBand" : fixKind === "role" ? "check.fixedRole" : "check.fixed", {name: fixName ?? ""}));
      }} : undefined,
    };
  }), [hudIssues, hud, owned, generatedLines, editable, t, label]);
  const diagnostics = useMemo(() => {
    // The live check covers what the SDK reports for button clicks; its copy is stale after an edit.
    const live = (item: {code?: string; details?: unknown}) => item.code === "PXSDKUI1026" ||
      (/^PXBUILD106[0-4]$/u.test(item.code ?? "") && typeof item.details === "string" && /^nodes\[\d+\]\.onClick:/u.test(item.details));
    // Without a line, the element the finding names (engine d61c9a7b: the CLI and the Player name it).
    const named = (item: {line?: number; message?: string; details?: unknown; element?: unknown}) => {
      const nodeId = item.line && !item.element ? undefined : elementNode(diagnosticElement(item));
      return nodeId ? {nodeId} : {};
    };
    const own = projectDiagnostics.filter((item) => (item.file === tsxPath || item.file === entry.path) && !live(item)).map((item) => ({severity: item.severity ?? "error", code: item.code ?? "", message: item.message ?? "", line: item.line, details: item.details as string | undefined, ...(typeof item.hint === "string" ? {hint: item.hint} : {}), ...named(item)}));
    // The paused stand-in (not trusted) is said once, on the canvas: it is not a problem of the screen.
    const compiled = compileState.diagnostics.filter((item) => !own.some((other) => other.code === item.code && other.line === item.line) && !live(item) &&
      !isRestrictedScreen({diagnostics: [item]}));
    // What the engine's frame left out while drawing (engine 5dcb5b4a): a list item's binding of the
    // wrong type is a warning there, as in the Player, about the control it names; since engine 35030435
    // also any other control's condition or value of another type, or an unknown formatter (PXUI2117–2119).
    const drawn = (engineState?.diagnostics ?? []).filter((item) => leftOutCodes.has(item.code ?? "") && (item.code?.startsWith("PXUISTUDIO") || item.severity === "warning"))
      .filter((item, index, all) => all.findIndex((other) => other.code === item.code && other.source?.blockId === item.source?.blockId &&
        other.source?.property === item.source?.property) === index)
      .map((item): ProblemItem => {
        const nodeId = (item.source as {nodeId?: string} | undefined)?.nodeId ?? item.source?.blockId;
        return {severity: "warning", code: item.code, message: item.message, ...(nodeId ? {nodeId} : {}),
          ...(item.quickFix ? {hint: item.quickFix} : {}), details: [item.source?.property, item.details].filter(Boolean).join(" · ") || undefined};
      });
    return [...own, ...compiled.map((item) => ({severity: item.severity, code: item.code, message: item.message, line: item.line, details: item.details, ...(item.hint ? {hint: item.hint} : {}), ...named(item)})), ...actionItems, ...bindingItems, ...hudItems, ...layoutItems, ...drawn] as ProblemItem[];
  }, [projectDiagnostics, compileState.diagnostics, tsxPath, entry.path, actionItems, bindingItems, hudItems, layoutItems, engineState?.diagnostics, doc]);

  // Reveal at a line, else at the element a finding names (its name, then its index in the compiled document).
  useEffect(() => {
    if (!revealLine || !scene) return;
    const element = revealLine.element;
    // The line's node, unless the finding names another element (the line is from before an edit).
    const atLine = nodeAtLine(revealLine.line);
    const lineName = atLine && doc ? findNode(doc.nodes, atLine)?.props.name : undefined;
    const id = atLine && (!element?.name || lineName === element.name) ? atLine : (element ? elementNode(element) : undefined) ?? atLine;
    if (id) useScreenEditor.getState().select([id]);
  }, [revealLine?.nonce, scene !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  const routes = Object.keys(manifest?.uiEntryPoints ?? {});
  const selectedLine = (() => {
    const id = selection[0];
    if (!id) return undefined;
    if (owned) return generatedLines.get(id);
    const index = compileState.indexOf.get(id);
    return index === undefined ? undefined : compileState.sources[index]?.line;
  })();

  // A hand-written screen's edits, written into its TSX in place ------------------------
  /** Where each control's element starts in the file; null for one a loop or another file makes. */
  const locate = useCallback((id: string): {line: number; column: number} | null => {
    const index = compileState.indexOf.get(id);
    const source = index === undefined ? undefined : compileState.sources[index] as {path?: string; line: number; column?: number} | undefined;
    if (!source || source.column === undefined) return null;
    const rel = entry.path.startsWith(`${root}/`) ? entry.path.slice(root.length + 1) : entry.path;
    if (source.path && source.path.replaceAll("\\", "/") !== rel) return null;
    let copies = 0;
    for (const other of Object.values(compileState.sources) as {path?: string; line: number; column?: number}[]) {
      if (other.line === source.line && other.column === source.column && other.path === source.path) copies += 1;
    }
    return copies === 1 ? {line: source.line, column: source.column} : null;
  }, [compileState, entry.path, root]);
  const refuse = (refusal: Refusal, before: StudioDocument) => {
    // Back to what the file says; the step is gone from redo too.
    const store = useScreenEditor.getState();
    store.load(entry.path, before, true);
    // The refused step leaves no empty step behind in undo.
    if (store.past.at(-1) === before) useScreenEditor.setState((state) => ({past: state.past.slice(0, -1)}));
    const name = refusal.reason !== "structure" || refusal.nodeId ? nodeName(findNode(before.nodes, refusal.nodeId ?? "") ?? {props: {}, type: "Group"} as StudioNode) : "";
    const line = "line" in refusal ? refusal.line : refusal.nodeId ? locate(refusal.nodeId)?.line ?? selectedLineOf(refusal.nodeId) : undefined;
    const label = (prop: string) => (propLabels.has(prop) ? t(`inPlace.prop.${prop}` as "inPlace.prop.position") : prop);
    const message = refusal.reason === "structure" ? t("inPlace.structure")
      : refusal.reason === "generated" ? t("inPlace.generated", {name})
      : refusal.reason === "code" ? t("inPlace.code", {name, prop: label(refusal.prop)})
      : t("inPlace.unsupported", {name, prop: label(refusal.prop)});
    toast(message, {id: "in-place", duration: 8000, action: {label: t("inPlace.openSource"), onClick: () => showSource(line)}});
  };
  const selectedLineOf = (id: string): number | undefined => {
    const index = compileState.indexOf.get(id);
    return index === undefined ? undefined : compileState.sources[index]?.line;
  };
  const writeInPlace = (next: StudioDocument) => {
    const before = committed.current;
    const store = useProject.getState();
    const text = store.documents[entry.path]?.text ?? compiledText.current;
    if (!before || text === null || text === undefined) return;
    // The file moved on since it was compiled (typed in 原始碼): wait for its compile.
    if (compiledText.current !== null && text !== compiledText.current) {
      refuse({reason: "structure"}, before);
      return;
    }
    const result = sourceEdits(text, before, next, locate);
    if ("reason" in result) {
      refuse(result, before);
      return;
    }
    committed.current = next;
    if (result.nodes === 0) return;
    compiledText.current = result.text;
    // The layout editor's undo writes the file back the same way.
    store.setText(entry.path, result.text, {history: false});
  };

  // The selected control's element in 原始碼; the cursor there selects the control at its line.
  useEffect(() => {
    if (!sourceOpen || selectedLine === undefined) return;
    if (fromSource.current) {
      fromSource.current = false;
      return;
    }
    setSourceGoto({line: selectedLine, nonce: Date.now(), focus: false});
  }, [sourceOpen, selection[0], selectedLine]); // eslint-disable-line react-hooks/exhaustive-deps
  const sourceDiagnostics = useMemo(() => diagnostics.filter((item) => typeof item.line === "number").map((item) => ({
    line: item.line!, severity: item.severity === "error" ? "error" as const : "warning" as const, message: item.message,
  })), [diagnostics]);

  // What the file decides about the selected control of a hand-written screen, said before the author tries.
  const sourceText = useProject((state) => (inPlace ? state.documents[entry.path]?.text ?? null : null));
  useEffect(() => {
    if (inPlace && sourceText === null) void useProject.getState().loadText(entry.path).catch(() => undefined);
  }, [inPlace, sourceText, entry.path]);
  const codeNote = useMemo(() => {
    if (!inPlace || selection.length !== 1 || sourceText === null) return null;
    const id = selection[0]!;
    const where = locate(id);
    if (!where) return compileState.indexOf.has(id) ? {generated: true, props: [] as string[], line: selectedLineOf(id)} : null;
    const element = elementAt(sourceText, offsetAt(sourceText, where.line, where.column));
    if (!element) return null;
    const props = element.attributes.filter((attribute) => attribute.kind === "code" && (inPlaceProps.has(attribute.name) || attribute.name === "appearance"))
      .map((attribute) => (attribute.name === "appearance" ? "style" : attribute.name));
    if (element.attributes.some((attribute) => attribute.kind === "spread")) props.push("spread");
    return props.length > 0 ? {generated: false, props, line: where.line} : null;
  }, [inPlace, selection, sourceText, locate, compileState.indexOf]); // eslint-disable-line react-hooks/exhaustive-deps

  // Editing actions ----------------------------------------------------------------
  const run = (change: (doc: StudioDocument, scene: ResolvedScene) => StudioDocument | {document: StudioDocument; ids: string[]}, options?: {coalesce?: string}) => {
    if (!scene || !editable) return;
    const store = useScreenEditor.getState();
    let selected: string[] | undefined;
    store.update((current) => {
      const result = change(current, scene);
      if ("document" in result) {
        selected = result.ids;
        return result.document;
      }
      return result;
    }, options);
    if (selected) store.select(selected);
  };

  /** Where new nodes go: the chosen parent, kept inside the focused layer in focus mode. */
  const insertTarget = useCallback((current: StudioDocument, resolved: ResolvedScene, chosen: string | null): string | null => {
    const focusId = useScreenEditor.getState().focus?.id;
    const layer = focusId ? findNode(current.nodes, focusId) : undefined;
    if (!layer) return chosen;
    let cursor = chosen;
    while (cursor) {
      if (cursor === layer.id) return chosen;
      cursor = resolved.byId.get(cursor)?.parentId ?? null;
    }
    return acceptsChildren(layer) ? layer.id : chosen;
  }, []);
  /** A node added to the HUD's layer root goes to the top of its band, not over every dialog. */
  const bandIndex = useCallback((current: StudioDocument, parentId: string | null, node: StudioNode): number | undefined => {
    if (!hud || parentId !== (layerRoot(current)?.id ?? null)) return undefined;
    return bandInsertIndex(current, roleBand(derivedRole(node, current), node, current));
  }, [hud]);

  const insertHudLayer = useCallback(async (kind: HudLayerKind) => {
    const store = useScreenEditor.getState();
    if (!store.doc || !store.editable) return;
    const existing = existingHudLayer(store.doc, kind);
    if (existing) {
      store.select([existing.id]);
      setLeft("layers");
      return;
    }
    const layer = buildHudLayer(kind, store.doc, locale);
    // Its art and font come with it (a style's pieces), as the library's pieces do.
    await copyLibraryAssets([layer]).catch(() => undefined);
    const created: string[] = [];
    store.update((current) => {
      const result = addHudLayer(current, layer);
      created.push(result.id);
      return result.document;
    });
    if (created.length === 0) return;
    store.select(created);
    setLeft("layers");
    const state = sectionStates[layerSection(layer, store.doc)];
    if (state) pickHudState(state);
    toast.success(t("hudLayer.added", {name: shownName(layer)}), {id: "hud-layer"});
    // The confirmation opens only for the operations player.confirmations lists.
    const asks = record(useProject.getState().manifest?.settings?.["player.confirmations"] as JsonValue | undefined);
    const wanted = routeConfirmations[entry.route ?? "hud"];
    if (kind === "confirm" && wanted && (!asks || Object.keys(asks).length === 0)) {
      toast(t("hudLayer.confirmations"), {
        id: "hud-confirmations",
        action: {label: t("hudLayer.confirmationsOn"), onClick: () => void useProject.getState().updateManifest((manifest) => ({
          ...manifest, settings: {...manifest.settings, "player.confirmations": {...wanted, ...(record(manifest.settings?.["player.confirmations"] as JsonValue | undefined) ?? {})}},
        })).then(() => toast.success(t("hudLayer.confirmationsDone"), {id: "hud-confirmations"}))},
      });
    }
  }, [locale, pickHudState, entry.route, t]);

  const pieceVariables = usePieceVariables();
  const insert = useCallback(async (payload: InsertPayload, at?: {x: number; y: number}, parentId?: string | null) => {
    if (!doc || !scene || !editable) return;
    if (payload.kind === "hudLayer") return insertHudLayer(payload.id);
    const scale = Math.min(doc.scene.width / 1920, doc.scene.height / 1080);
    const target = insertTarget(doc, scene, parentId !== undefined && parentId !== null ? parentId : insertionParent(doc, scene, selection));
    const parentBox = target ? scene.byId.get(target) : undefined;
    // Where the node may sit: its parent's content area (a dialog's panel), else the screen.
    const frame = parentBox ? (parentBox.node.type === "Modal" ? modalPanel(parentBox) : parentBox.rect) : {x: 0, y: 0, w: doc.scene.width, h: doc.scene.height};
    let node: StudioNode;
    if (payload.kind === "node") node = createNode(payload.type, contentLocale(locale), scale);
    // A place of the screen's own (slot:place-1) the project or an extension can add controls to.
    else if (payload.kind === "pattern" && payload.id === "place") node = newPlaceNode(doc, [0, 0]);
    else if (payload.kind === "pattern" && (variablePieceIds as string[]).includes(payload.id)) {
      node = createVariablePiece(payload.id as VariablePieceId, pieceVariables, locale, scale);
      // A meter shows where a number sits in its range: one without a range gets 0 to 100 (variable-pieces.ts meterProps).
      const shown = new Set<string>();
      walk([node], (item) => void (item.editor?.meter && shown.add(item.editor.meter)));
      for (const name of shown) if (!pieceVariables.ranged?.includes(name)) void saveDeclaration(name, (current) => ({...current, min: current.min ?? 0, max: current.max ?? 100}));
    }
    else if (payload.kind === "pattern") node = createPattern(payload.id as PatternId, contentLocale(locale), scale);
    else {
      // An image comes in at its own pixel size (smaller only when it would not
      // fit its parent), filling its box: no letterbox bars, no stretching.
      node = createNode("Image", contentLocale(locale), scale);
      const natural = await imageSize(`${root}/${payload.path}`).catch(() => null);
      const fit = natural ? Math.min(1, frame.w / natural.width, frame.h / natural.height) : 1;
      node.props = {
        ...node.props,
        name: payload.path.split("/").pop()!.replace(/\.[^.]+$/u, "").replace(/[^A-Za-z0-9_]/gu, "") || "Image",
        path: payload.path, scaleMode: "Fill",
        ...(natural ? {size: [Math.max(1, Math.round(natural.width * fit)), Math.max(1, Math.round(natural.height * fit))]} : {}),
      };
    }
    const size = (node.props.size as number[] | undefined) ?? [200, 100];
    const [w, h] = [size[0] ?? 0, size[1] ?? 0];
    const view = useCanvasView.getState();
    const point = at ?? {x: (view.viewport.w / 2 - view.x) / view.zoom, y: (view.viewport.h / 2 - view.y) / view.zoom};
    // Centred on the drop point (or the view), kept inside its parent when it fits.
    const clamp = (value: number, start: number, span: number, extent: number) => (extent <= span ? Math.min(Math.max(value, start), start + span - extent) : value);
    // A piece clicked in (not dropped) goes where nothing is yet, so it never covers a button (C8).
    const spot = !at && payload.kind === "pattern" && node.props.fill !== true
      ? freeSpot(scene.boxes.filter((box) => box.shown && !box.editorHidden && box.id !== target && box.placement !== "root").map((box) => box.rect), {w, h}, frame)
      : null;
    const placeAt = node.props.fill === true ? undefined : spot ?? {
      x: Math.round(clamp(point.x - w / 2, frame.x, frame.w, w)),
      y: Math.round(clamp(point.y - h / 2, frame.y, frame.h, h)),
    };
    const store = useScreenEditor.getState();
    if (!store.doc || !store.editable) return;
    let created: string[] = [];
    // The image size is read asynchronously: resolve the document as it is now.
    store.update((current) => {
      const result = addNodes(current, resolveScene(current, {mock, strings: textStrings, measure: measureText}), target, [node], placeAt, bandIndex(current, target, node));
      created = result.ids;
      return result.document;
    });
    if (created.length) store.select(created);
    setLeft("layers");
  }, [doc, scene, editable, locale, selection, root, mock, textStrings, insertHudLayer, insertTarget, bandIndex, pieceVariables]);

  const copy = () => {
    if (!doc || !scene) return;
    const ids = topLevel(scene, selection);
    const nodes: StudioNode[] = [];
    walk(doc.nodes, (node) => {
      if (ids.includes(node.id)) {
        nodes.push(node);
        return false;
      }
    });
    if (nodes.length) screenClipboard.set(nodes);
  };
  const paste = () => {
    const nodes = screenClipboard.get();
    if (!doc || !scene || nodes.length === 0) return;
    const target = insertTarget(doc, scene, insertionParent(doc, scene, selection));
    run((current, resolved) => {
      const copies = nodes.map(cloneWithNewIds);
      return addNodes(current, resolved, target, copies, undefined, copies.length === 1 ? bandIndex(current, target, copies[0]!) : undefined);
    });
  };
  // A control's look onto others (lib/screens/style-copy.ts): one undo step.
  const [styleCopied, setStyleCopied] = useState(() => styleClipboard.get() !== null);
  const copyLook = () => {
    const node = selection.length === 1 && doc ? findNode(doc.nodes, selection[0]!) : undefined;
    if (!node) return;
    styleClipboard.set(copyStyle(node));
    setStyleCopied(true);
    toast.success(t("style.copied", {name: shownName(node)}), {id: "style-copy"});
  };
  const pasteLook = () => {
    const clip = styleClipboard.get();
    if (!clip || selection.length === 0) return;
    run((current) => pasteStyle(current, selection, clip));
  };
  // Arrow keys repeat faster than the canvas re-renders: each nudge resolves
  // the document as it is now, and a burst merges into one undo step.
  const nudge = (dx: number, dy: number) => {
    const store = useScreenEditor.getState();
    if (!store.editable || store.selection.length === 0) return;
    store.update((current) => moveBy(current, resolveScene(current, {mock, strings: textStrings, measure: measureText}), store.selection, dx, dy), {coalesce: "nudge"});
  };
  const farStep = () => (useScreenEditor.getState().settings.snapGrid ? Math.max(1, useScreenEditor.getState().settings.grid) : 10);
  const alignTo = (edge: AlignEdge) => run((current, resolved) => align(current, resolved, selection, edge));
  // Layer order: one undo step each; locked nodes and the root stay put.
  const canArrange = (how: Arrange) => !!doc && !!scene && arrange(doc, arrangeable(scene, selection), how) !== doc;
  const reorder = (how: Arrange) => run((current, resolved) => arrange(current, arrangeable(resolved, selection), how));
  const selectedBoxes = selection.map((id) => scene?.byId.get(id)).filter((box): box is Box => !!box);
  const has = selection.length > 0;
  const allHidden = has && selectedBoxes.every((box) => box.node.editor?.hidden);
  const allLocked = has && selectedBoxes.every((box) => box.node.editor?.locked);
  const canUngroup = selectedBoxes.length === 1 && selectedBoxes[0]!.node.children.length > 0 && !nodeSpecs[selectedBoxes[0]!.node.type].template;

  const canvasHasPointer = () => useCanvasView.getState().pointerInside || document.activeElement?.closest("[data-screen-canvas]") !== null;
  // Plain keys (arrows, Enter, Delete, Esc) act on the canvas only when focus
  // is not on another control, so buttons and lists keep their own keys.
  const canvasKeys = () => {
    const active = document.activeElement;
    return !active || active === document.body || active.closest("[data-screen-canvas]") !== null || active.closest('[role="tree"]') !== null;
  };
  useRegisterCommands(() => {
    const group_ = t("cmd.group");
    const can = () => editable && has;
    return [
      {id: "screens.duplicate", title: t("cmd.duplicate"), icon: Copy, shortcut: "mod+d", group: group_, enabled: can, run: () => run((current, resolved) => duplicate(current, resolved, selection))},
      {id: "screens.copy", title: t("cmd.copy"), icon: Copy, shortcut: "mod+c", group: group_, enabled: () => has, run: copy},
      {id: "screens.cut", title: t("cmd.cut"), icon: Scissors, shortcut: "mod+x", group: group_, enabled: can, run: () => {
        copy();
        run((current, resolved) => remove(current, resolved, selection));
      }},
      {id: "screens.paste", title: t("cmd.paste"), icon: ClipboardPaste, shortcut: "mod+v", group: group_, enabled: () => editable && screenClipboard.get().length > 0, run: paste},
      {id: "screens.delete", title: t("cmd.delete"), icon: Trash2, shortcut: "delete", group: group_, enabled: () => can() && canvasKeys(), run: () => run((current, resolved) => remove(current, resolved, selection))},
      {id: "screens.delete.alt", title: t("cmd.delete"), shortcut: "backspace", hidden: true, enabled: () => can() && canvasKeys(), run: () => run((current, resolved) => remove(current, resolved, selection))},
      {id: "screens.group", title: t("cmd.groupNodes"), icon: Group, shortcut: "mod+g", group: group_, enabled: can, run: () => run((current, resolved) => {
        const result = group(current, resolved, selection);
        return {document: result.document, ids: result.id ? [result.id] : selection};
      })},
      {id: "screens.ungroup", title: t("cmd.ungroup"), icon: Ungroup, shortcut: "mod+shift+g", group: group_, enabled: () => editable && canUngroup, run: () => run((current, resolved) => ungroup(current, resolved, selection[0]!))},
      {id: "screens.selectAll", title: t("cmd.selectAll"), shortcut: "mod+a", group: group_, enabled: () => !!scene && canvasKeys(), run: () => {
        const store = useScreenEditor.getState();
        const level = store.scope ?? (selection[0] ? scene?.byId.get(selection[0])?.parentId : undefined) ?? doc?.nodes[0]?.id;
        store.select(scene ? [...scene.byId.values()].filter((box) => box.parentId === level && !box.locked).map((box) => box.id) : []);
      }},
      {id: "screens.deselect", title: t("cmd.deselect"), shortcut: "escape", hidden: true, enabled: () => canvasKeys() && (has || !!useScreenEditor.getState().scope), run: () => {
        // Esc steps out: the selection, then an entered group, then focus mode.
        const store = useScreenEditor.getState();
        const focusId = store.focus?.id;
        if (store.selection.length && !(focusId && store.selection.length === 1 && store.selection[0] === focusId)) store.select([]);
        else if (store.scope && store.scope !== focusId) store.setScope(null);
        else if (focusId) exitFocus();
      }},
      {id: "screens.focusLayer", title: t("cmd.focusLayer"), group: group_, icon: Focus, enabled: () => hud && !!doc && selection.length === 1 && isTopLayer(doc, selection[0]!) && !useScreenEditor.getState().focus,
        run: () => enterFocus(selection[0]!)},
      {id: "screens.exitFocus", title: t("cmd.exitFocus"), group: group_, enabled: () => !!useScreenEditor.getState().focus, run: exitFocus},
      {id: "screens.clickView", title: t("cmd.clickView"), icon: Crosshair, shortcut: clickViewKey, group: group_, enabled: canvasKeys, run: toggleClickView},
      // HUD states by number while working on the canvas: 1-2 the mode, 3-8 the overlays (as the state bar lists them).
      ...(hud ? [
        ...(["adv", "nvl"] as const).map((mode) => ({
          id: `screens.hud.${mode}`, title: t("cmd.hudState", {state: t(`hud.mode.${mode}`)}), shortcut: hudModeKeys[mode], group: group_, enabled: canvasKeys,
          run: () => pickHudState({...(useScreenEditor.getState().hudStates[entry.path] ?? defaultHudState), mode}),
        })),
        ...hudOverlays.map((overlay) => ({
          id: `screens.hud.${overlay}`, title: t("cmd.hudState", {state: t(`hud.overlay.${overlay}`)}), shortcut: hudOverlayKeys[overlay], group: group_, enabled: canvasKeys,
          run: () => {
            const store = useScreenEditor.getState();
            const current = store.hudStates[entry.path] ?? defaultHudState;
            const on = store.settings.preview === "data" && current.overlays.includes(overlay);
            pickHudState(toggleOverlay(current, overlay, !on));
          },
        })),
      ] : []),
      {id: "screens.selectParent", title: t("cmd.selectParent"), shortcut: "shift+enter", group: group_, enabled: () => canvasKeys() && selectedBoxes.length === 1 && !!selectedBoxes[0]!.parentId, run: () => useScreenEditor.getState().select([selectedBoxes[0]!.parentId!])},
      {id: "screens.selectChildren", title: t("cmd.selectChildren"), shortcut: "enter", group: group_, enabled: () => canvasKeys() && selectedBoxes.length === 1 && selectedBoxes[0]!.node.children.length > 0, run: () => {
        const store = useScreenEditor.getState();
        store.setScope(selectedBoxes[0]!.id);
        store.select(selectedBoxes[0]!.node.children.map((node) => node.id));
      }},
      ...arrangeCommands.map(([how, shortcut, icon]) => ({
        id: `screens.${how}`, title: t(`cmd.${how}`), icon, shortcut, group: group_, enabled: () => editable && canArrange(how), run: () => reorder(how),
      })),
      {id: "screens.hide", title: t("cmd.hide"), icon: Eye, shortcut: "mod+shift+h", group: group_, enabled: can, run: () => run((current) => setEditorFlags(current, selection, {hidden: !selectedBoxes.every((box) => box.node.editor?.hidden)}))},
      {id: "screens.copyStyle", title: t("style.copy"), icon: Paintbrush, shortcut: "mod+alt+shift+c", group: group_, enabled: () => selection.length === 1, run: copyLook},
      {id: "screens.pasteStyle", title: t("style.paste"), icon: PaintbrushVertical, shortcut: "mod+alt+shift+v", group: group_, enabled: () => editable && has && styleClipboard.get() !== null, run: pasteLook},
      {id: "screens.lock", title: t("cmd.lock"), icon: Lock, shortcut: "mod+shift+l", group: group_, enabled: can, run: () => run((current) => setEditorFlags(current, selection, {locked: !selectedBoxes.every((box) => box.node.editor?.locked)}))},
      ...([["arrowleft", -1, 0], ["arrowright", 1, 0], ["arrowup", 0, -1], ["arrowdown", 0, 1]] as const).flatMap(([key, dx, dy]) => [
        {id: `screens.nudge.${key}`, title: t(`cmd.nudge.${key}`), group: group_, shortcut: key, hidden: true, enabled: () => can() && canvasKeys(), run: () => nudge(dx, dy)},
        {id: `screens.nudge10.${key}`, title: t(`cmd.nudgeFar.${key}`), group: group_, shortcut: `shift+${key}`, hidden: true, enabled: () => can() && canvasKeys(), run: () => nudge(dx * farStep(), dy * farStep())},
      ]),
      ...easeKeys.map((edge) => ({id: `screens.align.${edge}`, title: t(`align.${edge}`), group: group_, enabled: can, run: () => alignTo(edge)})),
      {id: "screens.distributeX", title: t("align.distributeX"), icon: AlignHorizontalDistributeCenter, group: group_, enabled: () => editable && selection.length >= 3, run: () => run((current, resolved) => distribute(current, resolved, selection, "x"))},
      {id: "screens.distributeY", title: t("align.distributeY"), icon: AlignVerticalDistributeCenter, group: group_, enabled: () => editable && selection.length >= 3, run: () => run((current, resolved) => distribute(current, resolved, selection, "y"))},
      {id: "screens.fit", title: t("cmd.fit"), icon: Maximize, shortcut: "mod+0", group: group_, allowInInput: false, run: () => useCanvasView.getState().fit()},
      {id: "screens.actual", title: t("cmd.actual"), shortcut: "mod+1", group: group_, enabled: canvasHasPointer, run: () => useCanvasView.getState().actual()},
      {id: "screens.actual.alt", title: t("cmd.actual"), shortcut: "shift+0", hidden: true, run: () => useCanvasView.getState().actual()},
      {id: "screens.zoomIn", title: t("cmd.zoomIn"), icon: ZoomIn, shortcut: "mod+=", group: group_, run: () => useCanvasView.getState().zoomAt(1.25)},
      {id: "screens.zoomIn.alt", title: t("cmd.zoomIn"), shortcut: "mod+shift+=", hidden: true, run: () => useCanvasView.getState().zoomAt(1.25)},
      {id: "screens.zoomOut", title: t("cmd.zoomOut"), icon: ZoomOut, shortcut: "mod+-", group: group_, run: () => useCanvasView.getState().zoomAt(0.8)},
      {id: "screens.zoomSelection", title: t("cmd.zoomSelection"), shortcut: "shift+2", group: group_, enabled: () => has, run: () => {
        const box = selectedBoxes[0];
        if (box) useCanvasView.getState().centerOn(box.rect);
      }},
      {id: "screens.grid", title: t("cmd.grid"), icon: Grid2x2, shortcut: "mod+'", group: group_, run: () => useScreenEditor.getState().setSettings({showGrid: !useScreenEditor.getState().settings.showGrid})},
      {id: "screens.rulers", title: t("cmd.rulers"), icon: Ruler, shortcut: "shift+r", group: group_, run: () => useScreenEditor.getState().setSettings({rulers: !useScreenEditor.getState().settings.rulers})},
      {id: "screens.preview", title: t("cmd.preview"), icon: Database, shortcut: "mod+e", group: group_, run: () => useScreenEditor.getState().setSettings({preview: useScreenEditor.getState().settings.preview === "data" ? "design" : "data"})},
      ...([["t", "Text"], ["b", "Button"], ["f", "Group"], ["r", "ColorRect"], ["i", "Image"]] as const).map(([key, type]) => ({
        id: `screens.insert.${type}`, title: t("cmd.insert", {type: t(`type.${type}`)}), shortcut: key, group: group_, enabled: () => editable && canvasKeys(), run: () => insert({kind: "node", type}),
      })),
      {id: "screens.source", title: t("source.toggle"), icon: Code2, group: group_, run: () => (sourceOpen ? setSourceOpen(false) : showSource(selectedLine))},
      {id: "screens.openTsx", title: t("cmd.openTsx"), icon: Code2, group: group_, run: () => void openExternally(tsxPath, selectedLine)},
      {id: "screens.list", title: t("cmd.list"), icon: LayoutTemplate, group: group_, run: () => onOpen(null)},
      {id: "screens.new", title: t("home.new"), icon: Plus, group: group_, run: onNew},
    ];
  }, [t, editable, selection, scene, doc, insert, selectedLine, tsxPath, canUngroup, hud, enterFocus, exitFocus, pickHudState]);

  const menu = (
    <ContextMenuContent className="w-72">
      <ContextMenuItem disabled={!editable || !has} onSelect={() => run((current, resolved) => duplicate(current, resolved, selection))}><Copy />{t("cmd.duplicate")}<ContextMenuShortcut><ShortcutKeys shortcut="mod+d" /></ContextMenuShortcut></ContextMenuItem>
      <ContextMenuItem disabled={!has} onSelect={copy}><Copy />{t("cmd.copy")}<ContextMenuShortcut><ShortcutKeys shortcut="mod+c" /></ContextMenuShortcut></ContextMenuItem>
      <ContextMenuItem disabled={!editable || screenClipboard.get().length === 0} onSelect={paste}><ClipboardPaste />{t("cmd.paste")}<ContextMenuShortcut><ShortcutKeys shortcut="mod+v" /></ContextMenuShortcut></ContextMenuItem>
      <ContextMenuItem disabled={selection.length !== 1} onSelect={copyLook}><Paintbrush />{t("style.copy")}<ContextMenuShortcut><ShortcutKeys shortcut="mod+alt+shift+c" /></ContextMenuShortcut></ContextMenuItem>
      <ContextMenuItem disabled={!editable || !has || !styleCopied} onSelect={pasteLook}><PaintbrushVertical />{t("style.paste")}<ContextMenuShortcut><ShortcutKeys shortcut="mod+alt+shift+v" /></ContextMenuShortcut></ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem disabled={!editable || !has} onSelect={() => run((current, resolved) => {
        const result = group(current, resolved, selection);
        return {document: result.document, ids: result.id ? [result.id] : selection};
      })}><Group />{t("cmd.groupNodes")}<ContextMenuShortcut><ShortcutKeys shortcut="mod+g" /></ContextMenuShortcut></ContextMenuItem>
      <ContextMenuItem disabled={!editable || !canUngroup} onSelect={() => run((current, resolved) => ungroup(current, resolved, selection[0]!))}><Ungroup />{t("cmd.ungroup")}<ContextMenuShortcut><ShortcutKeys shortcut="mod+shift+g" /></ContextMenuShortcut></ContextMenuItem>
      <ContextMenuSeparator />
      {arrangeCommands.map(([how, shortcut, Icon]) => (
        <ContextMenuItem key={how} disabled={!editable || !canArrange(how)} onSelect={() => reorder(how)}><Icon />{t(`cmd.${how}`)}<ContextMenuShortcut><ShortcutKeys shortcut={shortcut} /></ContextMenuShortcut></ContextMenuItem>
      ))}
      <ContextMenuSeparator />
      <ContextMenuItem disabled={!editable || !has} onSelect={() => run((current) => setEditorFlags(current, selection, {hidden: !allHidden}))}><Eye />{allHidden ? t("layers.show") : t("cmd.hide")}<ContextMenuShortcut><ShortcutKeys shortcut="mod+shift+h" /></ContextMenuShortcut></ContextMenuItem>
      <ContextMenuItem disabled={!editable || !has} onSelect={() => run((current) => setEditorFlags(current, selection, {locked: !allLocked}))}><Lock />{allLocked ? t("layers.unlock") : t("layers.lock")}<ContextMenuShortcut><ShortcutKeys shortcut="mod+shift+l" /></ContextMenuShortcut></ContextMenuItem>
      <ContextMenuItem disabled={selectedLine === undefined} onSelect={() => void openExternally(tsxPath, selectedLine)}><Code2 />{t("cmd.openAtLine")}</ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem variant="destructive" disabled={!editable || !has} onSelect={() => run((current, resolved) => remove(current, resolved, selection))}><Trash2 />{t("cmd.delete")}<ContextMenuShortcut><ShortcutKeys shortcut="delete" /></ContextMenuShortcut></ContextMenuItem>
    </ContextMenuContent>
  );

  const zoom = useCanvasView((state) => state.zoom);
  const play = usePlay();
  const clips = useScreenClips(doc, playback);
  const timeline = useMemo(() => (scene ? buildShowTimeline(scene, {enter: clips.enter?.clip, exit: clips.exit?.clip}) : null), [scene, clips]);
  // A narrow toolbar keeps the main actions and moves the rest into ⋯ (components/studio/toolbar-overflow.tsx).
  const headerRef = useRef<HTMLElement>(null);
  const fits = useToolbarFits(headerRef, `${selection.length > 1 ? Math.min(selection.length, 3) : 0}|${settings.preview}`);
  const aligns = [["left", AlignStartVertical], ["hcenter", AlignCenterVertical], ["right", AlignEndVertical], ["top", AlignStartHorizontal], ["vcenter", AlignCenterHorizontal], ["bottom", AlignEndHorizontal]] as const;
  const cycleInteraction = () => editor.setSettings({interaction: settings.interaction === "none" ? "hover" : settings.interaction === "hover" ? "pressed"
    : settings.interaction === "pressed" ? "disabled" : "none"});
  const playLive = () => void (play.status === "running" ? play.stop() : play.start(entry.route ? {route: entry.route} : {}));
  // A small window or a large interface size: the layers and the inspector open over the canvas on demand
  // instead of squeezing it (lib/use-width.ts dockedSides); Esc closes them (lib/focus-trap.ts).
  const tc = useT(commonMessages);
  const docked = dockedSides(useViewportWidth(), useUiScale((state) => state.scale));
  const [leftOpen, setLeftOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);
  const leftRef = useRef<HTMLElement>(null);
  const rightRef = useRef<HTMLElement>(null);
  useFocusTrap(leftRef, !docked.left && leftOpen, () => setLeftOpen(false));
  useFocusTrap(rightRef, !docked.right && rightOpen, () => setRightOpen(false));
  const leftContent = (
    <>
      <div className="hairline-b flex h-10 shrink-0 items-center gap-1 px-1.5">
        <IconButton icon={ArrowLeft} label={t("cmd.list")} onClick={() => onOpen(null)} />
        {/* Words only, on one row: with icons "Screens" wrapped to a second row in English. */}
        <Segmented
          size="xs"
          className="min-w-0 flex-1 flex-nowrap [&>button]:min-w-0 [&>button]:px-1.5 [&>button>svg]:hidden"
          value={left}
          options={[
            {value: "layers", label: t("tab.layers"), icon: Layers},
            {value: "insert", label: t("tab.insert"), icon: Shapes},
            {value: "screens", label: t("tab.screens"), icon: LayoutTemplate},
          ]}
          onChange={(value) => setLeft(value as LeftTab)}
        />
      </div>
      {left === "screens" ? (
        <ScreenList entries={entries.filter((item) => !item.pack)} status={statusOf} active={entry.key} onOpen={onOpen} onNew={onNew} />
      ) : left === "insert" ? (
        <InsertPanel editable={editable} onInsert={(payload) => insert(payload)} hudDoc={hud ? doc : null} onSelect={(id) => {
          useScreenEditor.getState().select([id]);
          setLeft("layers");
        }} />
      ) : doc && scene ? (
        <LayersPanel
          doc={doc} scene={scene} route={entry.route} editable={editable} previewing={settings.preview === "data"}
          hud={hud} hudState={hudState} onFocus={enterFocus} onExitFocus={exitFocus}
          onPreviewSection={(section: LayerSection) => {
            const state = sectionStates[section];
            if (state) pickHudState(state);
          }}
        />
      ) : (
        <div className="flex flex-1 items-center justify-center"><Loader2 className="size-4 animate-spin text-faint-foreground" /></div>
      )}
    </>
  );
  const rightContent = (
    <>
      <PanelHeader title={t("inspector.title")} subtitle={selection.length > 0 ? t("inspector.selected", {count: selection.length}) : undefined}>
        {selectedLine !== undefined && <IconButton icon={Code2} label={t("cmd.openAtLine")} onClick={() => void openExternally(tsxPath, selectedLine)} />}
        {!docked.right && <IconButton icon={X} label={tc("window.close")} onClick={() => setRightOpen(false)} />}
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {doc && scene ? (
          <Inspector doc={doc} scene={scene} route={entry.route} editable={editable} routes={routes} tsxPath={tsxPath} studioPath={owned ? entry.studioPath : undefined}
            playback={playback} clips={clips}
            notice={codeNote ? (
              <div className="hairline-b flex items-start gap-2 px-3 py-2 text-sm text-muted-foreground" data-testid="code-note">
                <Code2 className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} />
                <span className="min-w-0 flex-1">{codeNote.generated ? t("inPlace.noteGenerated")
                  : t("inPlace.note", {props: codeNote.props.map((prop) => (prop === "spread" ? t("inPlace.prop.spread") : propLabels.has(prop) ? t(`inPlace.prop.${prop}` as "inPlace.prop.position") : prop)).join(t("check.listSeparator"))})}</span>
                <button type="button" onClick={() => showSource(codeNote.line)} className="shrink-0 rounded text-sm text-blue hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue">{t("inPlace.openSource")}</button>
              </div>
            ) : undefined}
            restore={entry.route && ejectableStockRoutes.includes(entry.route) && entry.registered && entry.exists ? <RestoreStockButton entry={entry} onRestored={() => onOpen(null)} /> : undefined} />
        ) : null}
      </div>
    </>
  );

  return (
    <>
      {/* Left: layers, insert, screens (docked, or over the canvas on a narrow window). */}
      {docked.left && <Panel className="w-[14.75rem] xl:w-[17.5rem] shrink-0">{leftContent}</Panel>}

      {/* Centre: toolbar, canvas, problems. */}
      <Panel className="relative min-w-0 flex-1">
        {!docked.left && leftOpen && (
          <>
            <div className="absolute inset-0 z-30" onMouseDown={() => setLeftOpen(false)} />
            <Panel ref={leftRef} role="dialog" aria-label={t("tab.layers")} className="glass-strong absolute top-0 bottom-0 left-0 z-40 w-[min(17.5rem,92%)] shadow-2xl ring-1 ring-white/10">{leftContent}</Panel>
          </>
        )}
        {!docked.right && rightOpen && (
          <>
            <div className="absolute inset-0 z-30" onMouseDown={() => setRightOpen(false)} />
            <Panel ref={rightRef} role="dialog" aria-label={t("inspector.title")} className="glass-strong absolute top-0 right-0 bottom-0 z-40 w-[min(18.75rem,92%)] shadow-2xl ring-1 ring-white/10">{rightContent}</Panel>
          </>
        )}
        {/* A narrow toolbar keeps the main actions and folds the rest into ⋯; only a toolbar still too wide then scrolls. */}
        <header ref={headerRef} className="hairline-b flex h-11 shrink-0 items-center gap-1 overflow-x-auto px-2 [scrollbar-width:none] [&>*]:shrink-0">
          {!docked.left && <IconButton icon={Layers} label={t("tab.layers")} active={leftOpen} onClick={() => setLeftOpen(!leftOpen)} />}
          <div className={cn("flex items-center gap-2 pr-1", fits ? "min-w-0" : "min-w-[3rem] max-w-[10rem] !shrink")}>
            <span className="truncate text-sm font-semibold tracking-[-0.01em] text-foreground" title={entry.route ?? entry.label}>{entry.route && entry.label === entry.route ? entry.route : entry.label}</span>
            {/* Narrow: the banner under the toolbar already says what kind of screen it is. */}
            {(fits || owned) && <StatusPill status={status} />}
          </div>
          <ToolbarDivider />
          <HistoryButtons history={history} />
          <ToolbarDivider />
          {fits && selection.length > 1 && editable && (
            <>
              {aligns.map(([edge, Icon]) => (
                <IconButton key={edge} icon={Icon} label={t(`align.${edge}`)} onClick={() => alignTo(edge)} />
              ))}
              {selection.length >= 3 && <IconButton icon={AlignHorizontalDistributeCenter} label={t("align.distributeX")} onClick={() => run((current, resolved) => distribute(current, resolved, selection, "x"))} />}
              {selection.length >= 3 && <IconButton icon={AlignVerticalDistributeCenter} label={t("align.distributeY")} onClick={() => run((current, resolved) => distribute(current, resolved, selection, "y"))} />}
              <ToolbarDivider />
            </>
          )}
          {/* The engine's frame always has sample data: design or sample data is the sketch's choice. */}
          {!engineShown && (
            <Segmented
              size="xs"
              value={settings.preview}
              options={[{value: "design", label: t("preview.design"), title: t("preview.designHint")}, {value: "data", label: t("preview.data"), icon: Database, title: t("preview.dataHint")}]}
              onChange={(value) => editor.setSettings({preview: value})}
            />
          )}
          {(settings.preview === "data" || engineShown) && doc && <SamplePopover languages={sampleData.languages} language={sampleData.language} doc={doc} advanced={<PreviewDataPaths doc={doc} base={baseMock} />} />}
          {fits && (
            <>
              <IconButton icon={MousePointerClick} label={t(`interaction.${settings.interaction}`)} active={settings.interaction !== "none"} onClick={cycleInteraction} />
              <IconButton icon={Crosshair} label={`${t("click.toggle")} · ${t("click.toggleHint")}`} shortcut={clickViewKey} active={clickView} data-testid="click-view-toggle" onClick={toggleClickView} />
            </>
          )}
          <div className="ml-auto flex items-center gap-0.5">
            {fits && (
              <>
                <IconButton icon={Grid2x2} label={t("cmd.grid")} shortcut="mod+'" active={settings.showGrid} onClick={() => editor.setSettings({showGrid: !settings.showGrid})} />
                <IconButton icon={Magnet} label={t("canvas.snapObjects")} active={settings.snapObjects} onClick={() => editor.setSettings({snapObjects: !settings.snapObjects})} />
                <ToolbarDivider />
                <IconButton icon={ZoomOut} label={t("cmd.zoomOut")} shortcut="mod+-" onClick={() => useCanvasView.getState().zoomAt(0.8)} />
              </>
            )}
            <button type="button" onClick={() => useCanvasView.getState().fit()} title={t("cmd.fit")} className="h-7 w-12 rounded-md font-mono text-xs text-muted-foreground tabular-nums hover:bg-white/[0.07] hover:text-foreground">{Math.round(zoom * 100)}%</button>
            {fits && (
              <>
                <IconButton icon={ZoomIn} label={t("cmd.zoomIn")} shortcut="mod+=" onClick={() => useCanvasView.getState().zoomAt(1.25)} />
                <IconButton icon={Maximize} label={t("cmd.fit")} shortcut="mod+0" onClick={() => useCanvasView.getState().fit()} />
                <ToolbarDivider />
                <IconButton icon={Code2} label={t("source.toggle")} active={sourceOpen} data-testid="source-toggle" onClick={() => (sourceOpen ? setSourceOpen(false) : showSource(selectedLine))} />
                <OpenExternalButton path={tsxPath} line={selectedLine} label={t("cmd.openTsx")} />
              </>
            )}
            <IconButton icon={Play} label={entry.route ? `${t("cmd.playLive")} · ${entry.route}` : t("cmd.playTitle")} active={play.status === "running"} onClick={playLive} />
            {!docked.right && <IconButton icon={SlidersHorizontal} label={t("inspector.title")} active={rightOpen} onClick={() => setRightOpen(!rightOpen)} />}
            {!fits && (
              <OverflowMenu>
                {selection.length > 1 && editable && (
                  <>
                    {aligns.map(([edge, Icon]) => <OverflowItem key={edge} icon={Icon} label={t(`align.${edge}`)} onSelect={() => alignTo(edge)} />)}
                    {selection.length >= 3 && <OverflowItem icon={AlignHorizontalDistributeCenter} label={t("align.distributeX")} onSelect={() => run((current, resolved) => distribute(current, resolved, selection, "x"))} />}
                    {selection.length >= 3 && <OverflowItem icon={AlignVerticalDistributeCenter} label={t("align.distributeY")} onSelect={() => run((current, resolved) => distribute(current, resolved, selection, "y"))} />}
                    <DropdownMenuSeparator />
                  </>
                )}
                <OverflowItem icon={MousePointerClick} label={t(`interaction.${settings.interaction}`)} checked={settings.interaction !== "none"} onSelect={cycleInteraction} />
                <OverflowItem icon={Crosshair} label={t("click.toggle")} shortcut={clickViewKey} checked={clickView} onSelect={toggleClickView} />
                <DropdownMenuSeparator />
                <OverflowItem icon={Grid2x2} label={t("cmd.grid")} shortcut="mod+'" checked={settings.showGrid} onSelect={() => editor.setSettings({showGrid: !settings.showGrid})} />
                <OverflowItem icon={Magnet} label={t("canvas.snapObjects")} checked={settings.snapObjects} onSelect={() => editor.setSettings({snapObjects: !settings.snapObjects})} />
                <DropdownMenuSeparator />
                <OverflowItem icon={ZoomOut} label={t("cmd.zoomOut")} shortcut="mod+-" onSelect={() => useCanvasView.getState().zoomAt(0.8)} />
                <OverflowItem icon={ZoomIn} label={t("cmd.zoomIn")} shortcut="mod+=" onSelect={() => useCanvasView.getState().zoomAt(1.25)} />
                <OverflowItem icon={Maximize} label={t("cmd.fit")} shortcut="mod+0" onSelect={() => useCanvasView.getState().fit()} />
                <DropdownMenuSeparator />
                <OverflowItem icon={Code2} label={t("source.toggle")} checked={sourceOpen} onSelect={() => (sourceOpen ? setSourceOpen(false) : showSource(selectedLine))} />
                <OverflowItem icon={Code2} label={t("cmd.openTsx")} onSelect={() => void openExternally(tsxPath, selectedLine)} />
              </OverflowMenu>
            )}
          </div>
        </header>
        {!owned && status !== "missing" && (
          <Banner tone={status === "detached" ? "warning" : "neutral"}>
            <span className="min-w-0 flex-1">{status === "detached" ? t("banner.detached") : status === "canonical" ? t("banner.canonical") : inPlace ? t("banner.codeInPlace") : animated ? t("banner.codeAnimated") : t("banner.code")}</span>
            {status === "detached" && (
              <Button size="xs" variant="ghost" onClick={() => void regenerate(entry).then((trashed) => {
                toast.success(t("banner.regenerated"), {description: trashed ? t("convert.backup") : undefined});
              })}>{t("banner.useLayout")}</Button>
            )}
            {inPlace && !sourceOpen && <Button size="xs" variant="ghost" onClick={() => showSource(selectedLine)}><Code2 />{t("source.toggle")}</Button>}
            <Button size="xs" variant={animated || inPlace ? "ghost" : "default"} onClick={onConvert}><ArrowRightLeft />{status === "detached" ? t("banner.reconvert") : t("banner.convert")}</Button>
          </Banner>
        )}
        {!entry.registered && entry.kind === "scene" && (
          <Banner tone="neutral">
            <span className="min-w-0 flex-1">{t("banner.unregistered")}</span>
            <Button size="xs" variant="ghost" onClick={() => {
              const route = entry.label.replace(/[^A-Za-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").toLowerCase() || "screen";
              void registerScreen(entry, route).then(() => {
                toast.success(t("banner.registered", {route}));
                onOpen(route);
              });
            }}>{t("banner.register", {route: entry.label.replace(/[^A-Za-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").toLowerCase() || "screen"})}</Button>
          </Banner>
        )}
        {owned && drift && (
          <Banner tone="warning">
            <span className="min-w-0 flex-1">{t("banner.drift")}</span>
            <Button size="xs" variant="ghost" onClick={onConvert}>{t("banner.keepTsx")}</Button>
            <Button size="xs" onClick={() => {
              if (doc) writeStudioScreen(entry.studioPath, doc, {immediate: true, history: false});
              setDrift(false);
            }}>{t("banner.useLayout")}</Button>
          </Banner>
        )}
        {focusNode && doc && (
          <FocusBar screen={entry.route === "hud" ? "HUD" : entry.route ?? entry.label} name={shownName(focusNode)} section={layerSection(focusNode, doc)} onExit={exitFocus} />
        )}
        {hud && doc && <HudStateBar state={hudState} active={settings.preview === "data" || engineShown} onChange={pickHudState} />}
        {hiddenSelection && <HiddenInStateNotice name={hiddenSelection.name} state={hudState} showing={hiddenSelection.showing} bySample={hiddenSelection.bySample} byPlayer={hiddenSelection.byPlayer} onSwitch={pickHudState} />}
        <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {doc && scene ? (
          <ScreenCanvas
            scene={scene}
            context={context}
            editable={editable}
            background={settings.background}
            backdrop={placeHost}
            menu={menu}
            clicks={clicks}
            overlay={screenView === "engine" && status !== "missing"
              ? <EngineOverlay path={entry.path} uiScreen={engineScreen} uiScreenFallback={engineFallback} sampleData={engineSample} locale={sampleLanguage} hidden={statePreview} onState={setEngineState} />
              : undefined}
            badge={<ViewSwitch view={screenView} onView={setScreenView} state={screenView === "engine" ? engineState : null} trusted={trusted} statePreview={statePreview} />}
            onInsert={(payload, at, parentId) => insert(payload, at, parentId)}
            onEditText={(box) => {
              const props = box.node.props;
              if (!nodeSpecs[box.node.type].text || props.textKey !== undefined || record(props.bind)?.text !== undefined) return false;
              return true;
            }}
          />
        ) : status === "missing" ? (
          <EmptyState icon={TriangleAlert} title={t("editor.missingTitle")} description={t("editor.missingBody", {file: entry.source})} />
        ) : !compileState.loading && !doc && isRestrictedScreen(compileState) ? (
          // Not trusted: a hand-written screen is drawn once it is (lib/project/trust.ts) - paused, not "compiling".
          <div className="flex flex-1 items-center justify-center"><PausedState message={ta("restricted.screen")} /></div>
        ) : compileState.loading || !doc ? (
          compileState.diagnostics.some((item) => item.severity === "error") ? (
            <EmptyState icon={CircleAlert} title={t("editor.compileFailed")} description={t("editor.compileFailedBody")}>
              <Button size="sm" variant="ghost" onClick={() => void openExternally(entry.path, compileState.diagnostics.find((item) => item.line)?.line)}><Code2 />{t("cmd.openTsx")}</Button>
              <Button size="sm" variant="ghost" onClick={() => void compile(root, entry.path, revision, true).then(() => useProject.getState().refreshFiles())}><RefreshCw />{t("editor.retry")}</Button>
            </EmptyState>
          ) : (
            <div className="flex flex-1 items-center justify-center gap-2 text-xs text-faint-foreground"><Loader2 className="size-4 animate-spin" />{t("editor.compiling")}</div>
          )
        ) : null}
        </div>
        {sourceOpen && status !== "missing" && (
          <ScreenSource
            path={owned ? tsxPath : entry.path}
            generated={owned || !inPlace}
            goto={sourceGoto}
            diagnostics={sourceDiagnostics}
            onCursorLine={(line) => {
              const id = nodeAtLine(line);
              if (!id || useScreenEditor.getState().selection[0] === id) return;
              fromSource.current = true;
              useScreenEditor.getState().select([id]);
            }}
            onClose={() => setSourceOpen(false)}
          />
        )}
        </div>
        {doc && scene && timeline && (
          <>
            <AnimationTimeline scene={scene} timeline={timeline} editable={editable} />
            <MotionPlayer scene={scene} timeline={timeline} startupSound={startupSound} />
          </>
        )}
        <ProblemsBar diagnostics={diagnostics} onPick={(item) => {
          const id = item.nodeId ?? nodeAtLine(item.line);
          // Show the state it happens in, and where the clicks go when that is the problem.
          if (item.state) pickHudState(item.state);
          if (item.clickView) {
            if (useScreenEditor.getState().settings.preview !== "data") useScreenEditor.getState().setSettings({preview: "data"});
            useScreenEditor.getState().setClickView(true);
          }
          if (id) useScreenEditor.getState().select(item.nodeIds ?? [id]);
          else showSource(item.line);
        }} onOpenLine={(line) => showSource(line)} />
      </Panel>

      {/* Right: inspector (docked, or over the canvas on a narrow window). */}
      {docked.right && <Panel className="w-[15.5rem] xl:w-[18.75rem] shrink-0">{rightContent}</Panel>}
    </>
  );
}

/** Props a refused edit names in words (inPlace.prop.*); any other is named as written. */
const propLabels = new Set(["position", "size", "text", "fontSize", "font", "style", "color", "opacity", "path", "margin", "anchor", "fill", "pivot", "letterSpacing", "wrap", "visible"]);

function Banner({tone, children}: {tone: "warning" | "neutral"; children: React.ReactNode}) {
  return (
    <div className={cn("hairline-b flex shrink-0 items-center gap-2 px-3 py-2 text-sm leading-relaxed", tone === "warning" ? "bg-warning/[0.07] text-warning" : "bg-white/[0.025] text-muted-foreground")}>
      {children}
    </div>
  );
}

interface ProblemItem {
  severity: string;
  code: string;
  message: string;
  line?: number;
  details?: string;
  hint?: string;
  /** The control it is about, when known without a line. */
  nodeId?: string;
  /** Shows where to fix it (the extension that declares an action). */
  reveal?: () => void;
  /** Every control it is about (selected together). */
  nodeIds?: string[];
  /** The HUD state it happens in, previewed when picked. */
  state?: HudState;
  /** Turn the click-target view on when picked. */
  clickView?: boolean;
  /** A one-click fix. */
  fix?: {label: string; run(): void};
}

function ProblemsBar({diagnostics, onPick, onOpenLine}: {diagnostics: ProblemItem[]; onPick(item: ProblemItem): void; onOpenLine(line?: number): void}) {
  const t = useT(screens);
  const [open, setOpen] = useState(false);
  const errors = diagnostics.filter((item) => item.severity === "error").length;
  const warnings = diagnostics.length - errors;
  const validation = useProject((state) => state.validation);
  return (
    <div className="hairline-t shrink-0">
      <button type="button" onClick={() => setOpen((value) => !value)} className="flex h-7 w-full items-center gap-2 px-3 text-sm text-muted-foreground hover:text-foreground">
        {validation.state === "running" ? <Loader2 className="size-3 animate-spin" /> : diagnostics.length === 0 ? <span className="size-1.5 rounded-full bg-success" /> : null}
        {diagnostics.length === 0 ? t("problems.none") : (
          <>
            {errors > 0 && <Pill tone="danger"><CircleAlert className="size-3" />{errors}</Pill>}
            {warnings > 0 && <Pill tone="warning"><TriangleAlert className="size-3" />{warnings}</Pill>}
            <span>{t("problems.title")}</span>
          </>
        )}
        {open && diagnostics.length > 0 && <span className="ml-auto">{t("problems.hint")}</span>}
      </button>
      {open && diagnostics.length > 0 && (
        <ul className="max-h-40 overflow-y-auto pb-1">
          {diagnostics.map((item, index) => (
            <li key={index} className="flex items-start gap-2 px-3 py-1 text-sm hover:bg-white/[0.04]">
              {item.severity === "error" ? <CircleAlert className="mt-0.5 size-3 shrink-0 text-danger" /> : <TriangleAlert className="mt-0.5 size-3 shrink-0 text-warning" />}
              <span className="min-w-0 flex-1">
                <button type="button" onClick={() => onPick(item)} className="block w-full text-left">
                  <span className="text-foreground">{diagnosticHeadline(item)}</span>
                  {/* What to do; the engine's details one click away below (every problem has a hint since engine bfd31802). */}
                  {diagnosticHint(item) && <span className="block truncate text-sm text-muted-foreground" title={diagnosticHint(item)}>{diagnosticHint(item)}</span>}
                </button>
                <DiagnosticDetails record={item} />
              </span>
              {item.fix && (
                <button type="button" onClick={item.fix.run} data-testid="problem-fix" className="flex shrink-0 items-center gap-1 rounded px-1.5 py-px text-sm text-blue hover:bg-blue-soft">
                  <Wrench className="size-3" strokeWidth={1.75} />{item.fix.label}
                </button>
              )}
              {item.reveal && (
                <button type="button" onClick={item.reveal} className="flex shrink-0 items-center gap-0.5 text-xs text-faint-foreground hover:text-foreground">
                  {t("action.openExtension")}<ArrowUpRight className="size-3" />
                </button>
              )}
              <button type="button" onClick={() => onOpenLine(item.line)} className="shrink-0 font-mono text-xs text-faint-foreground hover:text-foreground">{item.code}{item.line ? `:${item.line}` : ""}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Paths this screen reads, with switches and values for the preview (behind 進階 in the sample picker). */
function PreviewDataPaths({doc, base}: {doc: StudioDocument; base: MockState}) {
  const t = useT(screens);
  const overrides = useScreenEditor((state) => state.mockOverrides);
  const setMock = useScreenEditor((state) => state.setMock);
  const paths = useMemo(() => {
    const conditions = new Set<string>();
    const texts = new Set<string>();
    walk(doc.nodes, (node) => {
      for (const key of ["visibleWhen", "enabledWhen"]) {
        const value = str(node.props[key]);
        const parsed = parseCondition(value);
        // A comparison's numbers take a value; a path alone switches on or off.
        if (parsed?.compare) for (const path of conditionPaths(value)) { if (!path.startsWith("item.")) texts.add(path); }
        else if (parsed && !parsed.path.startsWith("item.")) conditions.add(parsed.path);
      }
      const bind = record(node.props.bind) ?? {};
      for (const [key, value] of Object.entries(bind)) {
        const path = typeof value === "string" ? value.replace(/^!/u, "") : str(record(value)?.path);
        if (!path || path.startsWith("item.") || path.startsWith("stockText.")) continue;
        // Text and a picture's path take a value; other bindings switch on or off.
        if (key === "text" || key === "path") texts.add(path);
        else conditions.add(path);
      }
    });
    return {conditions: [...conditions].sort(), texts: [...texts].sort()};
  }, [doc]);
  const value = (path: string): JsonValue | undefined => overrides[path] ?? base.values[path];
  return (
    <>
      <p className="text-sm leading-relaxed text-muted-foreground">{t("preview.popoverHint")}</p>
      {paths.conditions.length === 0 && paths.texts.length === 0 && <p className="text-sm text-muted-foreground">{t("preview.nothing")}</p>}
      {paths.conditions.length > 0 && (
        <div className="space-y-1">
          {paths.conditions.map((path) => {
            const current = value(path);
            const on = current === undefined ? true : current === true || (typeof current === "number" && current !== 0);
            return (
              <div key={path} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={path}>{path}</span>
                <SwitchInput value={on} label={path} onCommit={(next) => setMock(path, next)} />
              </div>
            );
          })}
        </div>
      )}
      {paths.texts.map((path) => (
        <label key={path} className="block space-y-1">
          <span className="block truncate font-mono text-xs text-muted-foreground">{path}</span>
          <input
            key={String(value(path) ?? "")}
            defaultValue={String(value(path) ?? "")}
            // A number stays a number (a comparison reads it as one).
            onBlur={(event) => setMock(path, typeof value(path) === "number" && event.target.value.trim() !== "" && Number.isFinite(Number(event.target.value)) ? Number(event.target.value) : event.target.value)}
            className="field h-7 w-full rounded-md px-2 text-sm text-foreground outline-none"
          />
        </label>
      ))}
      {Object.keys(overrides).length > 0 && (
        <button type="button" className="text-sm text-blue hover:underline" onClick={() => Object.keys(overrides).forEach((path) => setMock(path, undefined))}>{t("preview.reset")}</button>
      )}
    </>
  );
}

