// `.pxextension` manifests: the JavaScript/TypeScript runtime extensions a project
// registers in prismatix.json `extensions`. Shapes and rules follow
// Contracts/extension.schema.json plus the SDK's semantic checks
// (authoring-sdk semantic.ts, PXSDKSEM11xx), re-implemented here so the
// editor can flag mistakes while the author types.
//
// A manifest has a game side (`entry`, its commands and Actions) and, from
// schemaRevision 2, an optional Studio side (`studio`): code Studio runs in a
// sandbox to add asset types, inspectors and parameter options. Revision 2
// may leave the game side out entirely.

export const parameterTypes = [
  "string", "integer", "number", "boolean", "resource", "color", "vec2", "rect", "uuid", "token", "array", "object", "null",
] as const;
export type ParameterType = typeof parameterTypes[number];

export const editorHints = [
  "default", "multiline", "enum", "color", "resource", "character", "expression", "target", "preset", "hidden", "route",
  "node", "animation", "token",
] as const;
export type EditorHint = typeof editorHints[number];

export const extensionCapabilities = ["runtime", "animation", "ui", "audio", "video", "persistence", "input", "render",
  "raw.mesh", "raw.texture", "raw.target", "native", "net"] as const;
export type ExtensionCapability = typeof extensionCapabilities[number];

/** What a command's handler returns, written `[command ... -> name]` (the variable must have this type). */
export const commandResultTypes = ["boolean", "integer", "number", "string", "list", "table"] as const;

export const rollbackModes = ["reversible", "boundary", "transient"] as const;
export const reentryModes = ["allow", "ignoreWhileRunning", "restart"] as const;
export const safetyFlags = ["previewSafe", "deterministic", "seekSafe", "rollbackSafe"] as const;
export type SafetyFlag = typeof safetyFlags[number];

export type ExtensionSafety = Record<SafetyFlag, boolean>;

/** Where a string/token parameter's dropdown comes from (Studio only; the engine ignores it). */
export type OptionsFrom =
  | {parameter: string; pointer: string; take?: "keys" | "values"}
  | {provider: string};

export interface ExtensionParameter {
  name: string;
  displayName?: string;
  description?: string;
  labels?: ExtensionLocalizedText;
  descriptions?: ExtensionLocalizedText;
  type: ParameterType;
  required?: boolean;
  default?: unknown;
  enum?: unknown[];
  range?: {minimum?: number; maximum?: number; step?: number};
  /** Media kinds (`image/*`, `audio/ogg`) and file-name globs (`*.model3.json`), comma-separated. */
  resourceFilter?: string;
  /** Type resource: `directory` ships every file in the folder of the chosen file with the game. */
  resourceBundle?: "directory";
  editorHint?: EditorHint;
  optionsFrom?: OptionsFrom;
}

/** The same words in each editor language (manifest `labels` and `descriptions`). */
export type ExtensionLocalizedText = Partial<Record<"zh-TW" | "zh-CN" | "ja" | "en", string>>;

export interface ExtensionCommand {
  id: string;
  displayName?: string;
  description?: string;
  labels?: ExtensionLocalizedText;
  descriptions?: ExtensionLocalizedText;
  category?: string;
  await?: boolean;
  rollback?: typeof rollbackModes[number];
  allowAdditionalParameters?: boolean;
  capabilities?: string[];
  safety?: ExtensionSafety;
  parameters: ExtensionParameter[];
  /** What the handler returns, written `[command ... -> name]`. */
  result?: typeof commandResultTypes[number];
  /** What a Preview does at it: run it, or skip it (with what it would have done and returned). */
  preview?: "run" | "skip" | {mode: "run" | "skip"; effect?: string; result?: unknown};
}

/** A project file the extension reads, for tools to show, edit and create (manifest `data`). */
export interface ExtensionData {
  path: string;
  /** The folder the game must ship (a resourceIncludes entry). */
  include?: string;
  displayName?: string;
  labels?: ExtensionLocalizedText;
  description?: string;
  descriptions?: ExtensionLocalizedText;
  /** A JSON Schema (draft 2020-12) of the document. */
  schema?: unknown;
  /** What a tool writes when the file is missing. */
  default: unknown;
}

/** What a command shows the Preview does there: skipped (by `preview`, or not preview-safe without one), and what it would do. */
export function previewSkipOf(command: ExtensionCommand, manifest: Pick<ExtensionManifest, "safety">): {effect?: string} | undefined {
  const preview = command.preview;
  const mode = typeof preview === "object" && preview !== null ? preview.mode : preview;
  if (mode === "run") return undefined;
  const effect = typeof preview === "object" && preview !== null && typeof preview.effect === "string" ? preview.effect : undefined;
  if (mode === "skip") return effect ? {effect} : {};
  const safety = command.safety ?? manifest.safety;
  return safety && safety.previewSafe === false ? {} : undefined;
}

export interface ExtensionAction {
  id: string;
  displayName?: string;
  description?: string;
  category?: string;
  reentry?: typeof reentryModes[number];
  capabilities?: string[];
  safety?: ExtensionSafety;
  parameters: ExtensionParameter[];
}

// Studio side -------------------------------------------------------------------

export const studioPermissions = ["project.read", "project.write"] as const;
export type StudioPermission = typeof studioPermissions[number];

/** Built-in kinds an inspector may name instead of one of its own asset types. */
export const builtinAssetKinds = ["image", "audio", "video", "font", "text"] as const;

export interface StudioAssetType {
  id: string;
  displayName: string;
  /** File-name globs (`*` and `?`), matched case-insensitively. */
  patterns: string[];
  description?: string;
}

export interface StudioInspector {
  /** One of the extension's asset types, or a built-in kind. */
  assetType: string;
  displayName?: string;
  description?: string;
}

export interface StudioParameterOptions {
  id: string;
  displayName?: string;
  description?: string;
}

/** An item in Assets' import menu: the user picks a folder or files, the Studio side plans the copy. */
export interface StudioImporter {
  id: string;
  displayName: string;
  description?: string;
  pick: "directory" | "files";
  /** pick "files": the file names the picker offers. */
  accept?: string[];
}

export interface StudioContributions {
  assetTypes?: StudioAssetType[];
  inspectors?: StudioInspector[];
  parameterOptions?: StudioParameterOptions[];
  importers?: StudioImporter[];
}

export interface StudioSide {
  /** Built ESM JavaScript, relative to the manifest. */
  entry: string;
  requiredStudioVersion: string;
  permissions?: StudioPermission[];
  contributes?: StudioContributions;
}

export interface ExtensionManifest {
  format: "PrismatiXExtension";
  /** 2 allows `studio` and makes the game side optional. */
  schemaRevision: 1 | 2;
  /** TypeScript sources are bundled to JavaScript by the PrismatiX CLI when the game builds. */
  language?: "javascript" | "typescript";
  id: string;
  version: string;
  requiredEngineVersion: string;
  /** The game side's script; a manifest has a game side exactly when it has one. */
  entry?: string;
  modules?: string[];
  capabilities?: string[];
  safety?: ExtensionSafety;
  commands?: ExtensionCommand[];
  actions?: ExtensionAction[];
  /** Native libraries and platforms of a shared package (checked by the CLI). */
  native?: unknown;
  platforms?: string[];
  studio?: StudioSide;
  /** Screens it brings, by route: a TSX screen in a project, its compiled .pxui in a package (engine 502af7c0). */
  ui?: {routes: Record<string, string>};
  /** Where it may send requests (the `net` capability). */
  net?: {origins: string[]};
  /** The extension API line it is written for ("0.1"). */
  apiVersion?: string;
  /** Project files it reads, for editors. */
  data?: ExtensionData[];
  /** Text tags that move or fade each glyph of their run (`[bounce]…[/bounce]`). */
  textTags?: {name: string; displayName?: string; description?: string;
    parameters?: {name: string; default?: number; range?: {minimum?: number; maximum?: number}}[]}[];
  /** UI data it publishes for screens to bind, by path. */
  uiData?: Record<string, {type: string; fields?: string[]; description?: string; descriptions?: ExtensionLocalizedText}>;
}

/** Routes the Player's own screens use; an extension's screens take others (PXSDKSEM1142). */
export const playerScreenRoutes: ReadonlySet<string> = new Set(["splash", "title", "hud", "save", "load", "settings", "backlog", "gallery", "licenses", "video"]);

/** Whether the manifest has a game side (an `entry`). */
export function hasGameSide(manifest: Pick<ExtensionManifest, "entry"> | null | undefined): boolean {
  return typeof manifest?.entry === "string";
}

export type DeclarationKind = "command" | "action";

// Validation --------------------------------------------------------------------

export type IssueCode =
  | "notObject" | "unknownKey" | "required" | "format" | "schemaRevision" | "language" | "identifier" | "version"
  | "engineRange" | "engineIncompatible" | "safePath" | "moduleJs" | "duplicate" | "capability" | "safetyIncomplete"
  | "safetyMissing" | "tooLong" | "rollback" | "reentry" | "parameterType" | "boolean" | "enumUnique" | "range"
  | "step" | "editorHint" | "actionCapability" | "actionNull" | "defaultType" | "actionEnum" | "hintMismatch"
  | "array" | "macroClash" | "entryMissing" | "handlerMissing" | "entryScript" | "declarationFile" | "moduleNeedsTs"
  | "studioRevision" | "noSide" | "studioOnly" | "studioEntry" | "studioRange" | "studioIncompatible" | "permission"
  | "tooMany" | "patterns" | "pattern" | "inspectorType" | "optionsType" | "optionsEnum" | "optionsParameter"
  | "pointer" | "take" | "provider" | "optionsShape" | "bundleType" | "importerPick" | "importerAccept"
  | "uiRoutes" | "uiRoute" | "uiPlayerRoute" | "uiScreen" | "localized" | "preview" | "previewSkipped" | "result";

export interface ManifestIssue {
  level: "error" | "warning";
  code: IssueCode;
  /** Where in the manifest: `commands[0].parameters[1].name`. */
  at: string;
  values?: Record<string, string | number>;
}

const identifier = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
const safePath = /^(?!asset:)(?![A-Za-z]:)(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))(?!.*\\).+$/u;
const semver = /^[vV]?[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$/u;

const topKeys = new Set(["format", "schemaRevision", "language", "id", "version", "requiredEngineVersion", "entry", "modules", "capabilities", "safety", "commands", "actions",
  "native", "platforms", "studio", "ui", "net", "data", "apiVersion", "textTags", "uiData", "effects", "events", "strings",
  // Controls added to screens' places (hud.quick-menu): the engine checks their shape (official TIPS 1.1.0 has one).
  "slots"]);
// labels / descriptions: the words per editor language (zh-TW, zh-CN, ja, en) the Studio shows (engine 502af7c0).
const commandKeys = new Set(["id", "displayName", "description", "labels", "descriptions", "category", "await", "rollback", "allowAdditionalParameters", "capabilities", "safety", "parameters",
  "result", "preview"]);
const actionKeys = new Set(["id", "displayName", "description", "labels", "descriptions", "category", "reentry", "capabilities", "safety", "parameters"]);
const parameterKeys = new Set(["name", "displayName", "description", "labels", "descriptions", "type", "required", "default", "enum", "range", "resourceFilter", "resourceBundle",
  "editorHint", "optionsFrom"]);
const rangeKeys = new Set(["minimum", "maximum", "step"]);
const studioKeys = new Set(["entry", "requiredStudioVersion", "permissions", "contributes"]);
const contributesKeys = new Set(["assetTypes", "inspectors", "parameterOptions", "importers"]);
const assetTypeKeys = new Set(["id", "displayName", "patterns", "description"]);
const inspectorKeys = new Set(["assetType", "displayName", "description"]);
const parameterOptionsKeys = new Set(["id", "displayName", "description"]);
const importerKeys = new Set(["id", "displayName", "description", "pick", "accept"]);
/** RFC 6901: empty, or `/` segments where `~` is only `~0` or `~1`. */
export const jsonPointerPattern = /^(?:\/(?:[^~/]|~[01])*)*$/u;
/** `<extension id>:<contribution id>`; an installed package's id has an owner (`owen/live2d`). */
export const qualifiedIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)?:[A-Za-z0-9][A-Za-z0-9._-]*$/u;
/** A file-name glob: no folders, no NUL. */
const fileGlob = /^[^/\\\0]{1,256}$/u;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function completeSafety(value: unknown): boolean {
  return isObject(value) && safetyFlags.every((flag) => typeof value[flag] === "boolean");
}

type Version = [number, number, number];

/** MAJOR.MINOR.PATCH of a version; a pre-release (`-rc.1`) and build metadata (`+build.7`) are read past, as the SDK's engineSatisfiesRange does. */
function parseVersion(value: string): Version | undefined {
  const match = /^[vV]?(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u.exec(value.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

function compare(left: Version, right: Version): number {
  for (let index = 0; index < 3; index += 1) if (left[index] !== right[index]) return left[index]! < right[index]! ? -1 : 1;
  return 0;
}

function comparator(actual: Version, token: string): boolean | undefined {
  if (token === "*") return true;
  const match = /^(>=|<=|>|<|=|\^|~)?(.+)$/u.exec(token);
  if (!match) return undefined;
  const operation = match[1] ?? "=";
  const required = parseVersion(match[2]!);
  if (!required) return undefined;
  const compared = compare(actual, required);
  if (operation === ">=") return compared >= 0;
  if (operation === "<=") return compared <= 0;
  if (operation === ">") return compared > 0;
  if (operation === "<") return compared < 0;
  if (operation === "=") return compared === 0;
  const upper: Version = operation === "~" ? [required[0], required[1] + 1, 0]
    : required[0] > 0 ? [required[0] + 1, 0, 0] : required[1] > 0 ? [0, required[1] + 1, 0] : [0, 0, required[2] + 1];
  return compared >= 0 && compare(actual, upper) < 0;
}

/** Whether an engine version satisfies a range (same grammar as the SDK); undefined when the range is malformed. */
export function satisfiesRange(range: string, engineVersion: string): boolean | undefined {
  const actual = parseVersion(engineVersion) ?? [0, 1, 0];
  const clauses = range.split("||").map((value) => value.trim());
  if (clauses.some((value) => value.length === 0)) return undefined;
  let valid = true;
  for (const clause of clauses) {
    let matches = true;
    for (const token of clause.split(/\s+/u)) {
      const result = comparator(actual, token);
      if (result === undefined) valid = false;
      else matches = matches && result;
    }
    if (matches && valid) return true;
  }
  return valid ? false : undefined;
}

/** The range a new extension asks for: this minor line of the engine. */
export function engineRangeFor(engineVersion: string): string {
  const [major, minor] = parseVersion(engineVersion) ?? [0, 1, 0];
  return major === 0 ? `>=0.${minor}.0 <0.${minor + 1}.0` : `>=${major}.${minor}.0 <${major + 1}.0.0`;
}

/** Whether a default value fits a parameter type (SDK manifestActionDefaultMatches). */
export function defaultMatchesType(type: unknown, value: unknown): boolean {
  if (value === null) return true;
  const finite = (item: unknown) => typeof item === "number" && Number.isFinite(item);
  const integer = (item: unknown) => typeof item === "number" && Number.isSafeInteger(item);
  const uuid = (item: unknown) => typeof item === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(item);
  const scalar = (item: unknown) => typeof item === "string" || typeof item === "boolean" || finite(item);
  switch (type) {
    case "boolean": return typeof value === "boolean";
    case "integer": return integer(value);
    case "number": return finite(value);
    case "string": case "token": return typeof value === "string";
    case "uuid": return uuid(value);
    case "resource": return typeof value === "string" || (isObject(value) && typeof value.path === "string");
    case "vec2": return Array.isArray(value) && value.length === 2 && value.every(finite);
    case "rect": return Array.isArray(value) && value.length === 4 && value.every(finite);
    case "color": return Array.isArray(value) && value.length === 4 && value.every((channel) => integer(channel) && channel >= 0 && channel <= 255);
    case "array": return Array.isArray(value) && value.every(scalar);
    case "object": return isObject(value) && Object.values(value).every(scalar);
    default: return false;
  }
}

/** Editor hints an Action parameter may use for its type (SDK validActionEditorHint). */
export function hintFits(hint: unknown, type: unknown, hasEnum: boolean): boolean {
  if (hint === undefined || hint === "default") return true;
  if (hint === "multiline" || hint === "route") return type === "string";
  if (hint === "enum") return type === "string" && hasEnum;
  if (hint === "color") return type === "color";
  if (hint === "resource") return type === "resource";
  if (hint === "node") return type === "uuid";
  if (hint === "animation") return type === "resource" || type === "string";
  if (hint === "token") return type === "token";
  return false;
}

export interface ValidationContext {
  engineVersion?: string;
  /** This Studio's version, for `studio.requiredStudioVersion`. */
  studioVersion?: string;
  /** Names of every shared or local macro, for name clashes. */
  macroNames?: ReadonlySet<string>;
}

/** Every `labels` / `descriptions` of the manifest's commands, actions and their parameters, with where it is. */
function localizedFields(value: Record<string, unknown>): [string, unknown][] {
  const found: [string, unknown][] = [];
  for (const kind of ["commands", "actions"] as const) {
    const list = Array.isArray(value[kind]) ? value[kind] as unknown[] : [];
    list.forEach((declaration, index) => {
      if (!isObject(declaration)) return;
      for (const field of ["labels", "descriptions"]) if (declaration[field] !== undefined) found.push([`${kind}[${index}].${field}`, declaration[field]]);
      (Array.isArray(declaration.parameters) ? declaration.parameters : []).forEach((parameter: unknown, at: number) => {
        if (!isObject(parameter)) return;
        for (const field of ["labels", "descriptions"]) if (parameter[field] !== undefined) found.push([`${kind}[${index}].parameters[${at}].${field}`, parameter[field]]);
      });
    });
  }
  return found;
}

export function validateManifest(value: unknown, context: ValidationContext = {}): ManifestIssue[] {
  const issues: ManifestIssue[] = [];
  const error = (code: IssueCode, at: string, values?: ManifestIssue["values"]) => issues.push({level: "error", code, at, values});
  const warn = (code: IssueCode, at: string, values?: ManifestIssue["values"]) => issues.push({level: "warning", code, at, values});
  if (!isObject(value)) {
    error("notObject", "");
    return issues;
  }
  for (const key of Object.keys(value)) if (!topKeys.has(key)) error("unknownKey", key, {key});
  const revision2 = value.schemaRevision === 2;
  // Revision 2 without an entry is a Studio-only extension: no game side at all.
  const studioOnly = revision2 && value.entry === undefined;
  const required = ["format", "schemaRevision", "id", "version", "requiredEngineVersion",
    ...(studioOnly ? [] : ["language", "entry", "capabilities", "commands", "actions"])];
  for (const key of required) if (value[key] === undefined) error("required", key, {key});
  if (value.format !== undefined && value.format !== "PrismatiXExtension") error("format", "format");
  if (value.schemaRevision !== undefined && value.schemaRevision !== 1 && value.schemaRevision !== 2) error("schemaRevision", "schemaRevision");
  if (value.studio !== undefined && !revision2) error("studioRevision", "studio");
  if (studioOnly) {
    if (value.studio === undefined) error("noSide", "studio");
    for (const key of ["modules", "native", "platforms", "safety", "ui"]) if (value[key] !== undefined) error("studioOnly", key, {key});
    for (const key of ["commands", "actions", "capabilities"])
      if (Array.isArray(value[key]) && (value[key] as unknown[]).length > 0) error("studioOnly", key, {key});
  }
  if (value.ui !== undefined) {
    const routes = isObject(value.ui) ? value.ui.routes : undefined;
    if (!isObject(routes) || Object.keys(routes).length === 0) error("uiRoutes", "ui.routes");
    else for (const [route, screen] of Object.entries(routes)) {
      if (!/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u.test(route)) error("uiRoute", `ui.routes.${route}`, {value: route});
      else if (playerScreenRoutes.has(route)) error("uiPlayerRoute", `ui.routes.${route}`, {value: route, suggestion: `${String(value.id ?? "extension")}.${route}`});
      if (typeof screen !== "string" || !/\.(?:tsx|pxui)$/u.test(screen)) error("uiScreen", `ui.routes.${route}`, {value: String(screen)});
    }
  }
  for (const [at, words] of localizedFields(value)) {
    if (!isObject(words) || Object.keys(words).length === 0) error("localized", at);
    else for (const [locale, word] of Object.entries(words))
      if (!["zh-TW", "zh-CN", "ja", "en"].includes(locale) || typeof word !== "string" || word.length === 0) error("localized", `${at}.${locale}`);
  }
  if (value.language !== undefined && value.language !== "javascript" && value.language !== "typescript") error("language", "language");
  if (value.id !== undefined && !(typeof value.id === "string" && identifier.test(value.id) && value.id.length <= 256)) error("identifier", "id", {value: String(value.id)});
  if (value.version !== undefined && !(typeof value.version === "string" && semver.test(value.version))) error("version", "version", {value: String(value.version)});
  if (value.requiredEngineVersion !== undefined) {
    const range = value.requiredEngineVersion;
    if (typeof range !== "string" || range.length === 0 || range.length > 128) error("engineRange", "requiredEngineVersion", {value: String(range)});
    else {
      const satisfied = satisfiesRange(range, context.engineVersion ?? "0.1.0");
      if (satisfied === undefined) error("engineRange", "requiredEngineVersion", {value: range});
      else if (!satisfied) error("engineIncompatible", "requiredEngineVersion", {value: range, engine: context.engineVersion ?? "0.1.0"});
    }
  }
  if (value.entry !== undefined && !(typeof value.entry === "string" && safePath.test(value.entry))) error("safePath", "entry", {value: String(value.entry)});
  else if (typeof value.entry === "string" && isDeclarationFile(value.entry)) error("declarationFile", "entry", {value: value.entry});
  else if (typeof value.entry === "string" && !scriptPath.test(value.entry)) error("entryScript", "entry", {value: value.entry});
  if (value.modules !== undefined) {
    if (!Array.isArray(value.modules)) error("array", "modules");
    else {
      const seen = new Set<string>();
      value.modules.forEach((module, index) => {
        if (typeof module !== "string" || !safePath.test(module)) error("safePath", `modules[${index}]`, {value: String(module)});
        else if (isDeclarationFile(module)) error("declarationFile", `modules[${index}]`, {value: module});
        else if (!scriptPath.test(module)) error("moduleJs", `modules[${index}]`, {value: module});
        // A JavaScript entry runs unbundled, so it cannot import TypeScript (SDK PXSDKSEM1125).
        else if (isTypeScriptSource(module) && typeof value.entry === "string" && value.entry.endsWith(".js"))
          error("moduleNeedsTs", `modules[${index}]`, {value: module});
        if (typeof module === "string" && seen.has(module)) error("duplicate", `modules[${index}]`, {value: module});
        seen.add(String(module));
      });
    }
  }
  const declared = new Set<string>();
  if (value.capabilities !== undefined) {
    if (!Array.isArray(value.capabilities)) error("array", "capabilities");
    else value.capabilities.forEach((capability, index) => {
      if (!(extensionCapabilities as readonly unknown[]).includes(capability)) error("capability", `capabilities[${index}]`, {value: String(capability)});
      if (declared.has(String(capability))) error("duplicate", `capabilities[${index}]`, {value: String(capability)});
      declared.add(String(capability));
    });
  }
  if (value.safety !== undefined && !completeSafety(value.safety)) error("safetyIncomplete", "safety");
  const inherited = completeSafety(value.safety);
  const ids = new Map<string, string>();

  const checkDeclaration = (declaration: unknown, kind: DeclarationKind, at: string) => {
    if (!isObject(declaration)) {
      error("notObject", at);
      return;
    }
    const allowed = kind === "command" ? commandKeys : actionKeys;
    for (const key of Object.keys(declaration)) if (!allowed.has(key)) error("unknownKey", `${at}.${key}`, {key});
    const id = declaration.id;
    if (!(typeof id === "string" && identifier.test(id))) error("identifier", `${at}.id`, {value: String(id ?? "")});
    else if (ids.has(id)) error("duplicate", `${at}.id`, {value: id});
    else ids.set(id, at);
    if (kind === "command" && typeof id === "string" && context.macroNames?.has(id)) warn("macroClash", `${at}.id`, {value: id});
    for (const key of ["displayName", "category"]) if (typeof declaration[key] === "string" && (declaration[key] as string).length > 512) error("tooLong", `${at}.${key}`, {max: 512});
    if (typeof declaration.description === "string" && declaration.description.length > 4096) error("tooLong", `${at}.description`, {max: 4096});
    if (kind === "command") {
      if (declaration.rollback !== undefined && !(rollbackModes as readonly unknown[]).includes(declaration.rollback)) error("rollback", `${at}.rollback`);
      for (const key of ["await", "allowAdditionalParameters"]) if (declaration[key] !== undefined && typeof declaration[key] !== "boolean") error("boolean", `${at}.${key}`, {key});
    } else if (declaration.reentry !== undefined && !(reentryModes as readonly unknown[]).includes(declaration.reentry)) error("reentry", `${at}.reentry`);
    if (declaration.safety !== undefined && !completeSafety(declaration.safety)) error("safetyIncomplete", `${at}.safety`);
    if (!inherited && !completeSafety(declaration.safety)) error("safetyMissing", `${at}.safety`, {id: String(id ?? "")});
    if (kind === "command") {
      // [command ... -> name]: the type of what the handler returns.
      if (declaration.result !== undefined && !(commandResultTypes as readonly unknown[]).includes(declaration.result)) error("result", `${at}.result`);
      // What a Preview does at the command; without it, one that is not preview-safe is skipped with a warning.
      const preview = declaration.preview;
      const mode = isObject(preview) ? preview.mode : preview;
      if (preview !== undefined && mode !== "run" && mode !== "skip") error("preview", `${at}.preview`);
      const safety = completeSafety(declaration.safety) ? declaration.safety as Record<string, unknown> : isObject(value.safety) ? value.safety : undefined;
      if (preview === undefined && safety && safety.previewSafe === false) warn("previewSkipped", `${at}.preview`, {id: String(id ?? "")});
    }
    const capabilities = declaration.capabilities;
    if (capabilities !== undefined) {
      if (!Array.isArray(capabilities)) error("array", `${at}.capabilities`);
      else {
        if (new Set(capabilities).size !== capabilities.length) error("duplicate", `${at}.capabilities`, {value: "capabilities"});
        if (kind === "action") capabilities.forEach((capability, index) => {
          if (!declared.has(String(capability))) error("actionCapability", `${at}.capabilities[${index}]`, {value: String(capability)});
        });
      }
    }
    if (!Array.isArray(declaration.parameters)) {
      error("required", `${at}.parameters`, {key: "parameters"});
      return;
    }
    const names = new Set<string>();
    declaration.parameters.forEach((parameter, index) => {
      const where = `${at}.parameters[${index}]`;
      if (!isObject(parameter)) {
        error("notObject", where);
        return;
      }
      for (const key of Object.keys(parameter)) if (!parameterKeys.has(key)) error("unknownKey", `${where}.${key}`, {key});
      const name = parameter.name;
      if (!(typeof name === "string" && identifier.test(name))) error("identifier", `${where}.name`, {value: String(name ?? "")});
      else if (names.has(name)) error("duplicate", `${where}.name`, {value: name});
      else names.add(name);
      if (!(parameterTypes as readonly unknown[]).includes(parameter.type)) error("parameterType", `${where}.type`, {value: String(parameter.type)});
      if (parameter.required !== undefined && typeof parameter.required !== "boolean") error("boolean", `${where}.required`, {key: "required"});
      const choices = Array.isArray(parameter.enum) ? parameter.enum : [];
      if (parameter.enum !== undefined) {
        if (!Array.isArray(parameter.enum)) error("array", `${where}.enum`);
        else if (new Set(parameter.enum.map((item) => JSON.stringify(item))).size !== parameter.enum.length) error("enumUnique", `${where}.enum`);
      }
      if (parameter.range !== undefined) {
        const range = parameter.range;
        if (!isObject(range)) error("notObject", `${where}.range`);
        else {
          for (const key of Object.keys(range)) if (!rangeKeys.has(key)) error("unknownKey", `${where}.range.${key}`, {key});
          if (typeof range.minimum === "number" && typeof range.maximum === "number" && range.minimum > range.maximum) error("range", `${where}.range`);
          if (range.step !== undefined && !(typeof range.step === "number" && range.step > 0)) error("step", `${where}.range.step`);
        }
      }
      if (typeof parameter.resourceFilter === "string" && parameter.resourceFilter.length > 128) error("tooLong", `${where}.resourceFilter`, {max: 128});
      if (parameter.resourceBundle !== undefined && (parameter.resourceBundle !== "directory" || parameter.type !== "resource"))
        error("bundleType", `${where}.resourceBundle`);
      if (parameter.editorHint !== undefined && !(editorHints as readonly unknown[]).includes(parameter.editorHint)) error("editorHint", `${where}.editorHint`, {value: String(parameter.editorHint)});
      if (parameter.optionsFrom !== undefined) checkOptionsFrom(parameter, declaration.parameters as unknown[], where, error);
      if (parameter.default !== undefined && !defaultMatchesType(parameter.type, parameter.default)) {
        if (kind === "action") error("defaultType", `${where}.default`, {type: String(parameter.type)});
        else warn("defaultType", `${where}.default`, {type: String(parameter.type)});
      }
      if (kind === "action") {
        if (parameter.type === "null") error("actionNull", `${where}.type`);
        if (choices.length > 0 && (parameter.type !== "string" || choices.some((choice) => typeof choice !== "string"))) error("actionEnum", `${where}.enum`);
        if (!hintFits(parameter.editorHint, parameter.type, choices.length > 0) || (parameter.resourceFilter !== undefined && parameter.type !== "resource"))
          error("hintMismatch", `${where}.editorHint`);
      }
    });
  };

  if (value.commands !== undefined) {
    if (!Array.isArray(value.commands)) error("array", "commands");
    else value.commands.forEach((command, index) => checkDeclaration(command, "command", `commands[${index}]`));
  }
  if (value.actions !== undefined) {
    if (!Array.isArray(value.actions)) error("array", "actions");
    else value.actions.forEach((action, index) => checkDeclaration(action, "action", `actions[${index}]`));
  }
  if (value.platforms !== undefined && !(Array.isArray(value.platforms) && value.platforms.every((item) => typeof item === "string"))) error("array", "platforms");
  if (value.studio !== undefined) checkStudio(value.studio, context, error, warn);
  return issues;
}

type Report = (code: IssueCode, at: string, values?: ManifestIssue["values"]) => void;

/** `optionsFrom` of one parameter, against its siblings (SDK parameter diagnostics). */
function checkOptionsFrom(parameter: Record<string, unknown>, siblings: readonly unknown[], where: string, error: Report) {
  const source = parameter.optionsFrom;
  const at = `${where}.optionsFrom`;
  if (!isObject(source)) {
    error("optionsShape", at);
    return;
  }
  if (parameter.type !== "string" && parameter.type !== "token") error("optionsType", at, {type: String(parameter.type)});
  if (parameter.enum !== undefined) error("optionsEnum", at);
  const keys = Object.keys(source);
  if ("provider" in source) {
    if (keys.some((key) => key !== "provider")) error("optionsShape", at);
    if (!(typeof source.provider === "string" && qualifiedIdPattern.test(source.provider))) error("provider", `${at}.provider`, {value: String(source.provider ?? "")});
    return;
  }
  if (!("parameter" in source) || !("pointer" in source) || keys.some((key) => key !== "parameter" && key !== "pointer" && key !== "take")) {
    error("optionsShape", at);
    return;
  }
  const sibling = siblings.find((item) => isObject(item) && item.name === source.parameter);
  if (typeof source.parameter !== "string" || !isObject(sibling) || sibling.type !== "resource" || sibling === parameter)
    error("optionsParameter", `${at}.parameter`, {value: String(source.parameter ?? "")});
  if (!(typeof source.pointer === "string" && jsonPointerPattern.test(source.pointer))) error("pointer", `${at}.pointer`, {value: String(source.pointer ?? "")});
  if (source.take !== undefined && source.take !== "keys" && source.take !== "values") error("take", `${at}.take`, {value: String(source.take)});
}

function checkStudio(studio: unknown, context: ValidationContext, error: Report, warn: Report) {
  if (!isObject(studio)) {
    error("notObject", "studio");
    return;
  }
  for (const key of Object.keys(studio)) if (!studioKeys.has(key)) error("unknownKey", `studio.${key}`, {key});
  for (const key of ["entry", "requiredStudioVersion"]) if (studio[key] === undefined) error("required", `studio.${key}`, {key});
  if (studio.entry !== undefined && !(typeof studio.entry === "string" && safePath.test(studio.entry) && studio.entry.endsWith(".js")))
    error("studioEntry", "studio.entry", {value: String(studio.entry)});
  const range = studio.requiredStudioVersion;
  if (range !== undefined) {
    const satisfied = typeof range === "string" && range.length > 0 && range.length <= 128 ? satisfiesRange(range, context.studioVersion ?? "0.1.0") : undefined;
    if (satisfied === undefined) error("studioRange", "studio.requiredStudioVersion", {value: String(range)});
    // The game still builds; only this Studio leaves the Studio side unloaded.
    else if (!satisfied) warn("studioIncompatible", "studio.requiredStudioVersion", {value: String(range), studio: context.studioVersion ?? "0.1.0"});
  }
  if (studio.permissions !== undefined) {
    if (!Array.isArray(studio.permissions)) error("array", "studio.permissions");
    else {
      const seen = new Set<string>();
      studio.permissions.forEach((permission, index) => {
        if (!(studioPermissions as readonly unknown[]).includes(permission)) error("permission", `studio.permissions[${index}]`, {value: String(permission)});
        if (seen.has(String(permission))) error("duplicate", `studio.permissions[${index}]`, {value: String(permission)});
        seen.add(String(permission));
      });
    }
  }
  const contributes = studio.contributes;
  if (contributes === undefined) return;
  if (!isObject(contributes)) {
    error("notObject", "studio.contributes");
    return;
  }
  for (const key of Object.keys(contributes)) if (!contributesKeys.has(key)) error("unknownKey", `studio.contributes.${key}`, {key});
  const list = (key: string, keys: ReadonlySet<string>, check: (item: Record<string, unknown>, at: string) => void) => {
    const items = contributes[key];
    if (items === undefined) return;
    const at = `studio.contributes.${key}`;
    if (!Array.isArray(items)) {
      error("array", at);
      return;
    }
    if (items.length > 64) error("tooMany", at, {max: 64});
    items.forEach((item, index) => {
      const where = `${at}[${index}]`;
      if (!isObject(item)) {
        error("notObject", where);
        return;
      }
      for (const name of Object.keys(item)) if (!keys.has(name)) error("unknownKey", `${where}.${name}`, {key: name});
      if (typeof item.displayName === "string" && item.displayName.length > 512) error("tooLong", `${where}.displayName`, {max: 512});
      if (typeof item.description === "string" && item.description.length > 4096) error("tooLong", `${where}.description`, {max: 4096});
      check(item, where);
    });
  };
  const uniqueIds = () => {
    const seen = new Set<string>();
    return (item: Record<string, unknown>, where: string) => {
      if (!(typeof item.id === "string" && identifier.test(item.id))) error("identifier", `${where}.id`, {value: String(item.id ?? "")});
      else if (seen.has(item.id)) error("duplicate", `${where}.id`, {value: item.id});
      else seen.add(item.id);
    };
  };
  const assetTypeId = uniqueIds();
  const assetTypes = new Set<string>();
  list("assetTypes", assetTypeKeys, (item, where) => {
    assetTypeId(item, where);
    if (typeof item.id === "string") assetTypes.add(item.id);
    if (typeof item.displayName !== "string") error("required", `${where}.displayName`, {key: "displayName"});
    if (!Array.isArray(item.patterns) || item.patterns.length === 0 || item.patterns.length > 16) error("patterns", `${where}.patterns`);
    else item.patterns.forEach((pattern, index) => {
      if (!(typeof pattern === "string" && fileGlob.test(pattern))) error("pattern", `${where}.patterns[${index}]`, {value: String(pattern)});
    });
  });
  const inspected = new Set<string>();
  list("inspectors", inspectorKeys, (item, where) => {
    const type = item.assetType;
    if (typeof type !== "string" || !(assetTypes.has(type) || (builtinAssetKinds as readonly string[]).includes(type)))
      error("inspectorType", `${where}.assetType`, {value: String(type ?? "")});
    else if (inspected.has(type)) error("duplicate", `${where}.assetType`, {value: type});
    else inspected.add(type);
  });
  list("parameterOptions", parameterOptionsKeys, uniqueIds());
  const importerId = uniqueIds();
  list("importers", importerKeys, (item, where) => {
    importerId(item, where);
    if (typeof item.displayName !== "string") error("required", `${where}.displayName`, {key: "displayName"});
    if (item.pick !== "directory" && item.pick !== "files") error("importerPick", `${where}.pick`);
    if (item.accept === undefined) return;
    if (item.pick !== "files") error("importerAccept", `${where}.accept`);
    else if (!Array.isArray(item.accept) || item.accept.length === 0 || item.accept.length > 16) error("patterns", `${where}.accept`);
    else item.accept.forEach((pattern, index) => {
      if (!(typeof pattern === "string" && fileGlob.test(pattern))) error("pattern", `${where}.accept[${index}]`, {value: String(pattern)});
    });
  });
}

/** Issues whose location is inside `prefix` (`commands[2]`). */
export function issuesAt(issues: readonly ManifestIssue[], prefix: string): ManifestIssue[] {
  return issues.filter((issue) => issue.at === prefix || issue.at.startsWith(`${prefix}.`) || issue.at.startsWith(`${prefix}[`));
}

// Languages -----------------------------------------------------------------------

/** An entry or module: JavaScript as is, or TypeScript the CLI bundles. */
const scriptPath = /\.(?:js|ts)$/u;

function isDeclarationFile(path: string): boolean {
  return /\.d\.ts$/iu.test(path);
}

/** A TypeScript source the CLI bundles (not a declaration file). */
export function isTypeScriptSource(path: string | null | undefined): boolean {
  return !!path && /\.ts$/iu.test(path) && !isDeclarationFile(path);
}

/** Whether the build bundles this extension from TypeScript (SDK extensionUsesTypeScript). */
export function usesTypeScript(manifest: Pick<ExtensionManifest, "entry" | "modules">): boolean {
  return [manifest.entry, ...(manifest.modules ?? [])].some((path) => isTypeScriptSource(path));
}

/** Adds `name` to the file's `@prisx/prismatix-runtime` import (or adds one). */
export function withRuntimeImport(script: string, name: string): string {
  const imported = /import\s*\{([^}]*)\}\s*from\s*["']@prisx\/prismatix-runtime["'];?/u.exec(script);
  const names = imported ? imported[1]!.split(",").map((item) => item.trim()).filter(Boolean) : [];
  if (names.includes(name)) return script;
  if (imported) return script.replace(imported[0], `import {${[...names, name].sort().join(", ")}} from "@prisx/prismatix-runtime";`);
  return `import {${name}} from "@prisx/prismatix-runtime";\n${script}`;
}

// Templates -----------------------------------------------------------------------

export const fullSafety: ExtensionSafety = {previewSafe: true, deterministic: true, seekSafe: true, rollbackSafe: true};

/** The namespace commands of an extension share: `my-effects` -> `myEffects`. */
export function namespaceFor(id: string): string {
  const parts = id.split(/[^A-Za-z0-9]+/u).filter(Boolean);
  if (parts.length === 0) return "ext";
  const [first, ...rest] = parts;
  const name = [first!.toLowerCase(), ...rest.map((part) => part[0]!.toUpperCase() + part.slice(1).toLowerCase())].join("");
  return /^[0-9]/u.test(name) ? `x${name}` : name;
}

export function manifestTemplate(id: string, entry: string, engineVersion: string): ExtensionManifest {
  const ns = namespaceFor(id);
  return {
    format: "PrismatiXExtension",
    schemaRevision: 1,
    language: "javascript",
    id,
    version: "1.0.0",
    requiredEngineVersion: engineRangeFor(engineVersion),
    entry,
    capabilities: ["runtime", "ui"],
    safety: {...fullSafety},
    commands: [{
      id: `${ns}.notify`,
      displayName: "Notify",
      description: "Sends a message to the extension's own listeners and waits one frame.",
      await: true,
      rollback: "reversible",
      capabilities: ["runtime"],
      parameters: [{name: "message", type: "string", required: true, editorHint: "multiline"}],
    }],
    actions: [{
      id: `${ns}.openScreen`,
      displayName: "Open screen",
      description: "Opens a UI route as a modal; use it as a button's action.",
      reentry: "ignoreWhileRunning",
      capabilities: ["ui"],
      parameters: [{name: "route", type: "string", required: true, editorHint: "route"}],
    }],
  };
}

export function scriptTemplate(manifest: ExtensionManifest, manifestFile: string): string {
  const commands = manifest.commands ?? [];
  const actions = manifest.actions ?? [];
  if (isTypeScriptSource(manifest.entry)) {
    const imports = ["createPrismatiXContext", ...(actions.length > 0 ? ["defineAction"] : []),
      ...(commands.length > 0 ? ["defineCommand"] : [])];
    return [
      `// ${manifest.id}: a PrismatiX runtime extension.`,
      "//",
      "// The build bundles this file and what it imports into one JavaScript module;",
      "// the game runs it in its sandboxed JavaScript host (QuickJS). There is no",
      "// Node.js or DOM there; Date is undefined and Math.random throws.",
      `// Every command and Action declared in ${manifestFile} needs a handler below.`,
      `import {${imports.join(", ")}} from "@prisx/prismatix-runtime";`,
      "",
      "const ctx = createPrismatiXContext();",
      "",
      ...commands.flatMap((command) => [...handlerStub("command", command, true), ""]),
      ...actions.flatMap((action) => [...handlerStub("action", action, true), ""]),
    ].join("\n");
  }
  const lines = [
    `// ${manifest.id}: a PrismatiX runtime extension.`,
    "//",
    "// This file runs inside the game's sandboxed JavaScript host (QuickJS), in",
    "// the native Player and in Preview alike. There is no Node.js, file system,",
    "// network, wall clock or unrestricted randomness here.",
    `// Every command and Action declared in ${manifestFile} needs a handler below.`,
    "",
  ];
  for (const command of commands) lines.push(...handlerStub("command", command), "");
  for (const action of actions) lines.push(...handlerStub("action", action), "");
  lines.push(
    "// Extension state that must survive save, load and rollback goes through a",
    "// versioned provider (see runtime-sdk/README.md):",
    `// Engine.RegisterStateProvider("${manifest.id}", 1, {capture: () => state, restore: (saved) => { state = saved; }});`,
    "",
  );
  return lines.join("\n");
}

/**
 * A handler skeleton for one declaration. TypeScript stubs match what
 * `prismatix extension create` writes (defineCommand/defineAction with `ctx`).
 */
export function handlerStub(kind: DeclarationKind, declaration: ExtensionCommand | ExtensionAction, typescript = false): string[] {
  const names = declaration.parameters.map((parameter) => parameter.name);
  if (typescript) {
    const id = JSON.stringify(declaration.id);
    const define = kind === "command" ? "defineCommand" : "defineAction";
    const awaits = kind === "command" && (declaration as ExtensionCommand).await === true;
    const parameters = kind === "action"
      ? `(${names.length === 0 ? "_args" : `{${names.join(", ")}}`}, context)`
      : names.length === 0 ? "()" : `({${names.join(", ")}})`;
    const body = declaration.id.endsWith(".notify") && names.includes("message")
      ? [`  ctx.log.info(${id}, message);`, `  await ctx.events.emit(${id}, {message});`, "  await ctx.time.wait(0);"]
      : kind === "action" && names.length === 1 && names[0] === "route"
        ? ["  if (!context.preview) ctx.ui.showModal(route);"]
        : [`  ctx.log.info(${[id, ...names, ...(kind === "action" ? ["context.route"] : [])].join(", ")});`,
          ...(awaits ? ["  await ctx.time.wait(0);"] : [])];
    return [`${define}(${id}, ${awaits ? "async " : ""}${parameters} => {`, ...body, "});"];
  }
  const args = names.length > 0 ? `{${names.join(", ")}}` : "()";
  const head = kind === "command" ? "Engine.RegisterCommand" : "Engine.RegisterAction";
  const isAsync = kind === "command" && (declaration as ExtensionCommand).await === true;
  const signature = names.length > 0 ? `(${args})` : "()";
  if (declaration.id.endsWith(".notify") && names.includes("message")) {
    return [
      `${head}("${declaration.id}", async ({message}) => {`,
      `  Engine.log("${declaration.id}", message);`,
      `  await Engine.emit("${declaration.id}", {message});`,
      "  await Engine.WaitSeconds(0);",
      "});",
    ];
  }
  if (kind === "action" && names.length === 1 && names[0] === "route") {
    return [`${head}("${declaration.id}", ({route}) => Engine.ShowModal(route));`];
  }
  return [
    `${head}("${declaration.id}", ${isAsync ? "async " : ""}${signature} => {`,
    `  Engine.log("${declaration.id}"${names.length > 0 ? `, ${names.join(", ")}` : ""});`,
    ...(isAsync ? ["  await Engine.WaitSeconds(0);"] : []),
    "});",
  ];
}

/** Whether the script registers a handler for `id` (RegisterCommand/RegisterAction or defineCommand/defineAction). */
export function scriptHandles(script: string, kind: DeclarationKind, id: string): boolean {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const names = kind === "command" ? "RegisterCommand|defineCommand(?:<[^>]*>)?" : "RegisterAction|defineAction(?:<[^>]*>)?";
  return new RegExp(`(?:${names})\\s*\\(\\s*["'\`]${escaped}["'\`]`, "u").test(script);
}

// Story usage ------------------------------------------------------------------------

function sampleValue(parameter: ExtensionParameter): string {
  if (parameter.default !== undefined && parameter.default !== null) return storyValue(parameter.default);
  if (Array.isArray(parameter.enum) && parameter.enum.length > 0) return storyValue(parameter.enum[0]);
  switch (parameter.type) {
    case "boolean": return "true";
    case "integer": return String(Math.round(parameter.range?.minimum ?? 1));
    case "number": return String(parameter.range?.minimum ?? 1);
    case "resource": return parameter.resourceFilter?.includes("audio") ? "Assets/Audio/sample.ogg" : "Assets/sample.png";
    case "color": return "[255,255,255,255]";
    case "vec2": return "[0,0]";
    case "rect": return "[0,0,100,100]";
    case "uuid": return "00000000-0000-4000-8000-000000000000";
    case "array": return "[]";
    case "object": return "{}";
    default: return `"${parameter.name}"`;
  }
}

function storyValue(value: unknown): string {
  if (typeof value === "string") return /^[^\s"'[\]{}=]+$/u.test(value) ? value : JSON.stringify(value);
  return JSON.stringify(value);
}

/** A Story line that calls the command with every required argument. */
export function exampleCall(command: ExtensionCommand, includeOptional = false): string {
  const args = command.parameters
    .filter((parameter) => parameter.required === true || includeOptional)
    .map((parameter) => `${parameter.name}=${sampleValue(parameter)}`);
  return `[${[command.id, ...args].join(" ")}]`;
}

/** A button action object that runs the Action from authored UI. */
export function exampleAction(action: ExtensionAction): string {
  const args = action.parameters.filter((parameter) => parameter.required === true).map((parameter) => {
    const value = parameter.type === "resource"
      ? `{"type":"resource","value":${JSON.stringify(sampleValue(parameter).replace(/^"|"$/gu, ""))}}`
      : (() => {
        const sample = sampleValue(parameter);
        return parameter.type === "string" && !sample.startsWith("\"") ? JSON.stringify(sample) : sample;
      })();
    return `"${parameter.name}":${value}`;
  });
  return `{"id":"${action.id}","arguments":{${args.join(",")}}}`;
}
