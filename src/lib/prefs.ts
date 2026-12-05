import {useSyncExternalStore} from "react";
import {create} from "zustand";
import {app} from "@/lib/host/bridge";
import {updateSettings} from "@/lib/settings";
import type {Settings} from "@/lib/settings-update";

// Per-user preferences and first-run flags live in the Studio settings file
// (~/.prismatix-studio/settings.json) with everything else the Studio keeps
// per user, not in the WebView's storage: one place, read by every Studio,
// removed together. They are read once at start (main.tsx waits for them
// before drawing, a moment at most) and kept here, so reading one is
// synchronous; a change is applied at once and written through
// updateSettings.
//
// Earlier versions kept some of them in the WebView's storage; the first
// start of this version moves them over (`migrateLegacy`) and removes them
// there. Panel sizes and view choices stay in the WebView's storage: they
// are layout, not preferences, and "Reset preferences" clears them too.

export interface Prefs {
  /** The interface language; unset follows the system's. */
  locale?: "zh-TW" | "en";
  /** The project open when the Studio last closed. */
  lastProject?: string | null;
  /** Reopen `lastProject` at start (default on). */
  reopenLastProject?: boolean;
  /** The background light (default on). */
  ambientLight?: boolean;
  /** First-run prompts already offered or dismissed: tour, storyTutorial, writeHint. */
  onboarding?: Record<string, string>;
  /** Story tutorial progress per project folder. */
  tutorialProgress?: Record<string, unknown>;
  /** The folder new projects were last created in. */
  lastProjectLocation?: string;
  /** Simple or Full workspaces (lib/workspace-mode.ts). */
  workspaceMode?: "simple" | "full";
  /** Interface size, 0.9–1.5 (lib/ui-scale.ts); unset is 100 %. */
  uiScale?: number;
  /** Show the JSON key next to each setting (for people who edit the files by hand). */
  showSettingKeys?: boolean;
  /** The last "Include the sample story" choice in New project (lib/project/create-flow.ts). */
  createWithSample?: boolean;
  /** The folder backups were last written to (Back up project…). */
  backupFolder?: string;
  /** Back up project… includes the version history (.git): the last choice. */
  backupIncludeGit?: boolean;
  /** Lay out a Story the way `prismatix format` does whenever it is saved (default on). */
  formatOnSave?: boolean;
}

export type PrefKey = keyof Prefs;

/** Settings keys "Reset preferences" removes; projects, recent projects, trust answers and the engine location stay. */
export const resettableKeys = [
  "locale", "reopenLastProject", "ambientLight", "onboarding", "tutorialProgress", "lastProjectLocation",
  "workspaceMode", "preferredEditor", "imageApp", "audioApp", "playFollowsEdits", "uiScale", "showSettingKeys", "createWithSample", "formatOnSave",
] as const;

/** Old WebView storage keys and where they go. */
const legacyKeys: Record<string, (value: string, prefs: Prefs) => void> = {
  "prismatix.locale": (value, prefs) => {
    if (value === "zh-TW" || value === "en") prefs.locale = value;
  },
  "prismatix.lastProject": (value, prefs) => {
    prefs.lastProject = value;
  },
  "prismatix.ambient": (value, prefs) => {
    prefs.ambientLight = value !== "off";
  },
  "prismatix.tour": (value, prefs) => {
    prefs.onboarding = {...prefs.onboarding, tour: value};
  },
  "prismatix.storyTutorial.offer": (value, prefs) => {
    prefs.onboarding = {...prefs.onboarding, storyTutorial: value};
  },
  "prismatix.story.writeHint": (value, prefs) => {
    prefs.onboarding = {...prefs.onboarding, writeHint: value};
  },
  // Only a copy of the settings' own value, kept so the rail did not flash; nothing to move.
  "prismatix.workspaceMode": () => undefined,
};
const legacyTutorialPrefix = "prismatix.storyTutorial:";

interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  removeItem(key: string): void;
}

/**
 * What the WebView's storage holds of the preferences, for settings that do
 * not have them yet: the values to add and the storage keys they came from.
 * A value the settings already have wins.
 */
export function migrateLegacy(settings: Settings, storage: StorageLike): {add: Prefs; keys: string[]} {
  const found: Prefs = {};
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key) continue;
    const value = storage.getItem(key);
    if (value === null) continue;
    if (legacyKeys[key]) {
      legacyKeys[key](value, found);
      keys.push(key);
    } else if (key.startsWith(legacyTutorialPrefix)) {
      try {
        found.tutorialProgress = {...found.tutorialProgress, [key.slice(legacyTutorialPrefix.length)]: JSON.parse(value) as unknown};
      } catch {
        // Unreadable progress is dropped.
      }
      keys.push(key);
    }
  }
  const add: Prefs = {};
  for (const [key, value] of Object.entries(found) as [PrefKey, Prefs[PrefKey]][]) {
    const current = settings[key];
    if (current === undefined) (add as Record<string, unknown>)[key] = value;
    else if (key === "onboarding" || key === "tutorialProgress") {
      // Merge per entry, the settings' own entries first.
      if (current && typeof current === "object") (add as Record<string, unknown>)[key] = {...(value as object), ...(current as object)};
    }
  }
  return {add, keys};
}

const usePrefs = create<{prefs: Prefs; loaded: boolean}>(() => ({prefs: {}, loaded: false}));

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function pick(settings: Settings): Prefs {
  const prefs: Prefs = {};
  if (settings.locale === "zh-TW" || settings.locale === "en") prefs.locale = settings.locale;
  if (typeof settings.lastProject === "string" || settings.lastProject === null) prefs.lastProject = settings.lastProject;
  if (typeof settings.reopenLastProject === "boolean") prefs.reopenLastProject = settings.reopenLastProject;
  if (typeof settings.ambientLight === "boolean") prefs.ambientLight = settings.ambientLight;
  if (settings.onboarding && typeof settings.onboarding === "object") prefs.onboarding = settings.onboarding as Record<string, string>;
  if (settings.tutorialProgress && typeof settings.tutorialProgress === "object") prefs.tutorialProgress = settings.tutorialProgress as Record<string, unknown>;
  if (typeof settings.lastProjectLocation === "string") prefs.lastProjectLocation = settings.lastProjectLocation;
  if (settings.workspaceMode === "simple" || settings.workspaceMode === "full") prefs.workspaceMode = settings.workspaceMode;
  if (typeof settings.uiScale === "number") prefs.uiScale = settings.uiScale;
  if (typeof settings.showSettingKeys === "boolean") prefs.showSettingKeys = settings.showSettingKeys;
  if (typeof settings.createWithSample === "boolean") prefs.createWithSample = settings.createWithSample;
  if (typeof settings.backupFolder === "string") prefs.backupFolder = settings.backupFolder;
  if (typeof settings.backupIncludeGit === "boolean") prefs.backupIncludeGit = settings.backupIncludeGit;
  if (typeof settings.formatOnSave === "boolean") prefs.formatOnSave = settings.formatOnSave;
  return prefs;
}

let loading: Promise<void> | null = null;

/**
 * Reads the preferences from the settings file (once; later calls share the
 * first). Moves what an earlier version kept in the WebView's storage. When
 * the settings cannot be read, the old storage values (if any) are used for
 * this session and nothing is written.
 */
export function loadPrefs(): Promise<void> {
  loading ??= (async () => {
    const store = storage();
    let settings: Settings;
    try {
      settings = await app.readSettings();
    } catch {
      const fallback = store ? migrateLegacy({}, store).add : {};
      usePrefs.setState((state) => ({prefs: {...fallback, ...state.prefs}, loaded: true}));
      return;
    }
    const migration = store ? migrateLegacy(settings, store) : {add: {}, keys: []};
    // Values set before the file was read (this session's choices) win.
    usePrefs.setState((state) => ({prefs: {...pick(settings), ...migration.add, ...state.prefs}, loaded: true}));
    if (migration.keys.length === 0) return;
    try {
      await updateSettings((current) => ({...current, ...migrateLegacy(current, store!).add}));
      for (const key of migration.keys) store!.removeItem(key);
    } catch {
      // Kept in the WebView's storage; moved on a later start.
    }
  })();
  return loading;
}

/** Whether the preferences were read (false: the settings file could not be reached yet). */
export function prefsLoaded(): boolean {
  return usePrefs.getState().loaded;
}

/**
 * Whether a first-run prompt was already offered or dismissed. Before the
 * preferences are read it counts as offered, so nothing nags twice.
 */
export function onboardingDone(prompt: string): boolean {
  if (!prefsLoaded()) return true;
  return getPref("onboarding")?.[prompt] !== undefined;
}

/** Marks a first-run prompt as offered or dismissed. */
export function markOnboarding(prompt: string, value = "offered"): void {
  void setPrefEntry("onboarding", prompt, value);
}

/** One preference, as loaded (undefined: not set, use the default). */
export function getPref<K extends PrefKey>(key: K): Prefs[K] {
  return usePrefs.getState().prefs[key];
}

/** React to a preference. */
export function usePref<K extends PrefKey>(key: K): Prefs[K] {
  // The current value on every render path (zustand's own hook would show
  // the initial, empty preferences when rendered to a string, as tests do).
  const read = () => usePrefs.getState().prefs[key];
  return useSyncExternalStore(usePrefs.subscribe, read, read);
}

/** Changes a preference now and writes it to the settings file (undefined removes it). */
export function setPref<K extends PrefKey>(key: K, value: Prefs[K]): Promise<void> {
  usePrefs.setState((state) => {
    const prefs = {...state.prefs};
    if (value === undefined) delete prefs[key];
    else prefs[key] = value;
    return {prefs};
  });
  return updateSettings((current) => {
    const next = {...current};
    if (value === undefined) delete next[key];
    else next[key] = value;
    return next;
  }).then(() => undefined, () => undefined);
}

/** Changes one entry of an object preference (onboarding flags, tutorial progress). */
/** `object` with `entry` set (moved to the end) or, with undefined, removed; at most `limit` entries, the oldest going first. */
export function withEntry(object: unknown, entry: string, value: unknown, limit = Infinity): Record<string, unknown> {
  const next = {...(object && typeof object === "object" && !Array.isArray(object) ? object as Record<string, unknown> : {})};
  delete next[entry];
  if (value === undefined) return next;
  const kept = Object.entries(next).slice(-Math.max(0, limit - 1));
  return Object.fromEntries([...kept, [entry, value]]);
}

/**
 * Changes one entry of an object preference (onboarding flags, tutorial
 * progress), merged into what the settings file holds now: entries written
 * elsewhere (or before the preferences were read) are kept.
 */
export function setPrefEntry(key: "onboarding" | "tutorialProgress", entry: string, value: unknown, limit = Infinity): Promise<void> {
  usePrefs.setState((state) => ({prefs: {...state.prefs, [key]: withEntry(state.prefs[key], entry, value, limit)}}));
  return updateSettings((current) => ({...current, [key]: withEntry(current[key], entry, value, limit)})).then(() => undefined, () => undefined);
}

/**
 * Puts the preferences back to their defaults: the keys in `resettableKeys`
 * leave the settings file, and the WebView's own layout memory is cleared.
 */
export async function resetPrefs(): Promise<void> {
  await updateSettings((current) => {
    const next = {...current};
    for (const key of resettableKeys) delete next[key];
    return next;
  });
  usePrefs.setState((state) => {
    const prefs = {...state.prefs};
    for (const key of resettableKeys) delete (prefs as Record<string, unknown>)[key];
    return {prefs};
  });
  const store = storage();
  if (!store) return;
  const keys: string[] = [];
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (key?.startsWith("prismatix.")) keys.push(key);
  }
  for (const key of keys) store.removeItem(key);
}
