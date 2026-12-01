import {toast} from "sonner";
import {showError} from "@/components/studio/error-toast";
import {create} from "zustand";
import {t} from "@/lib/i18n";
import {assets as messages} from "@/lib/i18n/messages/assets";
import {fs, shell} from "@/lib/host/bridge";
import {addFileAction, historyStep, undoLatest, untracked} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import type {ProjectManifest} from "@/lib/project/types";
import type {AssetCategory} from "@/lib/story/catalog";
import {catalogKinds, categoriesForKind, categoryForCatalogKind, type LibraryCategory, type MediaKind} from "@/lib/assets/classify";
import {restoreMany, trashMany} from "@/lib/assets/host";
import {defaultDestinations, type ImportSource} from "@/lib/assets/importer";
import {categoryContext, naturalCategory, type LibraryEntry} from "@/lib/assets/library";
import {applyMovePlan, planMoves, undoMovePlan, type Move, type MovePlan} from "@/lib/assets/moves";
import {normalizeRoot, storySnippet} from "@/lib/assets/names";
import {collectLiterals, collectPortraits, collectRefs, useAssetScan} from "@/lib/assets/scan";
import {useAssetTags} from "@/lib/assets/tags";
import type {AssetsModel} from "./data";
import {folderKey, folderOfKey, isFolderKey, useAssetsUi} from "./state";

// What the workspace does to files. Every change is a step of the Assets
// history (Ctrl+Z, or Undo on its toast); moves and renames keep the game's
// references working. Deleted files go to the project trash, so undo brings
// them back.

export const assetsHistory = "assets";

const undoAction = (label: string) => ({label: t(messages, "action.undo"), onClick: () => undoLatest(assetsHistory, label)});

export interface ImportRequest {
  files: {rel: string; size: number; source: ImportSource}[];
  /** Dropped paths still to expand (desktop). */
  paths?: string[];
  targetFolder?: string;
  /**
   * Called with the absolute paths written once the import finishes; the
   * dialog then closes itself (a workspace that asked for the import uses them).
   */
  onImported?: (paths: string[]) => void;
}

interface DialogState {
  importRequest: ImportRequest | null;
  rename: {key: string} | null;
  move: {plan: MovePlan; label: string} | null;
  roots: boolean;
  remove: {keys: string[]} | null;
  newFolder: {parent: string} | null;
  moveTo: {keys: string[]} | null;
  /**
   * An extension's importer (`<extension>:<id>`) the user chose from the import
   * menu; `picked` skips the picker (a folder or files already chosen).
   */
  extensionImport: {importer: string; picked?: {directory: string} | {files: string[]}} | null;
  set(partial: Partial<Omit<DialogState, "set">>): void;
}

export const useAssetDialogs = create<DialogState>((set) => ({
  importRequest: null,
  rename: null,
  move: null,
  roots: false,
  remove: null,
  newFolder: null,
  moveTo: null,
  extensionImport: null,
  set: (partial) => set(partial),
}));

export function relOf(model: AssetsModel, key: string): string {
  return isFolderKey(key) ? folderOfKey(key) : key.slice(model.root.length + 1);
}

export function absOf(model: AssetsModel, key: string): string {
  return isFolderKey(key) ? `${model.root}/${folderOfKey(key)}` : key;
}

export function snippetFor(model: AssetsModel, entry: LibraryEntry): string {
  if (!entry.storyCategory) return JSON.stringify(entry.rel);
  const name = model.library.index.shortName(entry.storyCategory as AssetCategory, entry.rel);
  return storySnippet(entry.storyCategory, name);
}

export async function copyText(text: string, label?: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(label ?? t(messages, "toast.copied"), {description: text.length > 80 ? `${text.slice(0, 80)}…` : text});
  } catch {
    toast.error(t(messages, "toast.copyFailed"));
  }
}

export function scanInputs() {
  const scan = useAssetScan.getState();
  return {refs: collectRefs(scan), portraits: collectPortraits(scan), literals: collectLiterals(scan)};
}

export function planFor(model: AssetsModel, moves: Move[]): MovePlan {
  const project = useProject.getState();
  return planMoves({root: model.root, library: model.library, manifest: project.manifest, characters: project.characters, moves, ...scanInputs()});
}

/** A plan that changes nothing outside the moved files needs no review. */
export function planNeedsReview(plan: MovePlan): boolean {
  return plan.editCount > 0 || plan.jsonEdits.length > 0 || plan.manifestChanges.length > 0 || plan.uiWarnings.length > 0 || plan.conflicts.length > 0;
}

export async function performPlan(model: AssetsModel, plan: MovePlan, label: string) {
  const root = model.root;
  try {
    const {undo, skipped, failed} = await historyStep(assetsHistory, label, async () => {
      // The move plan undoes itself (files, references, manifest, tags) as one action.
      const outcome = await untracked(() => applyMovePlan(plan, root));
      let record = outcome.undo;
      if (record.moves.length > 0) addFileAction({
        undo: () => undoMovePlan(record, root).then(() => void useAssetScan.getState().scan()),
        redo: async () => {
          record = (await applyMovePlan(plan, root)).undo;
          void useAssetScan.getState().scan();
        },
      });
      return outcome;
    });
    if (failed.length > 0) toast.error(t(messages, "toast.moveFailed", {count: failed.length}), {description: failed.slice(0, 3).join("\n")});
    if (undo.moves.length === 0) return;
    const ui = useAssetsUi.getState();
    // Keep the moved files selected.
    const map = new Map(plan.moves.map((move) => [move.from, move.to]));
    const nextKeys = [...ui.selected].map((key) => {
      const rel = relOf(model, key);
      const next = map.get(rel);
      if (next === undefined) return key;
      return isFolderKey(key) ? folderKey(next) : `${root}/${next}`;
    });
    ui.select(nextKeys, {scroll: true});
    const references = plan.editCount + plan.jsonEdits.length;
    toast.success(label, {
      description: references > 0 ? t(messages, "toast.referencesUpdated", {count: references}) + (skipped > 0 ? ` · ${t(messages, "toast.referencesSkipped", {count: skipped})}` : "") : undefined,
      action: undoAction(label),
      duration: 8000,
    });
    void useAssetScan.getState().scan();
  } catch (error) {
    showError(t(messages, "toast.moveFailed", {count: plan.moves.length}), error);
  }
}

/** Moves files or folders; asks for review when references change. */
export async function moveKeys(model: AssetsModel, keys: string[], targetFolder: string) {
  const moves: Move[] = [];
  for (const key of keys) {
    const rel = relOf(model, key);
    const name = rel.slice(rel.lastIndexOf("/") + 1);
    const to = targetFolder ? `${targetFolder}/${name}` : name;
    if (to === rel) continue;
    if (isFolderKey(key) && (targetFolder === rel || targetFolder.startsWith(`${rel}/`))) continue;
    moves.push({from: rel, to, directory: isFolderKey(key)});
  }
  if (moves.length === 0) return;
  const plan = planFor(model, moves);
  const label = t(messages, "toast.moved", {count: moves.length, folder: targetFolder || "/"});
  if (planNeedsReview(plan)) useAssetDialogs.getState().set({move: {plan, label}});
  else await performPlan(model, plan, label);
}

export async function trashKeys(model: AssetsModel, keys: string[]) {
  const root = model.root;
  const paths = keys.map((key) => absOf(model, key));
  const results = await trashMany(paths, root);
  let trashed = results.filter((result) => result.trashed).map((result) => ({trashed: result.trashed!, original: result.path}));
  const failed = results.filter((result) => result.error);
  useAssetsUi.getState().select([]);
  await useProject.getState().refreshFiles();
  if (failed.length > 0) toast.error(t(messages, "toast.deleteFailed", {count: failed.length}), {description: failed[0]?.error});
  if (trashed.length === 0) return;
  const label = t(messages, "toast.deleted", {count: trashed.length});
  addFileAction({
    undo: async () => {
      await restoreMany(trashed);
      await useProject.getState().refreshFiles();
      useAssetsUi.getState().select(trashed.map((item) => (isFolderKey(keys[0] ?? "") && keys.length === 1 ? folderKey(item.original.slice(root.length + 1)) : item.original)));
      void useAssetScan.getState().scan();
    },
    redo: async () => {
      const again = await trashMany(trashed.map((item) => item.original), root);
      trashed = again.filter((result) => result.trashed).map((result) => ({trashed: result.trashed!, original: result.path}));
      useAssetsUi.getState().select([]);
      void useAssetScan.getState().scan();
    },
  }, {scope: assetsHistory, label});
  toast(label, {description: t(messages, "toast.deletedHint"), action: undoAction(label), duration: 10000});
  void useAssetScan.getState().scan();
}

/** Deletes, asking first when something still uses the files. */
export function requestDelete(model: AssetsModel, keys: string[]) {
  if (keys.length === 0) return;
  const used = keys.some((key) => {
    if (isFolderKey(key)) {
      const prefix = `${folderOfKey(key)}/`;
      return model.library.entries.some((entry) => entry.rel.startsWith(prefix) && (model.usage?.byRel.get(entry.rel)?.length ?? 0) > 0);
    }
    return (model.usage?.byRel.get(relOf(model, key))?.length ?? 0) > 0;
  });
  if (used || keys.length > 20 || keys.some(isFolderKey)) useAssetDialogs.getState().set({remove: {keys}});
  else void trashKeys(model, keys);
}

export async function duplicateKeys(model: AssetsModel, keys: string[]) {
  const created: string[] = [];
  for (const key of keys.filter((item) => !isFolderKey(item))) {
    const extension = /\.[^./]+$/u.exec(key)?.[0] ?? "";
    const stem = key.slice(0, key.length - extension.length);
    try {
      created.push((await fs.copy(key, `${stem}-copy${extension}`)).path);
    } catch (error) {
      showError(null, error);
    }
  }
  if (created.length === 0) return;
  await useProject.getState().refreshFiles();
  useAssetsUi.getState().select(created, {scroll: true});
  const label = t(messages, "toast.duplicated", {count: created.length});
  addFileAction(trashedFiles(created, model.root), {scope: assetsHistory, label});
  toast.success(label, {action: undoAction(label)});
}

/** Undo for files an action created: they go to the project trash, and come back on redo. */
export function trashedFiles(paths: string[], root: string) {
  let trashed: {trashed: string; original: string}[] = [];
  return {
    undo: async () => {
      const results = await trashMany(paths, root);
      trashed = results.filter((result) => result.trashed).map((result) => ({trashed: result.trashed!, original: result.path}));
      useAssetsUi.getState().select([]);
      void useAssetScan.getState().scan();
    },
    redo: async () => {
      await restoreMany(trashed);
      void useAssetScan.getState().scan();
    },
  };
}

export async function createFolder(model: AssetsModel, parent: string, name: string) {
  const rel = [parent, name.trim()].filter(Boolean).join("/");
  const path = `${model.root}/${rel}`;
  await fs.mkdir(path);
  let trashed: string | null = null;
  addFileAction({
    undo: async () => {
      trashed = (await fs.trash(path, model.root)).trashed;
    },
    redo: async () => {
      if (trashed) await fs.restore(trashed, path);
      else await fs.mkdir(path);
    },
  }, {scope: assetsHistory, label: t(messages, "history.newFolder", {name: rel})});
  await useProject.getState().refreshFiles();
  const ui = useAssetsUi.getState();
  ui.expandTo(rel);
  ui.select([folderKey(rel)], {scroll: true});
  return rel;
}

export function revealKey(model: AssetsModel, key: string) {
  void shell.reveal(absOf(model, key));
}

export async function addToCatalog(model: AssetsModel, entries: LibraryEntry[], kind?: string) {
  const fresh = entries.filter((entry) => !model.catalog.has(entry.rel));
  if (fresh.length === 0) return;
  const label = t(messages, "toast.cataloged", {count: fresh.length});
  await historyStep(assetsHistory, label, () => useProject.getState().updateManifest((manifest) => ({
    ...manifest,
    assets: [
      ...(manifest.assets ?? []),
      ...fresh.map((entry) => ({
        id: crypto.randomUUID(),
        name: entry.name.replace(/\.[^.]+$/u, ""),
        kind: kind ?? catalogKinds[entry.category as LibraryCategory],
        source: entry.rel,
      })),
    ],
  })));
  toast.success(label, {action: undoAction(label)});
}

export async function removeFromCatalog(rels: string[]) {
  const set = new Set(rels);
  await historyStep(assetsHistory, t(messages, "catalog.remove"), () => useProject.getState().updateManifest((manifest) => ({
    ...manifest,
    assets: (manifest.assets ?? []).filter((entry) => !set.has(entry.source.replaceAll("\\", "/").replace(/^\.\//u, ""))),
  })));
}

export async function updateCatalogEntry(index: number, fields: {name?: string; kind?: string}) {
  await historyStep(assetsHistory, t(messages, "inspector.catalog"), () => useProject.getState().updateManifest((manifest) => {
    const assets = [...(manifest.assets ?? [])];
    const current = assets[index];
    if (!current) return manifest;
    assets[index] = {...current, ...fields};
    return {...manifest, assets};
  }));
}

/**
 * Files the author filed under `category` by hand. A choice the project
 * already implies (folder, Story root, catalog kind) is cleared rather than
 * kept, so moving the file later lets the folder speak again.
 */
export async function recordChosenCategories(files: {rel: string; kind: MediaKind; owner?: string; category: LibraryCategory}[], manifest: ProjectManifest | null) {
  const context = categoryContext(manifest);
  const changes = new Map<string, LibraryCategory | null>();
  for (const file of files) {
    if (!categoriesForKind(file.kind).includes(file.category)) continue;
    changes.set(file.rel, naturalCategory(file, context).category === file.category ? null : file.category);
  }
  await useAssetTags.getState().setCategories(changes);
}

// Kinds a character expression may point at (the SDK refuses others with PXBUILD1068).
const expressionKinds: Partial<Record<LibraryCategory, string>> = {sprite: "character", bg: "cg", ui: "uiImage"};

/** The catalog kind for `category`, staying a kind expressions accept when it was one. */
function catalogKindFor(current: string | undefined, category: LibraryCategory): string {
  if (current && ["character", "cg", "uiImage"].includes(current)) return expressionKinds[category] ?? current;
  return catalogKinds[category];
}

/**
 * Changes the category of files, as one undo step: the choice is kept in the
 * Studio's assets.json, and a cataloged file's `kind` follows it in
 * prismatix.json. Files stay where they are, so every reference keeps working.
 */
export async function changeCategory(entries: LibraryEntry[], category: LibraryCategory) {
  const targets = entries.filter((entry) => entry.category !== category && categoriesForKind(entry.kind).includes(category));
  if (targets.length === 0) return;
  const label = t(messages, "toast.categoryChanged", {count: targets.length, category: t(messages, `category.${category}`)});
  await historyStep(assetsHistory, label, async () => {
    const project = useProject.getState();
    let manifest = project.manifest;
    // A catalog kind that names a category is updated; `license` and the like are left alone.
    const rels = new Set(targets.map((entry) => entry.rel));
    const assets = manifest?.assets ?? [];
    const stale = (asset: (typeof assets)[number]) => {
      const named = categoryForCatalogKind(asset.kind);
      return rels.has(normalizeRoot(asset.source)) && named !== undefined && named !== category;
    };
    if (manifest && assets.some(stale)) {
      manifest = {...manifest, assets: assets.map((asset) => (stale(asset) ? {...asset, kind: catalogKindFor(asset.kind, category)} : asset))};
      const next = manifest;
      await project.updateManifest(() => next);
    }
    await recordChosenCategories(targets.map((entry) => ({rel: entry.rel, kind: entry.kind, owner: entry.owner, category})), manifest);
  });
  toast.success(label, {action: undoAction(label)});
}

/** Lets the project decide the category again (one undo step). */
export async function resetCategory(entries: LibraryEntry[]) {
  const chosen = entries.filter((entry) => entry.chosen);
  if (chosen.length === 0) return;
  await historyStep(assetsHistory, t(messages, "category.reset"), () => useAssetTags.getState().setCategories(new Map(chosen.map((entry) => [entry.rel, null]))));
}

/** Where files of `category` go so their folder implies it, when moving there would. */
export function categoryFolder(model: AssetsModel, manifest: ProjectManifest | null, entries: LibraryEntry[], category: LibraryCategory) {
  const folder = normalizeRoot(defaultDestinations(manifest, model.library)[category]);
  const context = categoryContext(manifest);
  const movable = entries.filter((entry) => entry.dir !== folder && naturalCategory({rel: `${folder}/${entry.name}`, kind: entry.kind, owner: entry.owner}, context).category === category);
  return {folder, movable};
}

/** Adds a folder as a Story search root for a category (appended: earlier roots keep winning). */
export async function addStoryRoot(category: AssetCategory, folder: string) {
  const label = t(messages, "toast.rootAdded", {folder, category});
  await historyStep(assetsHistory, label, () => useProject.getState().updateManifest((manifest) => {
    const storyAssets = {...(manifest.storyAssets ?? {})} as Record<string, string[]>;
    const list = [...(storyAssets[category] ?? [])];
    if (!list.includes(folder)) list.push(folder);
    storyAssets[category] = list;
    return {...manifest, storyAssets};
  }));
  toast.success(label, {action: undoAction(label)});
}

export async function toggleInclude(folder: string, include: boolean) {
  await historyStep(assetsHistory, t(messages, "folder.include"), () => useProject.getState().updateManifest((manifest) => {
    const list = (manifest.resourceIncludes ?? []).filter((item) => item.replace(/\/+$/u, "") !== folder);
    if (include) list.push(folder);
    const next: ProjectManifest = {...manifest, resourceIncludes: list};
    if (list.length === 0) delete next.resourceIncludes;
    return next;
  }));
}

export function addTag(model: AssetsModel, keys: string[], tag: string) {
  void useAssetTags.getState().addTag(keys.filter((key) => !isFolderKey(key)).map((key) => relOf(model, key)), tag);
}
