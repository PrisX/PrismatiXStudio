import {isTauri} from "@/lib/host/native";
import {getPref} from "@/lib/prefs";
import {defaultLocationFor, type ProjectLocation, type SyncProvider} from "./location-rule";

// Where a new project goes by default: the folder the author last chose for
// one (lastProjectLocation, kept only when it is not the default folder),
// while it is still there and can take a project; else "PrismatiX" in the
// system's real Documents folder. A remembered folder that was deleted (a
// scratch folder), is on a drive that is gone or cannot be written to is not
// offered. Windows may move Documents (OneDrive, a second drive); the desktop
// shell asks the system for it (Known Folders, the XDG user dirs, ~/Documents
// on macOS), and only a browser session guesses <home>/Documents. A Documents
// folder a cloud drive syncs is not used: the project goes to
// <home>/PrismatiX instead (location-rule.ts), and the dialog says why.

export type {ProjectLocation, SyncProvider};

/**
 * The default folder for new projects; `home` is the bridge's home folder
 * (the fallback). `usable`: whether a folder exists and can take a new
 * project (the bridge's fs.usableFolder).
 */
export async function defaultProjectLocation(home: string, checks: {
  cloudSync: (path: string) => Promise<{provider: SyncProvider} | null>;
  usable: (folder: string) => Promise<boolean>;
}): Promise<ProjectLocation> {
  const kept = getPref("lastProjectLocation") || null;
  const remembered = kept && await checks.usable(kept).catch(() => false) ? kept : null;
  const documents = await documentsFolder(home);
  const [synced, documentsSynced] = await Promise.all([
    remembered ? checks.cloudSync(remembered).then((found) => found?.provider ?? null) : null,
    checks.cloudSync(`${documents}/PrismatiX`).then((found) => found?.provider ?? null),
  ]);
  return defaultLocationFor({remembered, synced, documents, home, documentsSynced});
}

export async function documentsFolder(home: string): Promise<string> {
  if (isTauri()) {
    try {
      const {documentDir} = await import("@tauri-apps/api/path");
      const folder = await documentDir();
      if (folder) return folder.replaceAll("\\", "/").replace(/\/+$/u, "");
    } catch {
      // Fall through to the guess.
    }
  }
  return `${home.replace(/\/+$/u, "")}/Documents`;
}
