import type {AssetCategory} from "@/lib/story/catalog";
import type {AssetEntry as CatalogEntry, ProjectManifest} from "@/lib/project/types";
import {storyCategories} from "./classify";

// Story short names exactly as the Authoring SDK resolves them
// (story-assets.ts / story.ts resolveResource): every file under a category's
// roots is indexed (code and data files excepted); inside one root an exact
// relative path wins over the path without its extension, then the file name,
// then the file name without its extension. Several files at the first
// matching level are an error (PXSTORY1161). A bare name with no match is
// PXSTORY1160; a value with `/` or an extension falls back to a project path.
// All paths here are project-relative with `/`.

export type Lookup =
  | {kind: "resolved"; rel: string; via: "root" | "path" | "catalog"}
  | {kind: "ambiguous"; candidates: string[]}
  | {kind: "missing"; roots: string[]};

const excluded = /\.(?:[jt]sx?|mjs|cjs|pxstory|pxui|pxuicomponent|pxproject|pxgame|pxindex|json)$/iu;

interface RootIndex {
  root: string;
  levels: Map<string, string[]>[];
}

function withoutExtension(path: string): string | undefined {
  const slash = path.lastIndexOf("/");
  const dot = path.lastIndexOf(".");
  return dot > slash + 1 ? path.slice(0, dot) : undefined;
}

function add(map: Map<string, string[]>, key: string | undefined, path: string) {
  if (key === undefined) return;
  const existing = map.get(key);
  if (existing === undefined) map.set(key, [path]);
  else if (!existing.includes(path)) existing.push(path);
}

export function normalizeRoot(root: string): string {
  return root.replaceAll("\\", "/").replace(/^\.\//u, "").replace(/\/+$/u, "");
}

export interface StoryNameIndex {
  roots: Partial<Record<AssetCategory, string[]>>;
  resolve(category: AssetCategory | null, written: string): Lookup;
  /** The shortest name Story can write for `rel` in `category` (a project path when no root reaches it). */
  shortName(category: AssetCategory, rel: string): string;
  /** True when `rel` lies under one of the category's roots. */
  inRoot(category: AssetCategory, rel: string): boolean;
  /** Groups of files that share a file name without extension inside one root. */
  collisions(category: AssetCategory): {root: string; name: string; files: string[]}[];
  has(rel: string): boolean;
}

/**
 * Builds the lookup from project-relative file paths. `files` should list
 * every file in the project (the SDK sees every file under a root).
 */
export function buildNameIndex(manifest: ProjectManifest | null, files: Iterable<string>): StoryNameIndex {
  const all = [...files].sort();
  const fileSet = new Set(all);
  const roots: Partial<Record<AssetCategory, string[]>> = {};
  const categories = new Map<AssetCategory, RootIndex[]>();
  const catalog = new Map<string, CatalogEntry>();
  for (const entry of manifest?.assets ?? []) if (entry.id) catalog.set(entry.id.toLowerCase(), entry);

  // Index each distinct root once; categories often share roots.
  const byRoot = new Map<string, RootIndex>();
  const rootIndex = (root: string): RootIndex => {
    const existing = byRoot.get(root);
    if (existing) return existing;
    const levels = [new Map<string, string[]>(), new Map<string, string[]>(), new Map<string, string[]>(), new Map<string, string[]>()];
    const prefix = `${root}/`;
    // Binary search the sorted list for the first path under the root.
    let low = 0;
    let high = all.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (all[middle]! < prefix) low = middle + 1;
      else high = middle;
    }
    for (let index = low; index < all.length; index += 1) {
      const path = all[index]!;
      if (!path.startsWith(prefix)) break;
      if (excluded.test(path)) continue;
      const relative = path.slice(prefix.length);
      const fileName = relative.slice(relative.lastIndexOf("/") + 1);
      add(levels[0]!, relative, path);
      add(levels[1]!, withoutExtension(relative), path);
      add(levels[2]!, fileName, path);
      add(levels[3]!, withoutExtension(fileName), path);
    }
    const created = {root, levels};
    byRoot.set(root, created);
    return created;
  };

  const authored = (manifest?.storyAssets ?? {}) as Partial<Record<string, string[]>>;
  for (const category of storyCategories) {
    const list = authored[category];
    if (!Array.isArray(list)) continue;
    roots[category] = list.map(normalizeRoot);
    categories.set(category, roots[category]!.map(rootIndex));
  }

  const resolve = (category: AssetCategory | null, written: string): Lookup => {
    const value = written.replaceAll("\\", "/");
    const assetId = /^asset:(.+)$/iu.exec(value)?.[1] ?? value;
    const cataloged = catalog.get(assetId.toLowerCase());
    if (cataloged) return {kind: "resolved", rel: normalizeRoot(cataloged.source), via: "catalog"};
    const indexes = category ? categories.get(category) : undefined;
    if (indexes !== undefined && value.length > 0) {
      for (const index of indexes) {
        for (const level of index.levels) {
          const matches = level.get(value);
          if (matches === undefined) continue;
          return matches.length === 1 ? {kind: "resolved", rel: matches[0]!, via: "root"} : {kind: "ambiguous", candidates: [...matches].sort()};
        }
      }
      if (!value.includes("/") && !/\.[A-Za-z0-9]+$/u.test(value)) return {kind: "missing", roots: indexes.map((index) => index.root)};
    }
    const direct = value.replace(/^\.\//u, "");
    if (fileSet.has(direct)) return {kind: "resolved", rel: direct, via: "path"};
    return {kind: "missing", roots: indexes?.map((index) => index.root) ?? []};
  };

  const inRoot = (category: AssetCategory, rel: string) => (roots[category] ?? []).some((root) => rel.startsWith(`${root}/`));

  const shortName = (category: AssetCategory, rel: string): string => {
    const candidates: string[] = [];
    for (const root of roots[category] ?? []) {
      if (!rel.startsWith(`${root}/`)) continue;
      const inside = rel.slice(root.length + 1);
      const fileName = inside.slice(inside.lastIndexOf("/") + 1);
      const stem = withoutExtension(fileName);
      const insideStem = withoutExtension(inside);
      if (stem) candidates.push(stem);
      candidates.push(fileName);
      if (insideStem) candidates.push(insideStem);
      candidates.push(inside);
    }
    candidates.push(rel);
    for (const candidate of candidates) {
      const lookup = resolve(category, candidate);
      if (lookup.kind === "resolved" && lookup.rel === rel) return candidate;
    }
    return rel;
  };

  const collisions = (category: AssetCategory) => {
    const result: {root: string; name: string; files: string[]}[] = [];
    for (const index of categories.get(category) ?? []) {
      for (const [name, files] of index.levels[3]!) {
        if (files.length > 1) result.push({root: index.root, name, files: [...files].sort()});
      }
    }
    return result;
  };

  return {roots, resolve, shortName, inRoot, collisions, has: (rel) => fileSet.has(rel)};
}

/**
 * The name to write for `rel` when a reference written as `previous` must
 * now point there: a project path stays a path, a short name stays short
 * (keeping its extension when the author wrote one).
 */
export function preferredName(index: StoryNameIndex, category: AssetCategory | null, rel: string, previous: string, previousVia: "root" | "path" | "catalog"): string {
  if (category === null || previousVia === "path") return rel;
  if (previousVia === "catalog") return previous;
  const short = index.shortName(category, rel);
  if (/\.[A-Za-z0-9]+$/u.test(previous) && !/\.[A-Za-z0-9]+$/u.test(short) && short !== rel) {
    const extension = /\.[^./]+$/u.exec(rel)?.[0] ?? "";
    const withExtension = `${short}${extension}`;
    const lookup = index.resolve(category, withExtension);
    if (lookup.kind === "resolved" && lookup.rel === rel) return withExtension;
  }
  return short;
}

/** The Story text that uses a file: `[bg room-dusk]`, `[bgm theme]`. */
export function storySnippet(category: AssetCategory | null, name: string, alias?: string): string {
  const value = /[\s"'\]\[{}]/u.test(name) ? JSON.stringify(name) : name;
  switch (category) {
    case "bg": return `[bg ${value}]`;
    case "rule": return `[transition 1s rule=${value}]`;
    case "sprite": return alias ? `[show ${alias} asset=${value}]` : `asset=${value}`;
    case "voice": return alias ? `@${alias}[voice=${value}] ` : `[voice ${value}]`;
    case "bgm": return `[bgm ${value}]`;
    case "se": return `[se ${value}]`;
    case "ambience": return `[ambience ${value}]`;
    case "video": return `[video ${value}]`;
    default: return JSON.stringify(name);
  }
}
