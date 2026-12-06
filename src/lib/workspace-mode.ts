import {create} from "zustand";
import {app} from "@/lib/host/bridge";
import {getPref, setPref} from "@/lib/prefs";
import {resolveMode, type WorkspaceMode} from "@/lib/workspace-tiers";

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

/** Reads the saved mode at start. */
export async function loadWorkspaceMode(): Promise<void> {
  let settings: Record<string, unknown>;
  try {
    settings = await app.readSettings();
  } catch {
    // Unreadable settings: keep the cached mode, decide nothing, save nothing.
    return;
  }
  useWorkspaceMode.setState({mode: resolveMode(settings)});
}

/** The mode as the preferences hold it, applied before the first frame (main.tsx). */
export function applyStoredWorkspaceMode() {
  const mode = getPref("workspaceMode");
  if (mode) useWorkspaceMode.setState({mode});
}
