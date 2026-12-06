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
}

/**
 * The folder the author used last stays (synced or not: they chose it, the
 * dialog only says so). Else PrismatiX in Documents, unless a cloud drive
 * syncs Documents: then PrismatiX in the home folder, which no drive syncs
 * by default, so node_modules and build output stay on this computer.
 */
export function defaultLocationFor(options: {remembered: string | null; documents: string | null; home: string; synced: SyncProvider | null}): ProjectLocation {
  if (options.remembered) return {folder: options.remembered, synced: options.synced, movedFrom: null};
  if (!options.synced) return {folder: `${(options.documents ?? `${trimmed(options.home)}/Documents`)}/PrismatiX`, synced: null, movedFrom: null};
  return {folder: `${trimmed(options.home)}/PrismatiX`, synced: null, movedFrom: options.synced};
}

const trimmed = (folder: string) => folder.replaceAll("\\", "/").replace(/\/+$/u, "");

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
