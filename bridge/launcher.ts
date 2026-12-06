// The launcher file: `<folder>.pxstudio` in a project's folder, which opens
// the project in the Studio from the file manager (the installer registers
// .pxstudio; tauri.conf.json fileAssociations). A project made by
// `prismatix create` has prismatix.json, which every editor claims, so the
// Studio does not register .json; and project.pxproject is the engine's
// published manifest, which a new project does not have. The file's content
// does not matter: the Studio opens the project it is in (desktop.rs hands
// the path on, lib/project/open-path.ts finds the project). The Studio writes
// it once per project (lib/project/upkeep.ts); one the author removed or
// renamed is not written again. The engine leaves it out of a game: only
// what the manifest lists is packed.

import {readdir, writeFile} from "node:fs/promises";
import path from "node:path";

export const launcherExtension = ".pxstudio";

/** What the file says to someone who opens it in a text editor. */
export const launcherText = `${JSON.stringify({
  about: "Opens this project in PrismatiX Studio. Safe to rename, move or delete.",
  format: "prismatix-studio-launcher",
  version: 1,
}, null, 2)}\n`;

/** The launcher's name for the project folder `root`. */
export function launcherName(root: string): string {
  const name = path.basename(path.resolve(root)).trim();
  return `${name || "project"}${launcherExtension}`;
}

/**
 * Writes the launcher into `root` unless the folder already has one (any
 * name). Never replaces a file. Resolves the launcher's name and whether this
 * call wrote it.
 */
export async function writeLauncher(root: string): Promise<{name: string; written: boolean}> {
  const existing = (await readdir(root, {withFileTypes: true}))
    .find((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(launcherExtension));
  if (existing) return {name: existing.name, written: false};
  const name = launcherName(root);
  try {
    await writeFile(path.join(root, name), launcherText, {encoding: "utf8", flag: "wx"});
    return {name, written: true};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return {name, written: false};
    throw error;
  }
}
