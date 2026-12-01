import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {FilePlus2, PanelLeftOpen, PanelRightOpen, PenLine} from "lucide-react";
import {cn} from "@/lib/utils";
import {fitSides, useWidth} from "@/lib/use-width";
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
import {bindDoc, doc, resetForPath, revealLabel, revealLine, storySceneHistory, useEditor} from "./controller";
import {togglePanel, useStoryCommands} from "./commands";
import {BlockEditor} from "./BlockEditor";
import {JumpDialog, NewSceneDialog} from "./Dialogs";
import {Inspector} from "./Inspector";
import {Navigator, scenePath} from "./Navigator";
import {stopPreview} from "./media";
import {TutorialOffer, TutorialPanel} from "./TutorialPanel";
import {WriteHint} from "./WriteHint";

// 劇本: scene navigator | block editor | inspector with a live stage. Three
// glass panels on the 8px gutter; the side panels resize and collapse. While
// the Story tutorial runs, its panel takes the navigator's place.

/** The Story workspace width below which the inspector collapses by itself (a 1366×768 laptop at 125 % is about 900). */
const narrowWidth = 1180;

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
  const root = useProject((state) => state.root);
  const scenes = useProject((state) => state.scenes);
  const files = useProject((state) => state.files);
  const manifest = useProject((state) => state.manifest);
  const storyIndex = useProject((state) => state.storyIndex);
  const reveal = useNav((state) => state.reveal);
  const navOpen = useEditor((state) => state.navOpen);
  const inspectorOpen = useEditor((state) => state.inspectorOpen);
  const tutorialOpen = useTutorial((state) => state.open);
  const [path, setPath] = useState<string | null>(null);
  const [newScene, setNewScene] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [navWidth, setNavWidth] = useState(() => readNumber("prismatix.story.navWidth", 280));
  const [inspectorWidth, setInspectorWidth] = useState(() => readNumber("prismatix.story.inspectorWidth", 300));
  const pendingReveal = useRef<{line?: number; label?: string} | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  // The inspector shown on a narrow window by the author (until the window is wide again).
  const [peek, setPeek] = useState(false);
  useEffect(() => {
    if (width >= narrowWidth) setPeek(false);
  }, [width]);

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
    if (root) writeValue(storageKey(root), next);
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
    pendingReveal.current = {line: reveal.line, label: reveal.label};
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
      else if (target.line) revealLine(target.line);
    });
  };

  useEffect(() => {
    applyPending();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, text]);

  const onLocale = (next: string) => {
    if (scene?.sources[next]) open(scene.sources[next]!);
  };

  const noStories = scenes.length === 0 && storyFiles.length === 0;

  // On a small window the side panels give way before the editor does.
  const showsNav = navOpen && !tutorialOpen;
  // Below this width the inspector steps aside by itself (a strip brings it back) so the script stays readable;
  // it comes back on its own when the window is wide again.
  const narrow = width > 0 && width < narrowWidth;
  const inspectorWanted = inspectorOpen && !!path && !noStories;
  const showsInspector = inspectorWanted && (!narrow || peek);
  const [fitNav, fitInspector] = fitSides(
    width - 16,
    [showsNav ? navWidth : tutorialOpen ? Math.max(300, navWidth) : 40, showsInspector ? inspectorWidth : 0],
    [showsNav ? 200 : tutorialOpen ? 260 : 40, showsInspector ? 220 : 0],
    480,
  );

  return (
    <div ref={frame} className="flex min-h-0 min-w-0 flex-1">
      {tutorialOpen ? (
        <>
          <Panel style={{width: fitNav}} className="shrink-0">
            <TutorialPanel />
          </Panel>
          <Gutter onDrag={(delta) => setNavWidth((width) => {
            const next = Math.max(300, Math.min(480, Math.max(300, width) + delta));
            writeValue("prismatix.story.navWidth", String(next));
            return next;
          })} />
        </>
      ) : navOpen ? (
        <>
          <Panel style={{width: fitNav}} className="shrink-0">
            <Navigator
              currentPath={path}
              locale={locale}
              locales={locales}
              onLocale={onLocale}
              onOpen={open}
              onNewScene={() => setNewScene(true)}
              onDeleteScene={setDeleting}
            />
            <TutorialOffer />
          </Panel>
          <Gutter onDrag={(delta) => setNavWidth((width) => {
            const next = Math.max(180, Math.min(420, width + delta));
            writeValue("prismatix.story.navWidth", String(next));
            return next;
          })} />
        </>
      ) : (
        <>
          <Panel className="w-10 shrink-0 items-center py-1.5">
            <IconButton icon={PanelLeftOpen} label={t("nav.expand")} shortcut="mod+b" side="right" onClick={() => togglePanel("navOpen")} />
          </Panel>
          <div className="w-2 shrink-0" />
        </>
      )}

      <Panel className="min-w-0 flex-1">
        {noStories ? (
          <EmptyState icon={PenLine} title={t("empty.noScenes")} description={t("empty.noScenesHint")}>
            <button
              type="button"
              onClick={() => setNewScene(true)}
              className="flex h-7 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground"
            >
              <FilePlus2 className="size-3.5" strokeWidth={1.75} /> {t("nav.newScene")}
            </button>
          </EmptyState>
        ) : path ? (
          <>
            {/* Block and source modes alike: autosave waits while the file conflicts. */}
            <ConflictBanner path={path} />
            <WriteHint />
            <BlockEditor key={path} path={path} text={text} scene={scene} loading={handle.loading} error={handle.error} />
          </>
        ) : (
          <EmptyState icon={PenLine} title={t("empty.pick")} description={t("empty.pickHint")} />
        )}
      </Panel>

      {inspectorWanted && !showsInspector && (
        <>
          <div className="w-2 shrink-0" />
          <Panel className="w-10 shrink-0 items-center py-1.5">
            <IconButton icon={PanelRightOpen} label={t("toolbar.inspector")} side="left" onClick={() => setPeek(true)} />
          </Panel>
        </>
      )}
      {showsInspector && path && (
        <>
          <Gutter onDrag={(delta) => setInspectorWidth((width) => {
            const next = Math.max(260, Math.min(520, width - delta));
            writeValue("prismatix.story.inspectorWidth", String(next));
            return next;
          })} />
          <Panel style={{width: fitInspector}} className={cn("shrink-0")}>
            <Inspector path={path} />
          </Panel>
        </>
      )}

      <JumpDialog onOpenScene={open} />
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
          if (created) open(scenePath(created, locale));
        }}
      />
    </div>
  );
}
