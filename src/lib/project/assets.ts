import {useMemo} from "react";
import type {FileEntry} from "@/lib/host/bridge";
import type {AssetCategory} from "@/lib/story/catalog";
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

/**
 * Every file a Story can name for `category`, with the name to write.
 * Without roots for the category, Story must use project-relative paths.
 */
export function storyAssetNames(root: string, manifest: ProjectManifest | null, files: readonly FileEntry[], category: AssetCategory): StoryAssetName[] {
  const kinds = storyCategoryKinds[category];
  const roots = (manifest?.storyAssets?.[category] ?? []).map((item) => item.replace(/\/+$/u, ""));
  const candidates = files.filter((file) => file.kind === "file" && kinds.includes(fileKind(file.path)));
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
}

/** Resolves what a Story wrote (`room-dusk`, `Assets/x.png`) to a file. */
export function resolveStoryAsset(root: string, manifest: ProjectManifest | null, files: readonly FileEntry[], category: AssetCategory, written: string): string | undefined {
  if (!written) return undefined;
  const normalized = written.replaceAll("\\", "/");
  const roots = manifest?.storyAssets?.[category] ?? [];
  const kinds = storyCategoryKinds[category];
  const pool = files.filter((file) => file.kind === "file" && kinds.includes(fileKind(file.path)));
  for (const rootPath of roots) {
    const prefix = `${join(root, rootPath)}/`;
    const inRoot = pool.filter((file) => file.path.startsWith(prefix));
    const inside = (file: FileEntry) => file.path.slice(prefix.length);
    const exact = inRoot.find((file) => inside(file) === normalized);
    if (exact) return exact.path;
    const noExtension = inRoot.find((file) => withoutExtension(inside(file)) === normalized);
    if (noExtension) return noExtension.path;
    const byName = inRoot.find((file) => basename(file.path) === normalized);
    if (byName) return byName.path;
    const byStem = inRoot.find((file) => withoutExtension(basename(file.path)) === normalized);
    if (byStem) return byStem.path;
  }
  const direct = files.find((file) => file.path === join(root, normalized));
  return direct?.path;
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
