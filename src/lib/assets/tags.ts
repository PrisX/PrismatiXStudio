import {create} from "zustand";
import {fs} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";

// Studio-only tags for assets, kept beside the project in
// `.prismatix-studio/assets.json` so they travel with the folder and stay
// out of the game's own files. Keys are project-relative paths.

export interface StudioAssetsFile {
  format: "PrismatiXStudioAssets";
  version: 1;
  tags: Record<string, string[]>;
  [key: string]: unknown;
}

interface TagState {
  root: string | null;
  tags: Record<string, string[]>;
  loaded: boolean;
  load(): Promise<void>;
  set(rel: string, tags: string[]): Promise<void>;
  addTag(rels: string[], tag: string): Promise<void>;
  removeTag(rels: string[], tag: string): Promise<void>;
  /** Moves tags along with renamed or moved files (old rel -> new rel). */
  remap(moves: Map<string, string>): Promise<void>;
  replaceAll(tags: Record<string, string[]>): Promise<void>;
}

function filePath(root: string) {
  return `${root}/.prismatix-studio/assets.json`;
}

let extra: Record<string, unknown> = {};

async function persist(root: string, tags: Record<string, string[]>) {
  const cleaned = Object.fromEntries(Object.entries(tags).filter(([, list]) => list.length > 0).sort(([a], [b]) => a.localeCompare(b)));
  const value: StudioAssetsFile = {...extra, format: "PrismatiXStudioAssets", version: 1, tags: cleaned};
  // Through the project store, so our own save is not taken for an outside change.
  await useProject.getState().writeJson(filePath(root), value);
}

export const useAssetTags = create<TagState>((set, get) => ({
  root: null,
  tags: {},
  loaded: false,

  async load() {
    const root = useProject.getState().root;
    if (!root) return;
    if (get().root === root && get().loaded) return;
    try {
      const exists = await fs.stat(filePath(root));
      if (!exists.exists) throw new Error("none");
      const parsed = JSON.parse(await useProject.getState().loadText(filePath(root))) as Partial<StudioAssetsFile>;
      const {tags, format: _format, version: _version, ...rest} = parsed;
      extra = rest;
      set({root, tags: tags && typeof tags === "object" ? tags : {}, loaded: true});
    } catch {
      extra = {};
      set({root, tags: {}, loaded: true});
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
    const tags: Record<string, string[]> = {};
    let changed = false;
    for (const [rel, list] of Object.entries(get().tags)) {
      const next = moves.get(rel);
      if (next !== undefined) changed = true;
      tags[next ?? rel] = list;
    }
    if (!changed) return;
    set({tags});
    await persist(root, tags);
  },

  async replaceAll(tags) {
    const root = get().root;
    if (!root) return;
    set({tags});
    await persist(root, tags);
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
  if (text === undefined || text === previous.documents[path]?.text) return;
  try {
    const parsed = JSON.parse(text) as Partial<StudioAssetsFile>;
    const {tags, format: _format, version: _version, ...rest} = parsed;
    const next = tags && typeof tags === "object" ? tags : {};
    if (JSON.stringify(next) === JSON.stringify(useAssetTags.getState().tags)) return;
    extra = rest;
    useAssetTags.setState({tags: next});
  } catch {
    // Half-written JSON: wait for the next change.
  }
});
