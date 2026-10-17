import {memo} from "react";
import {BaseEdge, EdgeLabelRenderer, getBezierPath, useStore, type Edge, type EdgeProps} from "@xyflow/react";
import {cn} from "@/lib/utils";
import {useFlowUi} from "../ui";

// One edge face for every connection. Jumps are solid, calls dashed, choice
// options amber with their text, scene=next and fall-through faint, edges
// inside an [if] dotted, broken ones red.

export type EdgeEmphasis = "normal" | "dim" | "route" | "active";

export type StoryEdgeData = {
  kind: "jump" | "call" | "choice" | "fall";
  next: boolean;
  text?: string;
  condition?: string | null;
  conditional: boolean;
  broken: boolean;
  /** Both ends on the right side of one node (a jump inside an expanded scene). */
  loop: boolean;
  emphasis: EdgeEmphasis;
};
export type StoryFlowEdge = Edge<StoryEdgeData, "story">;

export function edgeColor(data: StoryEdgeData): string {
  if (data.broken) return "var(--danger)";
  if (data.emphasis === "route") return "var(--blue)";
  if (data.kind === "choice") return data.emphasis === "active" ? "oklch(0.84 0.12 80)" : "oklch(0.84 0.12 80 / 0.62)";
  if (data.kind === "fall" || data.next) return data.emphasis === "active" ? "#8f8f8f" : "#2e2e2e";
  return data.emphasis === "active" ? "#a1a1a1" : "#4a4a4a";
}

/** The arrowhead colour as plain hex: React Flow builds marker ids from it. */
export function markerColor(data: StoryEdgeData): string {
  if (data.broken) return "#e8605a";
  if (data.emphasis === "route") return "#52a8ff";
  if (data.kind === "choice") return data.emphasis === "active" ? "#eac36a" : "#eac36a9e";
  if (data.kind === "fall" || data.next) return data.emphasis === "active" ? "#8f8f8f" : "#2e2e2e";
  return data.emphasis === "active" ? "#a1a1a1" : "#4a4a4a";
}

function dashOf(data: StoryEdgeData): string | undefined {
  if (data.conditional) return "1.5 4.5";
  if (data.kind === "call") return "6 4";
  if (data.kind === "fall") return "2 3";
  return undefined;
}

/** Space kept between a label and the node borders on either side. */
const labelClearance = 14;

const zoomedIn = (state: {transform: [number, number, number]}) => state.transform[2] >= 0.55;

export const StoryEdge = memo(function StoryEdge(props: EdgeProps<StoryFlowEdge>) {
  const {id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected, markerEnd} = props;
  const showLabels = useStore(zoomedIn);
  if (!data) return null;
  let path: string;
  let labelX: number;
  let labelY: number;
  if (data.loop) {
    const reach = 28 + Math.min(80, Math.abs(targetY - sourceY) * 0.35);
    path = `M ${sourceX} ${sourceY} C ${sourceX + reach} ${sourceY}, ${targetX + reach} ${targetY}, ${targetX} ${targetY}`;
    labelX = Math.max(sourceX, targetX) + reach * 0.75;
    labelY = (sourceY + targetY) / 2;
  } else {
    [path, labelX, labelY] = getBezierPath({sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, curvature: 0.32});
  }
  const color = edgeColor(data);
  const faint = data.kind === "fall" || data.next;
  const style = {
    stroke: color,
    strokeWidth: data.emphasis === "route" || data.emphasis === "active" ? 1.5 : faint ? 1 : 1.25,
    strokeDasharray: dashOf(data),
    strokeLinecap: data.conditional ? ("round" as const) : undefined,
    opacity: data.emphasis === "dim" ? 0.14 : 1,
  };
  const labelVisible = data.emphasis !== "dim" && (selected || showLabels) && (data.kind === "choice" || (data.conditional && !faint) || data.broken);
  // The label sits at the edge midpoint, kept inside the gap between the two
  // nodes with clearance from their borders (truncated, full text in the title).
  const gap = data.loop ? 200 : Math.abs(targetX - sourceX) - labelClearance * 2;
  const labelWidth = Math.max(88, Math.min(220, gap));
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} interactionWidth={16} />
      {labelVisible && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-auto absolute flex cursor-pointer items-center gap-1 whitespace-nowrap"
            style={{transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, maxWidth: labelWidth, zIndex: 3}}
            onClick={() => {
              const ui = useFlowUi.getState();
              ui.select({type: "edge", id});
              ui.setTab("inspector");
            }}
          >
            {data.kind === "choice" && data.text !== undefined && (
              <span
                className={cn(
                  "min-w-0 truncate rounded-md border px-1.5 py-px text-2xs leading-4 shadow-[0_2px_8px_rgb(0_0_0/0.6)]",
                  selected ? "border-blue bg-[#0b1626] text-foreground" : "border-cat-flow/30 bg-[#0d0b07] text-cat-flow",
                )}
                title={data.text}
              >
                {data.text || "…"}
              </span>
            )}
            {(data.condition || (data.conditional && data.kind !== "choice")) && (
              <span className="min-w-0 truncate rounded-md border border-edge-strong bg-surface px-1.5 py-px font-mono text-[10px] leading-4 text-muted-foreground" title={data.condition ?? undefined}>
                {data.condition ? `if ${data.condition}` : "if"}
              </span>
            )}
            {data.broken && data.kind !== "choice" && (
              <span className="rounded-md border border-danger/40 bg-[#1a0b0c] px-1.5 py-px text-[10px] leading-4 text-danger">!</span>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

export const edgeTypes = {story: StoryEdge};
