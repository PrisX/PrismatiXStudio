import {memo} from "react";
import {Handle, Position, type Node, type NodeProps} from "@xyflow/react";
import {AlertTriangle, ChevronDown, CircleSlash, Flag, MonitorPlay, Play, TriangleAlert} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {flowMessages} from "@/lib/i18n/messages/flow";
import type {GraphScene, LabelNodeInfo} from "@/lib/flow/graph";
import {sceneWidth, labelNodeWidth, labelNodeHeight} from "@/lib/flow/layout";
import {useFlowUi} from "../ui";

// Node faces. Scenes are dark glass cards; a chapter is a hairline frame
// behind its scenes; a label is a compact card (single-Story projects); a
// ghost marks a target that does not exist.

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
  route: "ring-1 ring-iris/45",
  match: "ring-1 ring-warning/60",
};

function Faces({faces, extra}: {faces: CharacterFace[]; extra: number}) {
  if (faces.length === 0) return null;
  return (
    <div className="flex items-center -space-x-1">
      {faces.map((face) => (
        <span
          key={face.name}
          title={face.name}
          className="flex size-[18px] items-center justify-center rounded-full border border-[oklch(0.17_0.006_285)] text-[9px] font-semibold text-black/80"
          style={{background: face.color ?? "oklch(0.72 0.02 285)"}}
        >
          {Array.from(face.name)[0]?.toUpperCase()}
        </span>
      ))}
      {extra > 0 && (
        <span className="flex h-[18px] items-center rounded-full border border-[oklch(0.17_0.006_285)] bg-white/10 px-1 text-[9px] tabular-nums text-muted-foreground">
          +{extra}
        </span>
      )}
    </div>
  );
}

export const SceneNode = memo(function SceneNode({data, selected}: NodeProps<SceneFlowNode>) {
  const t = useT(flowMessages);
  const {scene, expanded, emphasis, rows} = data;
  const toggleExpanded = useFlowUi((state) => state.toggleExpanded);
  const problem = scene.missingRequired.length > 0 || data.missingFile;
  const warning = scene.unreachable && !data.uiEntry || scene.runsOff;
  const chips = scene.requiredLabels.length > 0 || scene.unreachable || scene.runsOff || data.missingFile;
  return (
    <div
      className={cn(
        "relative rounded-[10px] border bg-[oklch(0.175_0.006_285/0.94)] text-left shadow-[0_10px_30px_-12px_oklch(0_0_0/0.8),inset_0_1px_0_oklch(1_0_0/0.05)] transition-[opacity,box-shadow,border-color] duration-150",
        selected ? "border-iris/70 shadow-[0_0_0_1px_var(--iris),0_10px_30px_-12px_oklch(0_0_0/0.8)]" : problem ? "border-danger/45" : "border-white/[0.09]",
        emphasisClass[emphasis],
      )}
      style={{width: sceneWidth}}
    >
      <Handle type="target" position={Position.Left} id="in" isConnectableStart={false} style={{top: 32}} />
      <div className="px-3 pt-2 pb-2">
        <div className="flex h-4 items-center gap-1.5 text-2xs">
          {scene.entry && (
            <span className="inline-flex items-center gap-1 font-medium text-cat-flow">
              <Play className="size-2.5 fill-current" strokeWidth={1.75} />{t("node.entry")}
            </span>
          )}
          {data.uiEntry && !scene.entry && (
            <span className="inline-flex items-center gap-1 text-cat-system" title={t("node.uiEntry")}>
              <MonitorPlay className="size-3" strokeWidth={1.75} />UI
            </span>
          )}
          {scene.endsStory && (
            <span className="inline-flex items-center gap-1 font-medium text-cat-effect">
              <Flag className="size-2.5" strokeWidth={1.75} />{t("node.ending")}
            </span>
          )}
          <span className="ml-auto flex items-center gap-1">
            {problem && <AlertTriangle className="size-3 text-danger" strokeWidth={1.75} />}
            {!problem && warning && <TriangleAlert className="size-3 text-warning" strokeWidth={1.75} />}
            {scene.sections.length > 1 && (
              <button
                type="button"
                aria-label={expanded ? t("node.collapse") : t("node.expand")}
                title={expanded ? t("node.collapse") : t("node.expand")}
                onClick={(event) => {
                  event.stopPropagation();
                  toggleExpanded(scene.id);
                }}
                className="nodrag -mr-1 flex h-4 items-center gap-0.5 rounded px-1 font-mono text-faint-foreground hover:bg-white/10 hover:text-foreground"
              >
                *{scene.labels.length}
                <ChevronDown className={cn("size-3 transition-transform duration-150", expanded && "rotate-180")} strokeWidth={1.75} />
              </button>
            )}
          </span>
        </div>
        <div className="mt-1 truncate text-sm font-medium leading-5 text-foreground" title={scene.title}>{scene.title}</div>
        <div className="truncate font-mono text-2xs text-faint-foreground">{scene.id}</div>
      </div>
      <div className="hairline-t flex h-[30px] items-center gap-2 px-3">
        <Faces faces={data.faces} extra={data.extraFaces} />
        <span className="ml-auto font-mono text-2xs tabular-nums text-faint-foreground">
          {scene.loaded ? `${t("node.lines", {count: compact(scene.lines)})} · ${t("node.chars", {count: compact(scene.characters)})}` : data.missingFile ? t("node.missing") : t("node.loading")}
        </span>
      </div>
      {chips && (
        <div className="flex h-[22px] items-center gap-1 overflow-hidden px-3 pb-1.5">
          {data.missingFile && <span className="text-2xs text-danger">{t("node.missing")}</span>}
          {scene.unreachable && !data.uiEntry && (
            <span className="inline-flex items-center gap-1 text-2xs text-warning"><CircleSlash className="size-2.5" strokeWidth={1.75} />{t("node.unreachable")}</span>
          )}
          {scene.runsOff && <span className="text-2xs text-warning">{t("node.runsOff")}</span>}
          {scene.requiredLabels.map((label) => (
            <span
              key={label}
              className={cn(
                "rounded px-1 font-mono text-[10px] leading-4",
                scene.missingRequired.includes(label) ? "bg-danger/15 text-danger" : "bg-white/[0.06] text-muted-foreground",
              )}
            >
              *{label}
            </span>
          ))}
        </div>
      )}
      {expanded && (
        <div className="hairline-t py-1">
          {rows.map((row) => (
            <div key={row.key} data-flow-label={row.label ?? ""} className="relative flex h-6 items-center gap-2 px-3">
              <Handle type="target" position={Position.Left} id={`in:${row.key}`} isConnectableStart={false} />
              <span className={cn("truncate font-mono text-2xs", row.label ? "text-cat-flow" : "text-faint-foreground")}>
                {row.label ? `*${row.label}` : t("node.top")}
              </span>
              {row.required && <span className="size-1 rounded-full bg-cat-flow" aria-hidden />}
              <span className="ml-auto font-mono text-[10px] tabular-nums text-faint-foreground">{row.line}</span>
              <Handle type="source" position={Position.Right} id={`out:${row.key}`} />
              <Handle type="target" position={Position.Right} id={`rin:${row.key}`} isConnectable={false} className="flow-handle-hidden" />
            </div>
          ))}
        </div>
      )}
      <Handle type="source" position={Position.Right} id="out" style={{top: 32}} />
    </div>
  );
});

export const ChapterNode = memo(function ChapterNode({data, selected, width, height}: NodeProps<ChapterFlowNode>) {
  const t = useT(flowMessages);
  return (
    <div
      className={cn(
        "rounded-[14px] border transition-[border-color,background-color,opacity] duration-150",
        data.dropTarget ? "border-iris/60 bg-iris/[0.05]" : selected ? "border-white/25 bg-white/[0.025]" : "border-white/[0.07] bg-white/[0.012]",
        data.unlisted && !data.dropTarget && "border-dashed",
        data.emphasis === "dim" && "opacity-40",
      )}
      style={{width, height}}
    >
      <div className="flow-chapter-head flex h-9 max-w-full cursor-pointer items-center gap-2 px-4">
        <span className="truncate text-xs font-medium text-muted-foreground">{data.title}</span>
        {!data.unlisted && <span className="truncate font-mono text-2xs text-faint-foreground">{data.id}</span>}
        <span className="shrink-0 text-2xs tabular-nums text-faint-foreground">{t("chapter.scenes", {count: data.count})}</span>
      </div>
      {data.count === 0 && <p className="px-4 text-2xs text-faint-foreground">{t("chapter.empty")}</p>}
    </div>
  );
});

export const GhostNode = memo(function GhostNode({data}: NodeProps<GhostFlowNode>) {
  const t = useT(flowMessages);
  return (
    <div className="flex h-9 items-center gap-2 rounded-lg border border-dashed border-danger/60 bg-danger/[0.06] px-3">
      <Handle type="target" position={Position.Left} id="in" isConnectable={false} />
      <AlertTriangle className="size-3.5 text-danger" strokeWidth={1.75} />
      <span className="font-mono text-xs text-danger">{data.reason === "after-last" ? "scene=next" : data.name}</span>
      <span className="text-2xs text-danger/70">{t("node.ghost")}</span>
    </div>
  );
});

export const LabelNode = memo(function LabelNode({data, selected}: NodeProps<LabelFlowNode>) {
  const t = useT(flowMessages);
  const {info} = data;
  return (
    <div
      className={cn(
        "relative flex flex-col justify-center rounded-[10px] border bg-[oklch(0.175_0.006_285/0.94)] px-3 shadow-[0_10px_30px_-12px_oklch(0_0_0/0.8),inset_0_1px_0_oklch(1_0_0/0.05)] transition-[opacity,border-color] duration-150",
        selected ? "border-iris/70 shadow-[0_0_0_1px_var(--iris)]" : "border-white/[0.09]",
        emphasisClass[data.emphasis],
      )}
      style={{width: labelNodeWidth, height: labelNodeHeight}}
    >
      <Handle type="target" position={Position.Left} id="in" isConnectableStart={false} />
      <div className="flex h-4 items-center gap-1.5 text-2xs">
        {info.first && <span className="inline-flex items-center gap-1 font-medium text-cat-flow"><Play className="size-2.5 fill-current" strokeWidth={1.75} />{t("node.entry")}</span>}
        {info.endings.length > 0 && <span className="inline-flex items-center gap-1 font-medium text-cat-effect"><Flag className="size-2.5" strokeWidth={1.75} />{t("node.ending")}</span>}
        {info.unreachable && <span className="inline-flex items-center gap-1 text-warning"><CircleSlash className="size-2.5" strokeWidth={1.75} />{t("node.unreachable")}</span>}
        <span className="ml-auto font-mono tabular-nums text-faint-foreground">{t("label.line", {line: info.line})}</span>
      </div>
      <div className={cn("mt-0.5 truncate font-mono text-sm", info.label ? "text-cat-flow" : "text-muted-foreground")}>
        {info.label ? `*${info.label}` : t("node.top")}
      </div>
      <Handle type="source" position={Position.Right} id="out" />
    </div>
  );
});

export const nodeTypes = {scene: SceneNode, chapter: ChapterNode, ghost: GhostNode, label: LabelNode};
