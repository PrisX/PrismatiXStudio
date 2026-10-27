// Which workspaces the rail shows, and the keys that open them. Pure: the
// registry (workspaces/registry.tsx), the rail, the palette and the tests all
// read this one table.
//
// Simple shows the five workspaces a first game needs; Full adds the rest.
// Nothing is locked: a hidden workspace still opens from its shortcut or the
// palette, and opening one offers to show it for good.

/** In shortcut order: the Simple five first, then the rest of Full. */
export const workspaceIds = ["story", "cast", "assets", "play", "ship", "flow", "screens", "gameflow", "motion", "extensions", "project"] as const;
export type WorkspaceId = (typeof workspaceIds)[number];
export type WorkspaceMode = "simple" | "full";

export const workspaceShortcuts: Record<WorkspaceId, string> = {
  story: "mod+1",
  cast: "mod+2",
  assets: "mod+3",
  play: "mod+4",
  ship: "mod+5",
  flow: "mod+6",
  screens: "mod+7",
  gameflow: "mod+8",
  motion: "mod+9",
  extensions: "mod+shift+9",
  project: "mod+,",
};

/** What the rail shows in Simple mode (Project is in the project menu). */
export const simpleWorkspaces: readonly WorkspaceId[] = ["story", "cast", "assets", "play", "ship"];

/** The shortcuts before the Simple/Full change, by workspace. */
export const legacyShortcuts: Record<WorkspaceId, string> = {
  story: "mod+1",
  flow: "mod+2",
  cast: "mod+3",
  assets: "mod+4",
  screens: "mod+5",
  gameflow: "mod+shift+5",
  motion: "mod+6",
  play: "mod+7",
  ship: "mod+8",
  extensions: "mod+9",
  project: "mod+,",
};

/**
 * Old shortcuts that still open their old workspace for one release: those
 * whose key no workspace has now. A key that moved to another workspace
 * (Ctrl+2 was the Story map, is Cast) cannot be both.
 */
export function legacyAliases(): {shortcut: string; workspace: WorkspaceId}[] {
  const taken = new Set(Object.values(workspaceShortcuts));
  return workspaceIds
    .filter((id) => !taken.has(legacyShortcuts[id]))
    .map((id) => ({shortcut: legacyShortcuts[id], workspace: id}));
}

/** The workspaces whose shortcut changed (and has no alias), for the one-time notice. */
export function movedShortcuts(): WorkspaceId[] {
  const aliased = new Set(legacyAliases().map((alias) => alias.workspace));
  return workspaceIds.filter((id) => workspaceShortcuts[id] !== legacyShortcuts[id] && !aliased.has(id));
}

export function inMode(id: WorkspaceId, mode: WorkspaceMode): boolean {
  return mode === "full" || simpleWorkspaces.includes(id);
}

/**
 * The workspaces to list in the rail: the mode's own, in order, plus the one
 * open now when the mode hides it (so the rail always shows where you are).
 */
export function railWorkspaces<T extends {id: WorkspaceId}>(entries: readonly T[], mode: WorkspaceMode, active: WorkspaceId): T[] {
  return entries.filter((entry) => entry.id === active || (entry.id === "project" ? mode === "full" : inMode(entry.id, mode)));
}

/** Opening this workspace in this mode should offer to show every workspace. Project is always one menu away. */
export function offersFull(id: WorkspaceId, mode: WorkspaceMode): boolean {
  return mode === "simple" && id !== "project" && !inMode(id, mode);
}

const recentCount = (settings: Record<string, unknown>) => Array.isArray(settings.recentProjects) ? settings.recentProjects.length : 0;

/**
 * The mode to start in: the saved one, else Simple for someone new. Someone
 * who has opened projects before (settings without a saved mode) keeps every
 * workspace they had.
 */
export function resolveMode(settings: Record<string, unknown>): WorkspaceMode {
  if (settings.workspaceMode === "simple" || settings.workspaceMode === "full") return settings.workspaceMode;
  return recentCount(settings) > 0 ? "full" : "simple";
}

/** A returning user's first start after the change: their mode was not saved yet. */
export function isFirstStartAfterUpdate(settings: Record<string, unknown>): boolean {
  return settings.workspaceMode === undefined && recentCount(settings) > 0;
}
