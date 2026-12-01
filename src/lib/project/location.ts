import {isTauri} from "@/lib/host/native";
import {getPref} from "@/lib/prefs";

// Where a new project goes by default: the folder the author last created
// one in, else "PrismatiX" in the system's real Documents folder. Windows
// may move Documents (OneDrive, a second drive); the desktop shell asks the
// system for it (Known Folders, the XDG user dirs, ~/Documents on macOS),
// and only a browser session guesses <home>/Documents.

/** The default folder for new projects; `home` is the bridge's home folder (the fallback). */
export async function defaultProjectLocation(home: string): Promise<string> {
  const remembered = getPref("lastProjectLocation");
  if (remembered) return remembered;
  return `${await documentsFolder(home)}/PrismatiX`;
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
