// The scene switcher behind the scene name in the Story editor's header: every
// scene one click away without the scene list, the ones opened most recently
// first, filtered by what is typed. No React: node tests run it.

export interface SwitchScene {
  /** The Story file the entry opens. */
  path: string;
  title: string;
  /** Whether the game never plays it (lib/project/scene-reach.ts). */
  reach?: "notInGame" | "noWayIn" | null;
}

/** How many recently opened scenes are remembered. */
export const recentLimit = 8;

/** The recent list after opening `path`: it moves to the front, case-insensitively unique, at most recentLimit long. */
export function withRecent(recent: readonly string[], path: string): string[] {
  const lower = path.toLowerCase();
  return [path, ...recent.filter((item) => item.toLowerCase() !== lower)].slice(0, recentLimit);
}

export function readRecent(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw) as unknown;
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, recentLimit) : [];
  } catch {
    return [];
  }
}

/**
 * The scenes to list: those matching `query` (title or file name, ignoring
 * case), the recently opened ones first (most recent first), then the rest in
 * story order. The open scene is listed too, marked by the caller.
 */
export function switchList(scenes: readonly SwitchScene[], recent: readonly string[], query: string): SwitchScene[] {
  const needle = query.trim().toLowerCase();
  const matches = (scene: SwitchScene) => !needle || scene.title.toLowerCase().includes(needle) ||
    (scene.path.split("/").pop() ?? scene.path).toLowerCase().includes(needle);
  const rank = new Map(recent.map((path, at) => [path.toLowerCase(), at]));
  const shown = scenes.filter(matches);
  const order = new Map(shown.map((scene, at) => [scene, at]));
  return [...shown].sort((a, b) => {
    const ra = rank.get(a.path.toLowerCase()) ?? Infinity;
    const rb = rank.get(b.path.toLowerCase()) ?? Infinity;
    return ra !== rb ? ra - rb : order.get(a)! - order.get(b)!;
  });
}
