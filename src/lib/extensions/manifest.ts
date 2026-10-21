// `.pxextension` manifests: the JavaScript/TypeScript runtime extensions a project
// registers in prismatix.json `extensions`. Shapes and rules follow
// Contracts/extension.schema.json plus the SDK's semantic checks
// (authoring-sdk semantic.ts, PXSDKSEM11xx), re-implemented here so the
// editor can flag mistakes while the author types.

export const parameterTypes = [
  "string", "integer", "number", "boolean", "resource", "color", "vec2", "rect", "uuid", "token", "array", "object", "null",
] as const;
export type ParameterType = typeof parameterTypes[number];

export const editorHints = [
  "default", "multiline", "enum", "color", "resource", "character", "expression", "target", "preset", "hidden", "route",
  "node", "animation", "token",
] as const;
export type EditorHint = typeof editorHints[number];

export const extensionCapabilities = ["runtime", "animation", "ui", "audio", "video", "persistence", "input", "render"] as const;
export type ExtensionCapability = typeof extensionCapabilities[number];

export const rollbackModes = ["reversible", "boundary", "transient"] as const;
export const reentryModes = ["allow", "ignoreWhileRunning", "restart"] as const;
export const safetyFlags = ["previewSafe", "deterministic", "seekSafe", "rollbackSafe"] as const;
export type SafetyFlag = typeof safetyFlags[number];

export type ExtensionSafety = Record<SafetyFlag, boolean>;

export interface ExtensionParameter {
  name: string;
  displayName?: string;
  description?: string;
  type: ParameterType;
  required?: boolean;
  default?: unknown;
  enum?: unknown[];
  range?: {minimum?: number; maximum?: number; step?: number};
  resourceFilter?: string;
  editorHint?: EditorHint;
}

export interface ExtensionCommand {
  id: string;
  displayName?: string;
  description?: string;
  category?: string;
  await?: boolean;
  rollback?: typeof rollbackModes[number];
  allowAdditionalParameters?: boolean;
  capabilities?: string[];
  safety?: ExtensionSafety;
  parameters: ExtensionParameter[];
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

export interface ExtensionManifest {
  format: "PrismatiXExtension";
  schemaRevision: 1;
  /** TypeScript sources are bundled to JavaScript by the PrismatiX CLI when the game builds. */
  language: "javascript" | "typescript";
  id: string;
  version: string;
  requiredEngineVersion: string;
  entry: string;
  modules?: string[];
  capabilities: string[];
  safety?: ExtensionSafety;
  commands: ExtensionCommand[];
  actions: ExtensionAction[];
}

export type DeclarationKind = "command" | "action";

// Validation --------------------------------------------------------------------

export type IssueCode =
  | "notObject" | "unknownKey" | "required" | "format" | "schemaRevision" | "language" | "identifier" | "version"
  | "engineRange" | "engineIncompatible" | "safePath" | "moduleJs" | "duplicate" | "capability" | "safetyIncomplete"
  | "safetyMissing" | "tooLong" | "rollback" | "reentry" | "parameterType" | "boolean" | "enumUnique" | "range"
  | "step" | "editorHint" | "actionCapability" | "actionNull" | "defaultType" | "actionEnum" | "hintMismatch"
  | "array" | "macroClash" | "entryMissing" | "handlerMissing" | "entryScript" | "declarationFile" | "moduleNeedsTs";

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

const topKeys = new Set(["format", "schemaRevision", "language", "id", "version", "requiredEngineVersion", "entry", "modules", "capabilities", "safety", "commands", "actions"]);
const commandKeys = new Set(["id", "displayName", "description", "category", "await", "rollback", "allowAdditionalParameters", "capabilities", "safety", "parameters"]);
const actionKeys = new Set(["id", "displayName", "description", "category", "reentry", "capabilities", "safety", "parameters"]);
const parameterKeys = new Set(["name", "displayName", "description", "type", "required", "default", "enum", "range", "resourceFilter", "editorHint"]);
const rangeKeys = new Set(["minimum", "maximum", "step"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function completeSafety(value: unknown): boolean {
  return isObject(value) && safetyFlags.every((flag) => typeof value[flag] === "boolean");
}

type Version = [number, number, number];

function parseVersion(value: string): Version | undefined {
  const match = /^[vV]?(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?$/u.exec(value.trim());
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
  const actual = parseVersion(engineVersion) ?? [0, 2, 0];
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
  const [major, minor] = parseVersion(engineVersion) ?? [0, 2, 0];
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
  /** Names of every shared or local macro, for name clashes. */
  macroNames?: ReadonlySet<string>;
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
  for (const key of ["format", "schemaRevision", "language", "id", "version", "requiredEngineVersion", "entry", "capabilities", "commands", "actions"])
    if (value[key] === undefined) error("required", key, {key});
  if (value.format !== undefined && value.format !== "PrismatiXExtension") error("format", "format");
  if (value.schemaRevision !== undefined && value.schemaRevision !== 1) error("schemaRevision", "schemaRevision");
  if (value.language !== undefined && value.language !== "javascript" && value.language !== "typescript") error("language", "language");
  if (value.id !== undefined && !(typeof value.id === "string" && identifier.test(value.id) && value.id.length <= 256)) error("identifier", "id", {value: String(value.id)});
  if (value.version !== undefined && !(typeof value.version === "string" && semver.test(value.version))) error("version", "version", {value: String(value.version)});
  if (value.requiredEngineVersion !== undefined) {
    const range = value.requiredEngineVersion;
    if (typeof range !== "string" || range.length === 0 || range.length > 128) error("engineRange", "requiredEngineVersion", {value: String(range)});
    else {
      const satisfied = satisfiesRange(range, context.engineVersion ?? "0.2.0");
      if (satisfied === undefined) error("engineRange", "requiredEngineVersion", {value: range});
      else if (!satisfied) error("engineIncompatible", "requiredEngineVersion", {value: range, engine: context.engineVersion ?? "0.2.0"});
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
      if (parameter.editorHint !== undefined && !(editorHints as readonly unknown[]).includes(parameter.editorHint)) error("editorHint", `${where}.editorHint`, {value: String(parameter.editorHint)});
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
  return issues;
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

/** Adds `name` to the file's `@prismatix/runtime` import (or adds one). */
export function withRuntimeImport(script: string, name: string): string {
  const imported = /import\s*\{([^}]*)\}\s*from\s*["']@prismatix\/runtime["'];?/u.exec(script);
  const names = imported ? imported[1]!.split(",").map((item) => item.trim()).filter(Boolean) : [];
  if (names.includes(name)) return script;
  if (imported) return script.replace(imported[0], `import {${[...names, name].sort().join(", ")}} from "@prismatix/runtime";`);
  return `import {${name}} from "@prismatix/runtime";\n${script}`;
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
  if (isTypeScriptSource(manifest.entry)) {
    const imports = ["createPrismatiXContext", ...(manifest.actions.length > 0 ? ["defineAction"] : []),
      ...(manifest.commands.length > 0 ? ["defineCommand"] : [])];
    return [
      `// ${manifest.id}: a PrismatiX runtime extension.`,
      "//",
      "// The build bundles this file and what it imports into one JavaScript module;",
      "// the game runs it in its sandboxed JavaScript host (QuickJS). There is no",
      "// Node.js or DOM there; Date is undefined and Math.random throws.",
      `// Every command and Action declared in ${manifestFile} needs a handler below.`,
      `import {${imports.join(", ")}} from "@prismatix/runtime";`,
      "",
      "const ctx = createPrismatiXContext();",
      "",
      ...manifest.commands.flatMap((command) => [...handlerStub("command", command, true), ""]),
      ...manifest.actions.flatMap((action) => [...handlerStub("action", action, true), ""]),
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
  for (const command of manifest.commands) lines.push(...handlerStub("command", command), "");
  for (const action of manifest.actions) lines.push(...handlerStub("action", action), "");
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
