import {cli, fs} from "@/lib/host/bridge";
import {addStarterContent as addStarter, type StarterIo} from "@/lib/library/starter-content";
import {libraryAssetBlob, libraryAssetUrl} from "./assets";

// The starter background and characters for a project `prismatix create
// --empty` just made (lib/library/starter-content.ts), written through the
// bridge; the library's files come from the page (they ship inside the app).

async function readText(path: string): Promise<string | null> {
  const found = await fs.stat(path);
  return found.exists ? fs.read(path) : null;
}

async function libraryText(key: string): Promise<string> {
  const url = libraryAssetUrl(key);
  if (!url) throw new Error(`library asset ${key} is missing`);
  return (await fetch(url)).text();
}

const bridgeIo: StarterIo = {
  read: readText,
  write: async (path, text) => void await fs.write(path, text),
  copyLibraryFile: async (key, path) => void await fs.writeBytes(path, await libraryAssetBlob(key)),
  libraryText,
  async syncIds(root) {
    const synced = await cli.exec(["ids", root, "--sync", "--write", "--json"], {projectRoot: root, timeoutMs: 180_000});
    if (synced.code !== 0) throw new Error(synced.stderr.trim().split("\n").pop() || "prismatix ids --sync --write failed");
  },
  uuid: () => crypto.randomUUID(),
};

/** `titleBackdrop`: also show the background behind the stock title screen (no library look). */
export function addStarterContent(root: string, options: {titleBackdrop: boolean}): Promise<void> {
  return addStarter(root, options, bridgeIo);
}
