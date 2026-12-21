import {toast} from "sonner";
import {prevailingEndingOf, withEnding} from "@/lib/story/line-endings";
import {cli, fs} from "@/lib/host/bridge";
import {t} from "@/lib/i18n";
import {flowMessages, type FlowKey} from "@/lib/i18n/messages/flow";
import {useNav} from "@/lib/nav";
import {currentText, historyStep, recordDiskChange, undoLatest} from "@/lib/project/history";
import {basename, useProject} from "@/lib/project/store";
import type {SceneInfo, StoryIndexDocument} from "@/lib/project/types";
import {usePlay} from "@/lib/play";
import type {GraphEdge} from "@/lib/flow/graph";
import {
  addChapter, addSceneEntry, applyOutline, createIndex, moveScene, removeChapter, renameChapter, setEntryScene,
  setSceneTitle, slugify, uniqueId,
} from "@/lib/flow/index-edit";
import {
  addConnection, addLabel, appendToSection, edgeSignature, findEdge, removeEdge, updateEdge,
  type ConnectionRequest, type EdgeChanges, type TargetSpec,
} from "@/lib/flow/story-edit";
import {splitStory} from "@/lib/flow/split";
import {deleteScene} from "@/lib/project/scenes";
import {codeRuns} from "@/lib/project/trust";
import {analyzeStory} from "@/lib/story/analyze";
import {parseStoryText} from "@/lib/story/parse";

// Everything Flow writes. Story edits go through the project store (autosave)
// and touch every language's copy of a scene; index edits rewrite
// story.pxindex; new scenes come from the CLI. Each edit is one step of the
// Flow history (Ctrl+Z), and its toast offers Undo too.

export const flowHistory = "flow";

const tr = (key: FlowKey, values?: Record<string, string | number>) => t(flowMessages, key, values);

function project() {
  return useProject.getState();
}

function scene(id: string): SceneInfo {
  const found = project().scenes.find((item) => item.id === id);
  if (!found) throw new Error(`Unknown scene ${id}`);
  return found;
}

function defaultLocale(): string {
  const state = project();
  return state.manifest?.defaultLocale ?? state.locales[0] ?? "zh-TW";
}

/** The scene's Story files: the one Flow shows first, then the other languages. */
function sourcesOf(info: SceneInfo): {locale: string; path: string; primary: boolean}[] {
  const primaryLocale = Object.entries(info.sources).find(([, path]) => path === info.path)?.[0] ?? defaultLocale();
  const result = [{locale: primaryLocale, path: info.path, primary: true}];
  for (const [locale, path] of Object.entries(info.sources)) if (path !== info.path) result.push({locale, path, primary: false});
  return result;
}

interface Change {
  path: string;
  before: string;
  after: string;
}

/** The toast of an edit, with Undo while it is still the latest step. */
function done(message: string) {
  toast(message, {action: {label: tr("toast.undo"), onClick: () => undoLatest(flowHistory, message)}});
}

function commit(changes: Change[], message: string, skipped: string[] = [], quiet = false) {
  const state = project();
  if (changes.length > 0) {
    void historyStep(flowHistory, message, () => {
      for (const change of changes) state.setText(change.path, change.after);
    });
    if (!quiet) done(message);
  }
  if (skipped.length > 0) toast.warning(tr("toast.localeSkipped", {locales: skipped.join(", ")}));
}

function fail(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  toast.error(tr("toast.failed", {message}));
}

type TextEdit = (text: string, source: {locale: string; primary: boolean; primaryBefore: string}) => string | null;

/**
 * Runs `edit` over every language's copy of a scene; null means "cannot apply
 * here". `quiet`: no toast (the edit is part of a larger step with its own).
 */
async function editScene(sceneId: string, edit: TextEdit, message: (file: string) => string, quiet = false): Promise<boolean> {
  try {
    const info = scene(sceneId);
    const sources = sourcesOf(info);
    const changes: Change[] = [];
    const skipped: string[] = [];
    const primaryBefore = await project().loadText(info.path);
    for (const source of sources) {
      let before: string;
      try {
        before = source.primary ? primaryBefore : await project().loadText(source.path);
      } catch {
        skipped.push(source.locale);
        continue;
      }
      let after: string | null;
      try {
        after = edit(before, {locale: source.locale, primary: source.primary, primaryBefore});
      } catch (error) {
        if (source.primary) throw error;
        after = null;
      }
      if (after === null) {
        if (source.primary) return false;
        skipped.push(source.locale);
        continue;
      }
      if (after !== before) changes.push({path: source.path, before, after});
    }
    commit(changes, message(basename(info.path)), skipped, quiet);
    return true;
  } catch (error) {
    fail(error);
    return false;
  }
}

function hasLabel(text: string, label: string): boolean {
  return text.split(/\r?\n/u).some((line) => line.trim() === `*${label}`);
}

// Story edits ---------------------------------------------------------------------

export function connect(request: ConnectionRequest, names: {from: string; to: string}, options: {quiet?: boolean} = {}) {
  return editScene(request.sourceScene, (text, source) => {
    if (!source.primary && typeof request.section === "string" && !hasLabel(text, request.section)) return null;
    return addConnection(text, request).text;
  }, () => tr("connect.done", names), options.quiet);
}

export function editEdge(edge: GraphEdge, changes: EdgeChanges) {
  return editScene(edge.sceneId, (text, source) => {
    if (source.primary) return updateEdge(text, edge.ordinal, edge.sceneId, changes);
    const signature = edgeSignature(source.primaryBefore, edge.ordinal);
    const ordinal = signature ? findEdge(text, signature) : -1;
    if (ordinal < 0) return null;
    const {text: _text, ...structural} = changes;
    return Object.keys(structural).length > 0 ? updateEdge(text, ordinal, edge.sceneId, structural) : text;
  }, (file) => tr("toast.edited", {file}));
}

export function deleteEdge(edge: GraphEdge) {
  return editScene(edge.sceneId, (text, source) => {
    if (source.primary) return removeEdge(text, edge.ordinal);
    const signature = edgeSignature(source.primaryBefore, edge.ordinal);
    const ordinal = signature ? findEdge(text, signature) : -1;
    return ordinal < 0 ? null : removeEdge(text, ordinal);
  }, () => tr("edge.deleted"));
}

export function appendLines(sceneId: string, section: string | null | undefined, lines: string[]) {
  return editScene(sceneId, (text) => appendToSection(text, section, lines).text, (file) => tr("toast.edited", {file}));
}

export function addLabelTo(sceneId: string, label: string) {
  return editScene(sceneId, (text) => (hasLabel(text, label) ? text : addLabel(text, label).text), (file) => tr("toast.edited", {file}));
}

// Story index ---------------------------------------------------------------------

export function indexPath(): string {
  const state = project();
  return state.abs(state.manifest?.storyIndex ?? "Story/story.pxindex");
}

async function writeIndex(next: StoryIndexDocument, label: string, quiet: boolean) {
  const state = project();
  if (!state.storyIndex) {
    toast.error(tr("toast.indexReadOnly"));
    return;
  }
  await historyStep(flowHistory, label, () => state.writeJson(indexPath(), next));
  if (!quiet) done(label);
}

/** `message` is the toast; a null message changes quietly (the label still names the undo step). */
function withIndex(update: (index: StoryIndexDocument) => StoryIndexDocument, message: string | null, label = message ?? ""): Promise<boolean> {
  const index = project().storyIndex;
  if (!index) {
    toast.error(tr("toast.indexReadOnly"));
    return Promise.resolve(false);
  }
  try {
    return writeIndex(update(index), label, message === null).then(() => true, (error) => {
      fail(error);
      return false;
    });
  } catch (error) {
    fail(error);
    return Promise.resolve(false);
  }
}

export function setEntry(sceneId: string) {
  return withIndex((index) => setEntryScene(index, sceneId), tr("toast.entry", {scene: sceneId}));
}

export function renameChapterTitle(chapterId: string, title: string) {
  return withIndex((index) => renameChapter(index, chapterId, title), tr("chapter.renamed"));
}

export function deleteChapter(chapterId: string) {
  return withIndex((index) => removeChapter(index, chapterId), null, tr("history.chapterDeleted"));
}

export function retitleScene(sceneId: string, title: string) {
  return withIndex((index) => setSceneTitle(index, sceneId, title), null, tr("history.sceneRetitled", {scene: sceneId}));
}

export function moveSceneTo(sceneId: string, chapterId: string | null, position: number | undefined, chapterTitle: string) {
  return withIndex((index) => moveScene(index, sceneId, chapterId, position), tr("toast.moved", {scene: sceneId, chapter: chapterTitle}));
}

/** Several scenes into one chapter (in reading order, at `position` or its end), as one step. */
export function moveScenesTo(sceneIds: readonly string[], chapterId: string | null, chapterTitle: string, position?: number) {
  if (sceneIds.length === 1) return moveSceneTo(sceneIds[0]!, chapterId, position, chapterTitle);
  const order = project().scenes.map((item) => item.id);
  const sorted = [...sceneIds].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return withIndex(
    (index) => sorted.reduce((next, id, at) => moveScene(next, id, chapterId, position === undefined ? undefined : position + at), index),
    tr("toast.movedMany", {count: sorted.length, chapter: chapterTitle}),
  );
}

export function reorder(outline: {id: string; scenes: string[]}[]) {
  return withIndex((index) => applyOutline(index, outline), tr("toast.reordered"));
}

export function createChapter(chapter: {id: string; title: string}, after?: string) {
  return withIndex((index) => addChapter(index, chapter, after), tr("dialog.newChapter.created", {title: chapter.title}));
}

/**
 * The story index `add scene` starts from a project with a single Story
 * (engine packages/cli/src/scaffold.ts singleStoryIndex); null without one.
 */
export function singleStoryIndex(chapter: string | null): StoryIndexDocument | null {
  const state = project();
  const story = state.scenes.length === 1 && !state.storyIndex ? state.scenes[0] : undefined;
  if (!story?.path) return null;
  const manifest = state.manifest ?? {};
  const entryStory = (manifest as {entry?: {story?: unknown}}).entry?.story;
  const entry = typeof entryStory === "string" ? entryStory : "main";
  const locale = manifest.defaultLocale ?? "zh-TW";
  const name = manifest.name ?? "PrismatiX Game";
  return {
    format: "PrismatiXStoryIndex", schemaRevision: 1, id: "main", entryScene: entry,
    chapters: [{id: chapter ?? "main", title: chapter ?? name, scenes: [entry]}],
    scenes: [{id: entry, sources: {[locale]: state.rel(story.path)}}],
  } as unknown as StoryIndexDocument;
}

/**
 * `add scene` through the CLI (or by hand for project.pxproject projects), then
 * placed after `after`. `quiet`: no toast (part of a larger step).
 */
export async function createScene(options: {
  id: string; title: string; chapterId: string | null; after?: string | null; quiet?: boolean;
}): Promise<boolean> {
  const state = project();
  const root = state.root;
  // A project with one Story and no index yet gets one, as `add scene` makes it.
  const index = state.storyIndex ?? (root ? singleStoryIndex(options.chapterId) : null);
  if (!root || !index) {
    toast.error(tr("toast.indexReadOnly"));
    return false;
  }
  const chapterId = options.chapterId ?? index.chapters.at(-1)?.id ?? "chapter-1";
  try {
    await historyStep(flowHistory, tr("dialog.newScene.created", {id: options.id}), async () => {
      // A project that is not trusted runs no CLI (lib/project/trust.ts): its new scene is written here, as `add scene` would.
      if (state.manifestKind === "prismatix.json" && codeRuns()) {
        // The CLI writes the files itself: note what they were, then what it made of them.
        await state.saveAll();
        const indexBefore = await currentText(indexPath());
        const manifestBefore = state.manifestPath ? await currentText(state.manifestPath) : null;
        const existing = new Set(state.files.map((file) => file.path));
        const args = ["add", "scene", options.id, "--project", root, "--chapter", chapterId];
        if (options.title.trim()) args.push("--title", options.title.trim());
        const result = await cli.exec(args, {projectRoot: root, timeoutMs: 60_000});
        if (result.code !== 0) {
          const record = result.records.find((item) => item.severity === "error" && item.message);
          throw new Error(record?.message ?? (result.stderr.trim() || result.stdout.trim() || `add scene exited with ${result.code}`));
        }
        await state.reload();
        await recordDiskChange(indexPath(), indexBefore);
        if (state.manifestPath) await recordDiskChange(state.manifestPath, manifestBefore);
        for (const file of project().files)
          if (file.kind === "file" && !existing.has(file.path) && basename(file.path).startsWith(`${options.id}.`)) await recordDiskChange(file.path, null);
      } else {
        // Mirror `add scene` (engine packages/cli/src/scaffold.ts): a source per supported locale, else the default one.
        const supported = (state.manifest?.supportedLocales ?? []).filter((locale): locale is string => typeof locale === "string");
        const locales = supported.length > 0 ? supported : state.manifest?.defaultLocale ? [state.manifest.defaultLocale] : state.locales.length > 0 ? state.locales : [defaultLocale()];
        const sources: Record<string, string> = {};
        for (const locale of locales) {
          const source = `Story/${locale}/${options.id}.pxstory`;
          if ((await fs.stat(state.abs(source))).exists) throw new Error(`${source} already exists`);
          sources[locale] = source;
        }
        // The line ending most of the project's scenes use.
        const eol = prevailingEndingOf(Object.entries(state.documents).filter(([path]) => path.endsWith(".pxstory")).map(([, item]) => item.text));
        for (const source of Object.values(sources)) {
          await fs.write(state.abs(source), withEnding(`*top\n; ${options.title.trim() || options.id}\n[jump scene=next]\n`, eol));
          await recordDiskChange(state.abs(source), null);
        }
        await state.writeJson(indexPath(), addSceneEntry(index, {id: options.id, title: options.title.trim() || undefined, sources}, chapterId));
      }
      await state.reload();
      const after = options.after;
      const current = project().storyIndex;
      if (after && current) {
        const chapter = current.chapters.find((item) => item.id === chapterId);
        const at = chapter?.scenes.indexOf(after) ?? -1;
        if (chapter && at >= 0 && chapter.scenes.indexOf(options.id) !== at + 1)
          await state.writeJson(indexPath(), moveScene(current, options.id, chapterId, at + 1));
      }
    });
    if (!options.quiet) toast(tr("dialog.newScene.created", {id: options.id}));
    return true;
  } catch (error) {
    fail(error);
    return false;
  }
}

/**
 * A new scene that the scene `from` jumps to (a connection dropped on the
 * empty canvas): creating it and writing the jump are one step.
 */
export async function createConnectedScene(
  options: {id: string; title: string; chapterId: string | null; after?: string | null},
  from: {sceneId: string; section?: string | null},
): Promise<boolean> {
  const label = tr("dialog.newScene.created", {id: options.id});
  const created = await historyStep(flowHistory, label, async () => {
    if (!(await createScene({...options, quiet: true}))) return false;
    await connect(
      {kind: "jump", sourceScene: from.sceneId, section: from.section, target: {scene: options.id, label: null}},
      {from: from.sceneId, to: options.id},
      {quiet: true},
    );
    return true;
  });
  if (created) done(label);
  return created;
}

/**
 * A new chapter with its first scene (so it has a frame where it was asked
 * for), optionally reached by a jump from `from`: one step.
 */
export async function createChapterWithScene(
  chapter: {id: string; title: string},
  first: {id: string; title: string},
  from?: {sceneId: string; section?: string | null},
): Promise<boolean> {
  const label = tr("dialog.newChapter.created", {title: chapter.title});
  try {
    const created = await historyStep(flowHistory, label, async () => {
      const index = project().storyIndex;
      if (!index) throw new Error(tr("toast.indexReadOnly"));
      await project().writeJson(indexPath(), addChapter(index, chapter));
      // createScene reads the index from the store (and the CLI from disk).
      await project().reload();
      if (!(await createScene({...first, chapterId: chapter.id, quiet: true}))) return false;
      if (from) {
        await connect(
          {kind: "jump", sourceScene: from.sceneId, section: from.section, target: {scene: first.id, label: null}},
          {from: from.sceneId, to: first.id},
          {quiet: true},
        );
      }
      return true;
    });
    if (created) done(label);
    return created;
  } catch (error) {
    fail(error);
    return false;
  }
}

/**
 * `*label` at the end of a Story (every language's copy), optionally reached
 * by a jump from the section `from` of the same Story: one step.
 */
export function createLabel(sceneId: string, label: string, from?: {section: string | null}) {
  return editScene(sceneId, (text, source) => {
    if (hasLabel(text, label)) return source.primary ? null : text;
    let next = addLabel(text, label).text;
    if (from && (source.primary || from.section === null || hasLabel(text, from.section)))
      next = addConnection(next, {kind: "jump", sourceScene: sceneId, section: from.section, target: {scene: null, label}}).text;
    return next;
  }, () => tr("search.labelCreated", {label}));
}

/** The `; @prismatix-ids` line: it promises a sidecar of save ids that a copy does not have. */
function withoutIdMarker(text: string): string {
  return text.split(/(?<=\n)/u).filter((line) => !/^\s*;\s*@prismatix-ids\b/u.test(line)).join("");
}

/** The ids duplicateScenes gives the copies of `sceneIds`, in order (so the canvas can place them first). */
export function copyIdsFor(sceneIds: readonly string[]): string[] {
  const taken = project().scenes.map((item) => item.id);
  return sceneIds.map((id) => {
    const next = uniqueId(`${id}-copy`, taken);
    taken.push(next);
    return next;
  });
}

/**
 * Copies of scenes (title "… copy", id "…-copy"), each right after its
 * original in the same chapter, with every language's Story text. One step.
 * Returns the new ids in the order of `sceneIds`.
 */
export async function duplicateScenes(sceneIds: readonly string[]): Promise<string[]> {
  const state = project();
  if (!state.storyIndex) {
    toast.error(tr("toast.indexReadOnly"));
    return [];
  }
  const made: string[] = [];
  const ids = copyIdsFor(sceneIds);
  const label = sceneIds.length === 1 ? tr("duplicate.done", {scene: sceneIds[0]!}) : tr("duplicate.doneMany", {count: sceneIds.length});
  try {
    await state.saveAll();
    await historyStep(flowHistory, label, async () => {
      for (const [at, id] of sceneIds.entries()) {
        const info = scene(id);
        const texts = new Map<string, string>();
        for (const source of sourcesOf(info)) texts.set(source.locale, await project().loadText(source.path).catch(() => ""));
        const newId = ids[at]!;
        if (!(await createScene({id: newId, title: tr("duplicate.title", {title: info.title}), chapterId: info.chapterId, after: id, quiet: true}))) break;
        const fresh = project();
        const copy = fresh.scenes.find((item) => item.id === newId);
        if (!copy) break;
        for (const [locale, text] of texts) {
          const path = copy.sources[locale];
          if (!path) continue;
          // A copy keeps the marker only when `add scene` gave it a sidecar of its own.
          const created = await fresh.loadText(path).catch(() => "");
          fresh.setText(path, created.includes("@prismatix-ids") ? text : withoutIdMarker(text));
        }
        made.push(newId);
      }
    });
  } catch (error) {
    fail(error);
  }
  if (made.length > 0) done(label);
  return made;
}

/** Deletes several scenes as one step (each as the Delete scene dialog would). */
export async function deleteScenes(sceneIds: readonly string[]): Promise<boolean> {
  const label = tr("toast.deletedMany", {count: sceneIds.length});
  try {
    await historyStep(flowHistory, label, async () => {
      for (const id of sceneIds) await deleteScene(id, flowHistory);
    });
    done(label);
    return true;
  } catch (error) {
    fail(error);
    return false;
  }
}

/**
 * Puts a Story file the game does not contain into the story index, so the
 * game plays it (lib/project/scene-reach.ts "notInGame"): a scene named after
 * the file, in the last chapter. A project without an index gets one first,
 * around its main Story, as `add scene` makes it. One undo step.
 */
export async function addFileToGame(path: string): Promise<string | null> {
  const state = project();
  if (!state.root) return null;
  const rel = state.rel(path);
  const name = basename(path).replace(/\.pxstory$/iu, "");
  let index = state.storyIndex ?? singleStoryIndex(null);
  const taken = [...new Set([...state.scenes.map((item) => item.id), ...(index?.scenes.map((item) => item.id) ?? [])])];
  const id = uniqueId(slugify(name, "scene"), taken);
  // Not even a main Story: this file starts the game.
  index ??= createIndex({id: typeof state.manifest?.id === "string" && state.manifest.id ? state.manifest.id : "story",
    sceneId: id, title: name, chapterId: "chapter-1", chapterTitle: "Chapter 1", sources: {[defaultLocale()]: rel}});
  const label = tr("addToGame.done", {name});
  try {
    const next = index.scenes.some((item) => item.id === id) ? index : addSceneEntry(index, {id, title: name, sources: {[defaultLocale()]: rel}}, index.chapters.at(-1)?.id ?? null);
    await historyStep(flowHistory, label, () => state.writeJson(indexPath(), next));
    await state.reload();
    done(label);
    return id;
  } catch (error) {
    fail(error);
    return null;
  }
}

/** Turns a single-Story project into one with a story index (the Story becomes scene "main"). */
export async function createStoryIndexFromMain(): Promise<boolean> {
  const state = project();
  const main = state.scenes[0];
  if (!state.root || !main || state.storyIndex) return false;
  try {
    const sceneId = slugify(basename(main.path).replace(/\.pxstory$/u, ""), "main");
    const document = createIndex({
      id: typeof state.manifest?.id === "string" && state.manifest.id ? state.manifest.id : "story",
      sceneId, title: sceneId,
      chapterId: "chapter-1", chapterTitle: "Chapter 1",
      sources: {[defaultLocale()]: state.rel(main.path)},
    });
    await historyStep(flowHistory, tr("noIndex.created"), () => state.writeJson(indexPath(), document));
    await state.reload();
    toast(tr("noIndex.created"));
    return true;
  } catch (error) {
    fail(error);
    return false;
  }
}

export function splitSceneId(sceneId: string, label: string): string {
  const taken = project().scenes.map((item) => item.id);
  const base = slugify(label, `${sceneId}-${label}`);
  return uniqueId(taken.includes(base) ? slugify(`${sceneId}-${label}`, `${sceneId}-part`) : base, taken);
}

/** Moves `*label` and everything after it into a new scene right after `sceneId`. */
export async function splitScene(sceneId: string, label: string): Promise<boolean> {
  const state = project();
  const order = state.scenes.map((item) => item.id);
  const following = order[order.indexOf(sceneId) + 1];
  const newId = splitSceneId(sceneId, label);
  try {
    await state.saveAll();
    // One undo step: the new scene, the moved lines and the retargeted jumps.
    const created = await historyStep(flowHistory, tr("dialog.split.done", {id: newId}), () => splitInto(sceneId, label, newId, following));
    if (!created) return false;
    toast(tr("dialog.split.done", {id: newId}));
    return true;
  } catch (error) {
    fail(error);
    return false;
  }
}

async function splitInto(sceneId: string, label: string, newId: string, following: string | undefined): Promise<boolean> {
  const info = scene(sceneId);
  const created = await createScene({id: newId, title: label, chapterId: info.chapterId, after: sceneId});
  if (!created) return false;
  const fresh = project();
  const target = fresh.scenes.find((item) => item.id === newId);
  if (!target) throw new Error(`Scene ${newId} was not created`);
  let movedLabels: string[] = [];
  for (const source of sourcesOf(info)) {
    const text = await fresh.loadText(source.path);
    if (!hasLabel(text, label)) continue;
    const result = splitStory(text, label, sceneId, newId, following);
    movedLabels = result.movedLabels;
    const destination = target.sources[source.locale];
    if (!destination) continue;
    await fresh.loadText(destination).catch(() => "");
    fresh.setText(source.path, result.source);
    fresh.setText(destination, result.moved);
  }
  // Other scenes that jumped to a moved label of this scene now go to the new one.
  const moved = new Set(movedLabels);
  for (const other of fresh.scenes) {
    if (other.id === sceneId || other.id === newId) continue;
    for (const source of sourcesOf(other)) {
      const text = fresh.documents[source.path]?.text;
      if (text === undefined || !text.includes(`scene=${sceneId}`)) continue;
      let next = text;
      analyzeStory(parseStoryText(text)).edges.forEach((edge, ordinal) => {
        if (edge.scene === sceneId && edge.label && moved.has(edge.label)) {
          const retarget: TargetSpec = {scene: newId, label: edge.label};
          next = updateEdge(next, ordinal, other.id, {target: retarget});
        }
      });
      if (next !== text) fresh.setText(source.path, next);
    }
  }
  return true;
}

// Navigation ----------------------------------------------------------------------

export function openInStory(sceneId: string, options: {line?: number; label?: string} = {}) {
  const info = project().scenes.find((item) => item.id === sceneId);
  if (!info) return;
  useNav.getState().show({workspace: "story", path: info.path, line: options.line, label: options.label});
}

/** Copies text (an id) and says so. */
export function copyText(text: string) {
  void navigator.clipboard.writeText(text).then(() => toast(tr("toast.copied", {text})), () => toast.error(tr("toast.copyFailed")));
}

export function playFrom(sceneId: string, line?: number) {
  void usePlay.getState().start({at: line ? `${sceneId}:${line}` : sceneId});
}
