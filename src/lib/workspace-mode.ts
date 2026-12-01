import {create} from "zustand";
import {app} from "@/lib/host/bridge";
import {getPref, setPref} from "@/lib/prefs";
import {isFirstStartAfterUpdate, resolveMode, type WorkspaceMode} from "@/lib/workspace-tiers";

// Simple or Full workspaces, remembered per user in the Studio settings (the
// bridge's settings.json). The preferences are read before the first frame
// (lib/prefs.ts), so the rail starts with the right set.

async function save(mode: WorkspaceMode) {
  // Settings that cannot be read are left alone; the mode still applies for this session.
  await setPref("workspaceMode", mode);
}

interface ModeState {
  mode: WorkspaceMode;
  setMode(mode: WorkspaceMode): void;
}

export const useWorkspaceMode = create<ModeState>((set) => ({
  mode: "simple",
  setMode(mode) {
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
  useWorkspaceMode.setState({mode});
  // Saved now, so what a returning user had is not taken away later and the notice is shown once.
  if (settings.workspaceMode === undefined) void save(mode);
  return {firstStartAfterUpdate};
}

/** The mode as the preferences hold it, applied before the first frame (main.tsx). */
export function applyStoredWorkspaceMode() {
  const mode = getPref("workspaceMode");
  if (mode) useWorkspaceMode.setState({mode});
}
