// Level of detail for the Story map. Zoomed far out (the whole of a large
// project in view) a scene is a title and a colour on a card of the same size:
// no stats, faces, label rows or chips, only the two anchors its connections
// attach to. Everything is drawn in full again from `lowDetailBelow`.

/** Below this zoom a scene node is drawn as its title and colour only. */
export const lowDetailBelow = 0.35;

export function isLowDetail(zoom: number): boolean {
  return zoom < lowDetailBelow;
}

/**
 * The connection point a low-detail node offers for a handle of the full one:
 * the per-label handles of an expanded scene fall back to the scene's own
 * `in` and `out`.
 */
export function lowDetailHandle(handle: string | null | undefined): string | null | undefined {
  if (!handle) return handle;
  if (handle === "out" || handle.startsWith("out:")) return "out";
  if (handle === "in" || handle.startsWith("in:") || handle.startsWith("rin:")) return "in";
  return handle;
}
