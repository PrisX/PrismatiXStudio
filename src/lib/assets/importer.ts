import {fs} from "@/lib/host/bridge";
import type {ProjectManifest} from "@/lib/project/types";
import {
  categoryFolderIndex, classify, defaultFolders, harmonize, isStoryCategory, mediaKind, normalizeFileName,
  type Classification, type ClassifyContext, type LibraryCategory, type MediaKind,
} from "./classify";
import {copyMany, fingerprints, probe} from "./host";
import type {Library} from "./library";
import {normalizeRoot} from "./names";

// Bringing files into the project: what each one is, where it goes, whether
// the project already has it, and the copy itself (in batches, with
// progress). Nothing is ever overwritten: a taken name becomes name-2.

export type ImportSource = {type: "path"; path: string} | {type: "file"; file: File};

export interface ImportItem {
  id: number;
  name: string;
  /** Path below the drop (keeps a dropped folder's name). */
  rel: string;
  folders: string[];
  size: number;
  source: ImportSource;
  kind: MediaKind;
  width?: number;
  height?: number;
  alpha?: boolean;
  duration?: number;
  auto: Classification;
  category: LibraryCategory;
  include: boolean;
  duplicate?: {rel: string; exact: boolean};
}

export interface ImportOptions {
  keepFolders: boolean;
  normalize: boolean;
  skipDuplicates: boolean;
  destinations: Record<LibraryCategory, string>;
  /** Everything goes into this folder (a drop onto a folder). */
  targetFolder?: string;
}

export interface PlannedItem {
  item: ImportItem;
  /** Project-relative destination before any `-2` suffix. */
  destination: string;
  /** The name is taken (in the project or by another item): it will get a suffix. */
  renamed: boolean;
}

export interface ImportPlan {
  items: PlannedItem[];
  /** Destination folders Story cannot reach yet: registered as storyAssets roots. */
  registrations: {category: LibraryCategory; folder: string}[];
  bytes: number;
}

export function classifyContext(manifest: ProjectManifest | null, aliases: string[]): ClassifyContext {
  const profiles = (manifest?.settings?.["player.voiceProfiles"] ?? {}) as {ids?: string[]; fallbackByFilePrefix?: Record<string, string>};
  return {
    resolution: manifest?.resolution,
    aliases,
    voicePrefixes: [...Object.keys(profiles.fallbackByFilePrefix ?? {}), ...(profiles.ids ?? [])],
  };
}

export function makeItems(files: {rel: string; size: number; source: ImportSource}[], context: ClassifyContext): ImportItem[] {
  return files.map((file, id) => {
    const parts = file.rel.replaceAll("\\", "/").split("/").filter(Boolean);
    const name = parts.pop() ?? file.rel;
    const auto = classify({name, folders: parts}, context);
    return {id, name, rel: parts.concat(name).join("/"), folders: parts, size: file.size, source: file.source, kind: mediaKind(name), auto, category: auto.category, include: true};
  });
}

/** Re-runs classification once header facts are known (keeps manual choices). */
export function reclassify(item: ImportItem, context: ClassifyContext): ImportItem {
  const auto = classify({name: item.name, folders: item.folders, width: item.width, height: item.height, alpha: item.alpha, duration: item.duration}, context);
  const manual = item.category !== item.auto.category;
  return {...item, auto, category: manual ? item.category : auto.category};
}

/** Lets weakly sorted files follow their folder-mates (keeps manual choices). */
export function harmonizeItems(items: ImportItem[]): ImportItem[] {
  const before = new Map(items.map((item) => [item.id, item.auto.category]));
  return harmonize(items).map((item) => (item.category === before.get(item.id) ? {...item, category: item.auto.category} : item));
}

/** The folder each category imports into by default. */
export function defaultDestinations(manifest: ProjectManifest | null, library: Library | null): Record<LibraryCategory, string> {
  const result = {...defaultFolders};
  for (const category of Object.keys(result) as LibraryCategory[]) {
    if (isStoryCategory(category)) {
      const first = (manifest?.storyAssets?.[category] ?? [])[0];
      if (first) {
        const root = normalizeRoot(first);
        // A root as wide as all of Assets still reaches a tidy sub-folder.
        result[category] = root === "Assets" ? defaultFolders[category] : root;
        continue;
      }
    }
    const existing = [...(library?.folders.keys() ?? [])].find((folder) => folder.toLowerCase() === defaultFolders[category].toLowerCase());
    if (existing) result[category] = existing;
    else if (category === "font" && library?.folders.has("Content/Fonts")) result[category] = "Content/Fonts";
  }
  return result;
}

// Container names that say nothing about the files inside.
const genericFolders = new Set(["assets", "asset", "素材", "resources", "resource", "media", "files", "data", "original", "export", "exports"]);

function keptFolders(item: ImportItem): string[] {
  const index = categoryFolderIndex(item.folders, item.kind);
  const kept = index >= 0 ? item.folders.slice(index + 1) : item.folders;
  return kept.filter((folder) => !genericFolders.has(folder.toLowerCase()));
}

export function planImport(items: readonly ImportItem[], options: ImportOptions, library: Library | null, manifest: ProjectManifest | null): ImportPlan {
  const taken = new Set([...(library?.allRel ?? [])].map((rel) => rel.toLowerCase()));
  const planned: PlannedItem[] = [];
  const used = new Set<string>();
  let bytes = 0;
  for (const item of items) {
    if (!item.include || (options.skipDuplicates && item.duplicate)) continue;
    const base = options.targetFolder ?? options.destinations[item.category];
    const folders = options.keepFolders ? (options.targetFolder !== undefined ? item.folders : keptFolders(item)) : [];
    const name = options.normalize ? normalizeFileName(item.name) : item.name;
    const cleanFolders = options.normalize ? folders.map((folder) => normalizeFileName(folder)) : folders;
    const destination = [normalizeRoot(base), ...cleanFolders, name].filter(Boolean).join("/");
    const key = destination.toLowerCase();
    const renamed = taken.has(key) || used.has(key);
    used.add(key);
    planned.push({item, destination, renamed});
    bytes += item.size;
  }
  const registrations: ImportPlan["registrations"] = [];
  if (options.targetFolder === undefined) {
    const categories = new Set(planned.map((entry) => entry.item.category));
    for (const category of categories) {
      if (!isStoryCategory(category) || category === "sprite") continue;
      const folder = normalizeRoot(options.destinations[category]);
      const roots = (manifest?.storyAssets?.[category] ?? []).map(normalizeRoot);
      if (!roots.some((root) => folder === root || folder.startsWith(`${root}/`))) registrations.push({category, folder});
    }
  }
  return {items: planned, registrations, bytes};
}

// Header facts -----------------------------------------------------------------

async function browserFacts(file: File, kind: MediaKind): Promise<{width?: number; height?: number; alpha?: boolean; duration?: number}> {
  if (kind === "image") {
    try {
      const bitmap = await createImageBitmap(file);
      const facts: {width: number; height: number; alpha?: boolean} = {width: bitmap.width, height: bitmap.height};
      if (/\.(png|webp|gif)$/iu.test(file.name)) {
        const canvas = document.createElement("canvas");
        canvas.width = 48;
        canvas.height = 48;
        const context = canvas.getContext("2d");
        if (context) {
          context.drawImage(bitmap, 0, 0, 48, 48);
          const data = context.getImageData(0, 0, 48, 48).data;
          let transparent = false;
          for (let index = 3; index < data.length; index += 4) if (data[index]! < 250) {
            transparent = true;
            break;
          }
          facts.alpha = transparent;
        }
      } else facts.alpha = false;
      bitmap.close();
      return facts;
    } catch {
      return {};
    }
  }
  if (kind === "audio") {
    const url = URL.createObjectURL(file);
    try {
      return await new Promise((resolve) => {
        const audio = new Audio();
        audio.preload = "metadata";
        audio.onloadedmetadata = () => resolve({duration: Number.isFinite(audio.duration) ? audio.duration : undefined});
        audio.onerror = () => resolve({});
        audio.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return {};
}

/** Reads sizes, transparency and lengths for items (headers only for disk files). */
export async function readFacts(items: ImportItem[], onBatch: (updated: ImportItem[]) => void, signal?: {cancelled: boolean}) {
  const wanted = items.filter((item) => item.kind === "image" || item.kind === "audio");
  const byPath = wanted.filter((item) => item.source.type === "path");
  for (let index = 0; index < byPath.length; index += 200) {
    if (signal?.cancelled) return;
    const slice = byPath.slice(index, index + 200);
    const results = await probe(slice.map((item) => (item.source as {path: string}).path)).catch(() => undefined);
    if (!results) break;
    onBatch(slice.map((item, position) => {
      const result = results[position];
      return result ? {...item, width: result.width, height: result.height, alpha: result.alpha, duration: result.duration} : item;
    }));
  }
  const byFile = wanted.filter((item) => item.source.type === "file").slice(0, 3000);
  for (let index = 0; index < byFile.length; index += 6) {
    if (signal?.cancelled) return;
    const slice = byFile.slice(index, index + 6);
    const facts = await Promise.all(slice.map((item) => browserFacts((item.source as {file: File}).file, item.kind)));
    onBatch(slice.map((item, position) => ({...item, ...facts[position]})));
  }
}

/** Marks items the project already has: same name and size, or the same content. */
export async function findDuplicates(items: ImportItem[], library: Library | null): Promise<ImportItem[]> {
  if (!library) return items;
  const byName = new Map<string, {rel: string; size: number}[]>();
  const bySize = new Map<number, {rel: string; path: string}[]>();
  for (const entry of library.entries) {
    const key = entry.name.toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), {rel: entry.rel, size: entry.size}]);
    if (entry.size > 0) bySize.set(entry.size, [...(bySize.get(entry.size) ?? []), {rel: entry.rel, path: entry.path}]);
  }
  const marked = items.map((item) => {
    const sameName = byName.get(item.name.toLowerCase())?.find((entry) => entry.size === item.size);
    return sameName ? {...item, duplicate: {rel: sameName.rel, exact: false}} : item;
  });
  // Same size under another name: compare content fingerprints (disk sources).
  const suspects = marked.filter((item) => !item.duplicate && item.source.type === "path" && bySize.has(item.size)).slice(0, 4000);
  if (suspects.length === 0) return marked;
  const candidates = [...new Set(suspects.flatMap((item) => bySize.get(item.size)!.map((entry) => entry.path)))];
  const sourcePaths = suspects.map((item) => (item.source as {path: string}).path);
  const prints = await fingerprints([...sourcePaths, ...candidates]).catch(() => undefined);
  if (!prints) return marked;
  const byPrint = new Map<string, string>();
  for (const path of candidates) {
    const print = prints[path];
    const entry = library.byPath.get(path);
    if (print && entry) byPrint.set(print, entry.rel);
  }
  const confirmed = new Map<number, string>();
  for (const item of suspects) {
    const print = prints[(item.source as {path: string}).path];
    const match = print ? byPrint.get(print) : undefined;
    if (match) confirmed.set(item.id, match);
  }
  return marked.map((item) => (confirmed.has(item.id) ? {...item, duplicate: {rel: confirmed.get(item.id)!, exact: true}} : item));
}

// Copying ----------------------------------------------------------------------

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result);
      resolve(value.slice(value.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export interface ImportProgress {
  done: number;
  total: number;
  bytes: number;
  totalBytes: number;
}

export interface ImportResult {
  imported: string[];
  /** Each written file (absolute path) with the item it came from. */
  placed: {path: string; item: ImportItem}[];
  renamed: number;
  failed: {name: string; error: string}[];
  cancelled: boolean;
}

export async function runImport(plan: ImportPlan, root: string, onProgress: (progress: ImportProgress) => void, signal: {cancelled: boolean}): Promise<ImportResult> {
  const result: ImportResult = {imported: [], placed: [], renamed: 0, failed: [], cancelled: false};
  const total = plan.items.length;
  let done = 0;
  let bytes = 0;
  const report = () => onProgress({done, total, bytes, totalBytes: plan.bytes});
  report();

  const fromDisk = plan.items.filter((entry) => entry.item.source.type === "path");
  for (let index = 0; index < fromDisk.length; index += 32) {
    if (signal.cancelled) {
      result.cancelled = true;
      return result;
    }
    const slice = fromDisk.slice(index, index + 32);
    const copied = await copyMany(slice.map((entry) => ({from: (entry.item.source as {path: string}).path, to: `${root}/${entry.destination}`})));
    copied.forEach((outcome, position) => {
      const entry = slice[position]!;
      if (outcome.path) {
        result.imported.push(outcome.path);
        result.placed.push({path: outcome.path, item: entry.item});
        if (outcome.path !== `${root}/${entry.destination}`) result.renamed += 1;
      } else result.failed.push({name: entry.item.rel, error: outcome.error ?? "?"});
      bytes += entry.item.size;
    });
    done += slice.length;
    report();
  }

  const fromBrowser = plan.items.filter((entry) => entry.item.source.type === "file");
  let batch: {entry: PlannedItem; content: string}[] = [];
  let batchBytes = 0;
  const flush = async () => {
    if (batch.length === 0) return;
    try {
      const written = await fs.writeBase64Many(batch.map((item) => ({path: `${root}/${item.entry.destination}`, content: item.content})));
      written.forEach((path, position) => {
        result.imported.push(path);
        result.placed.push({path, item: batch[position]!.entry.item});
        if (path !== `${root}/${batch[position]!.entry.destination}`) result.renamed += 1;
      });
    } catch (error) {
      for (const item of batch) result.failed.push({name: item.entry.item.rel, error: (error as Error).message});
    }
    done += batch.length;
    bytes += batchBytes;
    batch = [];
    batchBytes = 0;
    report();
  };
  for (const entry of fromBrowser) {
    if (signal.cancelled) {
      result.cancelled = true;
      return result;
    }
    try {
      batch.push({entry, content: await readBase64((entry.item.source as {file: File}).file)});
      batchBytes += entry.item.size;
    } catch (error) {
      result.failed.push({name: entry.item.rel, error: (error as Error).message});
      done += 1;
    }
    if (batchBytes > 12 * 1024 * 1024 || batch.length >= 40) await flush();
  }
  await flush();
  return result;
}

/** Collects files (and folders, recursively) from a browser drop. */
export async function filesFromDataTransfer(transfer: DataTransfer): Promise<{rel: string; file: File}[]> {
  const entries: FileSystemEntry[] = [];
  for (const item of Array.from(transfer.items)) {
    const entry = item.webkitGetAsEntry?.();
    if (entry) entries.push(entry);
  }
  if (entries.length === 0) return Array.from(transfer.files).map((file) => ({rel: file.name, file}));
  const out: {rel: string; file: File}[] = [];
  const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    if (entry.name.startsWith(".") || entry.name === "Thumbs.db" || entry.name === "desktop.ini") return;
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      out.push({rel: `${prefix}${entry.name}`, file});
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (batch.length === 0) break;
        for (const child of batch) await walk(child, `${prefix}${entry.name}/`);
      }
    }
  };
  for (const entry of entries) await walk(entry, "");
  return out;
}

export function storyAssetsWith(manifest: ProjectManifest, registrations: ImportPlan["registrations"]): ProjectManifest {
  const storyAssets = {...(manifest.storyAssets ?? {})} as Record<string, string[]>;
  for (const {category, folder} of registrations) {
    const list = [...(storyAssets[category] ?? [])];
    if (!list.map(normalizeRoot).includes(folder)) list.push(folder);
    storyAssets[category] = list;
  }
  return {...manifest, storyAssets};
}
