import {useUiScale} from "@/lib/ui-scale";
import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {StoryLang} from "./story-lang";
import {FilePlus2, FolderOpen, GraduationCap, PenLine, Plus, X} from "lucide-react";
import {useWidth} from "@/lib/use-width";
import {useFocusTrap} from "@/lib/focus-trap";
import {floatingStageDock, floatingStageInset, floatingStageWidth, hasDetails, rightColumnWidth, sizeClass} from "@/lib/story/layout";
import {tutorial} from "@/lib/i18n/messages/tutorial";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {storyFacts} from "@/lib/story/analyze";
import {useStoryDocument} from "@/lib/story/document";
import {countsByCharacter, writingStats} from "@/lib/story/stats";
import {useTutorial} from "@/lib/story/tutorial/store";
import {EmptyState, IconButton, Panel} from "@/components/studio/primitives";
import {DeleteSceneDialog} from "@/components/studio/DeleteSceneDialog";
import {ConflictBanner} from "@/components/studio/document-conflict";
import {useStatusText} from "@/components/shell/status-slot";
import {
  bindDoc, doc, navIsPinned, resetForPath, revealLabel, revealLine, rightIsShown, storySceneHistory, toggleNavigator, useEditor,
} from "./controller";
import {useStoryCommands} from "./commands";
import {BlockEditor} from "./BlockEditor";
import {JumpDialog, NewSceneDialog} from "./Dialogs";
import {restoreMode, writeWhenOpened} from "./controller";
import {Inspector, StagePreview} from "./Inspector";
import {SaveMacroDialog} from "./SaveMacroDialog";
import {Navigator, scenePath} from "./Navigator";
import {readRecent, withRecent} from "@/lib/story/scene-switch";
import type {SceneSwitch} from "./SceneSwitcher";
import {SceneReachContext, useSceneReachValue} from "./scene-reach";
import {reachOf} from "@/lib/project/scene-reach";
import {stopPreview} from "./media";
import {TutorialOffer, TutorialPanel} from "./TutorialPanel";
import {WriteHint} from "./WriteHint";

// 劇本: the writing column in the middle. The scene list is a slim rail that
// opens as an overlay (pinned as a panel by default only on a wide
// workspace); on the right, the stage at this line with the row's details
// under it when the row has any. On a compact workspace (below 1100px) there
// is one column: the stage floats as a thumbnail and the details open as a
// sheet. What the author shows or hides is remembered per size class
// (lib/story/layout.ts). While the Story tutorial runs, its panel takes the
// scene list's place.

function storageKey(root: string) {
  return `prismatix.story.last:${root}`;
}

function readNumber(key: string, fallback: number): number {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : fallback;
  } catch {
    return fallback;
  }
}

function writeValue(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Only a convenience; nothing to recover.
  }
}

/** A drag handle in the gutter between two panels. */
function Gutter({onDrag}: {onDrag(delta: number): void}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      className="group/gutter relative w-2 shrink-0 cursor-col-resize touch-none"
      onPointerDown={(event) => {
        const target = event.currentTarget;
        target.setPointerCapture(event.pointerId);
        let last = event.clientX;
        const move = (moveEvent: PointerEvent) => {
          onDrag(moveEvent.clientX - last);
          last = moveEvent.clientX;
        };
        const up = () => {
          target.removeEventListener("pointermove", move);
          target.removeEventListener("pointerup", up);
        };
        target.addEventListener("pointermove", move);
        target.addEventListener("pointerup", up);
      }}
    >
      <span className="absolute inset-y-3 left-1/2 w-px -translate-x-1/2 rounded-full bg-white/0 transition-colors duration-150 group-hover/gutter:bg-white/15" />
    </div>
  );
}

export default function StoryWorkspace() {
  const t = useT(story);
  const tt = useT(tutorial);
  const root = useProject((state) => state.root);
  const scenes = useProject((state) => state.scenes);
  const files = useProject((state) => state.files);
  const manifest = useProject((state) => state.manifest);
  const storyIndex = useProject((state) => state.storyIndex);
  const reveal = useNav((state) => state.reveal);
  const pinned = useEditor((state) => navIsPinned(state));
  const navOverlay = useEditor((state) => state.navOverlay);
  const rightOn = useEditor((state) => rightIsShown(state));
  const sheet = useEditor((state) => state.sheet);
  const focus = useEditor((state) => state.focus);
  const multi = useEditor((state) => state.anchor !== state.focus);
  const drafting = useEditor((state) => state.draft !== null);
  const tutorialOpen = useTutorial((state) => state.open);
  const [path, setPath] = useState<string | null>(null);
  const [newScene, setNewScene] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [navWidth, setNavWidth] = useState(() => readNumber("prismatix.story.navWidth", 280));
  const pendingReveal = useRef<{line?: number; label?: string; edit?: boolean} | null>(null);
  const overlayRef = useRef<HTMLElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  // Size classes are in 100 % pixels: at 150 % a 1280 window is a compact one.
  const scale = useUiScale((state) => state.scale);
  const size = sizeClass(width / scale);
  useEffect(() => {
    if (width > 0 && useEditor.getState().size !== size) useEditor.setState({size, navOverlay: false, sheet: false});
  }, [size, width]);

  useStoryCommands(true);
  useEffect(() => () => stopPreview(), []);

  const storyFiles = useMemo(() => files.filter((file) => file.kind === "file" && file.path.endsWith(".pxstory")), [files]);
  const locales = useMemo(() => {
    const set = new Set<string>();
    for (const scene of scenes) for (const locale of Object.keys(scene.sources)) set.add(locale);
    const list = [...set];
    const preferred = manifest?.defaultLocale;
    return preferred && list.includes(preferred) ? [preferred, ...list.filter((item) => item !== preferred)] : list;
  }, [scenes, manifest]);

  const scene = useMemo(() => {
    if (!path) return null;
    const lower = path.toLowerCase();
    return scenes.find((item) => Object.values(item.sources).some((source) => source.toLowerCase() === lower) || item.path.toLowerCase() === lower) ?? null;
  }, [scenes, path]);
  const locale = useMemo(() => {
    if (!scene || !path) return locales[0] ?? null;
    return Object.entries(scene.sources).find(([, source]) => source.toLowerCase() === path.toLowerCase())?.[0] ?? locales[0] ?? null;
  }, [scene, path, locales]);

  const open = useCallback((next: string) => {
    setPath(next);
    useEditor.setState({navOverlay: false});
    if (root) writeValue(storageKey(root), next);
  }, [root]);

  // The scene switcher behind the scene name (SceneSwitcher.tsx): every scene and Story file, recent first.
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    if (!root) return;
    let stored: string[] = [];
    try {
      stored = readRecent(localStorage.getItem(`prismatix.story.recent:${root}`));
    } catch {
      stored = [];
    }
    const next = path ? withRecent(stored, path) : stored;
    setRecent(next);
    if (path) writeValue(`prismatix.story.recent:${root}`, JSON.stringify(next));
  }, [root, path]);
  // The files the game never plays, marked in the scene list, the switcher and the header (scene-reach.tsx).
  const reach = useSceneReachValue();
  const switcher = useMemo<SceneSwitch>(() => {
    const listed = scenes.map((item) => ({path: scenePath(item, locale), title: item.title, reach: reachOf(reach, null, item.id)}));
    const known = new Set(scenes.flatMap((item) => [item.path, ...Object.values(item.sources)]).map((item) => item.toLowerCase()));
    const others = storyFiles.filter((file) => !known.has(file.path.toLowerCase()))
      .map((file) => ({path: file.path, title: file.path.split("/").slice(-2).join("/"), reach: reachOf(reach, file.path)}));
    return {scenes: [...listed, ...others], recent, onOpen: open, onNewScene: () => setNewScene(true)};
  }, [scenes, storyFiles, locale, recent, open, reach]);

  // Each project reopens in the mode (blocks or source) it was left in.
  useEffect(() => restoreMode(root), [root]);

  // Another project opened while this workspace stayed on screen: a scene of the one before is not this project's.
  useEffect(() => {
    if (!path) return;
    const inside = root && path.replaceAll("\\", "/").toLowerCase().startsWith(`${root.replaceAll("\\", "/").replace(/\/+$/u, "").toLowerCase()}/`);
    if (!inside) setPath(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);

  // First scene to show: the last one opened here, else the entry scene, else the first.
  useEffect(() => {
    if (!root || path) return;
    let last: string | null = null;
    try {
      last = localStorage.getItem(storageKey(root));
    } catch {
      last = null;
    }
    const exists = (candidate: string | null) => !!candidate && storyFiles.some((file) => file.path.toLowerCase() === candidate.toLowerCase());
    if (exists(last)) setPath(last);
    else {
      const entry = scenes.find((item) => item.id === storyIndex?.entryScene) ?? scenes[0];
      if (entry) setPath(scenePath(entry, locales[0] ?? null));
    }
  }, [root, path, scenes, storyFiles, storyIndex, locales]);

  // Another workspace asked to show a place in a Story.
  useEffect(() => {
    if (!reveal || reveal.workspace !== "story") return;
    const next = reveal.path?.replaceAll("\\", "/");
    // A request left from another project (shown again when this workspace mounts) is not this project's.
    if (next && (!root || !next.toLowerCase().startsWith(`${root.replaceAll("\\", "/").replace(/\/+$/u, "").toLowerCase()}/`))) return;
    pendingReveal.current = {line: reveal.line, label: reveal.label, edit: reveal.edit};
    if (next && next.toLowerCase() !== path?.toLowerCase()) open(next);
    else applyPending();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal]);

  const handle = useStoryDocument(path);
  const text = handle.text;

  // The open scene's counts in the status bar; the full breakdown on hover.
  const stats = useMemo(() => (path && text !== null ? writingStats(storyFacts(path, text).model.blocks) : null), [path, text]);
  useStatusText(
    stats && stats.lines > 0 ? (
      <span title={t("stats.detail", {characters: stats.characters, words: stats.words, cjk: stats.cjk, lines: stats.lines})}>
        {countsByCharacter(stats) ? t("stats.characters", {count: stats.characters}) : t("stats.words", {count: stats.words})}
        {" · "}
        {t("stats.lines", {count: stats.lines})}
      </span>
    ) : null,
    [stats, t],
  );

  useEffect(() => {
    resetForPath(path);
  }, [path]);

  const applyPending = () => {
    const target = pendingReveal.current;
    if (!target || !path || text === null) return;
    bindDoc(path, text);
    if (!doc || doc.path !== path) return;
    pendingReveal.current = null;
    requestAnimationFrame(() => {
      if (target.label) revealLabel(target.label);
      else if (target.line) revealLine(target.line, {edit: target.edit});
    });
  };

  useEffect(() => {
    applyPending();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, text]);

  // An open overlay closes on Escape.
  useEffect(() => {
    if (!navOverlay && !sheet) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      useEditor.setState({navOverlay: false, sheet: false});
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOverlay, sheet]);

  const onLocale = (next: string) => {
    if (scene?.sources[next]) open(scene.sources[next]!);
  };

  const noStories = scenes.length === 0 && storyFiles.length === 0;
  const compact = size === "compact";
  const showsPinned = pinned && !tutorialOpen && !compact;
  const hasScene = !!path && !noStories;
  if (path && text !== null) bindDoc(path, text);
  const focusedBlock = doc && doc.path === path ? doc.model.blocks[focus] : undefined;
  // Several rows: the details offer to save them as a custom command.
  const details = hasScene && !drafting && (hasDetails(focusedBlock, multi) || multi);
  const showsRight = hasScene && rightOn && !compact;
  // Compact: the stage floats beside the writing column (which keeps out of its strip) or docks above it.
  const stageDock = compact && rightOn && width > 0 ? floatingStageDock(width, scale) : null;
  // A narrow or short window: the tutorial offer is one small row, so the outline keeps its room.
  const offerChip = compact || (typeof window !== "undefined" && window.innerHeight / scale < 640);
  const rightWidth = Math.round(rightColumnWidth(width / scale) * scale);
  const sidebarWidth = tutorialOpen ? Math.max(300, navWidth) : Math.min(navWidth, Math.max(220, Math.round(width * 0.2)));
  // The scene list over the rail: focus goes in, Tab stays in, Esc closes it and returns to the toggle (lib/focus-trap.ts).
  const overlayShown = navOverlay && !showsPinned && !(tutorialOpen && !compact);
  useFocusTrap(overlayRef, overlayShown, () => useEditor.setState({navOverlay: false}));

  const navigator = (overlay: boolean) => (
    <Navigator
      currentPath={path}
      locale={locale}
      locales={locales}
      onLocale={onLocale}
      onOpen={open}
      onNewScene={() => setNewScene(true)}
      onDeleteScene={setDeleting}
      overlay={overlay}
    />
  );

  return (
    <SceneReachContext.Provider value={reach}>
    <div ref={frame} className="relative flex min-h-0 min-w-0 flex-1">
      {tutorialOpen && !compact ? (
        <>
          <Panel style={{width: sidebarWidth}} className="shrink-0">
            <TutorialPanel />
          </Panel>
          <Gutter onDrag={(delta) => setNavWidth((current) => {
            const next = Math.max(300, Math.min(480, Math.max(300, current) + delta));
            writeValue("prismatix.story.navWidth", String(next));
            return next;
          })} />
        </>
      ) : showsPinned ? (
        <>
          <Panel style={{width: sidebarWidth}} className="shrink-0">
            {navigator(false)}
            <TutorialOffer chip={offerChip} />
          </Panel>
          <Gutter onDrag={(delta) => setNavWidth((current) => {
            const next = Math.max(200, Math.min(420, current + delta));
            writeValue("prismatix.story.navWidth", String(next));
            return next;
          })} />
        </>
      ) : !compact ? (
        <>
          <Panel className="w-12 shrink-0 items-center gap-1 py-1.5" data-tour="story-rail">
            <IconButton icon={FolderOpen} label={t("nav.expand")} shortcut="mod+b" side="right" active={navOverlay} onClick={toggleNavigator} />
            <IconButton icon={Plus} label={t("nav.newScene")} side="right" onClick={() => setNewScene(true)} />
            <IconButton icon={GraduationCap} label={tt("title")} side="right" active={tutorialOpen} onClick={() => useTutorial.getState().show()} />
          </Panel>
          <div className="w-2 shrink-0" />
        </>
      ) : null}

      {/* The scene list as an overlay over the rail (or, compact, over the column). */}
      {overlayShown && (
        <>
          <div className="absolute inset-0 z-30" onMouseDown={() => useEditor.setState({navOverlay: false})} />
          <Panel
            ref={overlayRef}
            role="dialog"
            aria-label={t("nav.title")}
            style={{width: Math.min(320, Math.max(260, width - 48))}}
            className="glass-strong absolute top-0 bottom-0 left-0 z-40 shrink-0 shadow-2xl ring-1 ring-white/10"
          >
            {navigator(true)}
            <TutorialOffer chip={offerChip} />
          </Panel>
        </>
      )}
      {tutorialOpen && compact && (
        <Panel className="glass-strong absolute top-0 bottom-0 left-0 z-40 w-[min(360px,92%)] shadow-2xl ring-1 ring-white/10">
          <TutorialPanel />
        </Panel>
      )}

      <Panel className="relative min-w-0 flex-1">
        {noStories ? (
          <EmptyState icon={PenLine} title={t("empty.noScenes")} description={t("empty.noScenesHint")}>
            <button
              type="button"
              onClick={() => setNewScene(true)}
              className="flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
            >
              <FilePlus2 className="size-3.5" strokeWidth={1.75} /> {t("nav.newScene")}
            </button>
          </EmptyState>
        ) : path ? (
          <>
            {/* Block and source modes alike: autosave waits while the file conflicts. */}
            <ConflictBanner path={path} />
            <WriteHint />
            <StoryLang.Provider value={locale ?? manifest?.defaultLocale}>
              <BlockEditor
                key={path}
                path={path}
                text={text}
                scene={scene}
                loading={handle.loading}
                error={handle.error}
                reserveRight={stageDock?.place === "side" ? stageDock.reserve : 0}
                above={stageDock?.place === "top" ? <StagePreview path={path} strip /> : undefined}
                switcher={switcher}
              />
            </StoryLang.Provider>
            {stageDock?.place === "side" && (
              <div className="pointer-events-none absolute z-20" style={{right: floatingStageInset, bottom: floatingStageInset, width: floatingStageWidth}}>
                <div className="pointer-events-auto overflow-hidden rounded-lg shadow-2xl ring-1 ring-white/12">
                  <StagePreview path={path} floating />
                </div>
              </div>
            )}
          </>
        ) : (
          <EmptyState icon={PenLine} title={t("empty.pick")} description={t("empty.pickHint")} />
        )}
      </Panel>

      {showsRight && path && (
        <>
          <div className="w-2 shrink-0" />
          <Panel style={{width: rightWidth}} className="shrink-0">
            <StagePreview path={path} />
            {details && <Inspector path={path} />}
          </Panel>
        </>
      )}

      {/* Compact: the details open as a sheet over the column. */}
      {compact && sheet && hasScene && path && (
        <>
          <div className="absolute inset-0 z-30" onMouseDown={() => useEditor.setState({sheet: false})} />
          <Panel className="glass-strong absolute top-0 right-0 bottom-0 z-40 w-[min(380px,92%)] shadow-2xl ring-1 ring-white/10">
            <div className="flex h-9 shrink-0 items-center justify-end px-1.5">
              <IconButton icon={X} label={t("details.close")} onClick={() => useEditor.setState({sheet: false})} />
            </div>
            {details ? <Inspector path={path} /> : (
              <EmptyState icon={PenLine} title={t("details.none")} />
            )}
          </Panel>
        </>
      )}

      <JumpDialog onOpenScene={open} />
      <SaveMacroDialog />
      <DeleteSceneDialog
        sceneId={deleting}
        scope={storySceneHistory}
        onClose={() => setDeleting(null)}
        onDeleted={(id) => {
          if (scene?.id !== id) return;
          // The open scene is gone: show the one after it (or the entry scene).
          const order = scenes.map((item) => item.id);
          const remaining = useProject.getState().scenes;
          const next = remaining.find((item) => item.id === order[order.indexOf(id) + 1])
            ?? remaining.find((item) => item.id === useProject.getState().storyIndex?.entryScene) ?? remaining[0];
          if (next) open(scenePath(next, locale));
          else setPath(null);
        }}
      />
      <NewSceneDialog
        open={newScene}
        onOpenChange={setNewScene}
        onCreated={(id) => {
          const created = useProject.getState().scenes.find((item) => item.id === id);
          if (created) {
            // A new scene opens ready to write its first line.
            writeWhenOpened(scenePath(created, locale));
            open(scenePath(created, locale));
          }
        }}
      />
    </div>
    </SceneReachContext.Provider>
  );
}
