import {cli, fs} from "@/lib/host/bridge";
import type {ProjectManifest} from "@/lib/project/types";
import {
  starterBackground, starterCastLines, starterCharacterProvenanceKey, starterCharacters, starterCharacterText,
  withOpeningBackground, withStarterBackground, withStarterCharacters, withTitleBackdrop,
} from "@/lib/library/starter";
import {libraryAssetBlob, libraryAssetUrl} from "./assets";

// Puts the starter background and characters into a project `prismatix create
// --empty` just made, on disk, before the Studio opens it: the pictures, their
// provenance, the catalog and character entries and the opening lines (see
// lib/library/starter.ts).

async function readText(path: string): Promise<string | null> {
  const found = await fs.stat(path);
  return found.exists ? fs.read(path) : null;
}

async function libraryText(key: string): Promise<string> {
  const url = libraryAssetUrl(key);
  if (!url) throw new Error(`library asset ${key} is missing`);
  return (await fetch(url)).text();
}

/** Adds a provenance notice to ASSET_PROVENANCE.md (as a section) unless it already names `marker`. */
async function addProvenance(path: string, notice: string, marker: string): Promise<void> {
  const existing = await readText(path);
  if (existing === null) await fs.write(path, notice);
  else if (!existing.includes(marker)) await fs.write(path, `${existing.trimEnd()}\n\n${notice.replace(/^# /u, "## ")}`);
}

/** `titleBackdrop`: also show the background behind the stock title screen (no library look). */
export async function addStarterContent(root: string, options: {titleBackdrop: boolean}): Promise<void> {
  const abs = (rel: string) => `${root}/${rel}`;
  const manifestPath = abs("prismatix.json");
  const manifest = JSON.parse(await fs.read(manifestPath)) as ProjectManifest;
  const provenancePath = abs(starterBackground.provenance);

  await fs.writeBytes(abs(starterBackground.path), await libraryAssetBlob(starterBackground.key));
  await addProvenance(provenancePath, await libraryText(starterBackground.provenanceKey), starterBackground.path);

  // The characters, as the Cast workspace makes one from a folder with one portrait.
  const registered = new Set((manifest.characters ?? []).map((entry) => entry.alias));
  const added = starterCharacters.filter((entry) => !registered.has(entry.alias));
  for (const entry of added) {
    if ((await fs.stat(abs(entry.source))).exists) continue;
    await fs.writeBytes(abs(entry.path), await libraryAssetBlob(entry.key));
    await fs.write(abs(entry.source), starterCharacterText(entry, manifest));
  }
  if (added.length > 0) await addProvenance(provenancePath, await libraryText(starterCharacterProvenanceKey), starterCharacters[0]!.path);

  const next = withStarterCharacters(withStarterBackground(manifest, {background: crypto.randomUUID(), provenance: crypto.randomUUID()}));
  await fs.write(manifestPath, `${JSON.stringify(next, null, 2)}\n`);

  const storyPath = abs("Story/main.pxstory");
  const story = await readText(storyPath);
  if (story !== null) {
    const opened = withOpeningBackground(story, starterBackground.story, added.length === starterCharacters.length ? starterCastLines(manifest.defaultLocale) : []);
    if (opened !== story) {
      await fs.write(storyPath, opened);
      // `create` already gave each line a save identity; the new lines get one too
      // (only additions, so every existing identity is kept).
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
