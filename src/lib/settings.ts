import {app} from "@/lib/host/bridge";
import {createSettingsUpdater, isSettingsFileUnreadable} from "@/lib/settings-update";

// The Studio settings file (~/.prismatix-studio/settings.json, kept by the
// bridge). Every change goes through updateSettings (see settings-update.ts).
// A file that exists but cannot be read or parsed is never written over: the
// Studio runs on defaults in memory and says so once (App.tsx).

export {isSettingsFileUnreadable, SettingsUnreadableError} from "@/lib/settings-update";

export const updateSettings = createSettingsUpdater(() => app.readSettings(), (settings) => app.writeSettings(settings));

/** Sets (or, with undefined, removes) one top-level setting. */
export function writeSetting(key: string, value: unknown): Promise<unknown> {
  return updateSettings((current) => {
    const next = {...current};
    if (value === undefined) delete next[key];
    else next[key] = value;
    return next;
  });
}

/** "unreadable": the file is there but broken (left alone); "unavailable": the bridge did not answer. */
export async function settingsHealth(): Promise<"ok" | "unreadable" | "unavailable"> {
  try {
    await app.readSettings();
    return "ok";
  } catch (error) {
    return isSettingsFileUnreadable(error) ? "unreadable" : "unavailable";
  }
}
