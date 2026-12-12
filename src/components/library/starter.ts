import {cli, fs} from "@/lib/host/bridge";
import {addStarterContent as addStarter, type StarterIo} from "@/lib/library/starter-content";
import {applyTemplate, type StoryTemplate} from "@/lib/library/templates";
import {library} from "./assets";

// The starter background and characters for a project `prismatix create
// --empty` just made (lib/library/starter-content.ts), written through the
// bridge; the library's files come from the page (they ship inside the app).

async function readText(path: string): Promise<string | null> {
  const found = await fs.stat(path);
  return found.exists ? fs.read(path) : null;
}

const bridgeIo: StarterIo = {
  read: readText,
  write: async (path, text) => void await fs.write(path, text),
  writeBytes: async (path, bytes) => void await fs.writeBytes(path, new Blob([bytes as Uint8Array<ArrayBuffer>])),
  library,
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

/** A starting point's story (lib/library/templates.ts), after the starter content. */
export function applyStoryTemplate(root: string, template: StoryTemplate, locale: string): Promise<void> {
  return applyTemplate(root, template, locale, bridgeIo);
}
