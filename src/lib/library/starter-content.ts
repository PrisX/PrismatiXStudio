// Puts the starter background and characters into a project `prismatix create
// --empty` just made, before the Studio opens it: the pictures, their
// provenance, the catalog and character entries and the opening lines (see
// starter.ts). The files go through `io`: the bridge in the Studio
// (components/library/starter.ts), the file system in the tests that create
// projects with the real engine (tests/project/new-project-matrix.test.ts).
// The library's files are read first, all of them, so a file that cannot be
// read leaves the project as `create` made it: never pictures that nothing
// uses (each would be a "not used" warning).

import type {ProjectManifest} from "../project/types.ts";
import type {LibraryFiles} from "./library-files.ts";
import {
  starterBackground, starterCastLines, starterCharacterProvenanceKey, starterCharacters, starterCharacterText,
  withOpeningBackground, withStarterBackground, withStarterCharacters, withTitleBackdrop,
} from "./starter.ts";

export interface StarterIo {
  /** The file's text, or null when there is none. */
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  /** The library's files (src/lib/library/assets/<key>), read as the page reads them. */
  library: LibraryFiles;
  /** Gives the Story's new lines their save identities (`prismatix ids --sync --write`). */
  syncIds(root: string): Promise<void>;
  uuid(): string;
}

/** ASSET_PROVENANCE.md with `notice` added (as a section) unless it already names `marker`. */
function withProvenance(existing: string | null, notice: string, marker: string): string {
  if (existing === null) return notice;
  return existing.includes(marker) ? existing : `${existing.trimEnd()}\n\n${notice.replace(/^# /u, "## ")}`;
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
  const portraits: (typeof starterCharacters)[number][] = [];
  for (const entry of added) if ((await io.read(abs(entry.source))) === null) portraits.push(entry);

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

  // Everything from the library first: nothing is written unless all of it could be read.
  const portraitBytes = await Promise.all(portraits.map((entry) => io.library.bytes(entry.key)));
  const backgroundBytes = background ? await io.library.bytes(starterBackground.key) : null;
  const backgroundNotice = background ? await io.library.text(starterBackground.provenanceKey) : null;
  const castNotice = added.length > 0 ? await io.library.text(starterCharacterProvenanceKey) : null;

  for (const [at, entry] of portraits.entries()) {
    await io.writeBytes(abs(entry.path), portraitBytes[at]!);
    await io.write(abs(entry.source), starterCharacterText(entry, manifest));
  }
  let provenance = await io.read(provenancePath);
  const provenanceBefore = provenance;
  if (backgroundBytes) {
    await io.writeBytes(abs(starterBackground.path), backgroundBytes);
    provenance = withProvenance(provenance, backgroundNotice!, starterBackground.path);
  }
  if (castNotice !== null) provenance = withProvenance(provenance, castNotice, starterCharacters[0]!.path);
  if (provenance !== null && provenance !== provenanceBefore) await io.write(provenancePath, provenance);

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
