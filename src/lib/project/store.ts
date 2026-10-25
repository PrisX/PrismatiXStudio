import {create} from "zustand";
import {app, call, cli, fs, on, story, type CliRecord, type FileEntry} from "@/lib/host/bridge";
import type {
  CharacterDocument,
  CharacterInfo,
  ProjectManifest,
  SceneInfo,
  StoryIndexDocument,
} from "./types";

// The open project: its manifest, file list, characters and scenes, plus the
// text documents being edited. Editors write through `setText`, which marks
// the document dirty and saves it shortly after typing stops.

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
  saved: string;
  mtime: number;
  saving: boolean;
  conflict: boolean;
}

export interface Diagnostic extends CliRecord {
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

export function onDocumentWrite(listener: WriteListener): () => void {
  writeListeners.add(listener);
  return () => void writeListeners.delete(listener);
}

/** Called when a document took in (or conflicts with) a change made outside the Studio. */
export function onExternalChange(listener: (path: string) => void): () => void {
  reloadListeners.add(listener);
  return () => void reloadListeners.delete(listener);
}

const lastProjectKey = "prismatix.lastProject";

/** The project open when the Studio last closed, reopened on launch. */
export function lastProject(): string | null {
  try {
    return localStorage.getItem(lastProjectKey);
  } catch {
    return null;
  }
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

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
    const chapterOf = new Map<string, string>();
    for (const chapter of index.chapters) for (const scene of chapter.scenes) chapterOf.set(scene, chapter.id);
    const order = [...index.chapters.flatMap((chapter) => chapter.scenes)];
    for (const scene of index.scenes) if (!order.includes(scene.id)) order.push(scene.id);
    return order
      .map((id) => index.scenes.find((scene) => scene.id === id))
      .filter((scene): scene is StoryIndexDocument["scenes"][number] => scene !== undefined)
      .map((scene) => {
        const sources = Object.fromEntries(Object.entries(scene.sources).map(([locale, path]) => [locale, join(root, path)]));
        return {
          id: scene.id,
          title: scene.title ?? scene.id,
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
  return {
    ...record,
    file: spanPath ? join(root, spanPath) : undefined,
    line: record.span?.start.line,
    column: record.span?.start.column,
  };
}

async function rememberRecent(root: string, name: string) {
  try {
    const settings = await app.readSettings();
    const recent = ((settings.recentProjects as {root: string; name: string; opened: number}[] | undefined) ?? [])
      .filter((item) => item.root !== root);
    recent.unshift({root, name, opened: Date.now()});
    await app.writeSettings({...settings, recentProjects: recent.slice(0, 12)});
  } catch {
    // Recent projects are a convenience; failing to record one is harmless.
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
  loading: false,
  revision: 0,
  editedAt: 0,

  abs: (path) => (path.startsWith("/") || /^[A-Za-z]:/u.test(path) ? path.replaceAll("\\", "/") : join(get().root ?? "", path)),
  rel: (path) => relative(get().root ?? "", path),

  async open(target) {
    const detected = await app.detectProject(target);
    if (!detected) throw new Error("not-a-project");
    get().close({keepLast: true});
    set({root: detected.root, manifestPath: detected.manifest, manifestKind: detected.kind as ProjectState["manifestKind"], loading: true});
    await get().reload();
    const located = await cli.locate(detected.root).catch(() => null);
    set({cliSource: located?.source ?? null, loading: false});
    const watched = await fs.watch(detected.root).catch(() => null);
    watchId = watched?.id ?? null;
    unwatch = on<{root: string; path: string; exists: boolean}>("fs.change", (change) => {
      if (change.root !== get().root) return;
      void handleExternalChange(change.path, change.exists);
    });
    void rememberRecent(detected.root, get().manifest?.name ?? basename(detected.root));
    try {
      localStorage.setItem(lastProjectKey, detected.root);
    } catch {
      // Without storage the Studio simply starts at Home next time.
    }
    void get().validate();
  },

  close(options?: {keepLast?: boolean}) {
    if (!options?.keepLast && get().root) {
      try {
        localStorage.removeItem(lastProjectKey);
      } catch {
        // Nothing to forget.
      }
    }
    for (const timer of saveTimers.values()) clearTimeout(timer);
    saveTimers.clear();
    unwatch?.();
    unwatch = null;
    if (watchId) void fs.unwatch(watchId).catch(() => undefined);
    watchId = null;
    set({
      root: null, manifestPath: null, manifestKind: null, manifest: null, files: [], characters: [],
      storyIndex: null, scenes: [], locales: [], documents: {}, diagnostics: [],
      validation: {state: "idle", at: null, valid: null}, cliSource: null,
    });
  },

  async reload() {
    const {root, manifestPath} = get();
    if (!root || !manifestPath) return;
    const manifest = (await readJsonFile<ProjectManifest>(manifestPath)) ?? {};
    const files = await fs.list(root, {recursive: true});
    const indexPath = join(root, manifest.storyIndex ?? "Story/story.pxindex");
    const storyIndex = files.some((file) => file.path === indexPath) ? await readJsonFile<StoryIndexDocument>(indexPath) : null;
    const locales = [...new Set([manifest.defaultLocale ?? "zh-TW", ...(manifest.supportedLocales ?? [])])];
    const characters = await loadCharacters(root, manifest, files);
    set((state) => ({
      manifest, files, storyIndex, locales, characters,
      scenes: sceneList(root, manifest, storyIndex, files, locales),
      revision: state.revision + 1,
    }));
  },

  async refreshFiles() {
    const {root} = get();
    if (!root) return;
    const files = await fs.list(root, {recursive: true});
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
        await addRead(root, path, {text, saved: text, mtime: info.mtime ?? 0, saving: false, conflict: false});
        return get().documents[path]?.text ?? text;
      })().finally(() => reading.delete(path));
      reading.set(path, read);
    }
    return read;
  },

  setText(path, text, options) {
    const current = get().documents[path];
    if (current?.text !== text) for (const listener of writeListeners) listener(path, current?.text, text, options ?? {});
    set((state) => ({
      documents: {...state.documents, [path]: {text, saved: current?.saved ?? "", mtime: current?.mtime ?? 0, saving: false, conflict: false}},
    }));
    clearTimeout(saveTimers.get(path));
    saveTimers.set(path, setTimeout(() => void saveDocument(path), options?.immediate ? 0 : 700));
  },

  forget(path) {
    clearTimeout(saveTimers.get(path));
    saveTimers.delete(path);
    if (!(path in get().documents)) return;
    set((state) => {
      const {[path]: _removed, ...documents} = state.documents;
      return {documents};
    });
  },

  async saveAll() {
    await Promise.all(Object.keys(get().documents).map((path) => saveDocument(path)));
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
    const {root} = get();
    if (!root) return;
    await get().saveAll();
    set((state) => ({validation: {...state.validation, state: "running"}}));
    try {
      const result = await cli.exec(["validate", root, "--json"], {projectRoot: root, timeoutMs: 180_000});
      const summary = result.records.find((record) => "valid" in record) as {valid?: boolean} | undefined;
      const diagnostics = result.records
        .filter((record) => record.severity === "error" || record.severity === "warning")
        .map((record) => toDiagnostic(root, record));
      set({diagnostics, validation: {state: "done", at: Date.now(), valid: summary?.valid ?? !diagnostics.some((item) => item.severity === "error")}});
    } catch {
      set((state) => ({validation: {...state.validation, state: "failed", at: Date.now()}}));
    }
  },
}));

async function saveDocument(path: string) {
  const state = useProject.getState();
  const document = state.documents[path];
  if (!document || document.text === document.saved || document.saving) return;
  clearTimeout(saveTimers.get(path));
  saveTimers.delete(path);
  const text = document.text;
  useProject.setState((current) => ({documents: {...current.documents, [path]: {...current.documents[path]!, saving: true}}}));
  try {
    const written = await fs.write(path, text);
    useProject.setState((current) => {
      const latest = current.documents[path];
      if (!latest) return current;
      return {documents: {...current.documents, [path]: {...latest, saved: text, mtime: written.mtime, saving: false}}};
    });
    selfWrites.set(path, Date.now());
    useProject.setState({editedAt: Date.now()});
    const root = state.root;
    if (root && path.endsWith(".pxstory")) await syncStoryIds(root, path);
    if (root && (path === state.manifestPath || path.endsWith(".pxcharacter") || path.endsWith(".pxindex"))) await useProject.getState().reload();
  } catch {
    useProject.setState((current) => ({documents: {...current.documents, [path]: {...current.documents[path]!, saving: false}}}));
  }
}

/**
 * A Story with `; @prismatix-ids` keeps save identities in a sidecar that
 * must list exactly its operations. Every save updates it: unchanged lines
 * keep their identity, new or rewritten ones get a fresh one.
 */
export async function syncStoryIds(root: string, path: string) {
  selfWrites.set(`${path}.pxids.json`, Date.now());
  try {
    await story.syncIds(root, path);
  } catch {
    // An unparsable Story is reported by validation; the next save retries.
  }
}

// Our own saves come back as change events; ignore those for a moment.
const selfWrites = new Map<string, number>();

/** Builds, packages and tool state, which change without the project changing (paths below the root). */
const generatedPath = /^\/(?:dist|out|release)(?:\/|$)|\/(?:\.prismatix[^/]*|\.git|node_modules)(?:\/|$)/u;

async function handleExternalChange(path: string, exists: boolean) {
  const writtenAt = selfWrites.get(path);
  if (writtenAt && Date.now() - writtenAt < 1500) return;
  const state = useProject.getState();
  if (state.root && !generatedPath.test(path.slice(state.root.length))) useProject.setState({editedAt: Date.now()});
  const document = state.documents[path];
  if (document && exists) {
    const text = await fs.read(path).catch(() => null);
    if (text === null || text === document.saved) return;
    if (document.text === document.saved) {
      useProject.setState((current) => ({documents: {...current.documents, [path]: {...document, text, saved: text}}}));
    } else {
      useProject.setState((current) => ({documents: {...current.documents, [path]: {...document, conflict: true}}}));
    }
    for (const listener of reloadListeners) listener(path);
  }
  // A Story edited in another editor (or by git) keeps its save-identity map in step too.
  if (exists && path.endsWith(".pxstory") && state.root) await syncStoryIds(state.root, path);
  scheduleRefresh(path);
}

let refreshTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleRefresh(path: string) {
  clearTimeout(refreshTimer);
  const structural = path.endsWith(".json") || path.endsWith(".pxcharacter") || path.endsWith(".pxindex") || path.endsWith(".pxproject");
  refreshTimer = setTimeout(() => {
    const store = useProject.getState();
    void (structural ? store.reload() : store.refreshFiles());
  }, 250);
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
