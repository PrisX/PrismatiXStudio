import {create} from "zustand";
import {sceneTitleOf} from "./scene-title";
import {app, BridgeError, call, cli, fs, on, project, story, type CliRecord, type FileEntry} from "@/lib/host/bridge";
import {updateSettings} from "@/lib/settings";
import {getPref, setPref} from "@/lib/prefs";
import {formatStory, isStoryFormatted, storyEditedHere, storyTextFocused} from "@/lib/story/format";
import {takeStoryMoves, trackStoryWrite, type StoryMove} from "@/lib/story/identity-moves";
import {setAdjacentChoicesProbe} from "@/lib/story/sdk-version";
import {recentList, withOpened} from "./recent";
import {createSerialRunner, decideExternalChange, isTemporaryFile, patchFileList, retryDelay, textHash} from "./save-queue";
import type {
  CharacterDocument,
  CharacterInfo,
  ProjectManifest,
  SceneInfo,
  StoryIndexDocument,
} from "./types";

// The open project: its manifest, file list, characters and scenes, plus the
// text documents being edited. Editors write through `setText`, which marks
// the document dirty and saves it shortly after typing stops. Saves of one
// document never overlap, a failed save stays unsaved and is retried, and a
// file changed on disk under unsaved edits is not overwritten: the document
// waits in `conflict` until the author keeps one version (save-queue.ts).

export const join = (...parts: string[]) =>
  parts.filter(Boolean).join("/").replaceAll("\\", "/").replace(/\/{2,}/gu, "/");

export function relative(root: string, path: string): string {
  const normalized = path.replaceAll("\\", "/");
  return normalized.startsWith(`${root}/`) ? normalized.slice(root.length + 1) : normalized;
}

export function basename(path: string): string {
  return path.replaceAll("\\", "/").split("/").pop() ?? path;
}

export function stem(path: string): string {
  return basename(path).replace(/\.[^.]+$/u, "");
}

export function dirname(path: string): string {
  const parts = path.replaceAll("\\", "/").split("/");
  parts.pop();
  return parts.join("/");
}

export function extension(path: string): string {
  const match = /\.[^./]+$/u.exec(path);
  return match ? match[0].toLowerCase() : "";
}

interface OpenDocument {
  text: string;
  /** The text last read from or written to the file. */
  saved: string;
  mtime: number;
  saving: boolean;
  /**
   * The file changed on disk while this document had unsaved edits. It is
   * not saved until the author keeps one version (`resolveConflict`).
   */
  conflict: boolean;
  /** The file's text on disk when the conflict was found, for comparing. */
  disk?: string;
  /**
   * False while `saved` is not known to be the file's content (a document
   * created by a first write); its save then overwrites whatever is there.
   * Otherwise saves are refused by the bridge when the file changed since.
   */
  onDisk?: boolean;
  /** Why the last save failed; the document stays unsaved and is retried. */
  error?: string | null;
}

export interface Diagnostic extends CliRecord {
  /** The engine's beginner-facing advice ("did you mean …", the command that fixes it), when it has some. */
  hint?: string;
  /** Absolute path the diagnostic points at, when it has one. */
  file?: string;
  line?: number;
  column?: number;
}

export interface ProjectState {
  root: string | null;
  manifestPath: string | null;
  manifestKind: "prismatix.json" | "project.pxproject" | null;
  manifest: ProjectManifest | null;
  files: FileEntry[];
  characters: CharacterInfo[];
  storyIndex: StoryIndexDocument | null;
  scenes: SceneInfo[];
  locales: string[];
  documents: Record<string, OpenDocument>;
  diagnostics: Diagnostic[];
  validation: {state: "idle" | "running" | "done" | "failed"; at: number | null; valid: boolean | null};
  cliSource: "project" | "engine" | null;
  /**
   * Whether the project's code may run (lib/project/trust.ts): "trusted",
   * "ask" (the question shows) or "restricted" (opened without running its
   * code). Null while nothing is open.
   */
  codeTrust: "trusted" | "ask" | "restricted" | null;
  /** The engine a trusted project runs with (its own, or the Studio's). */
  projectEngine: "project" | "bundled" | null;
  loading: boolean;
  /** Bumped on every file change, so views can refresh cheaply. */
  revision: number;
  /**
   * When a project source last changed (a save here, or an edit outside the
   * Studio); outputs and tool folders do not count. A build step that
   * started later still describes the project.
   */
  editedAt: number;

  open(root: string): Promise<void>;
  /** Closes the project; it is no longer reopened on launch unless `keepLast`. */
  close(options?: {keepLast?: boolean}): void;
  reload(): Promise<void>;
  refreshFiles(): Promise<void>;
  loadText(path: string): Promise<string>;
  setText(path: string, text: string, options?: SetTextOptions): void;
  /** Drops a document without saving it (its file was removed). */
  forget(path: string): void;
  saveAll(): Promise<void>;
  /** Saves every document now; returns the paths still unsaved (failed or in conflict). */
  flush(): Promise<string[]>;
  /** Ends a conflict: write the editor's text over the file, or take the file's text. */
  resolveConflict(path: string, keep: "mine" | "disk"): Promise<void>;
  /** Retries every failed save now. */
  retrySaves(): Promise<void>;
  writeJson(path: string, value: unknown): Promise<void>;
  updateManifest(update: (manifest: ProjectManifest) => ProjectManifest): Promise<void>;
  validate(): Promise<void>;
  abs(relativePath: string): string;
  rel(absolutePath: string): string;
}

export interface SetTextOptions {
  immediate?: boolean;
  /** False when the editor keeps its own undo for this write (CodeMirror, the clip and screen editors). */
  history?: boolean;
}

// Edit history (history.ts) watches writes and outside reloads through these.
type WriteListener = (path: string, before: string | undefined, after: string, options: SetTextOptions) => void;
const writeListeners = new Set<WriteListener>();
const reloadListeners = new Set<(path: string) => void>();

const savedListeners = new Set<(path: string, text: string) => void>();

/** Called after a document's text reached its file (any save: autosave, save all, a close or switch flush). */
export function onDocumentSaved(listener: (path: string, text: string) => void): () => void {
  savedListeners.add(listener);
  return () => void savedListeners.delete(listener);
}

export function onDocumentWrite(listener: WriteListener): () => void {
  writeListeners.add(listener);
  return () => void writeListeners.delete(listener);
}

/** Called when a document took in (or conflicts with) a change made outside the Studio. */
export function onExternalChange(listener: (path: string) => void): () => void {
  reloadListeners.add(listener);
  return () => void reloadListeners.delete(listener);
}

// Editors that hold typing for a moment before writing it (the Story source and
// line editors) register a flush here. It runs before every save-all and
// before a change on disk is judged, so those edits count as unsaved edits
// and are never replaced by, or written over, the file's new text.
const pendingEditFlushes = new Set<() => void>();

export function registerPendingEdits(flush: () => void): () => void {
  pendingEditFlushes.add(flush);
  return () => void pendingEditFlushes.delete(flush);
}

function flushPendingEdits() {
  for (const flush of [...pendingEditFlushes]) {
    try {
      flush();
    } catch (error) {
      console.error("PrismatiX Studio: an editor could not flush its edits", error);
    }
  }
}

/** The project open when the Studio last closed, reopened on launch (kept in the settings file, lib/prefs.ts). */
export function lastProject(): string | null {
  return getPref("lastProject") ?? null;
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

// Bumped by every open and every close. Work that was started for a project
// (opening it, reloading it, listing its files) and finishes after it was
// closed sees the number has moved and drops its result instead of filling
// the closed store, reopening it for the next launch or leaving a watcher.
let session = 0;

// Documents read close together land in one store update: a ported game
// reads hundreds of scenes when Story opens, and every component reading
// `documents` would otherwise re-render once per scene. A read's promise
// settles after its batch is in the store.
const reading = new Map<string, Promise<string>>();
let readBatch: {root: string | null; documents: Record<string, OpenDocument>; done: (() => void)[]} | null = null;

function addRead(root: string | null, path: string, document: OpenDocument): Promise<void> {
  return new Promise((resolve) => {
    if (!readBatch) {
      const batch = {root, documents: {} as Record<string, OpenDocument>, done: [] as (() => void)[]};
      readBatch = batch;
      setTimeout(() => {
        readBatch = null;
        // A batch read for a project that has since closed is dropped.
        if (useProject.getState().root === batch.root) {
          useProject.setState((state) => {
            // A document opened or edited meanwhile keeps its newer state.
            const fresh = Object.fromEntries(Object.entries(batch.documents).filter(([key]) => !state.documents[key]));
            return {documents: {...state.documents, ...fresh}};
          });
        }
        for (const resolveRead of batch.done) resolveRead();
      }, 16);
    }
    readBatch.documents[path] = document;
    readBatch.done.push(resolve);
  });
}

/** Files known not to exist yet: a first write to one creates it (history.ts reads this). */
export const missingFiles = new Set<string>();
let unwatch: (() => void) | null = null;
let watchId: string | null = null;

async function readJsonFile<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.read(path)) as T;
  } catch {
    return null;
  }
}

function sceneList(root: string, manifest: ProjectManifest, index: StoryIndexDocument | null, files: FileEntry[], locales: string[]): SceneInfo[] {
  const defaultLocale = manifest.defaultLocale ?? locales[0] ?? "zh-TW";
  if (index) {
    // A hand-edited or half-merged index may lack either list; it still opens.
    const chapters = index.chapters ?? [];
    const indexed = index.scenes ?? [];
    const chapterOf = new Map<string, string>();
    for (const chapter of chapters) for (const scene of chapter.scenes ?? []) chapterOf.set(scene, chapter.id);
    const order = [...chapters.flatMap((chapter) => chapter.scenes ?? [])];
    const ordered = new Set(order);
    for (const scene of indexed) {
      if (ordered.has(scene.id)) continue;
      ordered.add(scene.id);
      order.push(scene.id);
    }
    // The first descriptor of an id, as a search from the start finds it.
    const byId = new Map<string, StoryIndexDocument["scenes"][number]>();
    for (const scene of indexed) if (!byId.has(scene.id)) byId.set(scene.id, scene);
    return order
      .map((id) => byId.get(id))
      .filter((scene): scene is StoryIndexDocument["scenes"][number] => scene !== undefined)
      .map((scene) => {
        const sources = Object.fromEntries(Object.entries(scene.sources ?? {}).map(([locale, path]) => [locale, join(root, path)]));
        return {
          id: scene.id,
          // An importer's file-path title ("scenario/ending.ks") shows as the scene's name.
          title: sceneTitleOf(scene),
          chapterId: chapterOf.get(scene.id) ?? null,
          path: sources[defaultLocale] ?? Object.values(sources)[0] ?? "",
          sources,
        };
      });
  }
  const macros = new Set((manifest.storyMacros ?? []).map((path) => join(root, path)));
  const stories = files.filter((file) => file.kind === "file" && file.path.endsWith(".pxstory") && !macros.has(file.path));
  const main = stories.find((file) => file.path === join(root, "Story/main.pxstory")) ?? (stories.length === 1 ? stories[0] : undefined);
  if (!main) return [];
  return [{id: "main", title: "main", chapterId: null, path: main.path, sources: {[defaultLocale]: main.path}}];
}

async function loadCharacters(root: string, manifest: ProjectManifest, files: FileEntry[]): Promise<CharacterInfo[]> {
  const declared = (manifest.characters ?? []).map((entry) => join(root, entry.source));
  const discovered = files.filter((file) => file.path.endsWith(".pxcharacter")).map((file) => file.path);
  const paths = [...new Set([...declared, ...discovered])];
  const texts = paths.length > 0 ? await fs.readMany(paths) : {};
  return paths.map((path) => {
    const text = texts[path];
    const entry = (manifest.characters ?? []).find((item) => join(root, item.source) === path);
    if (text == null) return {alias: entry?.alias ?? stem(path), displayName: entry?.displayName ?? stem(path), path, doc: null, error: "missing"};
    try {
      const doc = JSON.parse(text) as CharacterDocument;
      return {alias: doc.aliases?.[0] ?? entry?.alias ?? stem(path), displayName: doc.displayName ?? entry?.displayName ?? stem(path), path, doc};
    } catch (error) {
      return {alias: entry?.alias ?? stem(path), displayName: entry?.displayName ?? stem(path), path, doc: null, error: (error as Error).message};
    }
  });
}

function toDiagnostic(root: string, record: CliRecord): Diagnostic {
  const spanPath = record.span?.path ?? record.path;
  const {hint, ...rest} = record;
  return {
    ...rest,
    ...(typeof hint === "string" && hint.trim() !== "" ? {hint: hint.trim()} : {}),
    file: spanPath ? join(root, spanPath) : undefined,
    line: record.span?.start.line,
    column: record.span?.start.column,
  };
}

async function rememberRecent(root: string, name: string) {
  try {
    await updateSettings((settings) => ({...settings, recentProjects: withOpened(recentList(settings), root, name)}));
  } catch {
    // Recent projects are a convenience; failing to record one (settings unreadable) is harmless.
  }
}

export const useProject = create<ProjectState>((set, get) => ({
  root: null,
  manifestPath: null,
  manifestKind: null,
  manifest: null,
  files: [],
  characters: [],
  storyIndex: null,
  scenes: [],
  locales: [],
  documents: {},
  diagnostics: [],
  validation: {state: "idle", at: null, valid: null},
  cliSource: null,
  codeTrust: null,
  projectEngine: null,
  loading: false,
  revision: 0,
  editedAt: 0,

  abs: (path) => (path.startsWith("/") || /^[A-Za-z]:/u.test(path) ? path.replaceAll("\\", "/") : join(get().root ?? "", path)),
  rel: (path) => relative(get().root ?? "", path),

  async open(target) {
    const detected = await app.detectProject(target);
    if (!detected) throw new Error("not-a-project");
    get().close({keepLast: true});
    const mine = session;
    set({root: detected.root, manifestPath: detected.manifest, manifestKind: detected.kind as ProjectState["manifestKind"], loading: true});
    // Finding the CLI (which also starts its worker) and whether the project's code may run do not wait for the listing.
    const locating = cli.locate(detected.root).catch(() => null);
    // How this engine reads two choices in a row (the block editor's guard follows it: lib/story/sdk-version.ts).
    setAdjacentChoicesProbe(null);
    void app.storyCapabilities(detected.root).then((found) => {
      if (session === mine) setAdjacentChoicesProbe(found?.adjacentChoices ?? null);
    }, () => undefined);
    const trusting = project.trustState(detected.root).catch(() => null);
    await get().reload();
    if (session !== mine) return;
    const [located, trust] = await Promise.all([locating, trusting]);
    if (session !== mine) return;
    // Unknown (an older bridge, an error) counts as not trusted.
    const codeTrust = trust?.state === "trusted" ? "trusted" : "ask";
    set({cliSource: located?.source ?? null, codeTrust, projectEngine: trust?.engine ?? null, loading: false});
    const watched = await fs.watch(detected.root).catch(() => null);
    if (session !== mine) {
      // Closed while the watch was being set up: nothing is left watching.
      if (watched) void fs.unwatch(watched.id).catch(() => undefined);
      return;
    }
    watchId = watched?.id ?? null;
    const stopChanges = on<{root: string; path: string; exists: boolean}>("fs.change", (change) => {
      if (change.root !== get().root) return;
      void handleExternalChange(change.path, change.exists);
    });
    // Changes made while the watch was lost were never reported: catch up with the disk.
    const stopState = on<{root: string; state: "lost" | "restored" | "stopped"}>("fs.watchState", (event) => {
      if (event.state === "restored" && event.root === get().root) void catchUpWithDisk();
    });
    unwatch = () => {
      stopChanges();
      stopState();
    };
    void rememberRecent(detected.root, get().manifest?.name ?? basename(detected.root));
    void setPref("lastProject", detected.root);
    // A project is checked once the author trusted it (TrustPrompt).
    if (codeTrust === "trusted") void get().validate();
  },

  close(options?: {keepLast?: boolean}) {
    session += 1;
    if (!options?.keepLast && get().root) void setPref("lastProject", undefined);
    for (const timer of saveTimers.values()) clearTimeout(timer);
    saveTimers.clear();
    for (const path of [...retryTimers.keys()]) clearRetry(path);
    unwatch?.();
    unwatch = null;
    if (watchId) void fs.unwatch(watchId).catch(() => undefined);
    watchId = null;
    set({
      root: null, manifestPath: null, manifestKind: null, manifest: null, files: [], characters: [],
      storyIndex: null, scenes: [], locales: [], documents: {}, diagnostics: [],
      validation: {state: "idle", at: null, valid: null}, cliSource: null, codeTrust: null, projectEngine: null, loading: false,
    });
    notifySaveProblems();
  },

  async reload() {
    const {root, manifestPath} = get();
    if (!root || !manifestPath) return;
    const mine = session;
    // The listing (thousands of entries) runs while the manifest and what it
    // names are read; the index counts only when the listing has it.
    const listing = fs.list(root, {recursive: true});
    listing.catch(() => undefined);
    const manifest = (await readJsonFile<ProjectManifest>(manifestPath)) ?? {};
    const indexPath = join(root, manifest.storyIndex ?? "Story/story.pxindex");
    const indexRead = readJsonFile<StoryIndexDocument>(indexPath);
    const files = await listing;
    const storyIndex = files.some((file) => file.path === indexPath) ? await indexRead : null;
    const locales = [...new Set([manifest.defaultLocale ?? "zh-TW", ...(manifest.supportedLocales ?? [])])];
    const characters = await loadCharacters(root, manifest, files);
    if (session !== mine) return;
    set((state) => ({
      manifest, files, storyIndex, locales, characters,
      scenes: sceneList(root, manifest, storyIndex, files, locales),
      revision: state.revision + 1,
    }));
  },

  async refreshFiles() {
    const {root} = get();
    if (!root) return;
    const mine = session;
    const files = await fs.list(root, {recursive: true});
    if (session !== mine) return;
    set((state) => ({files, revision: state.revision + 1}));
  },

  async loadText(path) {
    const existing = get().documents[path];
    if (existing) return existing.text;
    let read = reading.get(path);
    if (!read) {
      const root = get().root;
      read = (async () => {
        const [text, info] = await Promise.all([fs.read(path), fs.stat(path)]);
        await addRead(root, path, {text, saved: text, mtime: info.mtime ?? 0, saving: false, conflict: false, onDisk: true});
        return get().documents[path]?.text ?? text;
      })().finally(() => reading.delete(path));
      reading.set(path, read);
    }
    return read;
  },

  setText(path, text, options) {
    const current = get().documents[path];
    if (current?.text !== text) {
      // Where each Story line came from since the save, for its save identities (lib/story/identity-moves.ts).
      if (path.endsWith(".pxstory")) trackStoryWrite(path, current?.text, text, current?.onDisk === false ? undefined : current?.saved);
      for (const listener of writeListeners) listener(path, current?.text, text, options ?? {});
    }
    // A save in flight, a conflict and a failure all outlive the edit.
    set((state) => ({
      documents: {...state.documents, [path]: current ? {...current, text} : {text, saved: "", mtime: 0, saving: false, conflict: false, onDisk: false}},
    }));
    clearTimeout(saveTimers.get(path));
    saveTimers.delete(path);
    // While the file conflicts with the editor nothing is written until the author chooses.
    if (current?.conflict) return;
    saveTimers.set(path, setTimeout(() => void saveDocument(path), options?.immediate ? 0 : 700));
  },

  forget(path) {
    clearTimeout(saveTimers.get(path));
    saveTimers.delete(path);
    clearRetry(path);
    saves.cancel(path);
    if (!(path in get().documents)) return;
    set((state) => {
      const {[path]: _removed, ...documents} = state.documents;
      return {documents};
    });
    notifySaveProblems();
  },

  async saveAll() {
    flushPendingEdits();
    await Promise.all(Object.keys(get().documents).map((path) => saveDocument(path)));
  },

  async flush() {
    await get().saveAll();
    return Object.entries(get().documents).filter(([, doc]) => doc.text !== doc.saved || doc.conflict).map(([path]) => path);
  },

  async resolveConflict(path, keep) {
    const document = get().documents[path];
    if (!document?.conflict) return;
    if (keep === "disk") {
      const text = await fs.read(path).catch(() => document.disk ?? document.saved);
      set((state) => {
        const latest = state.documents[path];
        if (!latest) return state;
        return {documents: {...state.documents, [path]: {...latest, text, saved: text, onDisk: true, conflict: false, disk: undefined, error: null}}};
      });
      for (const listener of reloadListeners) listener(path);
    } else {
      // Keep mine: the next save overwrites the file whatever it holds now.
      set((state) => {
        const latest = state.documents[path];
        if (!latest) return state;
        return {documents: {...state.documents, [path]: {...latest, saved: latest.disk ?? latest.saved, conflict: false, disk: undefined, onDisk: false}}};
      });
      await saveDocument(path);
    }
    notifySaveProblems();
  },

  async retrySaves() {
    const failed = Object.entries(get().documents).filter(([, doc]) => doc.error && !doc.conflict).map(([path]) => path);
    await Promise.all(failed.map((path) => {
      clearRetry(path);
      return saveDocument(path);
    }));
  },

  async writeJson(path, value) {
    const text = `${JSON.stringify(value, null, 2)}\n`;
    // Load what is on disk first, so the edit history knows the text it replaces.
    if (!get().documents[path]) await get().loadText(path).catch(() => missingFiles.add(path));
    get().setText(path, text, {immediate: true});
    await saveDocument(path);
  },

  async updateManifest(update) {
    const {manifest, manifestPath} = get();
    if (!manifest || !manifestPath) return;
    const next = update(structuredClone(manifest));
    set({manifest: next});
    await get().writeJson(manifestPath, next);
    await get().reload();
  },

  async validate() {
    const {root, codeTrust} = get();
    if (!root) return;
    // Checking loads the project's screens and scripts: only once its code may run.
    if (codeTrust !== "trusted") return;
    await get().saveAll();
    set((state) => ({validation: {...state.validation, state: "running"}}));
    try {
      const result = await cli.exec(["validate", root, "--json"], {projectRoot: root, timeoutMs: 180_000});
      const summary = result.records.find((record) => "valid" in record) as {valid?: boolean} | undefined;
      const diagnostics = result.records
        .filter((record) => record.severity === "error" || record.severity === "warning")
        .map((record) => toDiagnostic(root, record));
      // Another project by now, or trust taken back meanwhile (checks are paused): this check no longer counts.
      if (get().root !== root || get().codeTrust !== "trusted") {
        if (get().root === root) set({validation: {state: "idle", at: null, valid: null}});
        return;
      }
      set({diagnostics, validation: {state: "done", at: Date.now(), valid: summary?.valid ?? !diagnostics.some((item) => item.severity === "error")}});
    } catch {
      if (get().root !== root) return;
      // Refused because the project is not trusted (any more): paused, not failed.
      if (get().codeTrust !== "trusted") set({validation: {state: "idle", at: null, valid: null}});
      else set((state) => ({validation: {...state.validation, state: "failed", at: Date.now()}}));
    }
  },
}));

// Saves of one document run one at a time (save-queue.ts): a save asked for
// while one is in flight runs once more after it, with the newest text.
const saves = createSerialRunner<string>(runSave);
/** The text each save in flight is writing; its change event is not an outside edit. */
const writing = new Map<string, string>();
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
const retryAttempts = new Map<string, number>();

function clearRetry(path: string) {
  clearTimeout(retryTimers.get(path));
  retryTimers.delete(path);
  retryAttempts.delete(path);
}

function scheduleRetry(path: string) {
  clearTimeout(retryTimers.get(path));
  const attempt = (retryAttempts.get(path) ?? 0) + 1;
  retryAttempts.set(path, attempt);
  retryTimers.set(path, setTimeout(() => {
    retryTimers.delete(path);
    void saveDocument(path);
  }, retryDelay(attempt)));
}

type SaveProblemListener = (problems: {failed: string[]; conflicts: string[]}) => void;
const saveProblemListeners = new Set<SaveProblemListener>();

/** Called whenever the set of documents that failed to save or conflict with the disk may have changed. */
export function onSaveProblems(listener: SaveProblemListener): () => void {
  saveProblemListeners.add(listener);
  return () => void saveProblemListeners.delete(listener);
}

function notifySaveProblems() {
  const documents = useProject.getState().documents;
  const failed = Object.keys(documents).filter((path) => documents[path]!.error && !documents[path]!.conflict);
  const conflicts = Object.keys(documents).filter((path) => documents[path]!.conflict);
  for (const listener of saveProblemListeners) listener({failed, conflicts});
}

function patchDocument(path: string, change: Partial<OpenDocument>) {
  useProject.setState((current) => {
    const latest = current.documents[path];
    if (!latest) return current;
    return {documents: {...current.documents, [path]: {...latest, ...change}}};
  });
}

function saveDocument(path: string): Promise<void> {
  clearTimeout(saveTimers.get(path));
  saveTimers.delete(path);
  const document = useProject.getState().documents[path];
  if (!document || document.conflict) return Promise.resolve();
  if (document.text === document.saved && !saves.busy(path)) {
    // Back at the saved text (the edit that could not be saved was undone):
    // nothing is unsaved any more, so nothing has failed.
    if (document.error) {
      clearRetry(path);
      patchDocument(path, {error: null});
      notifySaveProblems();
    }
    return Promise.resolve();
  }
  return saves.request(path);
}

/** Puts a file the Studio wrote into the file list, so a new file shows up without listing the project. */
function noteWritten(path: string, size: number, mtime: number) {
  const {root, files} = useProject.getState();
  if (!root) return;
  const name = path.slice(path.lastIndexOf("/") + 1);
  const exists = files.some((file) => file.path === path);
  if (exists) return;
  const next = patchFileList(files, root, [{path, entry: {path, name, kind: "file", size, mtime}}]);
  if (next) useProject.setState((state) => ({files: [...next], revision: state.revision + 1}));
  else void useProject.getState().refreshFiles();
}

async function runSave(path: string) {
  const state = useProject.getState();
  const document = state.documents[path];
  if (!document || document.conflict || document.text === document.saved) return;
  let text = document.text;
  // A Story the author edited here is written in `prismatix format`'s layout (Preferences, default on), except while its text is being typed in.
  if (path.endsWith(".pxstory") && getPref("formatOnSave") !== false && storyEditedHere(path) && !storyTextFocused(path) && !isStoryFormatted(text)) {
    text = formatStory(text);
    patchDocument(path, {text});
  }
  // The lines moved since the last save, against the text its save-ID sidecar was written for.
  const moves = path.endsWith(".pxstory") && document.onDisk !== false ? takeStoryMoves(path, document.saved, text) : [];
  const previousSource = document.saved;
  writing.set(path, text);
  patchDocument(path, {saving: true});
  try {
    // Conditional on the file still holding what this document last read or wrote.
    const expectedHash = document.onDisk === false ? undefined : await textHash(document.saved);
    const written = await fs.write(path, text, {expectedHash});
    selfWrites.set(path, Date.now());
    clearRetry(path);
    const hadError = !!document.error;
    patchDocument(path, {saved: text, mtime: written.mtime, saving: false, onDisk: true, error: null});
    if (hadError) notifySaveProblems();
    for (const listener of savedListeners) listener(path, text);
    useProject.setState({editedAt: Date.now()});
    noteWritten(path, written.size, written.mtime);
    const root = state.root;
    if (root && path.endsWith(".pxstory")) await syncStoryIds(root, path, moves.length > 0 ? {moves, previousSource} : undefined);
    if (root && (path === state.manifestPath || path.endsWith(".pxcharacter") || path.endsWith(".pxindex"))) await useProject.getState().reload();
  } catch (error) {
    if (error instanceof BridgeError && error.code === "conflict") {
      // Changed on disk since it was loaded (another editor, git): keep both until the author chooses.
      const disk = await fs.read(path).catch(() => undefined);
      const latest = useProject.getState().documents[path];
      if (latest && disk !== undefined && disk === latest.text) patchDocument(path, {saving: false, saved: disk, error: null});
      else patchDocument(path, {saving: false, conflict: true, disk, error: null});
      clearRetry(path);
      for (const listener of reloadListeners) listener(path);
    } else {
      patchDocument(path, {saving: false, error: (error as Error).message || String(error)});
      scheduleRetry(path);
    }
    notifySaveProblems();
  } finally {
    writing.delete(path);
  }
}

/**
 * A Story with `; @prismatix-ids` keeps save identities in a sidecar that
 * must list exactly its operations. Every save updates it: unchanged lines
 * keep their identity, new or rewritten ones get a fresh one.
 */
export async function syncStoryIds(root: string, path: string, carried?: {moves: StoryMove[]; previousSource: string}) {
  selfWrites.set(`${path}.pxids.json`, Date.now());
  // The lines moved since the last save (lib/story/identity-moves.ts) keep their identities where they went.
  const run = (async () => {
    try {
      const result = await story.syncIds(root, path, carried);
      if (result?.status === "updated") notifyIdsSynced(root, path);
    } catch {
      // An unparsable Story is reported by validation; the next save retries.
    }
  })();
  syncing.set(path, run);
  try {
    await run;
  } finally {
    if (syncing.get(path) === run) syncing.delete(path);
  }
}

/** Per-save syncs in flight: a sync of many Stories (Play) waits for them, so it never matches before the moves are known. */
const syncing = new Map<string, Promise<void>>();

type IdsSyncedListener = (root: string, path: string) => void;
const idsSyncedListeners = new Set<IdsSyncedListener>();

/**
 * Called after a Story's save-ID map was rewritten to match it. A live check
 * from before that still reports its new lines as unsaved (PXSTORY1405), so
 * the check listens here and runs again.
 */
export function onStoryIdsSynced(listener: IdsSyncedListener): () => void {
  idsSyncedListeners.add(listener);
  return () => void idsSyncedListeners.delete(listener);
}

function notifyIdsSynced(root: string, path: string) {
  for (const listener of idsSyncedListeners) listener(root, path);
}

/** syncStoryIds for many Stories in one bridge call (Play syncs every scene). */
export async function syncManyStoryIds(root: string, paths: readonly string[]) {
  if (paths.length === 0) return;
  await Promise.all(paths.map((path) => syncing.get(path)));
  const now = Date.now();
  for (const path of paths) selfWrites.set(`${path}.pxids.json`, now);
  try {
    const results = await story.syncIdsMany(root, [...paths]);
    for (const [path, result] of Object.entries(results ?? {})) if (result.status === "updated") notifyIdsSynced(root, path);
  } catch (error) {
    // A bridge older than the batch call: one call per Story.
    if (error instanceof BridgeError && error.code === "unknown-method") await Promise.all(paths.map((path) => syncStoryIds(root, path)));
    // Otherwise as for one Story: validation reports it, the next save retries.
  }
}

// Our own saves come back as change events; ignore those for a moment.
const selfWrites = new Map<string, number>();

/** Builds, packages and tool state, which change without the project changing (paths below the root). */
const generatedPath = /^\/(?:dist|out|release)(?:\/|$)|\/(?:\.prismatix[^/]*|\.git|node_modules)(?:\/|$)/u;

async function handleExternalChange(path: string, exists: boolean) {
  // An atomic write's temporary file (ours or another tool's): the rename reports the real change.
  if (isTemporaryFile(path)) return;
  const writtenAt = selfWrites.get(path);
  if (writtenAt && Date.now() - writtenAt < 1500) return;
  const state = useProject.getState();
  if (state.root && !generatedPath.test(path.slice(state.root.length))) useProject.setState({editedAt: Date.now()});
  const document = state.documents[path];
  if (document && exists) {
    const text = await fs.read(path).catch(() => null);
    flushPendingEdits();
    const latest = useProject.getState().documents[path];
    if (text !== null && latest) {
      const decision = decideExternalChange(latest, text, writing.get(path));
      if (decision === "ignore" && latest.conflict && text === latest.saved) {
        // The outside change was undone: the edits can be saved again.
        patchDocument(path, {conflict: false, disk: undefined});
        notifySaveProblems();
        void saveDocument(path);
      } else if (decision === "mark-saved") {
        clearRetry(path);
        patchDocument(path, {saved: text, onDisk: true, error: null, conflict: false, disk: undefined});
        if (latest.conflict || latest.error) notifySaveProblems();
      } else if (decision === "reload") {
        patchDocument(path, {text, saved: text, onDisk: true, conflict: false, disk: undefined});
        for (const listener of reloadListeners) listener(path);
      } else if (decision === "conflict") {
        // No autosave until the author keeps one version (see resolveConflict).
        clearTimeout(saveTimers.get(path));
        saveTimers.delete(path);
        clearRetry(path);
        patchDocument(path, {conflict: true, disk: text});
        for (const listener of reloadListeners) listener(path);
        notifySaveProblems();
      }
    }
  }
  // A Story edited in another editor (or by git) keeps its save-identity map in step too.
  if (exists && path.endsWith(".pxstory") && state.root) await syncStoryIds(state.root, path);
  scheduleRefresh(path);
}

/**
 * After the project's watch came back: lists the project and reads its
 * structure again, and treats each open document whose file changed (or
 * went) meanwhile as an outside change, so the Studio matches the disk.
 */
async function catchUpWithDisk() {
  const store = useProject.getState();
  const root = store.root;
  if (!root) return;
  await store.reload().catch(() => undefined);
  const documents = useProject.getState().documents;
  await Promise.all(Object.entries(documents).map(async ([path, document]) => {
    const info = await fs.stat(path).catch(() => null);
    if (!info || useProject.getState().root !== root) return;
    if (!info.exists) {
      if (document.onDisk !== false) await handleExternalChange(path, false);
    } else if (info.mtime !== document.mtime) await handleExternalChange(path, true);
  }));
}

// Changes arriving close together are applied at once. Structural files
// (manifest, characters, story index) reload the project; other files patch
// the file list when they can, and list the project again when they cannot.
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
const pendingChanges = new Set<string>();
const structuralPath = /\.(?:json|pxcharacter|pxindex|pxproject)$/u;
/** More changes than this at once (a git checkout) list the project again. */
const patchLimit = 64;

function scheduleRefresh(path: string) {
  pendingChanges.add(path);
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    const paths = [...pendingChanges];
    pendingChanges.clear();
    const store = useProject.getState();
    if (paths.some((item) => structuralPath.test(item))) void store.reload();
    else if (paths.length > patchLimit) void store.refreshFiles();
    else void applyFileChanges(paths);
  }, 250);
}

async function applyFileChanges(paths: string[]) {
  const root = useProject.getState().root;
  if (!root) return;
  const changes: {path: string; entry: FileEntry | null}[] = await Promise.all(paths.map(async (path) => {
    const info = await fs.stat(path).catch(() => ({exists: false} as const));
    if (!info.exists) return {path, entry: null};
    const name = path.slice(path.lastIndexOf("/") + 1);
    return {path, entry: {path, name, kind: info.kind ?? "file", size: info.size ?? 0, mtime: info.mtime ?? 0} satisfies FileEntry};
  }));
  const state = useProject.getState();
  if (state.root !== root) return;
  const next = patchFileList(state.files, root, changes);
  if (next === null) return void state.refreshFiles();
  // Views refresh on `revision`; bump it even when only file contents changed.
  useProject.setState((current) => ({files: next === current.files ? current.files : [...next], revision: current.revision + 1}));
}

export function useDocument(path: string | null | undefined) {
  return useProject((state) => (path ? state.documents[path] : undefined));
}

/** Reads a JSON document through the store so edits elsewhere stay in sync. */
export async function loadJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await useProject.getState().loadText(path)) as T;
  } catch {
    return null;
  }
}

export {call};
