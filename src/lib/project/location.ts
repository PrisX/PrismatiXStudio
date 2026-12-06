import {isTauri} from "@/lib/host/native";
import {getPref} from "@/lib/prefs";
import {defaultLocationFor, type ProjectLocation, type SyncProvider} from "./location-rule";

// Where a new project goes by default: the folder the author last created
// one in, else "PrismatiX" in the system's real Documents folder. Windows
// may move Documents (OneDrive, a second drive); the desktop shell asks the
// system for it (Known Folders, the XDG user dirs, ~/Documents on macOS),
// and only a browser session guesses <home>/Documents. A Documents folder a
// cloud drive syncs is not used: the project goes to <home>/PrismatiX
// instead (location-rule.ts), and the dialog says why.

export type {ProjectLocation, SyncProvider};

/** The default folder for new projects; `home` is the bridge's home folder (the fallback). */
export async function defaultProjectLocation(home: string, cloudSync: (path: string) => Promise<{provider: SyncProvider} | null>): Promise<ProjectLocation> {
  const remembered = getPref("lastProjectLocation") ?? null;
  const documents = remembered ? null : await documentsFolder(home);
  const checked = remembered ?? `${documents}/PrismatiX`;
  return defaultLocationFor({remembered, documents, home, synced: (await cloudSync(checked))?.provider ?? null});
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
