// Where a new project goes (lib/project/location.ts asks the system and the
// bridge; this decides, without either, so tests run it).

export type SyncProvider = "onedrive" | "icloud" | "dropbox";

export interface ProjectLocation {
  /** The folder new projects go into. */
  folder: string;
  /** The cloud drive that syncs `folder` (a remembered choice); null when local. */
  synced: SyncProvider | null;
  /** Documents is synced by this drive, so the default moved to a local folder. */
  movedFrom: SyncProvider | null;
  /** The default projects folder, whatever was remembered: choosing it again remembers nothing (rememberedLocation). */
  standard: string;
}

/**
 * The folder the author chose last stays (synced or not: they chose it, the
 * dialog only says so), as long as it is still there and can take a new
 * project (`remembered` is null otherwise). Else the default projects folder:
 * PrismatiX in Documents, unless a cloud drive syncs Documents: then
 * PrismatiX in the home folder, which no drive syncs by default, so
 * node_modules and build output stay on this computer.
 */
export function defaultLocationFor(options: {
  remembered: string | null;
  /** The cloud drive syncing the remembered folder. */
  synced: SyncProvider | null;
  documents: string | null;
  home: string;
  /** The cloud drive syncing Documents/PrismatiX. */
  documentsSynced: SyncProvider | null;
}): ProjectLocation {
  const standard = options.documentsSynced ? `${trimmed(options.home)}/PrismatiX` : `${trimmed(options.documents ?? `${trimmed(options.home)}/Documents`)}/PrismatiX`;
  if (options.remembered) return {folder: options.remembered, synced: options.synced, movedFrom: null, standard};
  return {folder: standard, synced: null, movedFrom: options.documentsSynced, standard};
}

/**
 * What to remember after a project was made in `chosen`: the folder, when it
 * is not the default projects folder; nothing (undefined) when it is, so the
 * default keeps following the system (Documents moving, a cloud drive starting
 * to sync it).
 */
export function rememberedLocation(chosen: string, standard: string): string | undefined {
  return sameFolder(chosen, standard) ? undefined : chosen;
}

/** Whether two spellings name one folder (separators, a trailing slash; case on Windows drives). */
export function sameFolder(a: string, b: string): boolean {
  const left = trimmed(a);
  const right = trimmed(b);
  return /^[A-Za-z]:/u.test(left) ? left.toLowerCase() === right.toLowerCase() : left === right;
}

const trimmed = (folder: string) => folder.trim().replaceAll("\\", "/").replace(/\/+$/u, "");

/** The folder a picker opens at for `location`: it, else the nearest folder above it that exists. */
export async function pickerStart(location: string, exists: (folder: string) => Promise<boolean>): Promise<string | undefined> {
  let folder = trimmed(location);
  for (let depth = 0; folder && depth < 32; depth += 1) {
    if (await exists(folder)) return folder;
    const parent = folder.replace(/\/[^/]*$/u, "");
    if (parent === folder || parent === "" || /^[A-Za-z]:$/u.test(parent)) return parent ? `${parent}/` : undefined;
    folder = parent;
  }
  return undefined;
}
