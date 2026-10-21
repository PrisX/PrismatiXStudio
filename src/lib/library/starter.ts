// The background every new project starts with. `prismatix create --empty`
// leaves a project with no art; the Studio then files one background where an
// import would (Assets/Backgrounds, under the starter's `bg` Story root),
// catalogs it as a background with its provenance beside it, and opens the
// first scene on it with a fade. No characters come with it.

import type {AssetEntry, ProjectManifest} from "../project/types.ts";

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
export function starterBackgroundName(locale: string | undefined): string {
  const language = (locale ?? "").toLowerCase().split("-")[0];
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

/**
 * The story with `[bg street duration=1s]` as the first line of its first
 * scene (after the `*label`), so the opening fades in on the street. A story
 * that already sets a background is left alone.
 */
export function withOpeningBackground(text: string, name = starterBackground.story): string {
  if (/^[ \t]*\[bg[\s\]]/mu.test(text)) return text;
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/u);
  const line = `[bg ${name} duration=1s]`;
  const label = lines.findIndex((entry) => /^[ \t]*\*[^\s*]/u.test(entry));
  if (label >= 0) lines.splice(label + 1, 0, line);
  else {
    // No label: after the leading comments, before the first line of story.
    let index = 0;
    while (index < lines.length && /^[ \t]*(;|$)/u.test(lines[index]!)) index += 1;
    lines.splice(index, 0, line);
  }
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
  const importLine = /import \{([^}]*)\} from "@prismatix\/authoring-sdk";/u;
  const match = importLine.exec(tsx);
  if (!match) return tsx;
  const names = match[1]!.split(",").map((name) => name.trim()).filter(Boolean);
  const withImage = names.includes("Image") ? names : [...names, "Image"].sort();
  return tsx
    .replace(importLine, `import {${withImage.join(", ")}} from "@prismatix/authoring-sdk";`)
    .replace(flatBackdrop, `<Image name="Backdrop" path="${path}" fill scaleMode="Fill" />`);
}
