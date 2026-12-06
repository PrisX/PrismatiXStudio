// Whether a folder is synced to a cloud drive (OneDrive, iCloud Drive,
// Dropbox). A project there has its node_modules (hundreds of MB), its build
// output and the Studio's working files uploaded and downloaded on every
// change: slow, and a sync conflict can break a build. New projects default
// to a local folder when the system's Documents folder is synced, and the
// Studio says so in one line when the author picks a synced folder anyway.
//
// What is detected, without asking any service:
// - OneDrive (Windows): the folders in %OneDrive%, %OneDriveConsumer% and
//   %OneDriveCommercial%; Documents moved there is a folder under one of them.
// - iCloud Drive (macOS): ~/Library/Mobile Documents/com~apple~CloudDocs, and
//   ~/Desktop and ~/Documents when "Desktop & Documents Folders" is on (they
//   then also appear inside iCloud Drive).
// - Dropbox (every system): the folders its info.json lists.

import {existsSync, readFileSync, realpathSync} from "node:fs";
import {homedir} from "node:os";
import path from "node:path";

export type SyncProvider = "onedrive" | "icloud" | "dropbox";

export interface SyncedFolder {
  provider: SyncProvider;
  root: string;
}

export interface SyncEnvironment {
  platform: NodeJS.Platform;
  home: string;
  env: NodeJS.ProcessEnv;
  exists(file: string): boolean;
  readText(file: string): string | null;
}

const host = (): SyncEnvironment => ({
  platform: process.platform,
  home: homedir(),
  env: process.env,
  exists: existsSync,
  readText: (file) => {
    try {
      return readFileSync(file, "utf8");
    } catch {
      return null;
    }
  },
});

/** The folders a cloud drive syncs on this computer. */
export function syncedFolders(system: SyncEnvironment = host()): SyncedFolder[] {
  const join = system.platform === "win32" ? path.win32.join : path.posix.join;
  const found: SyncedFolder[] = [];
  if (system.platform === "win32") {
    for (const name of ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"]) {
      const value = system.env[name];
      if (value && path.win32.isAbsolute(value)) found.push({provider: "onedrive", root: value});
    }
  }
  if (system.platform === "darwin") {
    const drive = join(system.home, "Library", "Mobile Documents", "com~apple~CloudDocs");
    if (system.exists(drive)) {
      found.push({provider: "icloud", root: drive});
      for (const name of ["Desktop", "Documents"])
        if (system.exists(join(drive, name))) found.push({provider: "icloud", root: join(system.home, name)});
    }
  }
  const dropboxInfo = system.platform === "win32"
    ? [system.env.LOCALAPPDATA, system.env.APPDATA].filter((value): value is string => !!value).map((base) => join(base, "Dropbox", "info.json"))
    : [join(system.home, ".dropbox", "info.json")];
  for (const file of dropboxInfo) {
    const text = system.readText(file);
    if (!text) continue;
    try {
      const info = JSON.parse(text) as Record<string, {path?: unknown} | undefined>;
      for (const account of Object.values(info))
        if (account && typeof account.path === "string" && account.path) found.push({provider: "dropbox", root: account.path});
    } catch {
      // Not Dropbox's file after all.
    }
  }
  return found;
}

function inside(file: string, root: string, windows: boolean): boolean {
  const relative = (windows ? path.win32 : path.posix).relative(root, file);
  return relative === "" || (!relative.startsWith("..") && !(windows ? path.win32 : path.posix).isAbsolute(relative));
}

/**
 * The synced folder `target` is in (as written, or once links are followed
 * for the part of it that exists), or null when it is local.
 */
export function syncedFolderOf(target: string, folders: readonly SyncedFolder[] = syncedFolders(), platform: NodeJS.Platform = process.platform): SyncedFolder | null {
  const windows = platform === "win32";
  const candidates = [target];
  // The nearest folder that exists, with links followed (a junction into OneDrive, an iCloud symlink).
  let existing = target;
  for (let depth = 0; depth < 64 && existing && !existsSync(existing); depth += 1) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    existing = parent;
  }
  try {
    if (existsSync(existing)) candidates.push(path.join(realpathSync.native(existing), path.relative(existing, target)));
  } catch {
    // Unreadable: as written only.
  }
  for (const folder of folders) {
    // The synced folder by its real path too (macOS's /var is /private/var; a Dropbox folder moved behind a link).
    const roots = [folder.root];
    try {
      if (existsSync(folder.root)) roots.push(realpathSync.native(folder.root));
    } catch {
      // As written only.
    }
    for (const candidate of candidates)
      if (roots.some((root) => inside(candidate, root, windows))) return folder;
  }
  return null;
}
