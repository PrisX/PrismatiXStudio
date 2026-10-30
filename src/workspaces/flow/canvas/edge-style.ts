import type {Edge} from "@xyflow/react";

// What a Story map connection is drawn as, apart from React (edges.tsx draws
// it; build.ts makes the edges): jumps are solid, calls dashed, choice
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
