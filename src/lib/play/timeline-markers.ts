// Storyboard timeline markers never draw over each other: each gets the room
// up to the next marker on its row, and one with too little room shows only
// its icon (its name on hover). No React: node tests run it.

export type MarkerKind = "scene" | "label" | "chapter" | "choice" | "bg" | "bgm";

/** Rows by kind: scenes and chapters share one, labels one, choices one, background and music one. */
export function markerRowOf(kind: MarkerKind): "scene" | "label" | "choice" | "asset" {
  return kind === "scene" || kind === "chapter" ? "scene" : kind === "label" ? "label" : kind === "choice" ? "choice" : "asset";
}

/** Sets `room` (px to the next marker on the same row, less a gap) on each marker; the last on a row has none. */
export function fitMarkers<T extends {x: number; kind: MarkerKind; room?: number}>(markers: T[], gap = 6): T[] {
  const rows = new Map<string, T[]>();
  for (const marker of markers) {
    const row = markerRowOf(marker.kind);
    rows.set(row, [...(rows.get(row) ?? []), marker]);
  }
  for (const list of rows.values()) {
    list.sort((a, b) => a.x - b.x);
    list.forEach((marker, at) => {
      const next = list[at + 1];
      marker.room = next ? Math.max(0, next.x - marker.x - gap) : undefined;
    });
  }
  return markers;
}

/** Too close to the next marker for its name. */
export const iconOnlyBelow = 28;
