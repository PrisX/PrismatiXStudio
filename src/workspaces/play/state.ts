import {create} from "zustand";
import {defaultPlayback, type PlaybackSettings, type StoryboardStart} from "@/lib/play/storyboard";

// Storyboard state that outlives the view: where the route starts, the
// choices made along it, and playback settings (remembered per machine).

const settingsKey = "prismatix.play.playback";

function loadSettings(): PlaybackSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(settingsKey) ?? "null") as Partial<PlaybackSettings> | null;
    return {...defaultPlayback, ...(stored ?? {})};
  } catch {
    return defaultPlayback;
  }
}

interface StoryboardTarget {
  start: StoryboardStart | null;
  /** Choice decisions by ordinal along the route. */
  decisions: (number | undefined)[];
  /** Changes when another workspace asks to show a place, so the view seeks to it. */
  nonce: number;
  settings: PlaybackSettings;
  set(start: StoryboardStart): void;
  decide(ordinal: number, option: number): void;
  resetDecisions(): void;
  setSettings(patch: Partial<PlaybackSettings>): void;
}

export const useStoryboardTarget = create<StoryboardTarget>((set, get) => ({
  start: null,
  decisions: [],
  nonce: 0,
  settings: loadSettings(),
  set: (start) => set({start, decisions: [], nonce: get().nonce + 1}),
  // A new decision drops the ones after it: the route beyond has changed.
  decide: (ordinal, option) => set((state) => {
    if (state.decisions[ordinal] === option) return state;
    const decisions = state.decisions.slice(0, ordinal);
    while (decisions.length < ordinal) decisions.push(undefined);
    decisions.push(option);
    return {decisions};
  }),
  resetDecisions: () => set({decisions: []}),
  setSettings: (patch) => {
    const settings = {...get().settings, ...patch};
    try {
      localStorage.setItem(settingsKey, JSON.stringify(settings));
    } catch {
      // Not remembered; harmless.
    }
    set({settings});
  },
}));
