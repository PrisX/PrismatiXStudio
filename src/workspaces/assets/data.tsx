import {createContext, useContext, useDeferredValue, useEffect, useMemo} from "react";
import {buildLibrary, includedBy, type FolderNode, type Library, type LibraryEntry} from "@/lib/assets/library";
import {useAssetMeta} from "@/lib/assets/meta";
import {collectLiterals, collectPortraits, collectRefs, useAssetScan} from "@/lib/assets/scan";
import {useAssetTags} from "@/lib/assets/tags";
import {buildUsage, type UsageModel} from "@/lib/assets/usage";
import type {PortraitInfo} from "@/lib/assets/references";
import {useProject} from "@/lib/project/store";
import {useContributedAssetTypes} from "@/lib/extensions/studio/host";
import type {AssetEntry as CatalogEntry} from "@/lib/project/types";
import {folderKey, useAssetsUi, type Collection} from "./state";

// The derived model every panel reads: the library, who uses what, the
// catalog and tags. Built once in the workspace and shared by context.

export interface AssetsModel {
  root: string;
  library: Library;
  usage: UsageModel | null;
  portraits: Map<string, PortraitInfo>;
  catalog: Map<string, {entry: CatalogEntry; index: number}>;
  tags: Record<string, string[]>;
}

const Context = createContext<AssetsModel | null>(null);
export const AssetsProvider = Context.Provider;

export function useAssetsModel(): AssetsModel {
  const value = useContext(Context);
  if (!value) throw new Error("AssetsModel is missing");
  return value;
}

export function useBuildModel(): AssetsModel | null {
  const root = useProject((state) => state.root);
  const files = useProject((state) => state.files);
  const manifest = useProject((state) => state.manifest);
  const characters = useProject((state) => state.characters);
  const scanVersion = useAssetScan((state) => state.version);
  const tags = useAssetTags((state) => state.tags);
  const chosen = useAssetTags((state) => state.categories);
  const assetTypes = useContributedAssetTypes();

  // Categories chosen by hand (and tags) live beside the project: read them wherever the library is built.
  useEffect(() => {
    if (root) void useAssetTags.getState().load();
  }, [root]);

  const portraits = useMemo(() => collectPortraits(useAssetScan.getState()), [scanVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const library = useMemo(() => (root ? buildLibrary({root, files, manifest, characters, portraits, chosen, assetTypes}) : null), [root, files, manifest, characters, portraits, chosen, assetTypes]);
  const usage = useMemo(() => {
    const scan = useAssetScan.getState();
    if (!library || scan.status === "idle") return null;
    return buildUsage({library, manifest, characters, refs: collectRefs(scan), portraits, literals: collectLiterals(scan)});
  }, [library, manifest, characters, portraits, scanVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const catalog = useMemo(() => {
    const map = new Map<string, {entry: CatalogEntry; index: number}>();
    (manifest?.assets ?? []).forEach((entry, index) => map.set(entry.source.replaceAll("\\", "/").replace(/^\.\//u, ""), {entry, index}));
    return map;
  }, [manifest]);
  return useMemo(() => (root && library ? {root, library, usage, portraits, catalog, tags} : null), [root, library, usage, portraits, catalog, tags]);
}

const collator = new Intl.Collator(undefined, {numeric: true, sensitivity: "base"});

export type BrowserItem =
  | {type: "folder"; key: string; node: FolderNode}
  | {type: "file"; key: string; entry: LibraryEntry};

export const largeLimits: Record<string, number> = {
  image: 12 * 1024 * 1024,
  audio: 25 * 1024 * 1024,
  video: 300 * 1024 * 1024,
  font: 30 * 1024 * 1024,
  portrait: 1024 * 1024,
  other: 50 * 1024 * 1024,
};

export function isLarge(entry: LibraryEntry): boolean {
  return entry.size >= (largeLimits[entry.kind] ?? largeLimits.other!);
}

/** Entries of a collection before search and sort (folders only for folder views). */
function collectionItems(model: AssetsModel, collection: Collection, flatten: boolean, searching: boolean, showIncluded: boolean, manifestIncludes: (rel: string) => boolean): BrowserItem[] {
  const {library, usage, tags, catalog} = model;
  const file = (entry: LibraryEntry): BrowserItem => ({type: "file", key: entry.path, entry});
  switch (collection.type) {
    case "all":
      return library.entries.map(file);
    case "category":
      return library.entries
        .filter((entry) => entry.categories.includes(collection.category) && (collection.group === undefined || (entry.group ?? "") === collection.group))
        .map(file);
    case "folder": {
      const prefix = collection.rel ? `${collection.rel}/` : "";
      if (flatten || searching) return library.entries.filter((entry) => entry.rel.startsWith(prefix)).map(file);
      const node = library.folders.get(collection.rel);
      const folders: BrowserItem[] = (node?.children ?? []).map((child) => ({type: "folder", key: folderKey(child.rel), node: child}));
      return [...folders, ...library.entries.filter((entry) => entry.dir === collection.rel).map(file)];
    }
    case "tag":
      return library.entries.filter((entry) => tags[entry.rel]?.includes(collection.tag)).map(file);
    case "catalog":
      return library.entries.filter((entry) => catalog.has(entry.rel)).map(file);
    case "health":
      if (collection.view === "unused") {
        if (!usage) return [];
        return library.entries
          .filter((entry) => entry.kind !== "other" && !usage.byRel.has(entry.rel) && !catalog.has(entry.rel) && (showIncluded || !manifestIncludes(entry.rel)))
          .map(file);
      }
      if (collection.view === "large") return library.entries.filter(isLarge).map(file);
      return [];
  }
}

export function useBrowserItems(model: AssetsModel): {items: BrowserItem[]; total: number} {
  const collection = useAssetsUi((state) => state.collection);
  const rawQuery = useAssetsUi((state) => state.query);
  const query = useDeferredValue(rawQuery);
  const kinds = useAssetsUi((state) => state.kinds);
  const types = useAssetsUi((state) => state.types);
  const sort = useAssetsUi((state) => state.sort);
  const flatten = useAssetsUi((state) => state.flatten);
  const showIncluded = useAssetsUi((state) => state.showIncluded);
  const metaVersion = useAssetMeta((state) => (sort.key === "dimensions" ? state.version : 0));
  const manifest = useProject((state) => state.manifest);

  const searching = query.trim().length > 0;
  const base = useMemo(
    () => collectionItems(model, collection, flatten, searching, showIncluded, (rel) => includedBy(manifest, rel) !== undefined),
    [model, collection, flatten, searching, showIncluded, manifest],
  );

  // Sorting by size or length needs every file's header facts.
  useEffect(() => {
    if (sort.key !== "dimensions") return;
    useAssetMeta.getState().request(base.flatMap((item) => (item.type === "file" ? [{path: item.entry.path, mtime: item.entry.mtime}] : [])));
  }, [base, sort.key]);

  const sorted = useMemo(() => {
    const meta = useAssetMeta.getState().meta;
    const usageOf = (entry: LibraryEntry) => model.usage?.byRel.get(entry.rel)?.length ?? 0;
    const pixels = (entry: LibraryEntry) => {
      const value = meta.get(entry.path);
      return value?.width && value.height ? value.width * value.height : value?.duration ?? -1;
    };
    const compare = (a: LibraryEntry, b: LibraryEntry): number => {
      switch (sort.key) {
        case "modified": return a.mtime - b.mtime;
        case "size": return a.size - b.size;
        case "type": return collator.compare(a.category, b.category) || collator.compare(a.name, b.name);
        case "usage": return usageOf(a) - usageOf(b);
        case "dimensions": return pixels(a) - pixels(b);
        default: return collator.compare(a.name, b.name);
      }
    };
    const folders = base.filter((item) => item.type === "folder");
    const files = base.filter((item): item is Extract<BrowserItem, {type: "file"}> => item.type === "file");
    files.sort((a, b) => compare(a.entry, b.entry) * sort.dir || (a.entry.rel < b.entry.rel ? -1 : a.entry.rel > b.entry.rel ? 1 : 0));
    return [...folders, ...files];
  }, [base, sort, model.usage, metaVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
    if (tokens.length === 0 && kinds.length === 0 && types.length === 0) return sorted;
    const tagTokens = tokens.filter((token) => token.startsWith("#")).map((token) => token.slice(1));
    const textTokens = tokens.filter((token) => !token.startsWith("#"));
    return sorted.filter((item) => {
      if (item.type === "folder") return false;
      const entry = item.entry;
      // File kinds and extension asset types widen each other: images or Live2D models.
      if ((kinds.length > 0 || types.length > 0) && !kinds.includes(entry.kind) && !(entry.assetType && types.includes(entry.assetType.id))) return false;
      const entryTags = model.tags[entry.rel] ?? [];
      if (tagTokens.length > 0 && !tagTokens.every((tag) => entryTags.some((value) => value.toLowerCase().includes(tag)))) return false;
      if (textTokens.length > 0) {
        const catalogName = model.catalog.get(entry.rel)?.entry.name?.toLowerCase() ?? "";
        const haystack = `${entry.haystack} ${entryTags.join(" ").toLowerCase()} ${catalogName} ${entry.owner ?? ""}`;
        if (!textTokens.every((token) => haystack.includes(token))) return false;
      }
      return true;
    });
  }, [sorted, query, kinds, types, model.tags, model.catalog]);

  return {items, total: base.length};
}
