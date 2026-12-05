// The live Story check as it was before it became incremental (commit
// 934dd87, bridge/story-check.ts), kept verbatim as the reference the cached,
// worker-run check must agree with (tests/bridge/story-check.test.ts and
// scripts/bench-story-check.mjs). Do not "fix" it: it is the oracle.

import {existsSync, readdirSync, statSync} from "node:fs";
import {readFile, stat} from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";

// Live diagnostics for one Story while it is being written. The scene is
// compiled the way the CLI compiles it (compileStoryProject with the
// project's characters, game catalog, extensions, resources and Story
// assets), but only this scene: the other scenes stand in as their labels,
// so cross-scene jumps resolve while a check stays a few milliseconds.
// Loaded leniently, like the VS Code extension: a broken project document
// only narrows what is checked.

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
  portraitPaths: string[];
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

async function mtime(file: string): Promise<number> {
  try {
    return (await stat(file)).mtimeMs;
  } catch {
    return -1;
  }
}

async function readJson(root: string, virtual: unknown, into: Record<string, unknown>) {
  if (!safeVirtual(virtual) || Object.hasOwn(into, virtual)) return;
  try {
    into[virtual] = JSON.parse(await readFile(toFs(root, virtual), "utf8")) as unknown;
  } catch {
    // Missing or broken: the full validation reports it.
  }
}

/** The project documents whose change means a new model. */
async function configFiles(root: string, manifest: string): Promise<string[]> {
  const files = [manifest];
  try {
    const raw = object(JSON.parse(await readFile(manifest, "utf8")) as unknown) ?? {};
    for (const value of [raw.storyIndex ?? "Story/story.pxindex", raw.gameCatalog ?? "Content/game.pxgame"]) if (safeVirtual(value)) files.push(toFs(root, value));
    for (const value of Array.isArray(raw.extensions) ? raw.extensions : []) if (safeVirtual(value)) files.push(toFs(root, value));
    for (const value of Array.isArray(raw.characters) ? raw.characters : []) {
      const source = object(value)?.source;
      if (safeVirtual(source)) files.push(toFs(root, source));
    }
    for (const value of Array.isArray(raw.storyMacros) ? raw.storyMacros : []) if (safeVirtual(value)) files.push(toFs(root, value));
    const locales = Array.isArray(raw.supportedLocales) ? raw.supportedLocales : [raw.defaultLocale ?? "en-US"];
    for (const locale of locales) if (typeof locale === "string") files.push(toFs(root, `Content/Localization/${locale}.json`));
  } catch {
    // An unreadable manifest is still keyed by its own time.
  }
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
    characters: [], extensions: [], resourceAssets: [], resources: new Map(), storyMacroPaths: [], portraitPaths: [],
  };
  let authored: Record<string, unknown> | undefined;
  try {
    authored = object(JSON.parse(await readFile(path.join(root, manifestName), "utf8")) as unknown);
  } catch {
    return model;
  }
  if (!authored) return model;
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
  model.valid = true;
  return model;
}

const models = new Map<string, Promise<Model>>();

async function modelFor(root: string, sdkPath: string, revision: number): Promise<Model> {
  const manifest = manifestNames.map((name) => path.join(root, name)).find((file) => existsSync(file)) ?? path.join(root, manifestNames[0]!);
  const files = await configFiles(root, manifest);
  const times = await Promise.all(files.map(mtime));
  // The file list revision covers assets coming and going.
  const key = `${sdkPath}|${revision}|${files.map((file, at) => `${file}:${times[at]}`).join("|")}`;
  const cached = models.get(root);
  if (cached) {
    const model = await cached.catch(() => null);
    if (model?.key === key) return model;
  }
  const sdk = await import(pathToFileURL(sdkPath).href) as Sdk;
  const pending = load(root, sdk, key);
  models.set(root, pending);
  return pending;
}

// Other scenes, read from disk, kept by modification time.
const sources = new Map<string, {mtime: number; text: string | null}>();

async function sourceText(file: string): Promise<string | null> {
  const time = await mtime(file);
  const hit = sources.get(file);
  if (hit && hit.mtime === time) return hit.text;
  const text = time < 0 ? null : await readFile(file, "utf8").catch(() => null);
  sources.set(file, {mtime: time, text});
  return text;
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
  const map = await readFile(`${path.resolve(params.path)}.pxids.json`, "utf8").catch(() => null);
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

  // Every scene's declarations join the catalog, as in a build.
  const declarations: {path: string; source: string}[] = [{path: virtual, source: params.text}];
  if (scene && model.storyIndex) {
    for (const other of model.storyIndex.scenes) {
      const file = other.sources[locale];
      if (!file || file === virtual) continue;
      const text = await sourceText(toFs(root, file));
      if (text === null) continue;
      files[file] = labelStub(text);
      declarations.push({path: file, source: text});
    }
  }
  let game = model.game;
  const collect = sdk.collectStoryVariableDeclarations as ((files: object[]) => {declarations: unknown[]}) | undefined;
  const merge = sdk.mergeStoryVariables as ((game: object, declarations: unknown[]) => {game: {variables: unknown[]}}) | undefined;
  if (game && collect && merge) {
    try {
      game = merge(game, collect(declarations).declarations).game;
    } catch {
      // A conflicting declaration is reported by the compile below.
    }
  }
  const variables = [...new Set((game?.variables ?? []).map((variable) => (variable as {name: string}).name))];

  const read = async (file: string) => files[file] ?? await sourceText(toFs(root, file)) ?? undefined;
  let storyMacros: unknown;
  const macroLibrary = sdk.createStoryMacroLibrary as ((files: object[], extensions: unknown[]) => {library: unknown}) | undefined;
  if (model.storyMacroPaths.length > 0 && macroLibrary) {
    const macroFiles = await Promise.all(model.storyMacroPaths.map(async (file) => ({path: file, source: (await read(file)) ?? ""})));
    storyMacros = macroLibrary(macroFiles, model.extensions).library;
  }
  let portraits: unknown;
  const portraitIndex = sdk.createStoryPortraitIndex as ((documents: Record<string, unknown>) => unknown) | undefined;
  const parseDocument = sdk.parseDocument as ((contract: string, text: string, file: string) => {valid: boolean; value?: unknown}) | undefined;
  if (portraitIndex && parseDocument && /^[ \t]*\[\s*face\s/mu.test(params.text)) {
    const documents: Record<string, unknown> = {};
    for (const file of model.portraitPaths) {
      const text = await read(file);
      const parsed = text === undefined ? undefined : parseDocument("portrait", text, file);
      if (parsed?.valid) documents[file] = parsed.value;
    }
    portraits = portraitIndex(documents);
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
    ...(portraits === undefined ? {} : {portraits}),
    // Since the engine's revision 4 the live check shows missing pictures as stand-ins (story-check.ts).
    missingImages: "placeholder",
  };
  const compileProject = sdk.compileStoryProject as ((context: object) => ReturnType<Sdk["compileStory"]>) | undefined;
  const result = model.valid && scene && model.storyIndex && compileProject
    ? compileProject({...shared, storyIndex: model.storyIndex, storyIndexPath: model.storyIndexPath, locale, sourceFiles: files})
    : sdk.compileStory(sdk.parseStory(params.text, virtual), {...shared, locale});

  const diagnostics: CheckedDiagnostic[] = [];
  for (const diagnostic of withoutRewriteEchoes(result.diagnostics)) {
    const where = diagnostic.span?.path ?? diagnostic.path;
    if (where === virtual) diagnostics.push(toChecked(diagnostic));
    // Problems with the identity map land on the line that asks for one.
    else if (where === `${virtual}.pxids.json`) diagnostics.push(toChecked({...diagnostic, span: undefined}, idsMarkerLine(params.text)));
    else if (where === undefined) diagnostics.push(toChecked(diagnostic));
  }
  for (const location of result.resourceLocations ?? []) {
    if (location.span.path !== virtual || existsSync(toFs(root, location.source))) continue;
    diagnostics.push(toChecked({severity: "error", code: "PXBUILD1044", message: `Project dependency source is missing: ${location.source}`, span: location.span}));
  }
  return {status: scene && model.valid ? "project" : "standalone", diagnostics, variables, ms: Math.round(performance.now() - started)};
}

function idsMarkerLine(text: string): number {
  const at = text.split(/\r?\n/u).findIndex((line) => /^\s*;\s*@prismatix-ids/u.test(line));
  return at < 0 ? 1 : at + 1;
}
