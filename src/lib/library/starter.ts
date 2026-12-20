// What every new project starts with. `prismatix create --empty` leaves a
// project with no art; the Studio then files one background where an import
// would (Assets/Backgrounds, under the starter's `bg` Story root), catalogs it
// as a background with its provenance beside it, adds two characters the way
// the Cast workspace does (one full-body portrait each, as their `normal`
// expression), and opens the first scene on the street with both of them.

import type {AssetEntry, CharacterDocument, ManifestCharacter, ProjectManifest} from "../project/types.ts";
import {formatCharacter} from "../cast/character.ts";

export const starterBackground = {
  /** Library asset key (src/lib/library/assets/...). */
  key: "backgrounds/street.jpg",
  /** Where it goes in a project, as the Assets workspace files a background. */
  path: "Assets/Backgrounds/street.jpg",
  /** The Story root it is reached through when the project names none. */
  folder: "Assets/Backgrounds",
  /** What a Story writes: `[bg street]`. */
  story: "street",
  /** Its provenance, copied into the project as `provenance`. */
  provenanceKey: "backgrounds/PROVENANCE.txt",
  provenance: "ASSET_PROVENANCE.md",
};

/** The catalog name, in the project's language. */
const languageOf = (locale: string | undefined) => (locale ?? "").toLowerCase().split("-")[0];

export function starterBackgroundName(locale: string | undefined): string {
  const language = languageOf(locale);
  if (language === "zh") return "街道";
  if (language === "ja") return "街並み";
  if (language === "ko") return "거리";
  return "Street";
}

const normalize = (path: string) => path.replaceAll("\\", "/").replace(/^\.\//u, "").replace(/\/+$/u, "");

/**
 * The manifest with the background cataloged (kind `background`), its
 * provenance cataloged (kind `provenance`), and a `bg` Story root that reaches
 * it. Entries already there are kept as they are.
 */
export function withStarterBackground(manifest: ProjectManifest, ids: {background: string; provenance: string}): ProjectManifest {
  const assets: AssetEntry[] = [...(manifest.assets ?? [])];
  const has = (source: string) => assets.some((entry) => normalize(entry.source) === source);
  if (!has(starterBackground.path)) {
    assets.push({id: ids.background, name: starterBackgroundName(manifest.defaultLocale), kind: "background", source: starterBackground.path});
  }
  if (!has(starterBackground.provenance)) {
    assets.push({id: ids.provenance, name: "Starter provenance", kind: "provenance", source: starterBackground.provenance});
  }
  const roots = (manifest.storyAssets?.bg ?? []).map(normalize);
  const reached = roots.some((root) => starterBackground.folder === root || starterBackground.folder.startsWith(`${root}/`));
  const storyAssets = reached ? manifest.storyAssets : {...(manifest.storyAssets ?? {}), bg: [...(manifest.storyAssets?.bg ?? []), starterBackground.folder]};
  return {...manifest, ...(storyAssets ? {storyAssets} : {}), assets};
}

// Characters ---------------------------------------------------------------------

export interface StarterCharacter {
  /** Library asset key (src/lib/library/assets/...). */
  key: string;
  /** The alias Story writes (`[show shirone]`, `@shirone`). */
  alias: string;
  /** Where the portrait goes, as the Cast workspace files a character's images. */
  path: string;
  /** The `.pxcharacter` file, as `prismatix add character` names it. */
  source: string;
  /** Display name by language; `en` for any other. */
  names: {zh: string; ja: string; en: string};
  /** The speaker name's colour in the HUD. */
  nameColor: string;
  /** The portrait's pixel height (the size on stage is worked out from it). */
  height: number;
}

const character = (alias: string, key: string, names: StarterCharacter["names"], nameColor: string): StarterCharacter => ({
  key, alias, names, nameColor, height: 1472,
  path: `Assets/Characters/${alias}/normal.png`,
  source: `Characters/${alias}.pxcharacter`,
});

/** In the order they come on stage: Shirone on the left, then Koharu on the right. */
export const starterCharacters: readonly StarterCharacter[] = [
  character("shirone", "characters/shirone.png", {zh: "白音", ja: "白音", en: "Shirone"}, "#8FD6DC"),
  character("koharu", "characters/koharu.png", {zh: "小春", ja: "小春", en: "Koharu"}, "#E09A7A"),
];

/** Their provenance, added to the project's ASSET_PROVENANCE.md. */
export const starterCharacterProvenanceKey = "characters/PROVENANCE.txt";

export function starterCharacterName(entry: StarterCharacter, locale: string | undefined): string {
  const language = languageOf(locale);
  return language === "zh" ? entry.names.zh : language === "ja" ? entry.names.ja : entry.names.en;
}

/**
 * The on-stage scale (`.pxcharacter` "stage") that stands the whole figure
 * on the bottom edge at about 95% of the screen height: 0.7 at 1080 lines,
 * 0.46 at 720, 0.93 at 1440.
 */
export function starterStageScale(entry: StarterCharacter, screenHeight: number | undefined): number {
  const height = screenHeight && screenHeight > 0 ? screenHeight : 1080;
  return Math.round((height * 0.95 / entry.height) * 100) / 100;
}

/**
 * The character file as `prismatix add character <alias> --from <folder>`
 * writes it for a folder holding one `normal.png` (that expression is the
 * default), with the name colour and stage size the Cast workspace sets,
 * in the Cast workspace's layout.
 */
export function starterCharacterText(entry: StarterCharacter, manifest: Pick<ProjectManifest, "defaultLocale" | "resolution">): string {
  const doc: CharacterDocument = {
    format: "PrismatiXCharacter", schemaRevision: 1, revision: 1,
    displayName: starterCharacterName(entry, manifest.defaultLocale), aliases: [entry.alias],
    nameColor: entry.nameColor,
    stage: {scale: starterStageScale(entry, manifest.resolution?.height)},
    defaultExpressionId: "normal",
    expressions: [{name: "normal", aliases: ["default"], assetPath: entry.path, thumbnailAssetId: null}],
  };
  return formatCharacter(doc);
}

/**
 * The manifest with the characters registered as `prismatix add character`
 * registers them (alias, display name, source). A character whose alias or
 * file is already registered is left as it is.
 */
export function withStarterCharacters(manifest: ProjectManifest): ProjectManifest {
  const characters: ManifestCharacter[] = [...(manifest.characters ?? [])];
  for (const entry of starterCharacters) {
    if (characters.some((item) => item.alias === entry.alias || normalize(item.source) === entry.source)) continue;
    characters.push({alias: entry.alias, displayName: starterCharacterName(entry, manifest.defaultLocale), source: entry.source});
  }
  return {...manifest, characters};
}

// The opening -------------------------------------------------------------------

/**
 * The two of them stepping on, one after the other (`[show]` fades a new
 * character in), each with one line. The CLI's own narration line and
 * `[end]` follow, so the opening only adds lines and every save identity
 * `create` gave the story is kept.
 */
export function starterCastLines(locale: string | undefined): string[] {
  const language = languageOf(locale);
  const [shirone, koharu] = starterCharacters;
  // Chinese and Japanese speak by display name (`@白音`), as the CLI's comment
  // line suggests; English names are identifiers, so those lines use the alias.
  const simplified = /^zh-(cn|sg|hans)/u.test((locale ?? "").toLowerCase());
  const speech = simplified
    ? ["@白音 你好，我是白音。欢迎你来。", "@小春 我、我是小春……在行首写 @ 加上名字，就能让我们说话。"]
    : language === "zh"
    ? ["@白音 你好，我是白音。歡迎你來。", "@小春 我、我是小春……在行首寫 @ 加上名字，就能讓我們說話。"]
    : language === "ja"
      ? ["@白音「はじめまして、白音です。ようこそ」", "@小春「こ、小春です……行の頭に @ と名前を書くと、わたしたちが話せます」"]
      : ["@shirone Hi, I'm Shirone. Welcome!", "@koharu Um... I'm Koharu. Start a line with @ and one of our names, and we'll speak."];
  return [`[show ${shirone!.alias} normal left]`, speech[0]!, `[show ${koharu!.alias} normal right]`, speech[1]!];
}

/**
 * The story with `[bg street duration=1s]` as the first line of its first
 * scene (after the `*label`), so the opening fades in on the street, and the
 * `cast` lines right after it. A story that already sets a background keeps
 * it; one that already shows or voices anyone gets no cast lines.
 */
export function withOpeningBackground(text: string, name = starterBackground.story, cast: readonly string[] = []): string {
  const hasBackground = /^[ \t]*\[bg[\s\]]/mu.test(text);
  const hasCast = /^[ \t]*(?:\[show[\s\]]|@)/mu.test(text);
  const added = [...(hasBackground ? [] : [`[bg ${name} duration=1s]`]), ...(hasCast ? [] : cast)];
  if (added.length === 0) return text;
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/u);
  const label = lines.findIndex((entry) => /^[ \t]*\*[^\s*]/u.test(entry));
  let index: number;
  if (label >= 0) {
    index = label + 1;
    // After a background the story already opens on.
    if (hasBackground) while (index < lines.length && /^[ \t]*\[bg[\s\]]/u.test(lines[index]!)) index += 1;
  } else {
    // No label: after the leading comments, before the first line of story.
    index = 0;
    while (index < lines.length && /^[ \t]*(;|$)/u.test(lines[index]!)) index += 1;
  }
  lines.splice(index, 0, ...added);
  return lines.join(newline);
}

const flatBackdrop = /<ColorRect name="Backdrop" fill color="#101014" \/>/u;

/**
 * The stock title screen (Content/UI/Title.tsx) with the background behind its
 * scrim again: `create --empty` swaps the starter's picture for a flat colour.
 * Any other title is returned unchanged.
 */
export function withTitleBackdrop(tsx: string, path = starterBackground.path): string {
  if (!flatBackdrop.test(tsx)) return tsx;
  const importLine = /import \{([^}]*)\} from "@prisx\/prismatix-authoring-sdk";/u;
  const match = importLine.exec(tsx);
  if (!match) return tsx;
  const names = match[1]!.split(",").map((name) => name.trim()).filter(Boolean);
  const withImage = names.includes("Image") ? names : [...names, "Image"].sort();
  return tsx
    .replace(importLine, `import {${withImage.join(", ")}} from "@prisx/prismatix-authoring-sdk";`)
    .replace(flatBackdrop, `<Image name="Backdrop" path="${path}" fill scaleMode="Fill" />`);
}
