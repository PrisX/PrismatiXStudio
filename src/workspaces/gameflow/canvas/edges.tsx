import {memo} from "react";
import {BaseEdge, EdgeLabelRenderer, getBezierPath, useStore, type Edge, type EdgeProps} from "@xyflow/react";
import {useT} from "@/lib/i18n";
import {gameflowMessages} from "@/lib/i18n/messages/gameflow";
import type {FlowEdge} from "@/lib/gameflow/model";
import {useGameflowUi} from "../ui";

// One edge face for every transition, coloured by what decides it: a
// button's action (grey), a project setting (violet), a key (blue), the
// Player's own default (dashed, labelled "default" when zoomed in).

export type NavEdgeData = {
  edge: FlowEdge;
  dim: boolean;
  active: boolean;
};
export type NavFlowEdge = Edge<NavEdgeData, "nav">;

const colors = {
  button: {normal: "#4a4a4a", active: "#a1a1a1"},
  setting: {normal: "#8f7bc4", active: "#c5b2f2"},
  input: {normal: "#4b86b5", active: "#8cc4f0"},
  default: {normal: "#3a3a3a", active: "#8f8f8f"},
} as const;

export function markerColor(data: NavEdgeData): string {
  return colors[data.edge.origin][data.active ? "active" : "normal"];
}

const zoomedIn = (state: {transform: [number, number, number]}) => state.transform[2] >= 0.55;

export const NavEdge = memo(function NavEdge(props: EdgeProps<NavFlowEdge>) {
  const {id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected, markerEnd} = props;
  const t = useT(gameflowMessages);
  const showLabels = useStore(zoomedIn);
  if (!data) return null;
  const backwards = targetX < sourceX + 24;
  let path: string;
  let labelX: number;
  let labelY: number;
  if (backwards) {
    // A way back to an earlier column loops under the nodes instead of crossing them.
    const reach = 60 + Math.min(120, Math.abs(sourceX - targetX) * 0.15);
    const drop = Math.max(sourceY, targetY) + 80;
    path = `M ${sourceX} ${sourceY} C ${sourceX + reach} ${sourceY}, ${sourceX + reach} ${drop}, ${(sourceX + targetX) / 2} ${drop} S ${targetX - reach} ${targetY}, ${targetX} ${targetY}`;
    labelX = (sourceX + targetX) / 2;
    labelY = drop;
  } else {
    [path, labelX, labelY] = getBezierPath({sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, curvature: 0.3});
  }
  const color = colors[data.edge.origin][data.active || selected ? "active" : "normal"];
  const style = {
    stroke: color,
    strokeWidth: data.active || selected ? 1.75 : 1.25,
    strokeDasharray: data.edge.origin === "default" ? "5 4" : undefined,
    opacity: data.dim ? 0.15 : 1,
  };
  const label = data.edge.origin === "default" ? t("origin.default") : data.edge.origin === "setting" ? t("origin.setting") : data.edge.origin === "input" ? t("origin.input") : null;
  const labelVisible = label !== null && !data.dim && (selected || data.active || showLabels);
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} interactionWidth={16} />
      {labelVisible && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-auto absolute cursor-pointer"
            style={{transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, zIndex: 3}}
            onClick={() => useGameflowUi.getState().select({type: "edge", id})}
          >
            <span
              className="rounded-md border bg-[#0a0a0a] px-1.5 py-px text-[10px] leading-4 shadow-[0_2px_8px_rgb(0_0_0/0.6)]"
              style={{borderColor: `color-mix(in oklab, ${color} 55%, transparent)`, color, borderStyle: data.edge.origin === "default" ? "dashed" : "solid"}}
            >
              {label}
            </span>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

export const edgeTypes = {nav: NavEdge};
