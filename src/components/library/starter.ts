import {cli, fs} from "@/lib/host/bridge";
import type {ProjectManifest} from "@/lib/project/types";
import {starterBackground, withOpeningBackground, withStarterBackground, withTitleBackdrop} from "@/lib/library/starter";
import {libraryAssetBase64, libraryAssetUrl} from "./assets";

// Puts the starter background into a project `prismatix create --empty` just
// made, on disk, before the Studio opens it: the picture, its provenance, the
// catalog entries and the opening `[bg]` line (see lib/library/starter.ts).

async function readText(path: string): Promise<string | null> {
  const found = await fs.stat(path);
  return found.exists ? fs.read(path) : null;
}

/** `titleBackdrop`: also show it behind the stock title screen (no library look). */
export async function addStarterBackground(root: string, options: {titleBackdrop: boolean}): Promise<void> {
  const abs = (rel: string) => `${root}/${rel}`;
  const manifestPath = abs("prismatix.json");
  const manifest = JSON.parse(await fs.read(manifestPath)) as ProjectManifest;

  await fs.writeBase64(abs(starterBackground.path), await libraryAssetBase64(starterBackground.key));
  const url = libraryAssetUrl(starterBackground.provenanceKey);
  if (!url) throw new Error(`library asset ${starterBackground.provenanceKey} is missing`);
  const notice = await (await fetch(url)).text();
  const existing = await readText(abs(starterBackground.provenance));
  if (existing === null) await fs.write(abs(starterBackground.provenance), notice);
  else if (!existing.includes(starterBackground.path)) await fs.write(abs(starterBackground.provenance), `${existing.trimEnd()}\n\n${notice.replace(/^# /u, "## ")}`);

  const next = withStarterBackground(manifest, {background: crypto.randomUUID(), provenance: crypto.randomUUID()});
  await fs.write(manifestPath, `${JSON.stringify(next, null, 2)}\n`);

  const storyPath = abs("Story/main.pxstory");
  const story = await readText(storyPath);
  if (story !== null) {
    const opened = withOpeningBackground(story);
    if (opened !== story) {
      await fs.write(storyPath, opened);
      // `create` already gave each line a save identity; the new line gets one too
      // (only an addition, so every existing identity is kept).
      const synced = await cli.exec(["ids", root, "--sync", "--write", "--json"], {projectRoot: root, timeoutMs: 180_000});
      if (synced.code !== 0) throw new Error(synced.stderr.trim().split("\n").pop() || "prismatix ids --sync --write failed");
    }
  }

  const titlePath = abs(manifest.uiEntryPoints?.title ?? "Content/UI/Title.tsx");
  const title = options.titleBackdrop ? await readText(titlePath) : null;
  if (title !== null) {
    const backed = withTitleBackdrop(title);
    if (backed !== title) await fs.write(titlePath, backed);
  }
}
