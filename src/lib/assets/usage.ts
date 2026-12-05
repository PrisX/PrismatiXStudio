import {builtinRules} from "@/lib/story/catalog";
import type {AssetCategory} from "@/lib/story/catalog";
import type {CharacterInfo, ProjectManifest} from "@/lib/project/types";
import type {Library} from "./library";
import {normalizeRoot, type Lookup} from "./names";
import type {PortraitInfo, StoryRef} from "./references";

// Who uses each file, and which Story names lead nowhere (or to several
// files). Combines the Story scan with characters, portraits, UI code and
// project settings.

export type Usage =
  | {type: "story"; ref: StoryRef; via: "root" | "path" | "catalog"}
  | {type: "character"; alias: string; character: string; expression: string}
  | {type: "portrait"; portrait: string; alias?: string}
  | {type: "ui"; file: string; literal: string}
  | {type: "setting"; key: string};

export interface BrokenRef {
  ref: StoryRef;
  lookup: Extract<Lookup, {kind: "missing" | "ambiguous"}>;
}

export interface UsageModel {
  byRel: Map<string, Usage[]>;
  missing: BrokenRef[];
  ambiguous: BrokenRef[];
  /** Story references resolved per Story file (for counts). */
  storyRefs: number;
}

export interface UsageInput {
  library: Library;
  manifest: ProjectManifest | null;
  characters: readonly CharacterInfo[];
  refs: readonly StoryRef[];
  portraits: ReadonlyMap<string, PortraitInfo>;
  /** UI/code file (absolute) -> literals it contains. */
  literals: ReadonlyMap<string, readonly string[]>;
}

function settingPaths(value: unknown, key: string, out: {key: string; value: string}[]) {
  if (typeof value === "string") {
    if (/^[^\s:]+\/[^\s]+$/u.test(value) || /\.[a-z0-9]{2,5}$/iu.test(value)) out.push({key, value: normalizeRoot(value)});
  } else if (Array.isArray(value)) value.forEach((item, index) => settingPaths(item, `${key}[${index}]`, out));
  else if (value && typeof value === "object") for (const [name, item] of Object.entries(value)) settingPaths(item, key ? `${key}.${name}` : name, out);
}

export function buildUsage(input: UsageInput): UsageModel {
  const {library, manifest, characters, refs, portraits, literals} = input;
  const byRel = new Map<string, Usage[]>();
  const push = (rel: string, usage: Usage) => {
    const list = byRel.get(rel);
    if (list) list.push(usage);
    else byRel.set(rel, [usage]);
  };
  const missing: BrokenRef[] = [];
  const ambiguous: BrokenRef[] = [];
  const cache = new Map<string, Lookup>();
  for (const ref of refs) {
    const key = `${ref.category ?? ""}\u0000${ref.written}`;
    let lookup = cache.get(key);
    if (!lookup) {
      lookup = library.index.resolve(ref.category as AssetCategory | null, ref.written);
      cache.set(key, lookup);
    }
    if (lookup.kind === "resolved") push(lookup.rel, {type: "story", ref, via: lookup.via});
    else if (lookup.kind === "ambiguous") ambiguous.push({ref, lookup});
    // The rule images every Player carries (iris, blinds…) are no project file and never missing.
    else if (!(ref.category === "rule" && (builtinRules as readonly string[]).includes(ref.written))) missing.push({ref, lookup});
  }

  for (const character of characters) {
    for (const expression of character.doc?.expressions ?? []) {
      for (const value of [expression.assetPath, expression.facePath]) {
        if (typeof value !== "string") continue;
        const rel = normalizeRoot(value);
        push(rel, {type: "character", alias: character.alias, character: character.path, expression: expression.aliases?.[0] ?? expression.name});
      }
    }
  }

  const portraitOwner = new Map<string, string>();
  for (const entry of library.entries) if (entry.kind === "portrait" && entry.owner) portraitOwner.set(entry.rel, entry.owner);
  for (const [portrait, info] of portraits) {
    for (const layer of info.layers) push(layer.path, {type: "portrait", portrait, alias: portraitOwner.get(portrait)});
  }

  // UI code and settings name files or whole folders; match each library
  // file against its own path, its path without extension and its folders.
  const pointers = new Map<string, Usage[]>();
  const addPointer = (value: string, usage: Usage) => {
    const list = pointers.get(value);
    if (list) list.push(usage);
    else pointers.set(value, [usage]);
  };
  for (const [file, list] of literals) for (const literal of list) addPointer(literal, {type: "ui", file, literal});
  const settings: {key: string; value: string}[] = [];
  settingPaths(manifest?.settings ?? {}, "settings", settings);
  settingPaths(manifest?.distribution ?? {}, "distribution", settings);
  for (const item of settings) addPointer(item.value, {type: "setting", key: item.key});
  if (pointers.size > 0) {
    for (const entry of library.entries) {
      const candidates = [entry.rel, entry.rel.replace(/\.[^./]+$/u, "")];
      let dir = entry.dir;
      while (dir) {
        candidates.push(dir);
        const slash = dir.lastIndexOf("/");
        dir = slash >= 0 ? dir.slice(0, slash) : "";
      }
      for (const candidate of candidates) {
        const found = pointers.get(candidate);
        if (found) for (const usage of found) push(entry.rel, usage);
      }
    }
  }

  return {byRel, missing, ambiguous, storyRefs: refs.length};
}

export function usageCount(model: UsageModel | null, rel: string): number {
  return model?.byRel.get(rel)?.length ?? 0;
}

/** Story references grouped by what they wrote, for the health views. */
export function groupBroken(list: readonly BrokenRef[]): {key: string; category: AssetCategory | null; written: string; refs: BrokenRef[]}[] {
  const groups = new Map<string, {key: string; category: AssetCategory | null; written: string; refs: BrokenRef[]}>();
  for (const item of list) {
    const key = `${item.ref.category ?? ""}:${item.ref.written}`;
    const group = groups.get(key) ?? {key, category: item.ref.category, written: item.ref.written, refs: []};
    group.refs.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.refs.length - a.refs.length || a.written.localeCompare(b.written));
}
