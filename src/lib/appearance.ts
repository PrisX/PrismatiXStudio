import {create} from "zustand";

// Studio-wide appearance preferences, kept in this machine's browser storage.

interface AppearanceState {
  ambient: boolean;
  setAmbient(on: boolean): void;
}

function stored(): boolean {
  try {
    return localStorage.getItem("prismatix.ambient") !== "off";
  } catch {
    return true;
  }
}

function apply(on: boolean) {
  document.documentElement.dataset.ambient = on ? "on" : "off";
}

export const useAppearance = create<AppearanceState>((set) => ({
  ambient: stored(),
  setAmbient(on) {
    try {
      localStorage.setItem("prismatix.ambient", on ? "on" : "off");
    } catch {
      // Not persisted; still applies now.
    }
    apply(on);
    set({ambient: on});
  },
}));

apply(useAppearance.getState().ambient);
