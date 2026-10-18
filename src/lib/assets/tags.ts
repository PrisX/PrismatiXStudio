import {create} from "zustand";
import {fs} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {libraryCategories, type LibraryCategory} from "./classify";

// Studio-only facts about assets, kept beside the project in
// `.prismatix-studio/assets.json` so they travel with the folder and stay
// out of the game's own files: tags, and the categories an author chose by
// hand where the project's folders and roots imply another. The SDK has no
// notion of a library category, so the game never needs them. Keys are
// project-relative paths; both follow files that are moved or renamed.

export interface StudioAssetsFile {
  format: "PrismatiXStudioAssets";
  version: 1;
  tags: Record<string, string[]>;
  categories?: Record<string, LibraryCategory>;
  [key: string]: unknown;
}

interface TagState {
  root: string | null;
  tags: Record<string, string[]>;
  /** Categories chosen by hand (project-relative path -> category). */
  categories: Record<string, LibraryCategory>;
  loaded: boolean;
  load(): Promise<void>;
  set(rel: string, tags: string[]): Promise<void>;
  addTag(rels: string[], tag: string): Promise<void>;
  removeTag(rels: string[], tag: string): Promise<void>;
  /** Moves tags along with renamed or moved files (old rel -> new rel). */
  remap(moves: Map<string, string>): Promise<void>;
  replaceAll(tags: Record<string, string[]>): Promise<void>;
  /** Sets (a category) or clears (null) the chosen category of files. */
  setCategories(changes: Map<string, LibraryCategory | null>): Promise<void>;
}

function filePath(root: string) {
  return `${root}/.prismatix-studio/assets.json`;
}

let extra: Record<string, unknown> = {};

function sorted<T>(record: Record<string, T>, keep: (value: T) => boolean): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => keep(value)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

async function persist(root: string, tags: Record<string, string[]>, categories = useAssetTags.getState().categories) {
  const value: StudioAssetsFile = {...extra, format: "PrismatiXStudioAssets", version: 1, tags: sorted(tags, (list) => list.length > 0)};
  const chosen = sorted(categories, () => true);
  if (Object.keys(chosen).length > 0) value.categories = chosen;
  // Through the project store, so our own save is not taken for an outside change.
  await useProject.getState().writeJson(filePath(root), value);
}

function parse(parsed: Partial<StudioAssetsFile>) {
  const {tags, categories, format: _format, version: _version, ...rest} = parsed;
  const valid: Record<string, LibraryCategory> = {};
  if (categories && typeof categories === "object") {
    for (const [rel, category] of Object.entries(categories)) if (libraryCategories.includes(category)) valid[rel] = category;
  }
  return {tags: tags && typeof tags === "object" ? tags : {}, categories: valid, rest};
}

export const useAssetTags = create<TagState>((set, get) => ({
  root: null,
  tags: {},
  categories: {},
  loaded: false,

  async load() {
    const root = useProject.getState().root;
    if (!root) return;
    if (get().root === root && get().loaded) return;
    try {
      const exists = await fs.stat(filePath(root));
      if (!exists.exists) throw new Error("none");
      const {tags, categories, rest} = parse(JSON.parse(await useProject.getState().loadText(filePath(root))) as Partial<StudioAssetsFile>);
      extra = rest;
      set({root, tags, categories, loaded: true});
    } catch {
      extra = {};
      set({root, tags: {}, categories: {}, loaded: true});
    }
  },

  async set(rel, list) {
    const root = get().root;
    if (!root) return;
    const tags = {...get().tags, [rel]: [...new Set(list.map((tag) => tag.trim()).filter(Boolean))]};
    set({tags});
    await persist(root, tags);
  },

  async addTag(rels, tag) {
    const root = get().root;
    const clean = tag.trim();
    if (!root || !clean) return;
    const tags = {...get().tags};
    for (const rel of rels) tags[rel] = [...new Set([...(tags[rel] ?? []), clean])];
    set({tags});
    await persist(root, tags);
  },

  async removeTag(rels, tag) {
    const root = get().root;
    if (!root) return;
    const tags = {...get().tags};
    for (const rel of rels) tags[rel] = (tags[rel] ?? []).filter((item) => item !== tag);
    set({tags});
    await persist(root, tags);
  },

  async remap(moves) {
    const root = get().root;
    if (!root || moves.size === 0) return;
    let changed = false;
    const follow = <T>(record: Record<string, T>): Record<string, T> => {
      const result: Record<string, T> = {};
      for (const [rel, value] of Object.entries(record)) {
        const next = moves.get(rel);
        if (next !== undefined) changed = true;
        result[next ?? rel] = value;
      }
      return result;
    };
    const tags = follow(get().tags);
    const categories = follow(get().categories);
    if (!changed) return;
    set({tags, categories});
    await persist(root, tags, categories);
  },

  async replaceAll(tags) {
    const root = get().root;
    if (!root) return;
    set({tags});
    await persist(root, tags);
  },

  async setCategories(changes) {
    await get().load();
    const root = get().root;
    if (!root || changes.size === 0) return;
    const categories = {...get().categories};
    let changed = false;
    for (const [rel, category] of changes) {
      if (category === null ? !(rel in categories) : categories[rel] === category) continue;
      if (category === null) delete categories[rel];
      else categories[rel] = category;
      changed = true;
    }
    if (!changed) return;
    set({categories});
    await persist(root, get().tags, categories);
  },
}));

/** Every tag in use, most used first. */
export function allTags(tags: Record<string, string[]>): {tag: string; count: number}[] {
  const counts = new Map<string, number>();
  for (const list of Object.values(tags)) for (const tag of list) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts.entries()].map(([tag, count]) => ({tag, count})).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

// Follow the file when it changes under the store (undo, an outside editor).
useProject.subscribe((state, previous) => {
  const root = useAssetTags.getState().root;
  if (!root || !useAssetTags.getState().loaded || state.root !== root) return;
  const path = filePath(root);
  const text = state.documents[path]?.text;
  const before = previous.documents[path]?.text;
  if (text === before) return;
  if (text === undefined) {
    // Undo removed the file it created: nothing is tagged or chosen any more.
    extra = {};
    useAssetTags.setState({tags: {}, categories: {}});
    return;
  }
  try {
    const {tags, categories, rest} = parse(JSON.parse(text) as Partial<StudioAssetsFile>);
    const current = useAssetTags.getState();
    if (JSON.stringify(tags) === JSON.stringify(current.tags) && JSON.stringify(categories) === JSON.stringify(current.categories)) return;
    extra = rest;
    useAssetTags.setState({tags, categories});
  } catch {
    // Half-written JSON: wait for the next change.
  }
});
