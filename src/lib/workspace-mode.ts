import {create} from "zustand";
import {app} from "@/lib/host/bridge";
import {writeSetting} from "@/lib/settings";
import {isFirstStartAfterUpdate, resolveMode, type WorkspaceMode} from "@/lib/workspace-tiers";

// Simple or Full workspaces, remembered per user in the Studio settings (the
// bridge's settings.json). The last choice is also kept in browser storage so
// the rail does not flash the wrong set while the settings load.

const cacheKey = "prismatix.workspaceMode";

function cached(): WorkspaceMode {
  try {
    const value = localStorage.getItem(cacheKey);
    if (value === "simple" || value === "full") return value;
  } catch {
    // Storage can be unavailable; the settings decide.
  }
  return "simple";
}

function remember(mode: WorkspaceMode) {
  try {
    localStorage.setItem(cacheKey, mode);
  } catch {
    // Kept in the settings file only.
  }
}

async function save(mode: WorkspaceMode) {
  // Settings that cannot be read are left alone; the mode is still cached in this browser.
  await writeSetting("workspaceMode", mode).catch(() => undefined);
}

interface ModeState {
  mode: WorkspaceMode;
  setMode(mode: WorkspaceMode): void;
}

export const useWorkspaceMode = create<ModeState>((set) => ({
  mode: cached(),
  setMode(mode) {
    remember(mode);
    set({mode});
    void save(mode);
  },
}));

/**
 * Reads the saved mode at start. Returns whether this is a returning user's
 * first start after the Simple/Full change (their workspaces and keys moved).
 */
export async function loadWorkspaceMode(): Promise<{firstStartAfterUpdate: boolean}> {
  let settings: Record<string, unknown>;
  try {
    settings = await app.readSettings();
  } catch {
    // Unreadable settings: keep the cached mode, decide nothing, save nothing.
    return {firstStartAfterUpdate: false};
  }
  const mode = resolveMode(settings);
  const firstStartAfterUpdate = isFirstStartAfterUpdate(settings);
  remember(mode);
  useWorkspaceMode.setState({mode});
  // Saved now, so what a returning user had is not taken away later and the notice is shown once.
  if (settings.workspaceMode === undefined) void save(mode);
  return {firstStartAfterUpdate};
}
