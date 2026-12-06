import {useMemo} from "react";
import type {FileEntry} from "@/lib/host/bridge";
import type {AssetCategory} from "@/lib/story/catalog";
import {categoryContext, naturalCategory} from "@/lib/assets/library";
import {mediaKind} from "@/lib/assets/classify";
import {basename, extension, join, relative, useProject} from "./store";
import type {ProjectManifest} from "./types";

// What each project file is, and the short names Story uses for it.
// Short names follow `storyAssets` in prismatix.json exactly as the SDK
// resolves them (story-assets.ts): roots in order; inside a root an exact
// relative path, then the path without extension, then the file name, then
// the file name without extension.

export type FileKind = "image" | "audio" | "video" | "font" | "story" | "character" | "portrait" | "motion" | "timeline" |
  "effect" | "shader" | "ui" | "locale" | "extension" | "script" | "json" | "text" | "other";

const kindByExtension: Record<string, FileKind> = {
  ".png": "image", ".jpg": "image", ".jpeg": "image", ".webp": "image", ".gif": "image", ".bmp": "image", ".avif": "image", ".svg": "image",
  ".ogg": "audio", ".opus": "audio", ".wav": "audio", ".mp3": "audio", ".flac": "audio", ".m4a": "audio",
  ".mp4": "video", ".webm": "video", ".mkv": "video", ".mov": "video",
  ".ttf": "font", ".otf": "font", ".woff": "font", ".woff2": "font", ".ttc": "font",
  ".pxstory": "story", ".pxcharacter": "character", ".pxportrait": "portrait", ".pxmotion": "motion",
  ".pxtimeline": "timeline", ".pxanim": "timeline", ".pxeffect": "effect", ".hlsl": "shader",
  ".tsx": "ui", ".pxui": "ui", ".pxextension": "extension", ".js": "script", ".ts": "script",
  ".json": "json", ".pxgame": "json", ".pxindex": "json", ".pxproject": "json", ".pxsave-migration": "json",
  ".md": "text", ".txt": "text",
};

export function fileKind(path: string): FileKind {
  if (path.endsWith(".pxids.json")) return "other";
  return kindByExtension[extension(path)] ?? "other";
}

export const storyCategoryKinds: Record<AssetCategory, FileKind[]> = {
  bg: ["image"], rule: ["image"], sprite: ["image", "portrait"], voice: ["audio"], bgm: ["audio"], se: ["audio"],
  ambience: ["audio"], video: ["video"],
};

export interface StoryAssetName {
  /** What a Story writes: the shortest unambiguous name. */
  name: string;
  /** Absolute path. */
  path: string;
  /** Project-relative path. */
  rel: string;
}

function withoutExtension(value: string) {
  return value.replace(/\.[^./]+$/u, "");
}

/** Results computed once per file list: a project's list has tens of thousands of files. */
const perFiles = new WeakMap<readonly FileEntry[], Map<string, unknown>>();

function cached<T>(files: readonly FileEntry[], key: string, compute: () => T): T {
  let entries = perFiles.get(files);
  if (!entries) {
    entries = new Map();
    perFiles.set(files, entries);
  }
  if (!entries.has(key)) entries.set(key, compute());
  return entries.get(key) as T;
}

function categoryKey(root: string, manifest: ProjectManifest | null, category: AssetCategory) {
  return `${root}\n${category}\n${(manifest?.storyAssets?.[category] ?? []).join("\n")}`;
}

/**
 * Every file a Story can name for `category`, with the name to write.
 * Without roots for the category, Story must use project-relative paths.
 */
export function storyAssetNames(root: string, manifest: ProjectManifest | null, files: readonly FileEntry[], category: AssetCategory): StoryAssetName[] {
  return cached(files, `names\n${categoryKey(root, manifest, category)}`, () => {
    const kinds = storyCategoryKinds[category];
    const roots = (manifest?.storyAssets?.[category] ?? []).map((item) => item.replace(/\/+$/u, ""));
    // Backgrounds and rule images are pictures of that kind (as the asset library sorts them: a catalog kind,
    // the root's category, the folder): a root as wide as `Assets` holds characters and UI pictures too.
    const context = category === "bg" || category === "rule" ? categoryContext(manifest) : null;
    const ofKind = (path: string) => context === null ||
      naturalCategory({rel: relative(root, path), kind: mediaKind(path)}, context).categories.includes(category);
    const candidates = files.filter((file) => file.kind === "file" && kinds.includes(fileKind(file.path)) && ofKind(file.path));
    const names: StoryAssetName[] = [];
    const seen = new Set<string>();
    for (const rootPath of roots) {
      const prefix = `${join(root, rootPath)}/`;
      const inRoot = candidates.filter((file) => file.path.startsWith(prefix));
      const stemCounts = new Map<string, number>();
      for (const file of inRoot) {
        const key = withoutExtension(basename(file.path));
        stemCounts.set(key, (stemCounts.get(key) ?? 0) + 1);
      }
      for (const file of inRoot) {
        if (seen.has(file.path)) continue;
        seen.add(file.path);
        const inside = file.path.slice(prefix.length);
        const stem = withoutExtension(basename(file.path));
        const name = stemCounts.get(stem) === 1 ? stem : withoutExtension(inside);
        names.push({name, path: file.path, rel: relative(root, file.path)});
      }
    }
    for (const file of candidates) {
      if (seen.has(file.path)) continue;
      names.push({name: relative(root, file.path), path: file.path, rel: relative(root, file.path)});
    }
    return names.sort((a, b) => a.name.localeCompare(b.name));
  });
}

/** One storyAssets root's four lookups, in the SDK's order; the first file (in list order) wins each name. */
interface RootIndex {
  exact: Map<string, string>;
  noExtension: Map<string, string>;
  byName: Map<string, string>;
  byStem: Map<string, string>;
}

function rootIndexes(root: string, manifest: ProjectManifest | null, files: readonly FileEntry[], category: AssetCategory): RootIndex[] {
  return cached(files, `resolve\n${categoryKey(root, manifest, category)}`, () => {
    const kinds = storyCategoryKinds[category];
    const pool = files.filter((file) => file.kind === "file" && kinds.includes(fileKind(file.path)));
    const first = (map: Map<string, string>, key: string, path: string) => {
      if (!map.has(key)) map.set(key, path);
    };
    return (manifest?.storyAssets?.[category] ?? []).map((rootPath) => {
      const prefix = `${join(root, rootPath)}/`;
      const index: RootIndex = {exact: new Map(), noExtension: new Map(), byName: new Map(), byStem: new Map()};
      for (const file of pool) {
        if (!file.path.startsWith(prefix)) continue;
        const inside = file.path.slice(prefix.length);
        const name = basename(file.path);
        first(index.exact, inside, file.path);
        first(index.noExtension, withoutExtension(inside), file.path);
        first(index.byName, name, file.path);
        first(index.byStem, withoutExtension(name), file.path);
      }
      return index;
    });
  });
}

/** Resolves what a Story wrote (`room-dusk`, `Assets/x.png`) to a file. */
export function resolveStoryAsset(root: string, manifest: ProjectManifest | null, files: readonly FileEntry[], category: AssetCategory, written: string): string | undefined {
  if (!written) return undefined;
  const normalized = written.replaceAll("\\", "/");
  for (const index of rootIndexes(root, manifest, files, category)) {
    const found = index.exact.get(normalized) ?? index.noExtension.get(normalized) ?? index.byName.get(normalized) ?? index.byStem.get(normalized);
    if (found) return found;
  }
  const direct = join(root, normalized);
  return cached(files, "paths", () => new Set(files.map((file) => file.path))).has(direct) ? direct : undefined;
}

export function useStoryAssetNames(category: AssetCategory): StoryAssetName[] {
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const files = useProject((state) => state.files);
  return useMemo(() => (root ? storyAssetNames(root, manifest, files, category) : []), [root, manifest, files, category]);
}

export function useResolveStoryAsset() {
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const files = useProject((state) => state.files);
  return useMemo(() => (category: AssetCategory, written: string | undefined) =>
    root && written ? resolveStoryAsset(root, manifest, files, category, written) : undefined, [root, manifest, files]);
}

/** Absolute path of a character expression's image (or portrait descriptor). */
export function expressionImage(root: string, assetPath: string | undefined): string | undefined {
  return assetPath ? join(root, assetPath) : undefined;
}
