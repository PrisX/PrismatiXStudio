import * as React from "react";
import {
  Activity, ArrowLeftRight, Blend, Camera, ChartGantt, Clapperboard, Copy, Diamond, Drama, FilePlus2, Maximize2, MoreHorizontal,
  Move, Palette, PanelLeftOpen, PersonStanding, Play, Sparkle, Trash2, UserRoundPlus, WandSparkles, ZoomIn, ZoomOut, type LucideIcon,
} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useRegisterCommands} from "@/lib/commands";
import {useNav} from "@/lib/nav";
import {fs} from "@/lib/host/bridge";
import {t as translate} from "@/lib/i18n";
import {motion} from "@/lib/i18n/messages/motion";
import {addFileAction, historyStep, recordDiskChange, undoLatest, useEditHistory} from "@/lib/project/history";
import {basename, dirname, useProject} from "@/lib/project/store";
import {parseMotion, serializeMotion} from "@/lib/motion/model";
import {IconButton, NewButton, Panel, PanelHeader, Pill, SearchInput} from "@/components/studio/primitives";
import {dockedSides, useViewportWidth} from "@/lib/use-width";
import {useUiScale} from "@/lib/ui-scale";
import {useFocusTrap} from "@/lib/focus-trap";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger} from "@/components/ui/dropdown-menu";
import {useMotionT} from "./shared";
import {motionEditor, motionHistory} from "./history";
import {useMotionUi, type ActionsTab, type MotionSection, type TransitionsTab} from "./state";
import {ClipEditor, ClipsEmpty} from "./clips/ClipEditor";
import {NewClipDialog} from "./clips/NewClipDialog";
import {useClip} from "./clips/store";
import {
  addKeyAtPlayhead, copySelection, cutSelection, deleteSelection, goTo, jumpKey, paste, selectAllKeys, shuttle, stepFrames, togglePlay,
} from "./clips/commands";
import {timelineApi} from "./clips/timeline-api";
import {PerformanceList} from "./performances/PerformanceList";
import {fileKey} from "./performances/model";

// 演出 · Motion: composed .pxmotion clips with a keyframe timeline, a
// playground for character actions, whole-screen transitions and stage
// effects, the performances [perform] plays (.pxperform), custom .pxeffect
// shaders, and .pxtimeline/.pxanim timelines.

const ActionsLab = React.lazy(() => import("./actions/ActionsLab"));
const TransitionsLab = React.lazy(() => import("./transitions/TransitionsLab"));
const EffectsEditor = React.lazy(() => import("./effects/EffectsEditor"));
const TimelinesEditor = React.lazy(() => import("./timelines/TimelinesEditor"));
const PerformancesSection = React.lazy(() => import("./performances/PerformancesSection"));

const sections: {id: MotionSection; icon: LucideIcon}[] = [
  {id: "clips", icon: Clapperboard},
  {id: "actions", icon: PersonStanding},
  {id: "transitions", icon: Blend},
  {id: "performances", icon: Drama},
  {id: "effects", icon: WandSparkles},
  {id: "timelines", icon: ChartGantt},
];

const actionTabs: {id: ActionsTab; icon: LucideIcon}[] = [
  {id: "act", icon: PersonStanding},
  {id: "move", icon: Move},
  {id: "show", icon: UserRoundPlus},
];

const transitionTabs: {id: TransitionsTab; icon: LucideIcon}[] = [
  {id: "transition", icon: ArrowLeftRight},
  {id: "flash", icon: Sparkle},
  {id: "shake", icon: Activity},
  {id: "tone", icon: Palette},
  {id: "camera", icon: Camera},
];

function useMotionFiles() {
  const files = useProject((state) => state.files);
  return React.useMemo(() => {
    const visible = files.filter((file) => file.kind === "file" && !file.path.includes("/.prismatix"));
    const by = (pattern: RegExp) => visible.filter((file) => pattern.test(file.path)).sort((a, b) => a.path.localeCompare(b.path));
    return {clips: by(/\.pxmotion$/iu), effects: by(/\.pxeffect$/iu), timelines: by(/\.(pxtimeline|pxanim)$/iu), shaders: by(/\.hlsl$/iu)};
  }, [files]);
}

function FileRow({path, active, onOpen, onDuplicate, onDelete, meta}: {
  path: string;
  active: boolean;
  onOpen(): void;
  onDuplicate?: () => void;
  onDelete?: () => void;
  meta?: React.ReactNode;
}) {
  const t = useMotionT();
  const rel = useProject((state) => state.rel);
  const folder = dirname(rel(path));
  return (
    <div className={cn("group/file flex items-center rounded-md transition-colors", active ? "bg-surface-3 ring-1 ring-inset ring-edge-strong" : "hover:bg-white/[0.05]")}>
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 flex-col items-start px-2 py-1.5 text-left">
        <span className={cn("w-full truncate text-sm", active ? "text-foreground" : "text-muted-foreground group-hover/file:text-foreground")}>
          {basename(path).replace(/\.[^.]+$/u, "")}
        </span>
        <span className="flex w-full items-center gap-1 truncate text-xs text-faint-foreground">{folder}{meta}</span>
      </button>
      {(onDuplicate || onDelete) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={t("file.more")} className="mr-1 flex size-6 items-center justify-center rounded text-faint-foreground opacity-0 group-hover/file:opacity-100 hover:text-foreground data-[state=open]:opacity-100">
              <MoreHorizontal className="size-3.5" strokeWidth={1.75} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-44">
            {onDuplicate && <DropdownMenuItem onSelect={onDuplicate}><Copy /> {t("file.duplicate")}</DropdownMenuItem>}
            {onDuplicate && onDelete && <DropdownMenuSeparator />}
            {onDelete && <DropdownMenuItem variant="destructive" onSelect={onDelete}><Trash2 /> {t("file.delete")}</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/** Moves a file to the project trash, as a step of the Motion history (with Undo on its toast). */
export async function trashWithUndo(path: string, label: string, onGone?: () => void) {
  const root = useProject.getState().root;
  if (!root) return;
  await useProject.getState().saveAll();
  let {trashed} = await fs.trash(path, root);
  useProject.getState().forget(path);
  onGone?.();
  await useProject.getState().refreshFiles();
  addFileAction({
    undo: () => fs.restore(trashed, path),
    redo: async () => {
      useProject.getState().forget(path);
      trashed = (await fs.trash(path, root)).trashed;
    },
  }, {scope: motionHistory, label});
  toast(label, {action: {label: translate(motion, "action.undo"), onClick: () => undoLatest(motionHistory, label)}});
}

function SubNav<T extends string>({items, value, onChange, label}: {items: {id: T; icon: LucideIcon}[]; value: T; onChange(id: T): void; label: (id: T) => string}) {
  return (
    <div className="space-y-0.5 p-1.5">
      {items.map(({id, icon: Icon}) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          className={cn("flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors",
            value === id ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground")}
        >
          <Icon className={cn("size-3.5", value === id ? "text-foreground" : "text-faint-foreground")} strokeWidth={1.75} />
          {label(id)}
        </button>
      ))}
    </div>
  );
}

function Sidebar({onNewClip, className}: {onNewClip(): void; className?: string}) {
  const t = useMotionT();
  const ui = useMotionUi();
  const files = useMotionFiles();
  const [query, setQuery] = React.useState("");
  const counts: Partial<Record<MotionSection, number>> = {clips: files.clips.length, effects: files.effects.length, timelines: files.timelines.length};
  const filter = (list: {path: string}[]) => {
    const lowered = query.trim().toLowerCase();
    return lowered ? list.filter((file) => file.path.toLowerCase().includes(lowered)) : list;
  };

  const duplicateClip = async (path: string) => {
    await historyStep(motionHistory, t("file.duplicated", {name: basename(path)}), async () => {
      const {path: copy} = await fs.copy(path, path);
      const text = await fs.read(copy);
      const parsed = parseMotion(text);
      if (parsed.doc) await fs.write(copy, serializeMotion({...parsed.doc, id: basename(copy).replace(/\.pxmotion$/u, "").replace(/[^A-Za-z0-9._-]/gu, "-")}));
      // Undo trashes the copy.
      await recordDiskChange(copy, null);
      await useProject.getState().refreshFiles();
      ui.openClip(copy);
    });
  };

  return (
    <Panel className={className ?? "w-[13rem] xl:w-[17.5rem] shrink-0"}>
      <PanelHeader icon={Clapperboard} title={t("ws.title")} subtitle={t("ws.subtitle")} />
      <nav className="hairline-b space-y-0.5 p-1.5">
        {sections.map(({id, icon: Icon}) => (
          <button
            key={id}
            type="button"
            onClick={() => ui.setSection(id)}
            className={cn("flex min-h-9 w-full items-center gap-2.5 rounded-md px-2 py-1 text-left transition-colors",
              ui.section === id ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground")}
          >
            <Icon className={cn("size-4", ui.section === id ? "text-foreground" : "text-faint-foreground")} strokeWidth={1.75} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{t(`section.${id}`)}</span>
              <span className="block truncate text-xs text-faint-foreground">{t(`section.${id}.hint`)}</span>
            </span>
            {counts[id] !== undefined && counts[id]! > 0 && <Pill>{counts[id]}</Pill>}
          </button>
        ))}
      </nav>
      <div className="flex min-h-0 flex-1 flex-col">
        {ui.section === "actions" && <SubNav items={actionTabs} value={ui.actionsTab} onChange={ui.setActionsTab} label={(id) => t(`actions.tab.${id}`)} />}
        {ui.section === "transitions" && <SubNav items={transitionTabs} value={ui.transitionsTab} onChange={ui.setTransitionsTab} label={(id) => t(`transitions.tab.${id}`)} />}
        {ui.section === "performances" && <PerformanceList />}
        {(ui.section === "clips" || ui.section === "effects" || ui.section === "timelines") && (
          <>
            <div className="flex items-center gap-1 p-1.5 pb-1">
              <SearchInput value={query} onChange={setQuery} placeholder={t("file.search")} className="min-w-0 flex-1" />
              {(ui.section === "clips" || ui.section === "effects" || ui.section === "timelines") && (
                <NewButton icon={FilePlus2} tooltip={t(`file.new.${ui.section}`)} onClick={ui.section === "clips" ? onNewClip : () => ui.setCreating(ui.section)}>
                  {t("file.newShort")}
                </NewButton>
              )}
            </div>
            <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-1.5 pt-0">
              {ui.section === "clips" && filter(files.clips).map((file) => (
                <FileRow
                  key={file.path}
                  path={file.path}
                  active={ui.clip === file.path}
                  onOpen={() => ui.openClip(file.path)}
                  onDuplicate={() => void duplicateClip(file.path)}
                  onDelete={() => void trashWithUndo(file.path, t("file.trashed", {name: basename(file.path)}), () => {
                    if (useMotionUi.getState().clip === file.path) ui.openClip(null);
                  })}
                />
              ))}
              {ui.section === "effects" && filter(files.effects).map((file) => (
                <FileRow key={file.path} path={file.path} active={ui.effect === file.path} onOpen={() => ui.openEffect(file.path)}
                  onDelete={() => void trashWithUndo(file.path, t("file.trashed", {name: basename(file.path)}), () => {
                    if (useMotionUi.getState().effect === file.path) ui.openEffect(null);
                  })} />
              ))}
              {ui.section === "timelines" && filter(files.timelines).map((file) => (
                <FileRow key={file.path} path={file.path} active={ui.timeline === file.path} onOpen={() => ui.openTimeline(file.path)}
                  meta={<span className="ml-auto font-mono">{file.path.endsWith(".pxanim") ? ".pxanim" : ".pxtimeline"}</span>}
                  onDelete={() => void trashWithUndo(file.path, t("file.trashed", {name: basename(file.path)}), () => {
                    if (useMotionUi.getState().timeline === file.path) ui.openTimeline(null);
                  })} />
              ))}
              {((ui.section === "clips" && files.clips.length === 0) || (ui.section === "effects" && files.effects.length === 0) ||
                (ui.section === "timelines" && files.timelines.length === 0)) && (
                <p className="px-2 py-4 text-xs leading-relaxed text-faint-foreground">{t(`file.none.${ui.section}`)}</p>
              )}
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}

function useClipCommands(onNewClip: () => void) {
  const t = useMotionT();
  const section = useMotionUi((state) => state.section);
  const group = t("ws.title");
  useRegisterCommands(() => {
    const ready = () => useMotionUi.getState().section === "clips" && useClip.getState().doc !== null;
    const keys = () => ready() && useClip.getState().selectedKeys.length > 0;
    const base = {group, enabled: ready};
    return [
      {...base, id: "motion.play", title: t("cmd.play"), icon: Play, shortcut: "space", run: togglePlay},
      {...base, id: "motion.addKey", title: t("cmd.addKey"), icon: Diamond, shortcut: "k", run: addKeyAtPlayhead},
      {...base, id: "motion.deleteKey", title: t("cmd.delete"), icon: Trash2, shortcut: "delete", run: deleteSelection},
      {...base, id: "motion.deleteKey.backspace", title: t("cmd.delete"), shortcut: "backspace", hidden: true, run: deleteSelection},
      {group, id: "motion.newClip", title: t("cmd.newClip"), icon: FilePlus2, shortcut: "alt+n", run: onNewClip},
      {...base, id: "motion.zoomIn", title: t("zoom.in"), icon: ZoomIn, shortcut: "=", run: () => useClip.getState().set({zoom: Math.min(4000, useClip.getState().zoom * 1.4)})},
      {...base, id: "motion.zoomOut", title: t("zoom.out"), icon: ZoomOut, shortcut: "-", run: () => useClip.getState().set({zoom: Math.max(8, useClip.getState().zoom / 1.4)})},
      {...base, id: "motion.zoomFit", title: t("zoom.fit"), icon: Maximize2, shortcut: "shift+z", run: () => timelineApi.fit()},
      {...base, id: "motion.start", title: t("transport.start"), shortcut: "home", run: () => goTo("start")},
      {...base, id: "motion.end", title: t("transport.end"), shortcut: "end", run: () => goTo("end")},
      {...base, id: "motion.prevFrame", title: t("cmd.prevFrame"), shortcut: ",", run: () => stepFrames(-1)},
      {...base, id: "motion.nextFrame", title: t("cmd.nextFrame"), shortcut: ".", run: () => stepFrames(1)},
      {...base, id: "motion.prevKey", title: t("transport.prevKey"), shortcut: "shift+arrowleft", run: () => jumpKey(-1)},
      {...base, id: "motion.nextKey", title: t("transport.nextKey"), shortcut: "shift+arrowright", run: () => jumpKey(1)},
      {...base, id: "motion.shuttleBack", title: t("cmd.shuttleBack"), shortcut: "j", run: () => shuttle(-1)},
      {...base, id: "motion.shuttleForward", title: t("cmd.shuttleForward"), shortcut: "l", run: () => shuttle(1)},
      {...base, id: "motion.copy", title: t("cmd.copyKeys"), shortcut: "mod+c", enabled: keys, run: () => void copySelection()},
      {...base, id: "motion.cut", title: t("cmd.cutKeys"), shortcut: "mod+x", enabled: keys, run: cutSelection},
      {...base, id: "motion.paste", title: t("cmd.pasteKeys"), shortcut: "mod+v", enabled: () => ready() && useClip.getState().clipboard.length > 0, run: paste},
      {...base, id: "motion.selectAll", title: t("cmd.selectAllKeys"), shortcut: "mod+a", run: selectAllKeys},
      {...base, id: "motion.escape", title: t("cmd.clearSelection"), shortcut: "escape", hidden: true, run: () => {
        useClip.getState().setSelectedKeys([]);
        useClip.getState().selectMarker(null);
      }},
    ];
  }, [t, section]);
}

function useReveal() {
  const reveal = useNav((state) => state.reveal);
  React.useEffect(() => {
    if (!reveal || reveal.workspace !== "motion") return;
    const ui = useMotionUi.getState();
    const path = reveal.path;
    if (path?.endsWith(".pxmotion")) ui.openClip(path);
    else if (path?.endsWith(".pxperform")) ui.openPerformance(fileKey(useProject.getState().rel(path)));
    else if (path?.endsWith(".pxeffect")) ui.openEffect(path);
    else if (path && /\.(pxtimeline|pxanim)$/u.test(path)) ui.openTimeline(path);
    else if (path?.endsWith(".hlsl")) ui.setSection("effects");
    const item = reveal.item;
    if (item && ["clips", "actions", "transitions", "effects", "timelines", "performances"].includes(item)) ui.setSection(item as MotionSection);
    // A performance by its name in the Story (`performance:impact`): the project's one by that name, else the built-in one.
    else if (item?.startsWith("performance:")) ui.openPerformance(`name:${item.slice("performance:".length)}`);
    else if (item && ["act", "move", "show"].includes(item)) ui.setActionsTab(item as ActionsTab);
    else if (item && ["transition", "flash", "shake", "tone", "camera"].includes(item)) ui.setTransitionsTab(item as TransitionsTab);
  }, [reveal?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
}

export default function MotionWorkspace() {
  const section = useMotionUi((state) => state.section);
  const clip = useMotionUi((state) => state.clip);
  const files = useMotionFiles();
  const [newClip, setNewClip] = React.useState(false);
  const openNew = React.useCallback(() => {
    useMotionUi.getState().setSection("clips");
    setNewClip(true);
  }, []);
  useClipCommands(openNew);
  useReveal();
  const t = useMotionT();
  useEditHistory(motionHistory, {group: t("ws.title"), editor: motionEditor});
  const docked = dockedSides(useViewportWidth(), useUiScale((state) => state.scale));
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const drawerRef = React.useRef<HTMLDivElement>(null);
  useFocusTrap(drawerRef, !docked.left && drawerOpen, () => setDrawerOpen(false));
  // A section or a file picked: the drawer gives way to it.
  React.useEffect(() => setDrawerOpen(false), [section, clip]);

  // A clip that disappeared from disk closes.
  React.useEffect(() => {
    if (clip && files.clips.length > 0 && !files.clips.some((file) => file.path === clip)) useMotionUi.getState().openClip(null);
  }, [clip, files.clips]);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 gap-2">
      {docked.left ? <Sidebar onNewClip={openNew} /> : (
        // A small window or a large interface size: the sections as named icons, the full list in a drawer (lib/use-width.ts dockedSides).
        <>
          <Panel className="w-12 shrink-0 items-center gap-0.5 overflow-y-auto py-1.5 [scrollbar-width:none]" aria-label={t("ws.title")}>
            <IconButton icon={PanelLeftOpen} label={t("ws.drawer")} side="right" active={drawerOpen} aria-expanded={drawerOpen} onClick={() => setDrawerOpen(!drawerOpen)} />
            <div className="my-1 h-px w-6 shrink-0 bg-white/10" />
            {sections.map(({id, icon}) => (
              <IconButton key={id} icon={icon} label={t(`section.${id}`)} side="right" active={section === id} aria-current={section === id ? "page" : undefined}
                onClick={() => useMotionUi.getState().setSection(id)} />
            ))}
          </Panel>
          {drawerOpen && (
            <>
              <div className="fixed inset-0 z-30" onMouseDown={() => setDrawerOpen(false)} />
              <div ref={drawerRef} role="dialog" aria-label={t("ws.drawer")} className="absolute top-0 bottom-0 left-0 z-40 flex">
                <Sidebar onNewClip={openNew} className="glass-strong w-[min(17.5rem,80vw)] shadow-2xl ring-1 ring-white/10" />
              </div>
            </>
          )}
        </>
      )}
      <React.Suspense fallback={<Panel className="flex-1" />}>
        {section === "clips" && (clip ? <ClipEditor /> : <ClipsEmpty clipCount={files.clips.length} />)}
        {section === "actions" && <ActionsLab />}
        {section === "transitions" && <TransitionsLab />}
        {section === "performances" && <PerformancesSection />}
        {section === "effects" && <EffectsEditor shaders={files.shaders.map((file) => file.path)} />}
        {section === "timelines" && <TimelinesEditor />}
      </React.Suspense>
      <NewClipDialog open={newClip} onOpenChange={setNewClip} />
    </div>
  );
}
