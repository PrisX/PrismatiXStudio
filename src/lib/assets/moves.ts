import type {AssetCategory} from "@/lib/story/catalog";
import type {CharacterInfo, ProjectManifest} from "@/lib/project/types";
import {useProject} from "@/lib/project/store";
import type {Library} from "./library";
import {moveMany} from "./host";
import {buildNameIndex, normalizeRoot, preferredName, type Lookup} from "./names";
import {applyRefEdits, encodeLike, type PortraitInfo, type StoryRef} from "./references";
import {useAssetTags} from "./tags";

// Renaming and moving files or folders without breaking the game: work out
// which Story names, character expressions, portrait layers and manifest
// entries point at what moves, and what each must say afterwards. A Story
// name is only rewritten when it would no longer reach the same file, and it
// keeps its style (short name stays short, a project path stays a path).

export interface Move {
  /** Project-relative. */
  from: string;
  to: string;
  directory: boolean;
}

export interface StoryEdit {
  line: number;
  start: number;
  end: number;
  raw: string;
  next: string;
  before: string;
  after: string;
}

export interface JsonEdit {
  /** Absolute path, after the move. */
  file: string;
  pairs: [string, string][];
  kind: "character" | "portrait";
}

export interface MovePlan {
  moves: Move[];
  /** Every file whose path changes: old rel -> new rel. */
  fileMap: Map<string, string>;
  manifest: ProjectManifest | null;
  manifestChanges: {key: string; before: string; after: string}[];
  /** Absolute Story path (after the move) -> edits. */
  storyEdits: Map<string, StoryEdit[]>;
  jsonEdits: JsonEdit[];
  /** UI code that names a moved path; not rewritten automatically. */
  uiWarnings: {file: string; literal: string}[];
  /** Destinations that already exist. */
  conflicts: string[];
  /** Story values to rewrite. */
  editCount: number;
}

export interface PlanInput {
  root: string;
  library: Library;
  manifest: ProjectManifest | null;
  refs: readonly StoryRef[];
  characters: readonly CharacterInfo[];
  portraits: ReadonlyMap<string, PortraitInfo>;
  literals: ReadonlyMap<string, readonly string[]>;
  moves: Move[];
}

export function pathMapper(moves: readonly Move[]) {
  const files = new Map<string, string>();
  const directories = moves.filter((move) => move.directory).sort((a, b) => b.from.length - a.from.length);
  for (const move of moves) if (!move.directory) files.set(move.from, move.to);
  return (rel: string): string => {
    const file = files.get(rel);
    if (file !== undefined) return file;
    for (const move of directories) {
      if (rel === move.from) return move.to;
      if (rel.startsWith(`${move.from}/`)) return `${move.to}${rel.slice(move.from.length)}`;
    }
    return rel;
  };
}

function mapStrings(value: unknown, map: (rel: string) => string, key: string, changes: MovePlan["manifestChanges"]): unknown {
  if (typeof value === "string") {
    const normalized = normalizeRoot(value);
    if (!normalized.includes("/") && !/\.[A-Za-z0-9]+$/u.test(normalized)) return value;
    const next = map(normalized);
    if (next === normalized) return value;
    changes.push({key, before: value, after: next});
    return next;
  }
  if (Array.isArray(value)) return value.map((item, index) => mapStrings(item, map, `${key}[${index}]`, changes));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, mapStrings(item, map, key ? `${key}.${name}` : name, changes)]));
  }
  return value;
}

export function planMoves(input: PlanInput): MovePlan {
  const {root, library, manifest, refs, characters, portraits, literals, moves} = input;
  const map = pathMapper(moves);
  const fileMap = new Map<string, string>();
  const nextFiles: string[] = [];
  for (const rel of library.allRel) {
    const next = map(rel);
    if (next !== rel) fileMap.set(rel, next);
    nextFiles.push(next);
  }
  const conflicts = moves.filter((move) => move.from.toLowerCase() !== move.to.toLowerCase() && (library.allRel.has(move.to) || library.folders.has(move.to))).map((move) => move.to);

  // The manifest: roots, includes, catalog sources and any setting that names a path.
  const manifestChanges: MovePlan["manifestChanges"] = [];
  let nextManifest: ProjectManifest | null = null;
  if (manifest) {
    const candidate = structuredClone(manifest);
    if (candidate.storyAssets) candidate.storyAssets = mapStrings(candidate.storyAssets, map, "storyAssets", manifestChanges) as ProjectManifest["storyAssets"];
    if (candidate.resourceIncludes) candidate.resourceIncludes = mapStrings(candidate.resourceIncludes, map, "resourceIncludes", manifestChanges) as string[];
    if (candidate.assets) {
      candidate.assets = candidate.assets.map((entry, index) => {
        const next = map(normalizeRoot(entry.source));
        if (next === normalizeRoot(entry.source)) return entry;
        manifestChanges.push({key: `assets[${index}].source`, before: entry.source, after: next});
        return {...entry, source: next};
      });
    }
    if (candidate.settings) candidate.settings = mapStrings(candidate.settings, map, "settings", manifestChanges) as Record<string, unknown>;
    if (candidate.distribution) candidate.distribution = mapStrings(candidate.distribution, map, "distribution", manifestChanges) as Record<string, unknown>;
    if (manifestChanges.length > 0) nextManifest = candidate;
  }

  // Story names: rewrite only those that would stop reaching their file.
  const nextIndex = buildNameIndex(nextManifest ?? manifest, nextFiles);
  const before = new Map<string, Lookup>();
  const after = new Map<string, Lookup>();
  const storyEdits = new Map<string, StoryEdit[]>();
  let editCount = 0;
  for (const ref of refs) {
    const key = `${ref.category ?? ""}\u0000${ref.written}`;
    let old = before.get(key);
    if (!old) {
      old = library.index.resolve(ref.category as AssetCategory | null, ref.written);
      before.set(key, old);
    }
    if (old.kind !== "resolved" || old.via === "catalog") continue;
    const target = map(old.rel);
    let now = after.get(key);
    if (!now) {
      now = nextIndex.resolve(ref.category as AssetCategory | null, ref.written);
      after.set(key, now);
    }
    if (now.kind === "resolved" && now.rel === target) continue;
    const name = preferredName(nextIndex, ref.category as AssetCategory | null, target, ref.written, old.via);
    if (name === ref.written) continue;
    const next = encodeLike(ref.raw, name);
    const file = `${root}/${map(ref.file.slice(root.length + 1))}`;
    const list = storyEdits.get(file) ?? [];
    list.push({
      line: ref.line, start: ref.start, end: ref.end, raw: ref.raw, next,
      before: ref.text,
      after: ref.text.replace(ref.raw, next),
    });
    storyEdits.set(file, list);
    editCount += 1;
  }

  // Characters and layered portraits name files by project path.
  const jsonEdits: JsonEdit[] = [];
  for (const character of characters) {
    const pairs: [string, string][] = [];
    for (const expression of character.doc?.expressions ?? []) {
      for (const value of [expression.assetPath, expression.facePath]) {
        if (typeof value !== "string") continue;
        const next = map(normalizeRoot(value));
        if (next !== normalizeRoot(value) && !pairs.some(([a]) => a === JSON.stringify(value))) pairs.push([JSON.stringify(value), JSON.stringify(next)]);
      }
    }
    if (pairs.length > 0) jsonEdits.push({file: `${root}/${map(character.path.slice(root.length + 1))}`, pairs, kind: "character"});
  }
  for (const [portrait, info] of portraits) {
    const pairs: [string, string][] = [];
    for (const layer of info.layers) {
      const next = map(layer.path);
      if (next !== layer.path && !pairs.some(([a]) => a === JSON.stringify(layer.path))) pairs.push([JSON.stringify(layer.path), JSON.stringify(next)]);
    }
    if (pairs.length > 0) jsonEdits.push({file: `${root}/${map(portrait)}`, pairs, kind: "portrait"});
  }

  const uiWarnings: MovePlan["uiWarnings"] = [];
  const movedStems = new Set([...fileMap.keys()].map((rel) => rel.replace(/\.[^./]+$/u, "")));
  for (const [file, list] of literals) {
    for (const literal of list) {
      if (map(literal) !== literal || movedStems.has(literal)) uiWarnings.push({file, literal});
    }
  }

  return {moves, fileMap, manifest: nextManifest, manifestChanges, storyEdits, jsonEdits, uiWarnings, conflicts, editCount};
}

export interface UndoRecord {
  moves: Move[];
  manifest: ProjectManifest | null;
  texts: Map<string, string>;
  tagMoves: Map<string, string>;
}

/** Applies Story edits to one file through the project store; returns the original text. */
export async function editStoryFile(path: string, edits: readonly StoryEdit[]): Promise<{original: string; applied: number; skipped: number}> {
  const store = useProject.getState();
  const original = await store.loadText(path);
  const result = applyRefEdits(original, edits);
  if (result.applied > 0) store.setText(path, result.text);
  return {original, applied: result.applied, skipped: result.skipped};
}

/** Performs the plan: files first, then the manifest, Story and JSON files. */
export async function applyMovePlan(plan: MovePlan, root: string): Promise<{undo: UndoRecord; skipped: number; failed: string[]}> {
  const store = useProject.getState();
  const results = await moveMany(plan.moves.map((move) => ({from: `${root}/${move.from}`, to: `${root}/${move.to}`})));
  const failed = results.filter((result) => result.error).map((result) => `${result.from}: ${result.error}`);
  const done = plan.moves.filter((_, index) => !results[index]?.error);
  if (failed.length > 0 && done.length === 0) return {undo: {moves: [], manifest: null, texts: new Map(), tagMoves: new Map()}, skipped: 0, failed};

  const undo: UndoRecord = {moves: done, manifest: null, texts: new Map(), tagMoves: new Map()};
  if (plan.manifest) {
    undo.manifest = store.manifest ? structuredClone(store.manifest) : null;
    await store.updateManifest(() => plan.manifest!);
  }
  let skipped = 0;
  for (const [file, edits] of plan.storyEdits) {
    try {
      const result = await editStoryFile(file, edits);
      if (result.applied > 0) undo.texts.set(file, result.original);
      skipped += result.skipped;
    } catch {
      skipped += edits.length;
    }
  }
  for (const edit of plan.jsonEdits) {
    try {
      const original = await useProject.getState().loadText(edit.file);
      let text = original;
      for (const [from, to] of edit.pairs) text = text.split(from).join(to);
      if (text !== original) {
        useProject.getState().setText(edit.file, text);
        undo.texts.set(edit.file, original);
      }
    } catch {
      skipped += 1;
    }
  }
  undo.tagMoves = new Map([...plan.fileMap].map(([from, to]) => [to, from]));
  await useAssetTags.getState().remap(plan.fileMap);
  await useProject.getState().saveAll();
  if (plan.jsonEdits.some((edit) => edit.kind === "character")) await useProject.getState().reload();
  else await useProject.getState().refreshFiles();
  return {undo, skipped, failed};
}

export async function undoMovePlan(undo: UndoRecord, root: string) {
  const store = useProject.getState();
  for (const [file, text] of undo.texts) store.setText(file, text);
  await store.saveAll();
  const reversed = [...undo.moves].reverse().map((move) => ({from: `${root}/${move.to}`, to: `${root}/${move.from}`}));
  await moveMany(reversed);
  if (undo.manifest) await store.updateManifest(() => undo.manifest!);
  await useAssetTags.getState().remap(undo.tagMoves);
  await useProject.getState().reload();
}
