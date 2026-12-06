// Puts the starter background and characters into a project `prismatix create
// --empty` just made, before the Studio opens it: the pictures, their
// provenance, the catalog and character entries and the opening lines (see
// starter.ts). The files go through `io`: the bridge in the Studio
// (components/library/starter.ts), the file system in the tests that create
// projects with the real engine (tests/project/new-project-matrix.test.ts).

import type {ProjectManifest} from "../project/types.ts";
import {
  starterBackground, starterCastLines, starterCharacterProvenanceKey, starterCharacters, starterCharacterText,
  withOpeningBackground, withStarterBackground, withStarterCharacters, withTitleBackdrop,
} from "./starter.ts";

export interface StarterIo {
  /** The file's text, or null when there is none. */
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
  /** Copies the library file `key` (src/lib/library/assets/<key>) to `path`. */
  copyLibraryFile(key: string, path: string): Promise<void>;
  /** The library file `key` as text. */
  libraryText(key: string): Promise<string>;
  /** Gives the Story's new lines their save identities (`prismatix ids --sync --write`). */
  syncIds(root: string): Promise<void>;
  uuid(): string;
}

/** Adds a provenance notice to ASSET_PROVENANCE.md (as a section) unless it already names `marker`. */
async function addProvenance(io: StarterIo, path: string, notice: string, marker: string): Promise<void> {
  const existing = await io.read(path);
  if (existing === null) await io.write(path, notice);
  else if (!existing.includes(marker)) await io.write(path, `${existing.trimEnd()}\n\n${notice.replace(/^# /u, "## ")}`);
}

/**
 * `titleBackdrop`: also show the background behind the stock title screen
 * (no library look). The background is copied only when something shows it
 * (the opening line, or the title), so a new project has no unused picture.
 */
export async function addStarterContent(root: string, options: {titleBackdrop: boolean}, io: StarterIo): Promise<void> {
  const abs = (rel: string) => `${root}/${rel}`;
  const manifestPath = abs("prismatix.json");
  const manifest = JSON.parse((await io.read(manifestPath)) ?? "{}") as ProjectManifest;
  const provenancePath = abs(starterBackground.provenance);

  // The characters, as the Cast workspace makes one from a folder with one portrait.
  const registered = new Set((manifest.characters ?? []).map((entry) => entry.alias));
  const added = starterCharacters.filter((entry) => !registered.has(entry.alias));
  for (const entry of added) {
    if ((await io.read(abs(entry.source))) !== null) continue;
    await io.copyLibraryFile(entry.key, abs(entry.path));
    await io.write(abs(entry.source), starterCharacterText(entry, manifest));
  }

  // Where the background shows: the first scene opens on it, and the stock title draws it behind its menu.
  const storyPath = abs("Story/main.pxstory");
  const story = await io.read(storyPath);
  const opened = story === null ? null
    : withOpeningBackground(story, starterBackground.story, added.length === starterCharacters.length ? starterCastLines(manifest.defaultLocale) : []);
  const titlePath = abs(manifest.uiEntryPoints?.title ?? "Content/UI/Title.tsx");
  const title = options.titleBackdrop ? await io.read(titlePath) : null;
  const backed = title === null ? null : withTitleBackdrop(title);
  const opensOnIt = opened !== null && new RegExp(`^[ \\t]*\\[bg ${starterBackground.story}[\\s\\]]`, "mu").test(opened);
  const titleShowsIt = backed !== null && backed !== title;
  const background = opensOnIt || titleShowsIt;

  if (background) {
    await io.copyLibraryFile(starterBackground.key, abs(starterBackground.path));
    await addProvenance(io, provenancePath, await io.libraryText(starterBackground.provenanceKey), starterBackground.path);
  }
  if (added.length > 0) await addProvenance(io, provenancePath, await io.libraryText(starterCharacterProvenanceKey), starterCharacters[0]!.path);

  const withBackground = background ? withStarterBackground(manifest, {background: io.uuid(), provenance: io.uuid()}) : manifest;
  await io.write(manifestPath, `${JSON.stringify(withStarterCharacters(withBackground), null, 2)}\n`);

  if (opened !== null && opened !== story) {
    await io.write(storyPath, opened);
    // `create` already gave each line a save identity; the new lines get one too
    // (only additions, so every existing identity is kept).
    await io.syncIds(root);
  }
  if (titleShowsIt) await io.write(titlePath, backed!);
}
