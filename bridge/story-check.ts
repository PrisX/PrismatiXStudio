import {existsSync, readdirSync, statSync, watch, type FSWatcher} from "node:fs";
import {readFile, stat} from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {isIgnoredWatchPath} from "./watch-feed.ts";

// Live diagnostics for one Story while it is being written. The scene is
// compiled the way the CLI compiles it (compileStoryProject with the
// project's characters, game catalog, extensions, resources and Story
// assets), but only this scene: the other scenes stand in as their labels,
// so cross-scene jumps resolve while a check stays a few milliseconds.
// Loaded leniently, like the VS Code extension: a broken project document
// only narrows what is checked.
//
// A check runs on every pause in typing, so it costs about one scene, not
// one project: it runs in a worker (story-workers.ts) and keeps what the
// other scenes contribute (their labels and [var] declarations), the project
// model, the macro library and the portrait index until their files change.
// The folders holding those files are watched, so a check stats nothing that
// has not changed; a new file-list revision from the Studio re-stats them.

type Sdk = Record<string, unknown> & {
  normalizeProject(input: object): {valid: boolean; value?: Normalized; diagnostics: SdkDiagnostic[]};
  validateDocument<T>(contract: string, document: unknown, path: string): {valid: boolean; value?: T};
  parseStory(source: string, path: string): unknown;
  compileStory(document: unknown, context: object): {diagnostics: SdkDiagnostic[]; resourceLocations?: {source: string; span: Span}[]};
};

interface Span {
  path?: string;
  start: {line: number; column: number};
  end: {line: number; column: number};
}

export interface SdkDiagnostic {
  severity: "error" | "warning" | "information";
  code: string;
  message: string;
  path?: string;
  span?: Span;
  details?: string;
  hint?: string;
}

interface Normalized {
  project: {
    id?: string; defaultLocale?: string; storyIndex: string; gameCatalog: string; extensions: string[];
    characters?: {source: string}[]; assets?: unknown[];
  };
  documents: Record<string, unknown>;
  locales: Record<string, unknown>;
  resourceIncludes: string[];
  storyAssets?: unknown;
  storyMacros?: string[];
  storyPerformances?: string[];
}

interface StoryIndex {
  id: string;
  scenes: {id: string; sources: Record<string, string>}[];
}

interface Model {
  key: string;
  sdk: Sdk;
  root: string;
  valid: boolean;
  projectId: string;
  defaultLocale: string;
  storyIndex?: StoryIndex;
  storyIndexPath: string;
  characters: unknown[];
  game?: {variables: unknown[]};
  extensions: unknown[];
  resourceAssets: {id: string; source: string; kind: string; name?: string}[];
  resources: Map<string, Record<string, string>>;
  storyAssets?: unknown;
  storyMacroPaths: string[];
  /** prismatix.json `storyPerformances`: the project's .pxperform files (engine 3072e160). */
  storyPerformancePaths: string[];
  portraitPaths: string[];
  /** prismatix.json `ignoreWarnings`: warning codes the author turned off (an SDK that knows them). */
  ignoredWarnings: ReadonlySet<string>;
}

export interface CheckedDiagnostic {
  severity: "error" | "warning" | "information";
  code: string;
  message: string;
  details?: string;
  hint?: string;
  /** 1-based; columns count UTF-16 code units, like a JS string. */
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

const manifestNames = ["prismatix.json", "project.pxproject"];

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function safeVirtual(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && !value.startsWith("/") && !value.includes("\\") &&
    !value.includes(":") && value.split("/").every((part) => part.length > 0 && part !== "." && part !== "..");
}

const toFs = (root: string, virtual: string) => path.join(root, ...virtual.split("/"));

// Files the check reads, by folder watch -----------------------------------------

interface Stamp {
  /** -1: missing. */
  mtime: number;
  size: number;
  /**
   * Changes the watch reported before this stamp was taken. Times can be
   * coarse (exFAT and FAT keep two seconds), so a reported change counts even
   * when time and size stayed the same.
   */
  seen: number;
}

const caseless = process.platform === "win32" || process.platform === "darwin";
const fileKey = (file: string) => caseless ? path.resolve(file).toLowerCase() : path.resolve(file);
const inside = (key: string, folder: string) => key.startsWith(folder.endsWith(path.sep) ? folder : folder + path.sep);
/**
 * Without the bridge's feed (a script, a test, a project the page has not
 * asked the bridge to watch), Windows and macOS watch a project as one tree
 * (one handle on its root): a watch on a folder inside would stop that
 * folder's parent from being renamed or moved to the trash on Windows. Linux
 * watches each folder that holds a file the check reads (a recursive watch
 * there is one inotify watch per folder, node_modules included).
 */
const watchTrees = process.platform === "win32" || process.platform === "darwin";
const maxWatches = 64;

/**
 * Stamps (time and size) of the files a check reads. A stamp is trusted until
 * the watch reports a change to that file or a folder above it, or loses
 * track (a change without a name, an error); files no watch covers are
 * stat'ed every time.
 *
 * In the bridge the watch is the bridge's own, one recursive watch per open
 * project, whose events arrive through `feed` and `setFed` (watch-feed.ts):
 * it covers the project except what `isIgnoredWatchPath` skips. Only a project
 * without that feed gets watches of this class's own.
 */
export class Stamps {
  /** Watched folder (a project root, or on Linux a folder) -> its watch; null: it failed. */
  private watches = new Map<string, FSWatcher | null>();
  /** Projects whose changes the bridge feeds in: root key -> the root as given. */
  private fed = new Map<string, string>();
  private current: string | null = null;
  private stamps = new Map<string, Stamp>();
  /** Counts reported changes per file, so a stat racing a change is not trusted. */
  private changes = new Map<string, number>();
  private trusted = new Set<string>();

  private forget(key: string) {
    this.trusted.delete(key);
    this.changes.set(key, (this.changes.get(key) ?? 0) + 1);
  }

  /** A changed path: that file, or a folder whose files all moved, went or came. */
  private changed(key: string) {
    this.forget(key);
    for (const known of [...this.trusted]) if (inside(known, key)) this.forget(known);
  }

  /** The bridge started (or stopped) watching a project; its changes now arrive through `feed`. */
  setFed(root: string, on: boolean) {
    const key = fileKey(root);
    if (on === this.fed.has(key)) return;
    if (on) {
      this.fed.set(key, root);
      // This class's own watches of that project are no longer needed.
      for (const [folder, watcher] of this.watches) {
        if (folder !== key && !inside(folder, key)) continue;
        watcher?.close();
        this.watches.delete(folder);
      }
      if (this.current === key) this.current = null;
    } else {
      this.fed.delete(key);
      if (this.current === key) this.current = null;
    }
    // Changes before the switch were reported to the other watch.
    this.changed(key);
  }

  /** A change the bridge's watch reported; null: it lost track of what changed. */
  feed(root: string, relative: string | null) {
    const key = fileKey(root);
    if (!this.fed.has(key)) return;
    this.changed(relative === null || relative === "" ? key : fileKey(path.join(root, ...relative.split("/"))));
  }

  private watch(folder: string, recursive: boolean): boolean {
    if (this.watches.has(folder)) return this.watches.get(folder) !== null;
    if (this.watches.size >= maxWatches) return false;
    let watcher: FSWatcher | null = null;
    try {
      watcher = watch(folder, {persistent: false, recursive}, (_event, name) => {
        if (typeof name === "string" && name.length > 0) this.changed(fileKey(path.join(folder, name)));
        else this.changed(folder);
      });
      watcher.on("error", () => {
        watcher?.close();
        this.watches.set(folder, null);
        this.changed(folder);
      });
    } catch {
      watcher = null;
    }
    this.watches.set(folder, watcher);
    return watcher !== null;
  }

  /** Watches a project's tree (Windows, macOS), closing the trees of projects checked before it. */
  project(root: string) {
    const key = fileKey(root);
    if (this.fed.has(key)) {
      // Fed projects need no watch of ours; an earlier project's tree can go.
      if (this.current !== key) this.closeWatches();
      this.current = key;
      return;
    }
    if (!watchTrees) return;
    if (this.watches.has(key)) return;
    this.closeWatches();
    this.current = key;
    this.watch(key, true);
  }

  private closeWatches() {
    for (const [folder, watcher] of this.watches) {
      watcher?.close();
      this.watches.delete(folder);
    }
    this.trusted.clear();
  }

  private covered(key: string, file: string): boolean {
    for (const [folder, root] of this.fed) {
      if (!inside(key, folder)) continue;
      return !isIgnoredWatchPath(path.relative(root, file).split(path.sep).join("/"));
    }
    if (!watchTrees) return this.watch(path.dirname(key), false);
    for (const [folder, watcher] of this.watches) if (watcher && inside(key, folder)) return true;
    return false;
  }

  async stamp(file: string): Promise<Stamp> {
    const key = fileKey(file);
    const known = this.stamps.get(key);
    if (known && this.trusted.has(key)) return known;
    // Watch first, then stat: a change after the watch starts is reported.
    const watching = this.covered(key, file);
    const before = this.changes.get(key) ?? 0;
    let value: Stamp;
    try {
      const info = await stat(file);
      value = {mtime: info.mtimeMs, size: info.size, seen: before};
    } catch {
      value = {mtime: -1, size: 0, seen: before};
    }
    this.stamps.set(key, value);
    if (watching && (this.changes.get(key) ?? 0) === before) this.trusted.add(key);
    return value;
  }

  /** Every stamp is taken again (the file list changed; a failed watch may work now). */
  distrust() {
    this.trusted.clear();
    for (const [folder, watcher] of this.watches) if (watcher === null) this.watches.delete(folder);
  }

  close() {
    for (const watcher of this.watches.values()) watcher?.close();
    this.watches.clear();
    this.fed.clear();
    this.current = null;
    this.trusted.clear();
    this.stamps.clear();
  }
}

const stamps = new Stamps();
const sameStamp = (a: Stamp | undefined, b: Stamp) => a !== undefined && a.mtime === b.mtime && a.size === b.size && a.seen === b.seen;

async function mtime(file: string): Promise<number> {
  return (await stamps.stamp(file)).mtime;
}

async function readJson(root: string, virtual: unknown, into: Record<string, unknown>) {
  if (!safeVirtual(virtual) || Object.hasOwn(into, virtual)) return;
  try {
    into[virtual] = JSON.parse(await readFile(toFs(root, virtual), "utf8")) as unknown;
  } catch {
    // Missing or broken: the full validation reports it.
  }
}

let configMemo: {text: string; root: string; manifest: string; files: string[]} | undefined;

/** The project documents whose change means a new model. */
async function configFiles(root: string, manifest: string): Promise<string[]> {
  const text = await sourceText(manifest);
  if (text !== null && configMemo?.text === text && configMemo.root === root && configMemo.manifest === manifest) return configMemo.files;
  const files = [manifest];
  try {
    if (text === null) throw new Error("unreadable");
    const raw = object(JSON.parse(text) as unknown) ?? {};
    for (const value of [raw.storyIndex ?? "Story/story.pxindex", raw.gameCatalog ?? "Content/game.pxgame"]) if (safeVirtual(value)) files.push(toFs(root, value));
    for (const value of Array.isArray(raw.extensions) ? raw.extensions : []) if (safeVirtual(value)) files.push(toFs(root, value));
    for (const value of Array.isArray(raw.characters) ? raw.characters : []) {
      const source = object(value)?.source;
      if (safeVirtual(source)) files.push(toFs(root, source));
    }
    for (const value of Array.isArray(raw.storyMacros) ? raw.storyMacros : []) if (safeVirtual(value)) files.push(toFs(root, value));
    for (const value of Array.isArray(raw.storyPerformances) ? raw.storyPerformances : []) if (safeVirtual(value)) files.push(toFs(root, value));
    const locales = Array.isArray(raw.supportedLocales) ? raw.supportedLocales : [raw.defaultLocale ?? "en-US"];
    for (const locale of locales) if (typeof locale === "string") files.push(toFs(root, `Content/Localization/${locale}.json`));
  } catch {
    // An unreadable manifest is still keyed by its own time.
  }
  if (text !== null) configMemo = {text, root, manifest, files};
  return files;
}

function walk(root: string, virtual: string, into: Set<string>) {
  let entries;
  try {
    entries = readdirSync(toFs(root, virtual), {withFileTypes: true});
  } catch {
    return;
  }
  for (const entry of entries) {
    const child = `${virtual}/${entry.name}`;
    if (entry.isDirectory()) walk(root, child, into);
    else if (entry.isFile()) into.add(child);
  }
}

async function load(root: string, sdk: Sdk, key: string): Promise<Model> {
  const manifestName = manifestNames.find((name) => existsSync(path.join(root, name))) ?? manifestNames[0]!;
  const model: Model = {
    key, sdk, root, valid: false, projectId: "project", defaultLocale: "en-US", storyIndexPath: "Story/story.pxindex",
    characters: [], extensions: [], resourceAssets: [], resources: new Map(), storyMacroPaths: [], storyPerformancePaths: [], portraitPaths: [],
    ignoredWarnings: new Set(),
  };
  let authored: Record<string, unknown> | undefined;
  try {
    authored = object(JSON.parse(await readFile(path.join(root, manifestName), "utf8")) as unknown);
  } catch {
    return model;
  }
  if (!authored) return model;
  // As compileProject does: a malformed list turns nothing off.
  const ignored = sdk.ignoredWarningCodes as ((project: unknown) => ReadonlySet<string>) | undefined;
  try {
    if (ignored) model.ignoredWarnings = ignored(authored);
  } catch {
    // Nothing is turned off.
  }
  // The CLI compiles TSX screens to .pxui before normalizing; Story never
  // needs those documents, only a manifest that validates.
  const raw = structuredClone(authored);
  const entryPoints = object(raw.uiEntryPoints);
  for (const [route, file] of Object.entries(entryPoints ?? {}))
    if (typeof file === "string") entryPoints![route] = file.replace(/\.(?:jsx|tsx)$/iu, ".pxui");
  for (const component of Array.isArray(raw.uiComponents) ? raw.uiComponents : []) {
    const descriptor = object(component);
    if (typeof descriptor?.source === "string") descriptor.source = descriptor.source.replace(/\.(?:jsx|tsx)$/iu, ".pxuicomponent");
  }
  for (const splash of Array.isArray(object(raw.settings)?.["player.splashes"]) ? object(raw.settings)!["player.splashes"] as unknown[] : []) {
    const descriptor = object(splash);
    if (typeof descriptor?.scene === "string") descriptor.scene = descriptor.scene.replace(/\.(?:jsx|tsx)$/iu, ".pxui");
  }
  // As in the CLI, Story/story.pxindex is the index when none is named.
  if (raw.storyIndex === undefined && existsSync(toFs(root, "Story/story.pxindex"))) raw.storyIndex = "Story/story.pxindex";
  const documents: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  await readJson(root, raw.storyIndex, documents);
  await readJson(root, raw.gameCatalog, documents);
  for (const file of Array.isArray(raw.extensions) ? raw.extensions : []) await readJson(root, file, documents);
  for (const descriptor of Array.isArray(raw.characters) ? raw.characters : []) await readJson(root, object(descriptor)?.source, documents);
  const locales: Record<string, unknown> = {};
  const supported = Array.isArray(raw.supportedLocales) ? raw.supportedLocales : [typeof raw.defaultLocale === "string" ? raw.defaultLocale : "en-US"];
  for (const locale of supported) {
    if (typeof locale !== "string") continue;
    try {
      locales[locale] = JSON.parse(await readFile(toFs(root, `Content/Localization/${locale}.json`), "utf8")) as unknown;
    } catch {
      // A missing locale document is a validation error, not an editor one.
    }
  }
  let storyPath: string | undefined;
  if (typeof raw.storyIndex !== "string") {
    if (existsSync(toFs(root, "Story/main.pxstory"))) storyPath = "Story/main.pxstory";
    else {
      const found = new Set<string>();
      walk(root, "Story", found);
      const stories = [...found].filter((file) => file.toLowerCase().endsWith(".pxstory"));
      if (stories.length === 1) storyPath = stories[0];
    }
  }
  let normalized;
  try {
    normalized = sdk.normalizeProject({project: raw, documents, locales, projectPath: "project.pxproject", ...(storyPath ? {storyPath} : {})});
  } catch {
    return model;
  }
  if (!normalized.valid || !normalized.value) return model;
  const value = normalized.value;
  const project = value.project;
  model.projectId = project.id ?? "project";
  model.defaultLocale = project.defaultLocale ?? "en-US";
  model.storyIndexPath = project.storyIndex;
  const index = value.documents[project.storyIndex] as StoryIndex | undefined;
  if (!index || !Array.isArray(index.scenes)) return model;
  model.storyIndex = index;
  const validated = <T>(contract: string, file: string): T | undefined => {
    const document = value.documents[file];
    if (document === undefined) return undefined;
    try {
      const result = sdk.validateDocument<T>(contract, document, file);
      return result.valid ? result.value : undefined;
    } catch {
      return undefined;
    }
  };
  model.game = validated<{variables: unknown[]}>("game", project.gameCatalog);
  for (const file of project.extensions) {
    const extension = validated<unknown>("extension", file);
    if (extension !== undefined) model.extensions.push(extension);
  }
  const aliases: Record<string, string> = {};
  for (const asset of project.assets ?? []) {
    const record = object(asset);
    if (typeof record?.id === "string" && typeof record.source === "string" && typeof record.kind === "string") {
      model.resourceAssets.push({id: record.id, source: record.source, kind: record.kind, ...(typeof record.name === "string" ? {name: record.name} : {})});
      aliases[record.id] = `asset:${record.id.toLowerCase()}`;
    }
  }
  for (const [locale, document] of Object.entries(value.locales)) {
    const resources: Record<string, string> = {...aliases};
    for (const [id, file] of Object.entries(object(object(document)?.resources) ?? {})) if (typeof file === "string") resources[id] = file;
    model.resources.set(locale, resources);
  }
  for (const descriptor of project.characters ?? []) {
    const character = validated<{expressions?: {assetId?: string}[]}>("character", descriptor.source);
    if (character === undefined) continue;
    model.characters.push(character);
    const authoredCharacter = object(documents[descriptor.source]);
    for (const expression of Array.isArray(authoredCharacter?.expressions) ? authoredCharacter.expressions : []) {
      const asset = object(expression)?.assetPath;
      if (typeof asset === "string" && asset.endsWith(".pxportrait")) model.portraitPaths.push(asset);
    }
  }
  // Story asset short names resolve against the files the build packages.
  const known = new Set<string>();
  for (const include of value.resourceIncludes ?? []) {
    if (!safeVirtual(include) || [".prismatix", ".git", "node_modules"].includes(include.split("/")[0]!.toLowerCase())) continue;
    let info;
    try {
      info = statSync(toFs(root, include));
    } catch {
      continue;
    }
    if (info.isDirectory()) walk(root, include, known);
    else if (info.isFile()) known.add(include);
  }
  // Like the CLI, each storyAssets root lists every file under it.
  for (const roots of Object.values(object(authored.storyAssets) ?? {}))
    for (const assetRoot of Array.isArray(roots) ? roots : []) if (safeVirtual(assetRoot)) walk(root, assetRoot, known);
  for (const asset of model.resourceAssets) known.add(asset.source);
  const createIndex = sdk.createStoryAssetIndex as ((roots: unknown, files: string[]) => unknown) | undefined;
  if (value.storyAssets !== undefined && createIndex) model.storyAssets = createIndex(value.storyAssets, [...known].sort());
  model.storyMacroPaths = value.storyMacros ?? [];
  model.storyPerformancePaths = value.storyPerformances ?? [];
  model.valid = true;
  return model;
}

const models = new Map<string, Promise<Model>>();
const revisions = new Map<string, number>();

async function modelFor(root: string, sdkPath: string, revision: number): Promise<Model> {
  stamps.project(root);
  if (revisions.get(root) !== revision) {
    revisions.set(root, revision);
    stamps.distrust();
  }
  let manifest = path.join(root, manifestNames[0]!);
  for (const name of manifestNames) {
    if ((await mtime(path.join(root, name))) < 0) continue;
    manifest = path.join(root, name);
    break;
  }
  const files = await configFiles(root, manifest);
  const times = await Promise.all(files.map((file) => stamps.stamp(file)));
  // The file list revision covers assets coming and going.
  const key = `${sdkPath}|${revision}|${files.map((file, at) => `${file}:${times[at]!.mtime}:${times[at]!.size}:${times[at]!.seen}`).join("|")}`;
  const cached = models.get(root);
  if (cached) {
    const model = await cached.catch(() => null);
    if (model?.key === key) return model;
  }
  const sdk = await import(pathToFileURL(sdkPath).href) as Sdk;
  const pending = load(root, sdk, key);
  models.set(root, pending);
  // One project is checked at a time; an earlier one's model goes.
  for (const other of models.keys()) if (other !== root) models.delete(other);
  return pending;
}

// Files read from disk (the manifest, macros, portraits, identity maps), kept by stamp.
const sources = new Map<string, {stamp: Stamp; text: string | null}>();

async function sourceText(file: string): Promise<string | null> {
  const current = await stamps.stamp(file);
  const hit = sources.get(file);
  if (hit && sameStamp(hit.stamp, current)) return hit.text;
  const text = current.mtime < 0 ? null : await readFile(file, "utf8").catch(() => null);
  sources.set(file, {stamp: current, text});
  return text;
}

type Collect = (files: object[]) => {declarations: unknown[]};

/** What another scene adds to a check: its labels and its [var] declarations. */
interface SceneFacts {
  stamp: Stamp;
  /** null: the file is missing or unreadable. */
  stub: string | null;
  declarations: unknown[];
  /** Reading its declarations threw: the merge is left out, as it was for one call over every scene. */
  failed: boolean;
}

const sceneFacts = new Map<string, SceneFacts>();

async function otherScene(file: string, virtual: string, collect: Collect | undefined): Promise<SceneFacts> {
  const current = await stamps.stamp(file);
  const hit = sceneFacts.get(file);
  if (hit && sameStamp(hit.stamp, current)) return hit;
  const text = current.mtime < 0 ? null : await readFile(file, "utf8").catch(() => null);
  let declarations: unknown[] = [];
  let failed = false;
  if (text !== null && collect) {
    try {
      declarations = collect([{path: virtual, source: text}]).declarations;
    } catch {
      failed = true;
    }
  }
  const facts = {stamp: current, stub: text === null ? null : labelStub(text), declarations, failed};
  sceneFacts.set(file, facts);
  return facts;
}

let macroMemo: {model: Model; paths: string[]; sources: string[]; library: unknown} | undefined;
let performanceMemo: {model: Model; sources: string[]; library: unknown} | undefined;

/**
 * The stock performances with the project's .pxperform files on top, as the
 * compile reads them (`performances`); an SDK before them has none.
 */
async function performanceLibrary(model: Model, read: (file: string) => Promise<string | undefined>): Promise<unknown> {
  const create = model.sdk.createStoryPerformanceLibrary as ((files: object[]) => {library: unknown}) | undefined;
  if (!create || model.storyPerformancePaths.length === 0) return undefined;
  const sources = await Promise.all(model.storyPerformancePaths.map(async (file) => (await read(file)) ?? ""));
  if (performanceMemo?.model === model && performanceMemo.sources.every((source, at) => source === sources[at])) return performanceMemo.library;
  // A missing file is the full check's to report (PXBUILD1123): the rest still load.
  const files = model.storyPerformancePaths.map((file, at) => ({path: file, source: sources[at]!})).filter((file) => file.source !== "");
  const library = create(files).library;
  performanceMemo = {model, sources, library};
  return library;
}
const portraitDocuments = new Map<string, {text: string; value: unknown}>();
let portraitMemo: {model: Model; texts: (string | undefined)[]; index: unknown} | undefined;
/** Whether the files a scene names exist, for one model (its key covers the file-list revision). */
let existing: {model: Model; files: Map<string, boolean>} | undefined;

/** The bridge started or stopped watching a project: its changes now come through `feedStoryChange`. */
export function setStoryFeed(root: string, on: boolean) {
  stamps.setFed(root, on);
}

/** A change the bridge's watch reported in a project (a path relative to it; null: it lost track). */
export function feedStoryChange(root: string, relative: string | null) {
  stamps.feed(root, relative);
}

/** Forgets every cached file and model, and stops watching (tests, a worker closing). */
export function resetStoryCaches() {
  stamps.close();
  models.clear();
  revisions.clear();
  sources.clear();
  sceneFacts.clear();
  portraitDocuments.clear();
  configMemo = macroMemo = portraitMemo = existing = undefined;
  performanceMemo = undefined;
}

function labelStub(text: string): string {
  // Never empty: an empty source reads as a missing scene.
  const labels: string[] = ["; labels only"];
  for (const line of text.split(/\r?\n/u)) {
    const match = /^\s*\*(\S+)\s*$/u.exec(line);
    if (match) labels.push(`*${match[1]}`);
  }
  return labels.join("\n");
}

/**
 * compileStoryProject reports an unknown cross-scene target twice: clearly
 * (PXSTORY1304/1305) and again as the internal label it was rewritten to.
 * Keep the clear one (as the VS Code extension does).
 */
function withoutRewriteEchoes(diagnostics: SdkDiagnostic[]): SdkDiagnostic[] {
  const lineKey = (diagnostic: SdkDiagnostic) => diagnostic.span ? `${diagnostic.span.path}:${diagnostic.span.start.line}` : undefined;
  const flow = new Set(diagnostics.filter((item) => item.code === "PXSTORY1304" || item.code === "PXSTORY1305").map(lineKey));
  return diagnostics.filter((item) => {
    if (["PXSTORY1117", "PXSTORY1118", "PXSTORY1119"].includes(item.code)) {
      if (!item.message.includes("pxscene.")) return true;
    } else if (item.code !== "PXSTORY1215") return true;
    return !flow.has(lineKey(item));
  });
}

function toChecked(diagnostic: SdkDiagnostic, fallbackLine = 1): CheckedDiagnostic {
  const span = diagnostic.span;
  return {
    severity: diagnostic.severity,
    code: diagnostic.code,
    message: diagnostic.message,
    ...(diagnostic.details ? {details: diagnostic.details} : {}),
    ...(diagnostic.hint ? {hint: diagnostic.hint} : {}),
    line: span?.start.line ?? fallbackLine,
    column: span?.start.column ?? 1,
    endLine: span?.end.line ?? span?.start.line ?? fallbackLine,
    endColumn: span?.end.column ?? 0,
  };
}

export interface CheckResult {
  status: "project" | "standalone" | "no-sdk";
  diagnostics: CheckedDiagnostic[];
  /** Variables the project declares (catalog and every scene's [var]). */
  variables: string[];
  ms: number;
}

export async function checkStory(params: {projectRoot: string; path: string; text: string; revision?: number}, sdkPath: string | null): Promise<CheckResult> {
  const started = performance.now();
  if (!sdkPath) return {status: "no-sdk", diagnostics: [], variables: [], ms: 0};
  const root = path.resolve(params.projectRoot);
  const model = await modelFor(root, sdkPath, params.revision ?? 0);
  const sdk = model.sdk;
  const virtual = path.relative(root, path.resolve(params.path)).split(path.sep).join("/");
  const scene = model.storyIndex?.scenes.find((item) => Object.values(item.sources).includes(virtual));
  const locale = scene ? Object.entries(scene.sources).find(([, file]) => file === virtual)![0] : model.defaultLocale;

  // The scene's identity map follows its text the way a save would renew it,
  // so an unsaved edit is not reported as a stale map.
  const files: Record<string, string> = Object.create(null) as Record<string, string>;
  files[virtual] = params.text;
  const map = await sourceText(`${path.resolve(params.path)}.pxids.json`);
  if (map !== null) {
    const synchronize = sdk.synchronizeStoryIdentityMap as ((source: string, value: unknown, options: object) => {valid: boolean; map?: unknown}) | undefined;
    const serialize = sdk.serializeStoryIdentityMap as ((value: unknown) => string) | undefined;
    let renewed = map;
    try {
      const synced = synchronize?.(params.text, JSON.parse(map), {path: virtual, renew: true});
      if (synced?.valid && synced.map && serialize) renewed = serialize(synced.map);
    } catch {
      // The compiler reports what is wrong with the map.
    }
    files[`${virtual}.pxids.json`] = renewed;
  }

  // Every scene's declarations join the catalog, as in a build. They are read
  // scene by scene (collectStoryVariableDeclarations reads each file on its
  // own), so another scene is parsed again only when its file changed.
  let game = model.game;
  const collect = sdk.collectStoryVariableDeclarations as Collect | undefined;
  const merge = sdk.mergeStoryVariables as ((game: object, declarations: unknown[]) => {game: {variables: unknown[]}}) | undefined;
  const declarations: unknown[] = [];
  let collected = !!(game && collect && merge);
  if (collected) {
    try {
      declarations.push(...collect!([{path: virtual, source: params.text}]).declarations);
    } catch {
      collected = false;
    }
  }
  if (scene && model.storyIndex) {
    const others = model.storyIndex.scenes.map((other) => other.sources[locale]).filter((file): file is string => !!file && file !== virtual);
    const facts = await Promise.all(others.map((file) => otherScene(toFs(root, file), file, collect)));
    others.forEach((file, at) => {
      const fact = facts[at]!;
      if (fact.stub === null) return;
      files[file] = fact.stub;
      declarations.push(...fact.declarations);
      if (fact.failed) collected = false;
    });
  }
  if (game && collected && merge) {
    try {
      game = merge(game, declarations).game;
    } catch {
      // A conflicting declaration is reported by the compile below.
    }
  }
  const variables = [...new Set((game?.variables ?? []).map((variable) => (variable as {name: string}).name))];

  const read = async (file: string) => files[file] ?? await sourceText(toFs(root, file)) ?? undefined;
  let storyMacros: unknown;
  const macroLibrary = sdk.createStoryMacroLibrary as ((files: object[], extensions: unknown[]) => {library: unknown}) | undefined;
  // A shared commands file checked on its own is not its own library: its [macro]s would read as defined twice.
  const macroPaths = model.storyMacroPaths.filter((file) => file !== virtual);
  if (macroPaths.length > 0 && macroLibrary) {
    const macroSources = await Promise.all(macroPaths.map(async (file) => (await read(file)) ?? ""));
    if (macroMemo?.model === model && macroMemo.paths.join("\n") === macroPaths.join("\n") && macroMemo.sources.every((source, at) => source === macroSources[at])) storyMacros = macroMemo.library;
    else {
      storyMacros = macroLibrary(macroPaths.map((file, at) => ({path: file, source: macroSources[at]!})), model.extensions).library;
      macroMemo = {model, paths: macroPaths, sources: macroSources, library: storyMacros};
    }
  }
  const performances = await performanceLibrary(model, read);
  let portraits: unknown;
  const portraitIndex = sdk.createStoryPortraitIndex as ((documents: Record<string, unknown>) => unknown) | undefined;
  const parseDocument = sdk.parseDocument as ((contract: string, text: string, file: string) => {valid: boolean; value?: unknown}) | undefined;
  if (portraitIndex && parseDocument && /^[ \t]*\[\s*face\s/mu.test(params.text)) {
    const texts = await Promise.all(model.portraitPaths.map(read));
    if (portraitMemo?.model === model && portraitMemo.texts.every((text, at) => text === texts[at])) portraits = portraitMemo.index;
    else {
      const documents: Record<string, unknown> = {};
      model.portraitPaths.forEach((file, at) => {
        const text = texts[at];
        if (text === undefined) return;
        let known = portraitDocuments.get(file);
        if (known?.text !== text) {
          const parsed = parseDocument("portrait", text, file);
          known = {text, value: parsed.valid ? parsed.value : undefined};
          portraitDocuments.set(file, known);
        }
        if (known.value !== undefined) documents[file] = known.value;
      });
      portraits = portraitIndex(documents);
      portraitMemo = {model, texts, index: portraits};
    }
  }

  const shared = {
    documentId: model.projectId,
    characters: model.characters,
    ...(game ? {game} : {}),
    extensions: model.extensions,
    resources: model.resources.get(locale) ?? {},
    resourceAssets: model.resourceAssets,
    ...(model.storyAssets === undefined ? {} : {storyAssets: model.storyAssets}),
    ...(storyMacros === undefined ? {} : {storyMacros}),
    ...(performances === undefined ? {} : {performances}),
    ...(portraits === undefined ? {} : {portraits}),
    // A line being written has no save ID yet: an SDK that knows this option
    // gives it a temporary one and a PXSTORY1405 warning (with its hint)
    // instead of an error, as `prismatix validate` does. Ship stays strict.
    unsyncedStoryIds: "provisional",
    // A picture not drawn yet is a stand-in while writing (a warning with its picker), as `prismatix dev` shows it.
    missingImages: "placeholder",
  };
  const compileProject = sdk.compileStoryProject as ((context: object) => ReturnType<Sdk["compileStory"]>) | undefined;
  const result = model.valid && scene && model.storyIndex && compileProject
    ? compileProject({...shared, storyIndex: model.storyIndex, storyIndexPath: model.storyIndexPath, locale, sourceFiles: files})
    : sdk.compileStory(sdk.parseStory(params.text, virtual), {...shared, locale});

  const diagnostics: CheckedDiagnostic[] = [];
  for (const diagnostic of withoutRewriteEchoes(result.diagnostics)) {
    if (diagnostic.severity === "warning" && model.ignoredWarnings.has(diagnostic.code)) continue;
    const where = diagnostic.span?.path ?? diagnostic.path;
    if (where === virtual) diagnostics.push(toChecked(diagnostic));
    // Problems with the identity map land on the line that asks for one.
    else if (where === `${virtual}.pxids.json`) diagnostics.push(toChecked({...diagnostic, span: undefined}, idsMarkerLine(params.text)));
    else if (where === undefined) diagnostics.push(toChecked(diagnostic));
  }
  if (existing?.model !== model) existing = {model, files: new Map()};
  const known = existing.files;
  const exists = (source: string) => {
    let found = known.get(source);
    if (found === undefined) known.set(source, found = existsSync(toFs(root, source)));
    return found;
  };
  for (const location of result.resourceLocations ?? []) {
    if (location.span.path !== virtual || exists(location.source)) continue;
    // The hint the CLI's build gives for the same problem.
    diagnostics.push(toChecked({severity: "error", code: "PXBUILD1044", message: `Project dependency source is missing: ${location.source}`, span: location.span,
      hint: "Add the file, or fix the path: it starts at the project folder and its letter case must match"}));
  }
  return {status: scene && model.valid ? "project" : "standalone", diagnostics, variables, ms: Math.round(performance.now() - started)};
}

function idsMarkerLine(text: string): number {
  const at = text.split(/\r?\n/u).findIndex((line) => /^\s*;\s*@prismatix-ids/u.test(line));
  return at < 0 ? 1 : at + 1;
}

// Saving lines as a command ("存成自訂指令…") ------------------------------------------

export interface ExtractParams {
  projectRoot: string;
  /** The Story the lines are in (its unsaved text is `text`). */
  path: string;
  text: string;
  /** 1-based, inclusive: whole lines. */
  startLine: number;
  endLine: number;
  name: string;
  description?: string;
  revision?: number;
}

export interface ExtractedParameter {
  name: string;
  /** As written on the [macro] line: character, position, bg, se, ... */
  type: string;
  value: string;
  required: boolean;
}

export interface ExtractResult {
  status: "ok" | "refused" | "no-sdk";
  extraction?: {name: string; parameters: ExtractedParameter[]; definition: string; call: string; source: string};
  diagnostics: CheckedDiagnostic[];
}

/**
 * The engine passes a character as its id, which for a character file
 * without one is an id the loader made up (a UUID nobody writes). The call
 * and the fields keep the name the Story uses for it instead: its first
 * alias, as everywhere else in the Studio.
 */
export function spelledAsAuthored(extraction: NonNullable<ExtractResult["extraction"]>, characters: readonly unknown[]): NonNullable<ExtractResult["extraction"]> {
  const spelled = new Map<string, string>();
  for (const value of characters) {
    const character = object(value);
    const aliases = Array.isArray(character?.aliases) ? character.aliases.filter((alias): alias is string => typeof alias === "string") : [];
    if (typeof character?.id === "string" && aliases.length > 0 && !aliases.includes(character.id)) spelled.set(character.id, aliases[0]!);
  }
  let call = extraction.call;
  const parameters = extraction.parameters.map((parameter) => {
    const alias = parameter.type === "character" ? spelled.get(parameter.value) : undefined;
    if (alias === undefined) return parameter;
    call = call.split(parameter.value).join(alias);
    return {...parameter, value: alias};
  });
  return {...extraction, parameters, call};
}

export interface PerformanceStepInfo {at: number; command: string}

export interface PerformanceInfo {
  name: string;
  labels: Record<string, string>;
  description?: Record<string, string>;
  parameters: {name: string; kind: string; labels: Record<string, string>; default?: string}[];
  length: number;
  steps: PerformanceStepInfo[];
  /** The project file that defines it; absent for a stock one. */
  origin?: string;
}

export type PerformancesResult =
  | {status: "no-sdk"}
  /** `files`: each listed file with its text as read, so an editor opens what the list shows. */
  | {status: "ok"; performances: PerformanceInfo[]; files: {path: string; exists: boolean}[]; diagnostics: SdkDiagnostic[]};

/**
 * The stock performances and the project's own (prismatix.json
 * `storyPerformances`, engine 3072e160), as storyPerformanceList gives them,
 * with what is wrong in the project's files (PXSTORY1450).
 */
export async function listPerformances(params: {projectRoot: string; revision?: number}, sdkPath: string | null): Promise<PerformancesResult> {
  if (!sdkPath) return {status: "no-sdk"};
  const root = path.resolve(params.projectRoot);
  const model = await modelFor(root, sdkPath, params.revision ?? 0);
  const sdk = model.sdk;
  const list = sdk.storyPerformanceList as ((library?: unknown) => PerformanceInfo[]) | undefined;
  const create = sdk.createStoryPerformanceLibrary as ((files: object[]) => {library: unknown; diagnostics: SdkDiagnostic[]}) | undefined;
  if (!list || !create) return {status: "no-sdk"};
  const texts = await Promise.all(model.storyPerformancePaths.map((file) => sourceText(toFs(root, file))));
  const files = model.storyPerformancePaths.map((file, at) => ({path: file, exists: texts[at] !== null}));
  const built = create(model.storyPerformancePaths.flatMap((file, at) => (texts[at] === null ? [] : [{path: file, source: texts[at]!}])));
  const performances = list(built.library).map((item) => ({...item, parameters: [...item.parameters], steps: [...item.steps]}));
  return {status: "ok", performances, files, diagnostics: [...built.diagnostics]};
}

/** One `[perform name]` in a Story, as the SDK's findStoryPerformanceUses gives it (engine rc.5). */
export interface PerformanceUse {path: string; line: number; column: number; offset: number; length: number}

export type PerformanceUsesResult = {status: "no-sdk"} | {status: "ok"; uses: PerformanceUse[]};

/**
 * Every `[perform name …]` of a performance in the given Story texts (the
 * Studio's unsaved ones included), by the SDK's findStoryPerformanceUses, for
 * the Performances editor to rename it everywhere. An SDK without the helper
 * (before 0.1.0-rc.5) answers "no-sdk".
 */
export async function performanceUses(params: {files: Record<string, string>; name: string}, sdkPath: string | null): Promise<PerformanceUsesResult> {
  if (!sdkPath) return {status: "no-sdk"};
  const sdk = await import(pathToFileURL(sdkPath).href) as Sdk;
  const find = sdk.findStoryPerformanceUses as ((files: Record<string, string>, name: string) => PerformanceUse[]) | undefined;
  if (!find) return {status: "no-sdk"};
  return {status: "ok", uses: find(params.files, params.name).map((use) => ({path: use.path, line: use.line, column: use.column, offset: use.offset, length: use.length}))};
}

/**
 * The SDK's extractStoryCommand (engine b941f9f6) on a Story's unsaved text,
 * with the project's extensions, shared macro files and characters, so their
 * names are taken, their commands' arguments understood and every spelling of
 * a character proposed as one field (passed as the character's id). Refused with diagnostics
 * that say what to select (PXSTORY1442, PXSTORY1193, PXSTORY1191).
 */
export async function extractCommand(params: ExtractParams, sdkPath: string | null): Promise<ExtractResult> {
  if (!sdkPath) return {status: "no-sdk", diagnostics: []};
  const root = path.resolve(params.projectRoot);
  const model = await modelFor(root, sdkPath, params.revision ?? 0);
  const sdk = model.sdk;
  const extract = sdk.extractStoryCommand as ((source: string, options: object) => {extraction?: ExtractResult["extraction"]; diagnostics: SdkDiagnostic[]}) | undefined;
  if (!extract) return {status: "no-sdk", diagnostics: []};
  const virtual = path.relative(root, path.resolve(params.path)).split(path.sep).join("/");
  let storyMacros: unknown;
  const macroLibrary = sdk.createStoryMacroLibrary as ((files: object[], extensions: unknown[]) => {library: unknown}) | undefined;
  // A shared macro file's own lines are not called from it: only the others' names are taken.
  const shared = model.storyMacroPaths.filter((file) => file !== virtual);
  if (shared.length > 0 && macroLibrary) {
    const sources = await Promise.all(shared.map(async (file) => (await sourceText(toFs(root, file))) ?? ""));
    storyMacros = macroLibrary(shared.map((file, at) => ({path: file, source: sources[at]!})), model.extensions).library;
  }
  const result = extract(params.text, {
    path: virtual, startLine: params.startLine, endLine: params.endLine, name: params.name,
    ...(params.description ? {description: params.description} : {}),
    extensions: model.extensions,
    ...(storyMacros === undefined ? {} : {storyMacros}),
    // A character's name, alias and display name become one field (engine 24f85387); an older SDK ignores it.
    characters: model.characters,
  });
  const diagnostics = result.diagnostics.map((diagnostic) => toChecked(diagnostic, params.startLine));
  return result.extraction ? {status: "ok", extraction: spelledAsAuthored(result.extraction, model.characters), diagnostics} : {status: "refused", diagnostics};
}
