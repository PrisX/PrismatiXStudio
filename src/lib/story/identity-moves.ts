// HOOK(story-identity-moves): where the lines a block-mode move or "move to
// option" carried went, so a save-identity sync could keep their identities
// instead of renewing them (review finding 6). The engine snapshot this
// Studio runs on has no way to take it yet: synchronizeStoryIdentityMap
// (Authoring SDK story-external-identity.ts) takes the source, the map and
// {path, mapPath, renew} only, and matches operations by their fingerprints
// in order, so reordered options get new identities. When the engine's fix
// adds a move mapping, story.syncIds in the bridge passes takeMovedLines()
// on (lib/project/store.ts syncStoryIds marks the spot). Until then this
// only keeps the mapping, per file, since that file's last save.

export interface MovedLines {
  /** 0-based line before the move. */
  from: number;
  /** 0-based line after it. */
  to: number;
}

const moved = new Map<string, MovedLines[][]>();

/** One move of lines in `path` (applied in order after the earlier ones). */
export function noteMovedLines(path: string, lines: readonly MovedLines[]) {
  if (lines.length === 0) return;
  const list = moved.get(path) ?? [];
  list.push(lines.slice());
  moved.set(path, list);
}

/** The moves in `path` since its last save, in order (taken). */
export function takeMovedLines(path: string): MovedLines[][] {
  const list = moved.get(path) ?? [];
  moved.delete(path);
  return list;
}
