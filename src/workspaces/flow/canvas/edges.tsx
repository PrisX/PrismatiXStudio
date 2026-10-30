import {memo} from "react";
import {BaseEdge, EdgeLabelRenderer, getBezierPath, useStore, type EdgeProps} from "@xyflow/react";
import {cn} from "@/lib/utils";
import {useFlowUi} from "../ui";
import {edgeColor, type StoryEdgeData, type StoryFlowEdge} from "./edge-style";

// One edge face for every connection (its colours and kinds: edge-style.ts).

export {edgeColor, markerColor, type EdgeEmphasis, type StoryEdgeData, type StoryFlowEdge} from "./edge-style";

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
