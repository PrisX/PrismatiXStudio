import {memo, useEffect, useRef, useState} from "react";
import {Handle, Position, useStore, type Node, type NodeProps} from "@xyflow/react";
import {AlertTriangle, Asterisk, ChevronDown, CircleSlash, ExternalLink, FileText, Flag, Folder, GitBranch, MonitorPlay, MoreHorizontal, Play, Spline, TriangleAlert, type LucideIcon} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {flowMessages} from "@/lib/i18n/messages/flow";
import {useProject} from "@/lib/project/store";
import type {GraphScene, LabelNodeInfo} from "@/lib/flow/graph";
import {sceneWidth, labelNodeWidth, labelHasBadges, labelHeight} from "@/lib/flow/layout";
import {isLowDetail} from "@/lib/flow/lod";
import {estimateSceneSize} from "./build";
import {useFlowUi} from "../ui";
import {openInStory, playFrom, renameChapterTitle, retitleScene} from "../actions";

// Node faces, drawn like Geist workflow nodes: a card with a header row (icon
// tile, title, status badge), a 1px divider, a body (stats, then one row per
// label, each carrying its own connection handles) and a footer for chips.
// A chapter is a hairline frame behind its scenes; a label is a compact card
// (single-Story projects); a ghost marks a target that does not exist.
// Hovering a scene or label shows a small toolbar above it (open, play,
// connect, the rest of its right-click menu); F2 edits a title in place.

export type Emphasis = "normal" | "dim" | "route" | "match";

export interface CharacterFace {
  name: string;
  color?: string;
}

export interface SectionRow {
  key: string;
  label: string | null;
  line: number;
  required: boolean;
  /** Choices in this section whose options carry their own lines. */
  branches?: GraphScene["branches"];
}

export type SceneNodeData = {
  scene: GraphScene;
  expanded: boolean;
  emphasis: Emphasis;
  rows: SectionRow[];
  faces: CharacterFace[];
  extraFaces: number;
  uiEntry: boolean;
  missingFile: boolean;
};
export type SceneFlowNode = Node<SceneNodeData, "scene">;

export type ChapterNodeData = {
  id: string;
  title: string;
  count: number;
  unlisted: boolean;
  emphasis: Emphasis;
  dropTarget: boolean;
};
export type ChapterFlowNode = Node<ChapterNodeData, "chapter">;

export type GhostNodeData = {name: string; reason: "scene" | "after-last"};
export type GhostFlowNode = Node<GhostNodeData, "ghost">;

export type LabelNodeData = {info: LabelNodeInfo; emphasis: Emphasis};
export type LabelFlowNode = Node<LabelNodeData, "label">;

export type FlowNode = SceneFlowNode | ChapterFlowNode | GhostFlowNode | LabelFlowNode;

function compact(value: number): string {
  if (value >= 10000) return `${Math.round(value / 1000)}k`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}

const emphasisClass: Record<Emphasis, string> = {
  normal: "",
  dim: "opacity-30 saturate-50",
  route: "ring-1 ring-blue/50",
  match: "ring-1 ring-warning/60",
};

/** The card frame every node face shares. */
const nodeFrame = "relative overflow-visible rounded-lg border bg-surface text-left shadow-[0_6px_20px_-8px_rgb(0_0_0/0.9)] transition-[opacity,box-shadow,border-color] duration-150";
const nodeSelected = "border-blue shadow-[0_0_0_1px_var(--blue),0_6px_20px_-8px_rgb(0_0_0/0.9)]";

function NodeTile({icon: Icon, tint}: {icon: LucideIcon; tint?: string}) {
  return (
    <span
      className="flex size-6 shrink-0 items-center justify-center rounded-md border border-edge-strong bg-surface-3 text-muted-foreground"
      style={tint ? {color: tint, background: `color-mix(in oklab, ${tint} 13%, #0a0a0a)`, borderColor: `color-mix(in oklab, ${tint} 30%, transparent)`} : undefined}
    >
      <Icon className="size-3.5" strokeWidth={1.75} />
    </span>
  );
}

function Badge({tone, icon: Icon, children, title}: {tone: "flow" | "effect" | "system" | "warning" | "danger"; icon?: LucideIcon; children: React.ReactNode; title?: string}) {
  const tones = {
    flow: "border-cat-flow/30 bg-cat-flow/10 text-cat-flow",
    effect: "border-cat-effect/30 bg-cat-effect/10 text-cat-effect",
    system: "border-cat-system/30 bg-cat-system/10 text-cat-system",
    warning: "border-warning/30 bg-warning/10 text-warning",
    danger: "border-danger/30 bg-danger/10 text-danger",
  };
  return (
    <span title={title} className={cn("inline-flex h-[1.125rem] shrink-0 items-center gap-1 rounded-full border px-1.5 text-sm leading-none font-medium", tones[tone])}>
      {Icon && <Icon className="size-2.5" strokeWidth={2} />}
      {children}
    </span>
  );
}

function Faces({faces, extra}: {faces: CharacterFace[]; extra: number}) {
  if (faces.length === 0) return null;
  return (
    <div className="flex items-center -space-x-1">
      {faces.map((face) => (
        <span
          key={face.name}
          title={face.name}
          className="flex size-[1.125rem] items-center justify-center rounded-full border-2 border-surface text-sm font-semibold text-black/80"
          style={{background: face.color ?? "oklch(0.72 0 0)"}}
        >
          {Array.from(face.name)[0]?.toUpperCase()}
        </span>
      ))}
      {extra > 0 && (
        <span className="flex h-[1.125rem] items-center rounded-full border-2 border-surface bg-surface-3 px-1 text-xs tabular-nums text-muted-foreground">
          +{extra}
        </span>
      )}
    </div>
  );
}

/** Header centre: the collapsed in/out handles sit level with the title. */
const headerHandleTop = 24;

/** A title edited in place (F2, or Rename in the menu): Enter or leaving keeps it, Esc puts it back. */
function TitleInput({value, onCommit, className}: {value: string; onCommit(value: string): void; className?: string}) {
  const [text, setText] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  useEffect(() => {
    input.current?.focus({preventScroll: true});
    input.current?.select();
  }, []);
  const finish = (keep: boolean) => {
    if (finished.current) return;
    finished.current = true;
    useFlowUi.getState().rename(null);
    const next = text.trim();
    if (keep && next && next !== value) onCommit(next);
    // Back to the canvas, so its keys work again.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".flow-canvas")?.focus({preventScroll: true}));
  };
  return (
    <input
      ref={input}
      value={text}
      spellCheck={false}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (isImeKey(event)) return;
        if (event.key === "Enter") finish(true);
        if (event.key === "Escape") finish(false);
      }}
      onBlur={() => finish(true)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
      className={cn("nodrag nopan -mx-1 w-[calc(100%+0.5rem)] rounded-[4px] border border-blue bg-black px-1 text-foreground outline-none selection:bg-blue/35", className)}
    />
  );
}

/** Opens the node's right-click menu from a button (the canvas builds the menu). */
function openMenuAt(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  element.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, button: 2, clientX: rect.left, clientY: rect.bottom + 4}));
}

const zoomedIn = (state: {transform: [number, number, number]}) => state.transform[2] >= 0.5;

function ToolButton({icon: Icon, label, onClick}: {icon: LucideIcon; label: string; onClick(event: React.MouseEvent<HTMLButtonElement>): void}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick(event);
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      className="flex size-6 items-center justify-center rounded-[5px] text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground"
    >
      <Icon className="size-3.5" strokeWidth={1.75} />
    </button>
  );
}

/**
 * The hover toolbar above a node. Its padding bridges the gap to the card, so
 * moving the pointer up to it keeps it open.
 */
function HoverTools({id, kind, onOpen, onPlay}: {id: string; kind: "scene" | "label"; onOpen(): void; onPlay(): void}) {
  const t = useT(flowMessages);
  const show = useStore(zoomedIn);
  if (!show) return null;
  return (
    <div className="nodrag nopan pointer-events-none absolute right-0 bottom-full pb-1.5 opacity-0 transition-opacity duration-150 group-hover/node:pointer-events-auto group-hover/node:opacity-100">
      <div className="glass-strong flex items-center gap-0.5 rounded-md p-0.5">
        <ToolButton icon={ExternalLink} label={`${t("menu.open")} (Enter)`} onClick={onOpen} />
        <ToolButton icon={Play} label={t("menu.play")} onClick={onPlay} />
        <ToolButton icon={Spline} label={t("menu.connectJump")} onClick={() => {
          const ui = useFlowUi.getState();
          ui.select({type: kind, id});
          ui.pick({kind: "connect", connection: "jump", source: id});
        }} />
        <ToolButton icon={MoreHorizontal} label={t("menu.more")} onClick={(event) => openMenuAt(event.currentTarget)} />
      </div>
    </div>
  );
}

const lowDetail = (state: {transform: [number, number, number]}) => isLowDetail(state.transform[2]);

/**
 * A scene far zoomed out (the whole of a big project in view): its title and
 * kind colour on a card of the same size, with just the two anchors its
 * connections attach to. A third of the elements of the full face.
 */
function SceneNodeLow({data, selected}: NodeProps<SceneFlowNode>) {
  const {scene, expanded, emphasis} = data;
  const problem = scene.missingRequired.length > 0 || data.missingFile;
  const tint = scene.entry ? "var(--cat-flow)" : scene.endsStory ? "var(--cat-effect)" : data.uiEntry ? "var(--cat-system)" : undefined;
  return (
    <div
      className={cn(
        "relative flex items-center rounded-lg border px-5 text-left",
        selected ? nodeSelected : problem ? "border-danger/55" : tint ? "" : "border-edge-strong",
        !tint && "bg-surface-2",
        emphasisClass[emphasis],
      )}
      style={{
        width: sceneWidth,
        height: estimateSceneSize(scene, expanded, data.missingFile).height,
        ...(tint && !selected && !problem ? {background: `color-mix(in oklab, ${tint} 16%, #0a0a0a)`, borderColor: `color-mix(in oklab, ${tint} 42%, transparent)`} : undefined),
      }}
    >
      <Handle type="target" position={Position.Left} id="in" isConnectableStart={false} style={{top: headerHandleTop}} />
      <span className="min-w-0 flex-1 truncate text-4xl leading-[2.75rem] font-semibold tracking-[-0.01em] text-foreground">{scene.title}</span>
      <Handle type="source" position={Position.Right} id="out" style={{top: headerHandleTop}} />
    </div>
  );
}

/** A section's choices with branches inside them: the options, and the line where they meet again (on hover). */
function BranchChip({branches}: {branches: NonNullable<SectionRow["branches"]>}) {
  const t = useT(flowMessages);
  const first = branches[0]!;
  const title = branches.map((choice) => `${t("node.branchesAt", {line: choice.line})}\n${choice.options.map((option) =>
    `  ${option.text}${option.lines > 0 ? ` · ${t("node.branchLines", {count: option.lines})}` : ""}${option.target ? ` → ${option.target}` : ""}`).join("\n")}\n  ${t("node.rejoin", {line: choice.rejoin})}`).join("\n");
  return (
    <span title={title} className="inline-flex min-w-0 items-center gap-1 rounded-[4px] bg-cat-flow/10 px-1 font-mono text-xs text-cat-flow">
      <GitBranch className="size-2.5 shrink-0" strokeWidth={2} />
      <span className="truncate">{first.options.map((option) => option.text).join(" · ")}</span>
      <span className="shrink-0 opacity-70">⤷L{first.rejoin}</span>
      {branches.length > 1 && <span className="shrink-0 opacity-70">+{branches.length - 1}</span>}
    </span>
  );
}

export const SceneNode = memo(function SceneNode(props: NodeProps<SceneFlowNode>) {
  const low = useStore(lowDetail);
  return low ? <SceneNodeLow {...props} /> : <SceneNodeFull {...props} />;
});

function SceneNodeFull({data, selected}: NodeProps<SceneFlowNode>) {
  const t = useT(flowMessages);
  const {scene, expanded, emphasis, rows} = data;
  const toggleExpanded = useFlowUi((state) => state.toggleExpanded);
  const renaming = useFlowUi((state) => state.renaming?.type === "scene" && state.renaming.id === scene.id);
  const indexed = useProject((state) => state.storyIndex !== null);
  const problem = scene.missingRequired.length > 0 || data.missingFile;
  const warning = scene.unreachable && !data.uiEntry || scene.runsOff;
  const chips = scene.requiredLabels.length > 0 || scene.unreachable || scene.runsOff || data.missingFile;
  const tile = scene.entry ? {icon: Play, tint: "var(--cat-flow)"}
    : scene.endsStory ? {icon: Flag, tint: "var(--cat-effect)"}
    : data.uiEntry ? {icon: MonitorPlay, tint: "var(--cat-system)"}
    : {icon: FileText, tint: undefined};
  return (
    <div
      className={cn(nodeFrame, "group/node", selected ? nodeSelected : problem ? "border-danger/55" : "border-edge-strong hover:border-edge-hover", emphasisClass[emphasis])}
      style={{width: sceneWidth}}
    >
      <HoverTools id={scene.id} kind="scene" onOpen={() => openInStory(scene.id)} onPlay={() => playFrom(scene.id)} />
      <Handle type="target" position={Position.Left} id="in" isConnectableStart={false} style={{top: headerHandleTop}} />
      <div className="flex h-12 items-center gap-2.5 rounded-t-lg border-b border-edge bg-surface-2 px-3">
        <NodeTile icon={tile.icon} tint={tile.tint} />
        <div className="min-w-0 flex-1">
          {renaming && indexed ? (
            <TitleInput value={scene.title} onCommit={(value) => void retitleScene(scene.id, value)} className="h-[1.125rem] text-sm leading-[1rem] font-semibold tracking-[-0.01em]" />
          ) : (
            <div className="truncate text-sm leading-[1.125rem] font-semibold tracking-[-0.01em] text-foreground" title={scene.title}>{scene.title}</div>
          )}
          <div className="truncate font-mono text-xs leading-[0.875rem] text-faint-foreground">{scene.id}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {scene.entry && <Badge tone="flow">{t("node.entry")}</Badge>}
          {scene.endsStory && <Badge tone="effect">{t("node.ending")}</Badge>}
          {data.uiEntry && !scene.entry && <Badge tone="system" title={t("node.uiEntry")}>UI</Badge>}
          {problem && <AlertTriangle className="size-3.5 text-danger" strokeWidth={1.75} />}
          {!problem && warning && <TriangleAlert className="size-3.5 text-warning" strokeWidth={1.75} />}
        </div>
      </div>
      <div className="flex h-[2.125rem] items-center gap-2 px-3">
        <Faces faces={data.faces} extra={data.extraFaces} />
        <span className="font-mono text-xs tabular-nums text-muted-foreground">
          {scene.loaded ? `${t("node.lines", {count: compact(scene.lines)})} · ${t("node.chars", {count: compact(scene.characters)})}` : data.missingFile ? t("node.missing") : t("node.loading")}
        </span>
        {scene.sections.length > 1 && (
          <button
            type="button"
            aria-label={expanded ? t("node.collapse") : t("node.expand")}
            title={expanded ? t("node.collapse") : t("node.expand")}
            onClick={(event) => {
              event.stopPropagation();
              toggleExpanded(scene.id);
            }}
            className="nodrag -mr-1 ml-auto flex h-5 items-center gap-0.5 rounded-md border border-edge-strong px-1.5 font-mono text-xs text-muted-foreground transition-colors hover:border-edge-hover hover:text-foreground"
          >
            <Asterisk className="size-2.5" strokeWidth={2} />{scene.labels.length}
            <ChevronDown className={cn("size-3 transition-transform duration-150", expanded && "rotate-180")} strokeWidth={1.75} />
          </button>
        )}
      </div>
      {expanded && (
        <div className="border-t border-edge py-1">
          {rows.map((row) => (
            <div key={row.key} data-flow-label={row.label ?? ""} className="relative flex h-[1.625rem] items-center gap-2 px-3 hover:bg-white/[0.03]">
              <Handle type="target" position={Position.Left} id={`in:${row.key}`} isConnectableStart={false} />
              <span className={cn("truncate font-mono text-xs", row.label ? "text-cat-flow" : "text-muted-foreground")}>
                {row.label ? `*${row.label}` : t("node.top")}
              </span>
              {row.required && <span className="size-1 shrink-0 rounded-full bg-cat-flow" aria-hidden />}
              {row.branches && row.branches.length > 0 && <BranchChip branches={row.branches} />}
              <span className="ml-auto font-mono text-xs tabular-nums text-faint-foreground">L{row.line}</span>
              <Handle type="source" position={Position.Right} id={`out:${row.key}`} />
              <Handle type="target" position={Position.Right} id={`rin:${row.key}`} isConnectable={false} className="flow-handle-hidden" />
            </div>
          ))}
        </div>
      )}
      {chips && (
        <div className="flex h-[1.875rem] items-center gap-1 overflow-hidden rounded-b-lg border-t border-edge bg-black/40 px-3">
          {data.missingFile && <Badge tone="danger">{t("node.missing")}</Badge>}
          {scene.unreachable && !data.uiEntry && <Badge tone="warning" icon={CircleSlash}>{t("node.unreachable")}</Badge>}
          {scene.runsOff && <Badge tone="warning">{t("node.runsOff")}</Badge>}
          {scene.requiredLabels.map((label) => (
            <span
              key={label}
              className={cn(
                "inline-flex h-[1.125rem] shrink-0 items-center rounded-[4px] border px-1 font-mono text-xs",
                scene.missingRequired.includes(label) ? "border-danger/30 bg-danger/10 text-danger" : "border-edge-strong bg-surface-3 text-muted-foreground",
              )}
            >
              *{label}
            </span>
          ))}
        </div>
      )}
      <Handle type="source" position={Position.Right} id="out" style={{top: headerHandleTop}} />
    </div>
  );
}

export const ChapterNode = memo(function ChapterNode({data, selected, width, height}: NodeProps<ChapterFlowNode>) {
  const t = useT(flowMessages);
  const renaming = useFlowUi((state) => state.renaming?.type === "chapter" && state.renaming.id === data.id);
  return (
    <div
      className={cn(
        "rounded-xl border transition-[border-color,background-color,opacity] duration-150",
        data.dropTarget ? "border-blue/70 bg-blue/[0.05]" : selected ? "border-edge-hover bg-white/[0.025]" : "border-edge bg-white/[0.012]",
        data.unlisted && !data.dropTarget && "border-dashed",
        data.emphasis === "dim" && "opacity-40",
      )}
      style={{width, height}}
    >
      <div className="flow-chapter-head flex h-9 max-w-full cursor-pointer items-center gap-2 px-3">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-[5px] border border-edge-strong bg-surface-3 text-muted-foreground">
          <Folder className="size-3" strokeWidth={1.75} />
        </span>
        {renaming && !data.unlisted ? (
          <span className="w-48 min-w-0"><TitleInput value={data.title} onCommit={(value) => void renameChapterTitle(data.id, value)} className="h-5 text-sm font-semibold" /></span>
        ) : (
          <span className="truncate text-sm font-semibold text-foreground">{data.title}</span>
        )}
        {!data.unlisted && <span className="truncate font-mono text-xs text-faint-foreground">{data.id}</span>}
        <span className="inline-flex h-[1.125rem] shrink-0 items-center rounded-full border border-edge-strong bg-surface-3 px-1.5 text-xs tabular-nums text-muted-foreground">{t("chapter.scenes", {count: data.count})}</span>
      </div>
      {data.count === 0 && <p className="px-4 text-xs text-faint-foreground">{t("chapter.empty")}</p>}
    </div>
  );
});

export const GhostNode = memo(function GhostNode({data}: NodeProps<GhostFlowNode>) {
  const t = useT(flowMessages);
  return (
    <div className="flex h-9 items-center gap-2 rounded-lg border border-dashed border-danger/60 bg-[#140a0a] px-3">
      <Handle type="target" position={Position.Left} id="in" isConnectable={false} />
      <AlertTriangle className="size-3.5 text-danger" strokeWidth={1.75} />
      <span className="font-mono text-xs text-danger">{data.reason === "after-last" ? "scene=next" : data.name}</span>
      <span className="text-sm text-danger/80">{t("node.ghost")}</span>
    </div>
  );
});

export const LabelNode = memo(function LabelNode({data, selected}: NodeProps<LabelFlowNode>) {
  const t = useT(flowMessages);
  const {info} = data;
  const badges = labelHasBadges(info);
  const sceneId = useProject((state) => state.scenes[0]?.id);
  return (
    <div
      className={cn(nodeFrame, "group/node flex flex-col", selected ? nodeSelected : "border-edge-strong hover:border-edge-hover", emphasisClass[data.emphasis])}
      style={{width: labelNodeWidth, height: labelHeight(info)}}
      title={t("label.line", {line: info.line})}
    >
      {sceneId && (
        <HoverTools
          id={info.key}
          kind="label"
          onOpen={() => openInStory(sceneId, {label: info.label ?? undefined, line: info.line})}
          onPlay={() => playFrom(sceneId, info.line)}
        />
      )}
      <Handle type="target" position={Position.Left} id="in" isConnectableStart={false} style={{top: 19}} />
      <div className={cn("flex h-[2.3125rem] shrink-0 items-center gap-2 bg-surface-2 px-2.5", badges ? "rounded-t-lg border-b border-edge" : "rounded-lg")}>
        <NodeTile icon={info.first ? Play : Asterisk} tint="var(--cat-flow)" />
        <span className={cn("min-w-0 flex-1 truncate font-mono text-sm font-medium", info.label ? "text-foreground" : "text-muted-foreground")}>
          {info.label ? `*${info.label}` : t("node.top")}
        </span>
        <span className="shrink-0 font-mono text-xs tabular-nums text-faint-foreground">L{info.line}</span>
      </div>
      {badges && (
        <div className="flex min-h-0 flex-1 items-center gap-1 px-2.5">
          {info.first && <Badge tone="flow">{t("node.entry")}</Badge>}
          {info.endings.length > 0 && <Badge tone="effect" icon={Flag}>{t("node.ending")}</Badge>}
          {info.unreachable && <Badge tone="warning" icon={CircleSlash}>{t("node.unreachable")}</Badge>}
        </div>
      )}
      <Handle type="source" position={Position.Right} id="out" style={{top: 19}} />
    </div>
  );
});

export const nodeTypes = {scene: SceneNode, chapter: ChapterNode, ghost: GhostNode, label: LabelNode};
