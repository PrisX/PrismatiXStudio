import {ArrowRight, Asterisk, Check, ClipboardPaste, Copy, CopyPlus, ExternalLink, FilePlus2, Flag, FolderInput, FolderPlus, Hash, IterationCw, LayoutGrid, ListChecks, Maximize, MousePointer2, PenLine, Play, Scissors, SquareDashedMousePointer, Tags, Trash2, type LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {flowMessages} from "@/lib/i18n/messages/flow";
import {useProject} from "@/lib/project/store";
import type {FlowGraph} from "@/lib/flow/graph";
import {topKey} from "@/lib/flow/graph";
import {chapterKey, unlistedChapter, type Point} from "@/lib/flow/layout";
import {
  ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuShortcut, ContextMenuSub,
  ContextMenuSubContent, ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import {ShortcutKeys} from "@/components/studio/primitives";
import {useFlowUi} from "../ui";
import {copyText, createStoryIndexFromMain, deleteChapter, moveScenesTo, openInStory, playFrom, setEntry} from "../actions";

// The canvas's right-click menus: one for scenes (or labels, without a story
// index; several at once when the click lands on a selection), one for a
// connection, one for a chapter frame and one for the empty canvas. Each item
// names its key where it has one; the keys themselves are commands
// registered by the canvas.

export type MenuTarget =
  | {kind: "nodes"; type: "scene" | "label"; ids: string[]}
  | {kind: "edge"; id: string}
  | {kind: "chapter"; id: string}
  | {kind: "pane"; point: Point};

/** What only the canvas can do (it owns the view and the node positions). */
export interface CanvasOps {
  fit(): void;
  fitNodes(ids: string[]): void;
  autoLayout(): void;
  selectAll(): void;
  newSceneAt(point: Point): void;
  duplicate(ids: string[]): void;
  copy(ids: string[]): void;
  paste(point?: Point): void;
  remove(ids: string[]): void;
}

function Item({icon: Icon, label, shortcut, onSelect, danger, disabled}: {
  icon?: LucideIcon;
  label: string;
  shortcut?: string;
  onSelect(): void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <ContextMenuItem
      disabled={disabled}
      // After the menu has closed and given focus back, so a dialog or an inline field can take it.
      onSelect={() => requestAnimationFrame(onSelect)}
      className={cn("gap-2 text-xs", danger && "text-danger focus:text-danger [&_svg:not([class*='text-'])]:text-danger")}
    >
      {Icon ? <Icon className="size-3.5" strokeWidth={1.75} /> : <span className="size-3.5" />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {shortcut && <ContextMenuShortcut className="tracking-normal"><ShortcutKeys shortcut={shortcut} /></ContextMenuShortcut>}
    </ContextMenuItem>
  );
}

const contentClass = "glass-strong w-60 border-white/10";

function pick(connection: "jump" | "choice" | "call", source: string) {
  useFlowUi.getState().pick({kind: "connect", connection, source});
}

function SceneMenu({graph, ids, ops}: {graph: FlowGraph; ids: string[]; ops: CanvasOps}) {
  const t = useT(flowMessages);
  const index = useProject((state) => state.storyIndex);
  const expanded = useFlowUi((state) => state.expanded);
  const showLabels = useFlowUi((state) => state.showLabels);
  const scenes = ids.map((id) => graph.byId.get(id)).filter((scene) => scene !== undefined);
  const scene = scenes[0];
  if (!scene) return null;
  const many = scenes.length > 1;
  const chapterOptions = [
    ...(index?.chapters ?? []).map((chapter) => ({id: chapter.id, title: chapter.title || chapter.id})),
    {id: unlistedChapter, title: t("chapter.unlisted")},
  ];
  const sameChapter = scenes.every((item) => chapterKey(item.chapterId) === chapterKey(scene.chapterId));
  const open = showLabels ? !expanded.has(scene.id) : expanded.has(scene.id);
  return (
    <ContextMenuContent className={contentClass}>
      {many && <ContextMenuLabel className="text-2xs font-normal text-faint-foreground">{t("menu.selected", {count: scenes.length})}</ContextMenuLabel>}
      {!many && (
        <>
          <Item icon={ExternalLink} label={t("menu.open")} shortcut="enter" onSelect={() => openInStory(scene.id)} />
          <Item icon={Play} label={t("menu.play")} onSelect={() => playFrom(scene.id)} />
          <ContextMenuSeparator />
          {index && <Item icon={PenLine} label={t("menu.rename")} shortcut="f2" onSelect={() => useFlowUi.getState().rename({type: "scene", id: scene.id})} />}
          {index && <Item icon={Flag} label={t("menu.setEntry")} disabled={scene.entry} onSelect={() => void setEntry(scene.id)} />}
          <Item icon={ArrowRight} label={t("menu.connectJump")} onSelect={() => pick("jump", scene.id)} />
          <Item icon={ListChecks} label={t("menu.connectChoice")} onSelect={() => pick("choice", scene.id)} />
          {scene.sections.length > 1 && (
            <Item icon={Asterisk} label={open ? t("node.collapse") : t("node.expand")} onSelect={() => useFlowUi.getState().toggleExpanded(scene.id)} />
          )}
          <ContextMenuSeparator />
        </>
      )}
      {index && <Item icon={CopyPlus} label={t("menu.duplicate")} shortcut="mod+d" onSelect={() => ops.duplicate(ids)} />}
      {index && <Item icon={Copy} label={t("menu.copy")} shortcut="mod+c" onSelect={() => ops.copy(ids)} />}
      {index && (
        <ContextMenuSub>
          <ContextMenuSubTrigger className="gap-2 text-xs">
            <FolderInput className="size-3.5" strokeWidth={1.75} />{t("menu.moveTo")}
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="glass-strong max-h-72 w-52 overflow-y-auto border-white/10">
            {chapterOptions.map((chapter) => (
              <Item
                key={chapter.id}
                icon={sameChapter && chapterKey(scene.chapterId) === chapter.id ? MousePointer2 : undefined}
                label={chapter.title}
                disabled={sameChapter && chapterKey(scene.chapterId) === chapter.id}
                onSelect={() => void moveScenesTo(ids, chapter.id === unlistedChapter ? null : chapter.id, chapter.title)}
              />
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
      )}
      {!many && <Item icon={Hash} label={t("menu.copyId")} onSelect={() => copyText(scene.id)} />}
      {index && (
        <>
          <ContextMenuSeparator />
          <Item icon={Trash2} label={many ? t("menu.deleteMany", {count: scenes.length}) : t("menu.delete")} shortcut="delete" danger onSelect={() => ops.remove(ids)} />
        </>
      )}
    </ContextMenuContent>
  );
}

function LabelMenu({graph, sceneId, ids}: {graph: FlowGraph; sceneId: string; ids: string[]}) {
  const t = useT(flowMessages);
  const scene = graph.byId.get(sceneId);
  const key = ids[0]!;
  const section = scene?.sections.find((item) => (item.label ?? topKey) === key);
  if (!scene || !section) return null;
  const first = scene.sections.find((item) => item.label !== null || item.hasContent) === section;
  if (ids.length > 1) {
    return (
      <ContextMenuContent className={contentClass}>
        <ContextMenuLabel className="text-2xs font-normal text-faint-foreground">{t("menu.selected", {count: ids.length})}</ContextMenuLabel>
      </ContextMenuContent>
    );
  }
  return (
    <ContextMenuContent className={contentClass}>
      <Item icon={ExternalLink} label={t("menu.open")} shortcut="enter" onSelect={() => openInStory(sceneId, {label: section.label ?? undefined, line: section.line})} />
      <Item icon={Play} label={t("menu.play")} onSelect={() => playFrom(sceneId, section.line)} />
      <ContextMenuSeparator />
      <Item icon={ArrowRight} label={t("menu.connectJump")} onSelect={() => pick("jump", key)} />
      <Item icon={ListChecks} label={t("menu.connectChoice")} onSelect={() => pick("choice", key)} />
      <Item icon={IterationCw} label={t("menu.connectCall")} onSelect={() => pick("call", key)} />
      {section.label && !first && (
        <Item icon={Scissors} label={t("scene.split")} onSelect={() => {
          const label = section.label!;
          void createStoryIndexFromMain().then((ok) => ok && useFlowUi.getState().openDialog({kind: "split", sceneId: useProject.getState().scenes[0]?.id ?? sceneId, label}));
        }} />
      )}
      {section.label && (
        <>
          <ContextMenuSeparator />
          <Item icon={Hash} label={t("menu.copyName")} onSelect={() => copyText(section.label!)} />
        </>
      )}
    </ContextMenuContent>
  );
}

function EdgeMenu({graph, id}: {graph: FlowGraph; id: string}) {
  const t = useT(flowMessages);
  const edge = graph.edgesById.get(id);
  if (!edge) return null;
  const ui = () => useFlowUi.getState();
  const target = edge.target && !edge.internal && graph.byId.has(edge.target) ? edge.target : null;
  return (
    <ContextMenuContent className={contentClass}>
      <ContextMenuLabel className="flex items-center gap-1.5 text-2xs font-normal text-faint-foreground">
        {t(`edge.${edge.kind}` as const)} · {t("edge.line", {line: edge.line})}
      </ContextMenuLabel>
      <Item icon={ExternalLink} label={t("menu.edge.open")} shortcut="enter" onSelect={() => openInStory(edge.sceneId, {line: edge.line})} />
      <Item icon={ArrowRight} label={t("menu.edge.retarget")} onSelect={() => {
        ui().select({type: "edge", id});
        ui().pick({kind: "retarget", edgeId: id});
      }} />
      <ContextMenuSeparator />
      <Item icon={MousePointer2} label={t("menu.edge.source")} onSelect={() => {
        ui().select({type: "scene", id: edge.sceneId});
        ui().focusNode(edge.sceneId);
      }} />
      {target && (
        <Item icon={MousePointer2} label={t("menu.edge.target")} onSelect={() => {
          ui().select({type: "scene", id: target});
          ui().focusNode(target);
        }} />
      )}
      <ContextMenuSeparator />
      <Item icon={Trash2} label={t("edge.delete")} shortcut="delete" danger onSelect={() => ui().openDialog({kind: "deleteEdge", edgeId: id})} />
    </ContextMenuContent>
  );
}

function ChapterMenu({graph, id, ops}: {graph: FlowGraph; id: string; ops: CanvasOps}) {
  const t = useT(flowMessages);
  const index = useProject((state) => state.storyIndex);
  const chapter = index?.chapters.find((item) => item.id === id);
  const members = graph.scenes.filter((scene) => chapterKey(scene.chapterId) === id).map((scene) => scene.id);
  const ui = () => useFlowUi.getState();
  return (
    <ContextMenuContent className={contentClass}>
      {chapter && <Item icon={PenLine} label={t("menu.rename")} shortcut="f2" onSelect={() => ui().rename({type: "chapter", id})} />}
      {chapter && <Item icon={FilePlus2} label={t("chapter.newScene")} onSelect={() => ui().openDialog({kind: "newScene", chapterId: id})} />}
      <Item icon={SquareDashedMousePointer} label={t("menu.chapter.select")} disabled={members.length === 0} onSelect={() => ui().selectNodes("scene", members, members[0])} />
      <Item icon={Maximize} label={t("menu.chapter.fit")} disabled={members.length === 0} onSelect={() => ops.fitNodes(members)} />
      {chapter && <Item icon={Hash} label={t("menu.copyId")} onSelect={() => copyText(id)} />}
      {chapter && (
        <>
          <ContextMenuSeparator />
          <Item icon={Trash2} label={members.length > 0 ? `${t("chapter.delete")} · ${t("chapter.deleteBlocked")}` : t("chapter.delete")} danger disabled={members.length > 0} onSelect={() => {
            void deleteChapter(id);
            ui().select(null);
          }} />
        </>
      )}
    </ContextMenuContent>
  );
}

function PaneMenu({point, labelMode, ops}: {point: Point; labelMode: boolean; ops: CanvasOps}) {
  const t = useT(flowMessages);
  const index = useProject((state) => state.storyIndex);
  const clipboard = useFlowUi((state) => state.clipboard);
  const showLabels = useFlowUi((state) => state.showLabels);
  const ui = () => useFlowUi.getState();
  return (
    <ContextMenuContent className={contentClass}>
      {index && <Item icon={FilePlus2} label={t("menu.newSceneHere")} shortcut="n" onSelect={() => ops.newSceneAt(point)} />}
      {index && <Item icon={FolderPlus} label={t("toolbar.newChapter")} shortcut="shift+n" onSelect={() => ui().openDialog({kind: "newChapter"})} />}
      {index && <Item icon={ClipboardPaste} label={t("menu.paste")} shortcut="mod+v" disabled={clipboard.length === 0} onSelect={() => ops.paste(point)} />}
      {!index && <Item icon={FolderPlus} label={t("noIndex.create")} onSelect={() => ui().openDialog({kind: "createIndex"})} />}
      <ContextMenuSeparator />
      <Item icon={SquareDashedMousePointer} label={t("menu.selectAll")} shortcut="mod+a" onSelect={ops.selectAll} />
      <Item icon={LayoutGrid} label={t("toolbar.autoLayout")} shortcut="shift+l" onSelect={ops.autoLayout} />
      <Item icon={Maximize} label={t("toolbar.fit")} shortcut="f" onSelect={ops.fit} />
      {!labelMode && <Item icon={showLabels ? Check : Tags} label={t("toolbar.labels")} shortcut="l" onSelect={() => ui().toggleLabels()} />}
    </ContextMenuContent>
  );
}

export function CanvasMenu({target, graph, labelScene, ops}: {target: MenuTarget | null; graph: FlowGraph; labelScene: string | null; ops: CanvasOps}) {
  if (!target) return null;
  switch (target.kind) {
    case "nodes":
      return target.type === "label" && labelScene
        ? <LabelMenu graph={graph} sceneId={labelScene} ids={target.ids} />
        : <SceneMenu graph={graph} ids={target.ids} ops={ops} />;
    case "edge":
      return <EdgeMenu graph={graph} id={target.id} />;
    case "chapter":
      return <ChapterMenu graph={graph} id={target.id} ops={ops} />;
    case "pane":
      return <PaneMenu point={target.point} labelMode={labelScene !== null} ops={ops} />;
  }
}
