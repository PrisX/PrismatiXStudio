// Which workspaces the rail shows, and the keys that open them. Pure: the
// registry (workspaces/registry.tsx), the rail, the palette and the tests all
// read this one table.
//
// Simple shows the five workspaces a first game needs; Full adds the rest.
// Nothing is locked: a hidden workspace still opens from its shortcut or the
// palette, and opening one offers to show it for good.

/** In shortcut order: the Simple five first, then the rest of Full. */
export const workspaceIds = ["story", "cast", "assets", "play", "ship", "flow", "screens", "gameflow", "motion", "translate", "voice", "extensions", "project"] as const;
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
  translate: "mod+shift+7",
  voice: "mod+shift+8",
  extensions: "mod+shift+9",
  project: "mod+,",
};

/** What the rail shows in Simple mode (Project is in the project menu). */
export const simpleWorkspaces: readonly WorkspaceId[] = ["story", "cast", "assets", "play", "ship"];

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

/** The mode to start in: the saved one, else Simple. */
export function resolveMode(settings: Record<string, unknown>): WorkspaceMode {
  return settings.workspaceMode === "full" ? "full" : "simple";
}
