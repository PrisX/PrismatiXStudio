import type {FileEntry} from "@/lib/host/bridge";
import type {AssetCategory} from "@/lib/story/catalog";
import type {CharacterInfo, ProjectManifest} from "@/lib/project/types";
import {
  classify, isStoryCategory, libraryCategories, mediaKind, storyCategories,
  type LibraryCategory, type MediaKind,
} from "./classify";
import {buildNameIndex, normalizeRoot, type StoryNameIndex} from "./names";
import type {PortraitInfo} from "./references";

// The asset library: every media file in the project with the category an
// author would file it under, plus the real folder tree. Derived from the
// file list, the manifest and the characters; never stored.

export interface LibraryEntry {
  path: string;
  rel: string;
  name: string;
  /** Project-relative folder ("" at the project root). */
  dir: string;
  kind: MediaKind;
  size: number;
  mtime: number;
  category: LibraryCategory;
  /** Every collection the file appears in (a shared root can serve two). */
  categories: LibraryCategory[];
  /** The Story category used for its short name, when Story can name it. */
  storyCategory: AssetCategory | null;
  /** Character alias whose expression (or portrait layer) uses it. */
  owner?: string;
  /** Voice profile, sprite character or sub-folder for grouped collections. */
  group?: string;
  /** Lower-cased name and path for search. */
  haystack: string;
}

export interface FolderNode {
  rel: string;
  name: string;
  children: FolderNode[];
  /** Library files at or below this folder. */
  count: number;
}

export interface Library {
  entries: LibraryEntry[];
  byPath: Map<string, LibraryEntry>;
  byRel: Map<string, LibraryEntry>;
  tree: FolderNode;
  folders: Map<string, FolderNode>;
  counts: Record<LibraryCategory, number>;
  /** category -> group -> count, for voice and sprite. */
  groups: Partial<Record<LibraryCategory, Map<string, number>>>;
  index: StoryNameIndex;
  /** Every project-relative file path (for name resolution and conflicts). */
  allRel: Set<string>;
}

const excludedTop = new Set(["dist", "out", "release", "releases", "logs", "node_modules", "build", "target"]);

export function isExcludedRel(rel: string): boolean {
  const parts = rel.split("/");
  if (excludedTop.has(parts[0]!)) return true;
  return parts.some((part) => part.startsWith("."));
}

function compatible(kind: MediaKind, category: AssetCategory): boolean {
  if (kind === "image") return category === "bg" || category === "rule" || category === "sprite";
  if (kind === "portrait") return category === "sprite";
  if (kind === "audio") return category === "voice" || category === "bgm" || category === "se" || category === "ambience";
  if (kind === "video") return category === "video";
  return false;
}

export interface LibraryInput {
  root: string;
  files: readonly FileEntry[];
  manifest: ProjectManifest | null;
  characters: readonly CharacterInfo[];
  portraits?: ReadonlyMap<string, PortraitInfo>;
}

export function relativeTo(root: string, path: string): string {
  const normalized = path.replaceAll("\\", "/");
  return normalized.startsWith(`${root}/`) ? normalized.slice(root.length + 1) : normalized;
}

function voiceGroup(manifest: ProjectManifest | null, index: StoryNameIndex, rel: string, name: string, dir: string): string | undefined {
  let underRoot = false;
  for (const root of index.roots.voice ?? []) {
    if (!rel.startsWith(`${root}/`)) continue;
    underRoot = true;
    const inside = rel.slice(root.length + 1);
    const slash = inside.indexOf("/");
    if (slash > 0) return inside.slice(0, slash);
    break;
  }
  const profiles = (manifest?.settings?.["player.voiceProfiles"] ?? {}) as {ids?: string[]; fallbackByFilePrefix?: Record<string, string>};
  const lowered = name.toLowerCase();
  for (const [prefix, profile] of Object.entries(profiles.fallbackByFilePrefix ?? {})) {
    if (lowered.startsWith(prefix.toLowerCase())) return profile;
  }
  for (const id of profiles.ids ?? []) if (lowered.startsWith(`${id.toLowerCase()}_`)) return id;
  if (underRoot) return undefined;
  const parent = dir.split("/").pop();
  return parent || undefined;
}

export function buildLibrary(input: LibraryInput): Library {
  const {root, files, manifest, characters, portraits} = input;
  const allRel = new Set<string>();
  const fileEntries: {entry: FileEntry; rel: string}[] = [];
  const directories: string[] = [];
  for (const entry of files) {
    const rel = relativeTo(root, entry.path);
    if (entry.kind === "directory") {
      if (!isExcludedRel(rel)) directories.push(rel);
      continue;
    }
    allRel.add(rel);
    if (!isExcludedRel(rel)) fileEntries.push({entry, rel});
  }
  const index = buildNameIndex(manifest, allRel);

  // Who uses what: expressions, faces and portrait layers belong to a character.
  const owners = new Map<string, string>();
  for (const character of characters) {
    for (const expression of character.doc?.expressions ?? []) {
      for (const value of [expression.assetPath, expression.facePath]) {
        if (typeof value !== "string") continue;
        const rel = normalizeRoot(value);
        owners.set(rel, character.alias);
        const portrait = portraits?.get(rel);
        for (const layer of portrait?.layers ?? []) if (!owners.has(layer.path)) owners.set(layer.path, character.alias);
      }
    }
  }

  const entries: LibraryEntry[] = [];
  const counts = Object.fromEntries(libraryCategories.map((category) => [category, 0])) as Record<LibraryCategory, number>;
  const groups: Partial<Record<LibraryCategory, Map<string, number>>> = {voice: new Map(), sprite: new Map()};

  for (const {entry, rel} of fileEntries) {
    const kind = mediaKind(entry.name);
    if (kind === "other" && !rel.startsWith("Assets/")) continue;
    if (rel.endsWith(".pxids.json")) continue;
    const slash = rel.lastIndexOf("/");
    const dir = slash >= 0 ? rel.slice(0, slash) : "";
    const owner = owners.get(rel);
    let category: LibraryCategory;
    let categories: LibraryCategory[];
    let storyCategory: AssetCategory | null = null;

    if (kind === "font") {
      category = "font";
      categories = ["font"];
    } else if (kind === "other") {
      category = "other";
      categories = ["other"];
    } else if (owner || kind === "portrait") {
      category = "sprite";
      categories = ["sprite"];
      storyCategory = "sprite";
    } else {
      let best: {category: AssetCategory; length: number} | undefined;
      const matched: LibraryCategory[] = [];
      for (const candidate of storyCategories) {
        if (!compatible(kind, candidate)) continue;
        for (const rootPath of index.roots[candidate] ?? []) {
          if (!rel.startsWith(`${rootPath}/`)) continue;
          if (!matched.includes(candidate)) matched.push(candidate);
          if (!best || rootPath.length > best.length) best = {category: candidate, length: rootPath.length};
        }
      }
      if (best) {
        category = best.category;
        categories = [best.category, ...matched.filter((item) => item !== best!.category)];
        storyCategory = best.category;
      } else {
        const decided = classify({name: entry.name, folders: dir ? dir.split("/") : []});
        category = decided.reason.kind === "type" && kind !== "video" ? "other" : decided.category;
        categories = [category];
        storyCategory = isStoryCategory(category) ? category : null;
      }
    }

    let group: string | undefined;
    if (category === "voice") group = voiceGroup(manifest, index, rel, entry.name, dir);
    else if (category === "sprite") group = owner;
    if (group !== undefined && groups[category]) groups[category]!.set(group, (groups[category]!.get(group) ?? 0) + 1);

    for (const item of categories) counts[item] += 1;
    entries.push({
      path: entry.path, rel, name: entry.name, dir, kind, size: entry.size, mtime: entry.mtime,
      category, categories, storyCategory, owner, group,
      haystack: rel.toLowerCase(),
    });
  }

  // Folder tree: folders holding library files, and every folder under Assets/.
  const tree: FolderNode = {rel: "", name: "", children: [], count: 0};
  const folders = new Map<string, FolderNode>([["", tree]]);
  const ensure = (rel: string): FolderNode => {
    const existing = folders.get(rel);
    if (existing) return existing;
    const slash = rel.lastIndexOf("/");
    const parent = ensure(slash >= 0 ? rel.slice(0, slash) : "");
    const node: FolderNode = {rel, name: rel.slice(slash + 1), children: [], count: 0};
    parent.children.push(node);
    folders.set(rel, node);
    return node;
  };
  for (const rel of directories) if (rel === "Assets" || rel.startsWith("Assets/")) ensure(rel);
  for (const entry of entries) {
    let node = ensure(entry.dir);
    node.count += 1;
    let rel = entry.dir;
    while (rel) {
      const slash = rel.lastIndexOf("/");
      rel = slash >= 0 ? rel.slice(0, slash) : "";
      node = folders.get(rel)!;
      node.count += 1;
    }
  }
  const collator = new Intl.Collator(undefined, {numeric: true, sensitivity: "base"});
  const sortTree = (node: FolderNode) => {
    node.children.sort((a, b) => collator.compare(a.name, b.name));
    node.children.forEach(sortTree);
  };
  sortTree(tree);

  const byPath = new Map(entries.map((entry) => [entry.path, entry]));
  const byRel = new Map(entries.map((entry) => [entry.rel, entry]));
  return {entries, byPath, byRel, tree, folders, counts, groups, index, allRel};
}

/** True when `rel` is packaged through `resourceIncludes`. */
export function includedBy(manifest: ProjectManifest | null, rel: string): string | undefined {
  for (const include of manifest?.resourceIncludes ?? []) {
    const normalized = normalizeRoot(include);
    if (rel === normalized || rel.startsWith(`${normalized}/`)) return normalized;
  }
  return undefined;
}
