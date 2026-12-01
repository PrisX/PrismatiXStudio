import {create} from "zustand";
import {getPref, setPref} from "@/lib/prefs";

// Studio-wide appearance preferences, kept in the settings file with the
// other per-user preferences (lib/prefs.ts).

interface AppearanceState {
  ambient: boolean;
  setAmbient(on: boolean): void;
}

function apply(on: boolean) {
  document.documentElement.dataset.ambient = on ? "on" : "off";
}

export const useAppearance = create<AppearanceState>((set) => ({
  ambient: true,
  setAmbient(on) {
    void setPref("ambientLight", on);
    apply(on);
    set({ambient: on});
  },
}));

/** Applies the stored appearance once the preferences are read (main.tsx). */
export function applyStoredAppearance() {
  const on = getPref("ambientLight") !== false;
  apply(on);
  useAppearance.setState({ambient: on});
}

apply(true);
