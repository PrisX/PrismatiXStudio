// Screens: compiles a project's TSX screen to its canonical PrismatiX UI
// document with the project's own toolchain (the TypeScript and Authoring SDK
// its CLI uses), exactly as `prismatix validate` lowers it, so the Studio can
// draw and inspect any screen, including hand-written ones with code in them.
//
// screens.compile  {projectRoot, path, check?} -> {document, sources, diagnostics, ...}
// screens.contract {projectRoot}               -> Player data paths, lookup names, actions

import {existsSync, readFileSync, realpathSync, statSync} from "node:fs";
import {readdir, readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import path from "node:path";
import {pathToFileURL} from "node:url";
import vm from "node:vm";
import {methods as core, type BridgeContext} from "./methods.ts";

type Handler = (params: never, context: BridgeContext) => unknown;

interface Toolchain {
  cliDirectory: string;
  sdkDirectory: string;
  source: "project" | "engine";
  // The TypeScript compiler API the CLI ships ("typescript-compiler").
  ts: TypeScriptApi;
  sdk: Record<string, unknown>;
  jsxRuntime: Record<string, unknown>;
  jsxDevRuntime: Record<string, unknown>;
  version: string | null;
}

// The small part of the TypeScript API used here, typed loosely so the bridge
// does not need TypeScript's declarations at build time.
interface TypeScriptApi {
  version: string;
  transpileModule(text: string, options: Record<string, unknown>): {outputText: string; diagnostics?: TsDiagnostic[]};
  createCompilerHost(options: Record<string, unknown>): Record<string, unknown> & {
    resolveModuleNames?: unknown;
  };
  createProgram(input: {rootNames: string[]; options: Record<string, unknown>; host: unknown}): {
    getSourceFile(name: string): unknown;
  };
  getPreEmitDiagnostics(program: unknown): TsDiagnostic[];
  resolveModuleName(name: string, containing: string, options: Record<string, unknown>, host: unknown): {resolvedModule?: unknown};
  flattenDiagnosticMessageText(message: unknown, newline: string): string;
  ScriptTarget: Record<string, number>;
  ModuleKind: Record<string, number>;
  ModuleResolutionKind: Record<string, number>;
  JsxEmit: Record<string, number>;
  Extension: Record<string, string>;
  DiagnosticCategory: Record<string, number>;
}

interface TsDiagnostic {
  category: number;
  code: number;
  messageText: unknown;
  start?: number;
  length?: number;
  file?: {fileName: string; text: string; getLineAndCharacterOfPosition(position: number): {line: number; character: number}};
}

export interface ScreenDiagnostic {
  severity: "error" | "warning" | "information";
  code: string;
  message: string;
  details?: string;
  /** Project-relative file the diagnostic belongs to. */
  path?: string;
  line?: number;
  column?: number;
  /** Canonical node index, when the diagnostic names one. */
  node?: number;
}

const sdkSpecifiers = new Set([
  "@prismatix/authoring-sdk",
  "@prismatix/authoring-sdk/jsx-runtime",
  "@prismatix/authoring-sdk/jsx-dev-runtime",
]);

function toPosix(value: string) {
  return value.replaceAll("\\", "/");
}

function requireAbsolute(value: unknown, name: string): string {
  if (typeof value !== "string" || !path.isAbsolute(value)) throw Object.assign(new Error(`${name} must be an absolute path`), {code: "bad-path"});
  return path.normalize(value);
}

/** Walks up from `from` looking for node_modules/<name>, like Node's resolver. */
function packageDirectory(name: string, from: string): string | null {
  let directory = from;
  for (;;) {
    const candidate = path.join(directory, "node_modules", ...name.split("/"));
    if (existsSync(path.join(candidate, "package.json"))) return realpathSync(candidate);
    const parent = path.dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
}

function exportTarget(directory: string, subpath: string): string {
  const manifest = JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8")) as {
    exports?: Record<string, string | {import?: string; default?: string}>;
    main?: string;
  };
  const entry = manifest.exports?.[subpath];
  const target = typeof entry === "string" ? entry : entry?.import ?? entry?.default ?? (subpath === "." ? manifest.main : undefined);
  if (!target) throw new Error(`${directory} does not export ${subpath}`);
  return path.join(directory, target);
}

const toolchains = new Map<string, Promise<Toolchain>>();

async function loadToolchain(projectRoot: string): Promise<Toolchain> {
  const locate = core["cli.locate"] as (params: {projectRoot?: string}) => Promise<{cli: string | null; source: "project" | "engine" | null}>;
  const located = await locate({projectRoot});
  if (!located.cli || !located.source) throw Object.assign(new Error("No PrismatiX CLI was found for this project"), {code: "no-cli"});
  // <cli>/dist/src/cli.js -> <cli>
  const cliDirectory = realpathSync(path.resolve(path.dirname(located.cli), "..", ".."));
  const sdkDirectory = packageDirectory("@prismatix/authoring-sdk", cliDirectory);
  if (!sdkDirectory) throw Object.assign(new Error("The CLI's Authoring SDK was not found"), {code: "no-sdk"});
  // Node caches ES modules, so a rebuilt SDK takes a bridge restart; the
  // stamp only keeps a failed load (a stale build) from being cached.
  let stamp = 0;
  try {
    stamp = statSync(exportTarget(sdkDirectory, ".")).mtimeMs;
  } catch {
    // Reported when the import fails.
  }
  const key = `${cliDirectory}|${stamp}`;
  let pending = toolchains.get(key);
  if (!pending) {
    pending = (async () => {
      const requireFromCli = createRequire(path.join(cliDirectory, "package.json"));
      const ts = requireFromCli("typescript-compiler") as TypeScriptApi;
      const load = async (subpath: string) =>
        await import(pathToFileURL(exportTarget(sdkDirectory, subpath)).href) as Record<string, unknown>;
      const [sdk, jsxRuntime, jsxDevRuntime] = await Promise.all([load("."), load("./jsx-runtime"), load("./jsx-dev-runtime")]);
      return {
        cliDirectory, sdkDirectory, source: located.source!, ts, sdk, jsxRuntime, jsxDevRuntime,
        version: typeof sdk.authoringSdkVersion === "string" ? sdk.authoringSdkVersion : null,
      };
    })();
    toolchains.set(key, pending);
    pending.catch(() => toolchains.delete(key));
  }
  return pending;
}

const localExtensions = [".tsx", ".ts", ".jsx", ".js", ".mts", ".mjs"];

function isFile(target: string): boolean {
  try {
    return statSync(target).isFile();
  } catch {
    return false;
  }
}

function resolveLocal(fromFile: string, specifier: string): string {
  const base = path.resolve(path.dirname(fromFile), specifier);
  if (isFile(base)) return base;
  for (const extension of localExtensions) if (isFile(base + extension)) return base + extension;
  // `./Shared.js` written for a `.tsx` file, the TypeScript convention.
  const stripped = base.replace(/\.[cm]?js$/u, "");
  for (const extension of localExtensions) if (isFile(stripped + extension)) return stripped + extension;
  for (const extension of localExtensions) {
    const index = path.join(base, `index${extension}`);
    if (isFile(index)) return index;
  }
  throw new Error(`Cannot find the module ${specifier} imported by ${fromFile}`);
}

function lineColumn(text: string, offset: number) {
  let line = 1;
  let last = 0;
  for (let index = 0; index < offset && index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) {
      line += 1;
      last = index + 1;
    }
  }
  return {line, column: offset - last + 1};
}

function tsDiagnostics(ts: TypeScriptApi, values: readonly TsDiagnostic[], root: string): ScreenDiagnostic[] {
  return values.filter((value) => value.category === ts.DiagnosticCategory.Error).map((value) => {
    const position = value.file && value.start !== undefined ? lineColumn(value.file.text, value.start) : undefined;
    return {
      severity: "error" as const,
      code: `TS${value.code}`,
      message: ts.flattenDiagnosticMessageText(value.messageText, "\n"),
      ...(value.file ? {path: toPosix(path.relative(root, value.file.fileName))} : {}),
      ...(position ?? {}),
    };
  });
}

function compilerOptions(ts: TypeScriptApi) {
  return {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    jsxImportSource: "@prismatix/authoring-sdk",
    strict: true,
    noEmit: true,
    allowJs: true,
    checkJs: true,
    allowImportingTsExtensions: true,
    isolatedModules: true,
    verbatimModuleSyntax: true,
    skipLibCheck: true,
  };
}

/** The same type check `prismatix validate` runs (slower; on request). */
function typeCheck(toolchain: Toolchain, root: string, file: string): ScreenDiagnostic[] {
  const {ts} = toolchain;
  const options = compilerOptions(ts);
  const host = ts.createCompilerHost(options);
  const declaration = (specifier: string) =>
    exportTarget(toolchain.sdkDirectory, specifier === "@prismatix/authoring-sdk" ? "." : `./${specifier.split("/").pop()}`).replace(/\.js$/u, ".d.ts");
  host.resolveModuleNames = (names: string[], containing: string) => names.map((name) => {
    if (sdkSpecifiers.has(name)) return {resolvedFileName: declaration(name), extension: ts.Extension.Dts, isExternalLibraryImport: true};
    return ts.resolveModuleName(name, containing, options, host).resolvedModule;
  });
  const program = ts.createProgram({rootNames: [file], options, host});
  return tsDiagnostics(ts, ts.getPreEmitDiagnostics(program), root);
}

interface JsxSource {
  fileName: string;
  lineNumber: number;
  columnNumber: number;
}

/**
 * Evaluates the screen module and its local imports in this process. The
 * module text is transpiled to CommonJS so nothing is written to disk and no
 * module stays cached between compiles; SDK imports are the CLI's own SDK.
 */
function evaluate(toolchain: Toolchain, root: string, entry: string, diagnostics: ScreenDiagnostic[]): unknown {
  const {ts} = toolchain;
  const cache = new Map<string, {exports: Record<string, unknown>}>();
  const load = (file: string): Record<string, unknown> => {
    const cached = cache.get(file);
    if (cached) return cached.exports;
    const relative = toPosix(path.relative(root, file));
    if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error(`Imported authoring module is outside the project: ${file}`);
    const text = readFileSync(file, "utf8");
    const output = ts.transpileModule(text, {
      fileName: file,
      reportDiagnostics: true,
      compilerOptions: {
        target: ts.ScriptTarget.ES2023,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSXDev,
        jsxImportSource: "@prismatix/authoring-sdk",
        esModuleInterop: false,
        isolatedModules: true,
      },
    });
    const syntax = tsDiagnostics(ts, output.diagnostics ?? [], root);
    if (syntax.length > 0) {
      diagnostics.push(...syntax);
      throw new Error("syntax");
    }
    const module = {exports: {} as Record<string, unknown>};
    cache.set(file, module);
    const requireModule = (specifier: string): unknown => {
      if (specifier === "@prismatix/authoring-sdk") return toolchain.sdk;
      if (specifier === "@prismatix/authoring-sdk/jsx-runtime") return toolchain.jsxRuntime;
      if (specifier === "@prismatix/authoring-sdk/jsx-dev-runtime") return toolchain.jsxDevRuntime;
      if (specifier.startsWith(".")) return load(resolveLocal(file, specifier));
      throw new Error(`Screens can import the Authoring SDK and project files only, not ${specifier}`);
    };
    const wrapper = vm.runInThisContext(
      `(function (exports, require, module, __filename, __dirname) {${output.outputText}\n})`,
      {filename: file},
    ) as (...args: unknown[]) => void;
    wrapper(module.exports, requireModule, module, file, path.dirname(file));
    return module.exports;
  };
  return load(entry).default;
}

const fragment = Symbol.for("prismatix.ui.authoring.fragment");
const structuralKinds = new Set(["control", "stack", "hbox", "vbox", "grid", "group"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

interface AuthoredElement {
  type?: unknown;
  key?: string | number;
  props?: {definition?: {category?: string; kind?: string; runtimeType?: string; props?: Record<string, unknown>}; children?: unknown};
}

/**
 * The identity seed of every canonical node, in the order the SDK lowers
 * them (jsx-ui.ts lowerDocument). A node's UUID derives from its seed path;
 * the seed is its name unless the author gave an id, stableId or key. The
 * Studio keeps a seed that is not the name so a converted screen keeps
 * every node identity.
 */
function identitySeeds(authored: unknown): {seeds: string[]; document: {id?: string; stableId?: string}} {
  const flatten = (value: unknown, output: AuthoredElement[] = []): AuthoredElement[] => {
    if (value === null || value === undefined || typeof value === "boolean" || typeof value === "string" || typeof value === "number") return output;
    if (Array.isArray(value)) {
      for (const item of value) flatten(item, output);
      return output;
    }
    const element = value as AuthoredElement;
    if (element.type === fragment) return flatten(element.props?.children, output);
    output.push(element);
    return output;
  };
  const definition = (element: AuthoredElement) => element.props?.definition;
  const top = definition(authored as AuthoredElement);
  if (!top || top.category !== "document") return {seeds: [], document: {}};
  const documentProps = top.props ?? {};
  const seeds: string[] = [];
  const visit = (element: AuthoredElement) => {
    const item = definition(element);
    const props = item?.props ?? {};
    const explicit = props.id ?? props.stableId ?? (element.key === undefined ? undefined : String(element.key)) ??
      (props.key === undefined ? undefined : String(props.key));
    seeds.push(String(explicit ?? props.name ?? item?.runtimeType ?? item?.kind ?? ""));
    for (const child of flatten(props.children)) visit(child);
  };
  const roots = flatten(documentProps.children);
  const rootDefinition = roots.length === 1 ? definition(roots[0]!) : undefined;
  if (roots.length === 1 && rootDefinition?.category === "node" && structuralKinds.has(rootDefinition.kind ?? "")) visit(roots[0]!);
  else {
    seeds.push("__prismatix_implicit_root__");
    for (const root of roots) visit(root);
  }
  const authoredKey = (authored as AuthoredElement).key;
  const id = typeof documentProps.id === "string" ? documentProps.id : undefined;
  const seed = (id !== undefined && !uuidPattern.test(id) ? id : undefined) ??
    (typeof documentProps.stableId === "string" ? documentProps.stableId : undefined) ??
    (authoredKey === undefined ? undefined : String(authoredKey));
  return {seeds, document: {...(id && uuidPattern.test(id) ? {id: id.toLowerCase()} : {}), ...(seed ? {stableId: seed} : {})}};
}

async function compileScreen(params: {projectRoot: string; path: string; check?: boolean; kind?: "scene" | "component"}) {
  const root = requireAbsolute(params.projectRoot, "projectRoot");
  const file = requireAbsolute(params.path, "path");
  const started = Date.now();
  const toolchain = await loadToolchain(root);
  const virtualPath = toPosix(path.relative(root, file));
  const diagnostics: ScreenDiagnostic[] = [];
  const base = {path: toPosix(file), toolchain: {source: toolchain.source, sdk: toPosix(toolchain.sdkDirectory), version: toolchain.version, typescript: toolchain.ts.version}};

  if (/\.(?:pxui|pxuicomponent)$/iu.test(file)) {
    // Already canonical: nothing to lower.
    try {
      const document = JSON.parse(await readFile(file, "utf8")) as unknown;
      return {...base, document, sources: {}, diagnostics, elapsedMs: Date.now() - started};
    } catch (error) {
      diagnostics.push({severity: "error", code: "PXSTUDIOUI1001", message: "The UI document is not valid JSON", details: String(error), path: virtualPath});
      return {...base, document: null, sources: {}, diagnostics, elapsedMs: Date.now() - started};
    }
  }

  if (params.check) diagnostics.push(...typeCheck(toolchain, root, file));

  let authored: unknown;
  try {
    authored = evaluate(toolchain, root, file, diagnostics);
    if (typeof authored === "function") authored = (authored as () => unknown)();
    authored = await Promise.resolve(authored);
  } catch (error) {
    if ((error as Error).message !== "syntax") {
      const stack = String((error as Error).stack ?? error);
      const at = new RegExp(`${file.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}:(\\d+):(\\d+)`, "u").exec(stack);
      diagnostics.push({
        severity: "error", code: "PXCLIJSX1002", message: "JSX UI module could not be evaluated",
        details: (error as Error).message ?? String(error), path: virtualPath,
        ...(at ? {line: Number(at[1]), column: Number(at[2])} : {}),
      });
    }
    return {...base, document: null, sources: {}, diagnostics, elapsedMs: Date.now() - started};
  }
  if (authored === undefined) {
    diagnostics.push({severity: "error", code: "PXCLIJSX1002", message: "JSX UI modules must provide a default Scene or Component export", path: virtualPath, line: 1, column: 1});
    return {...base, document: null, sources: {}, diagnostics, elapsedMs: Date.now() - started};
  }

  const sources: Record<number, {path: string; line: number; column: number}> = {};
  const compileJsxUi = toolchain.sdk.compileJsxUi as (element: unknown, options: Record<string, unknown>) => {
    valid: boolean;
    value?: unknown;
    diagnostics: {severity: string; code: string; message: string; details?: string; path?: string}[];
  };
  const result = compileJsxUi(authored, {
    path: virtualPath,
    ...(params.kind ? {kind: params.kind} : {}),
    onNodeSource: (index: number, source: JsxSource) => {
      sources[index] = {path: toPosix(path.relative(root, source.fileName)), line: source.lineNumber, column: source.columnNumber};
    },
  });
  for (const item of result.diagnostics) {
    const node = /nodes\[(\d+)\]|\/nodes\/(\d+)/u.exec(`${item.details ?? ""}`);
    const index = node ? Number(node[1] ?? node[2]) : undefined;
    const where = index !== undefined ? sources[index] : undefined;
    diagnostics.push({
      severity: item.severity === "warning" || item.severity === "information" ? item.severity : "error",
      code: item.code, message: item.message,
      ...(item.details ? {details: item.details} : {}),
      path: where?.path ?? virtualPath,
      ...(where ? {line: where.line, column: where.column} : {}),
      ...(index !== undefined ? {node: index} : {}),
    });
  }
  let identity: ReturnType<typeof identitySeeds> = {seeds: [], document: {}};
  try {
    identity = identitySeeds(authored);
  } catch {
    // Seeds are a refinement for conversion; drawing does not need them.
  }
  return {...base, document: result.valid ? result.value ?? null : null, sources, diagnostics, seeds: identity.seeds,
    documentIdentity: identity.document, elapsedMs: Date.now() - started};
}

async function localeStrings(root: string, defaultLocale: string): Promise<{keys: string[]; strings: Record<string, string>}> {
  const directory = path.join(root, "Content", "Localization");
  const keys = new Set<string>();
  let strings: Record<string, string> = {};
  try {
    for (const name of await readdir(directory)) {
      if (!name.endsWith(".json")) continue;
      try {
        const parsed = JSON.parse(await readFile(path.join(directory, name), "utf8")) as {locale?: string; strings?: Record<string, unknown>};
        for (const key of Object.keys(parsed.strings ?? {})) keys.add(key);
        if (parsed.locale === defaultLocale || name === `${defaultLocale}.json`) {
          strings = Object.fromEntries(Object.entries(parsed.strings ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
        }
      } catch {
        // A broken locale file is reported by validate, not here.
      }
    }
  } catch {
    // No localization folder.
  }
  return {keys: [...keys].sort(), strings};
}

async function inputActions(root: string, manifest: Record<string, unknown>): Promise<string[]> {
  const catalog = typeof manifest.gameCatalog === "string" ? manifest.gameCatalog : "Content/game.pxgame";
  try {
    const parsed = JSON.parse(await readFile(path.join(root, catalog), "utf8")) as {inputActions?: {id?: string}[]};
    return (parsed.inputActions ?? []).map((item) => item.id).filter((id): id is string => typeof id === "string");
  } catch {
    return [];
  }
}

async function profileVariables(root: string, manifest: Record<string, unknown>): Promise<string[]> {
  const catalog = typeof manifest.gameCatalog === "string" ? manifest.gameCatalog : "Content/game.pxgame";
  try {
    const parsed = JSON.parse(await readFile(path.join(root, catalog), "utf8")) as {variables?: {name?: string; scope?: string}[]};
    return (parsed.variables ?? []).filter((item) => item.scope === "profile" && typeof item.name === "string").map((item) => item.name!);
  } catch {
    return [];
  }
}

async function contract(params: {projectRoot: string}) {
  const root = requireAbsolute(params.projectRoot, "projectRoot");
  const toolchain = await loadToolchain(root);
  let manifest: Record<string, unknown> = {};
  for (const name of ["prismatix.json", "project.pxproject"]) {
    try {
      manifest = JSON.parse(await readFile(path.join(root, name), "utf8")) as Record<string, unknown>;
      break;
    } catch {
      // Try the next manifest name.
    }
  }
  const settings = (manifest.settings ?? {}) as Record<string, unknown>;
  const locale = await localeStrings(root, typeof manifest.defaultLocale === "string" ? manifest.defaultLocale : "zh-TW");
  const strings = locale.keys;
  const profile = await profileVariables(root, manifest);
  const actionsDeclared = await inputActions(root, manifest);
  const paths = typeof toolchain.sdk.playerUiDataPaths === "function"
    ? [...(toolchain.sdk.playerUiDataPaths as (input: unknown) => Iterable<string>)({
      uiEntryPoints: manifest.uiEntryPoints ?? {}, settings, profileVariables: profile, localeStrings: strings,
    })]
    : [];
  const uiData = Object.keys((settings["player.uiData"] ?? {}) as Record<string, unknown>);
  const lookup = typeof toolchain.sdk.playerLookupNames === "function"
    ? (toolchain.sdk.playerLookupNames as () => {names: Set<string>; prefixes: string[]})()
    : {names: new Set<string>(), prefixes: []};
  return {
    dataPaths: [...new Set([...paths, ...uiData])].sort(),
    authorDataPaths: uiData,
    localeStrings: strings,
    strings: locale.strings,
    inputActions: actionsDeclared,
    lookupNames: [...lookup.names].sort(),
    lookupPrefixes: lookup.prefixes,
    playerActions: toolchain.sdk.playerActions ?? {},
    options: settings["player.options"] ?? {},
    version: toolchain.version,
  };
}

export const methods: Record<string, Handler> = {
  "screens.compile": compileScreen as Handler,
  "screens.compileMany": (async (params: {projectRoot: string; paths: string[]}) => {
    const results: Record<string, unknown> = {};
    for (const item of params.paths) {
      try {
        results[item] = await compileScreen({projectRoot: params.projectRoot, path: item});
      } catch (error) {
        results[item] = {path: item, document: null, sources: {}, diagnostics: [{severity: "error", code: "PXSTUDIOUI1002", message: (error as Error).message}]};
      }
    }
    return results;
  }) as Handler,
  "screens.contract": contract as Handler,
};
