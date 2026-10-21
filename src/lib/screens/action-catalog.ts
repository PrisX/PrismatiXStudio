// Actions a button can run besides the stock Player's: the ones the project's
// registered `.pxextension` manifests declare (`actions[]`) and the ones an
// embedding host declares in settings["authoring.actionContract"]. Their
// arguments are checked as the Authoring SDK checks them before a build
// (authoring-sdk project-actions.ts validateUiActionUsage, ui-value.ts
// nativeUiValueType), so the Inspector reports what `prismatix validate`
// would, while the author edits.
//
// No React or app imports, so node can run it in tests.

import type {ExtensionManifest, ExtensionParameter} from "../extensions/manifest.ts";
import {walk, type JsonValue, type StudioDocument, type StudioNode} from "./model.ts";

export type ActionSource =
  | {kind: "extension"; extensionId: string; rel: string; path: string; registered: boolean}
  | {kind: "host"};

export interface CatalogAction {
  id: string;
  displayName?: string;
  description?: string;
  category?: string;
  parameters: ExtensionParameter[];
  source: ActionSource;
}

export interface ActionGroup {
  /** Stable key: the manifest path, or "host". */
  key: string;
  source: ActionSource;
  actions: CatalogAction[];
}

export interface ActionCatalog {
  /** What the SDK checks arguments against: registered extensions, then the host contract. */
  declared: Map<string, CatalogAction>;
  /** Actions only an unregistered (or broken) manifest declares. */
  unregistered: Map<string, CatalogAction>;
  /** Picker groups: one per registered extension, then the host contract. */
  groups: ActionGroup[];
}

export interface ExtensionInput {
  path: string;
  rel: string;
  registered: boolean;
  manifest: ExtensionManifest | null;
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

function parametersOf(value: unknown): ExtensionParameter[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is ExtensionParameter => isObject(item) && typeof item.name === "string" && typeof item.type === "string");
}

export function buildActionCatalog(extensions: readonly ExtensionInput[], hostContract: unknown): ActionCatalog {
  const declared = new Map<string, CatalogAction>();
  const unregistered = new Map<string, CatalogAction>();
  const groups: ActionGroup[] = [];
  for (const entry of extensions) {
    const manifest = entry.manifest;
    if (!manifest || !Array.isArray(manifest.actions)) continue;
    const source: ActionSource = {kind: "extension", extensionId: typeof manifest.id === "string" ? manifest.id : entry.rel, rel: entry.rel, path: entry.path, registered: entry.registered};
    const actions = manifest.actions
      .filter((action) => isObject(action) && typeof action.id === "string" && action.id !== "")
      .map((action): CatalogAction => ({
        id: action.id,
        displayName: typeof action.displayName === "string" && action.displayName ? action.displayName : undefined,
        description: typeof action.description === "string" && action.description ? action.description : undefined,
        category: typeof action.category === "string" && action.category ? action.category : undefined,
        parameters: parametersOf(action.parameters),
        source,
      }));
    if (entry.registered) {
      for (const action of actions) declared.set(action.id, action);
      if (actions.length > 0) groups.push({key: entry.path, source, actions});
    } else for (const action of actions) if (!unregistered.has(action.id)) unregistered.set(action.id, action);
  }
  const contract = isObject(hostContract) ? hostContract : undefined;
  const hostActions = (Array.isArray(contract?.actions) ? contract.actions : [])
    .filter((action): action is Record<string, unknown> & {id: string} => isObject(action) && typeof action.id === "string" && action.id !== "")
    .map((action): CatalogAction => ({id: action.id, parameters: parametersOf(action.parameters), source: {kind: "host"}}));
  for (const action of hostActions) declared.set(action.id, action);
  if (hostActions.length > 0) groups.push({key: "host", source: {kind: "host"}, actions: hostActions});
  for (const id of declared.keys()) unregistered.delete(id);
  return {declared, unregistered, groups};
}

// Argument values ---------------------------------------------------------------------
// Action arguments cross the native UI value bridge, which types a few
// shapes by a `type` tag: a resource is {type: "resource", value: path},
// a colour {type: "color", value: "#RRGGBBAA"}, a vec2 {type, x, y}...

const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu;
const colorPattern = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu;

function safeResourcePath(value: string): boolean {
  return value.length > 0 && value.length <= 4096 && !value.includes("\\") && !value.includes(":") && !value.includes("\0") &&
    !value.startsWith("/") && value.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

/** The SDK's type of an authored argument (nativeUiValueType with resource paths allowed). */
export function argumentValueType(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return !Number.isFinite(value) ? "invalid" : Number.isSafeInteger(value) ? "integer" : "number";
  if (typeof value === "string") return "string";
  if (Array.isArray(value)) return "array";
  if (!isObject(value)) return "invalid";
  const keys = Object.keys(value);
  const finite = (key: string) => typeof value[key] === "number" && Number.isFinite(value[key]);
  if (typeof value.type === "string") {
    switch (value.type) {
      case "vec2": return keys.length === 3 && finite("x") && finite("y") ? "vec2" : "invalid";
      case "rect": return keys.length === 5 && finite("x") && finite("y") && finite("width") && finite("height") ? "rect" : "invalid";
      case "color": return keys.length === 2 && typeof value.value === "string" && colorPattern.test(value.value) ? "color" : "invalid";
      case "uuid": return keys.length === 2 && typeof value.value === "string" && uuidPattern.test(value.value) ? "uuid" : "invalid";
      case "nodeReference": return keys.length === 2 && typeof value.nodeId === "string" && uuidPattern.test(value.nodeId) ? "uuid" : "invalid";
      case "resource": return keys.length === 2 && typeof value.value === "string" && (value.value === "" || uuidPattern.test(value.value) || safeResourcePath(value.value)) ? "resource" : "invalid";
      case "token": return keys.length === 2 && typeof value.value === "string" && value.value.length > 0 ? "token" : "invalid";
    }
  }
  return "object";
}

export function parameterAccepts(type: string, actual: string): boolean {
  return type === actual || (type === "number" && actual === "integer");
}

export type ItemPlaceholder = "$index" | "$key";
export const itemPlaceholders: readonly ItemPlaceholder[] = ["$index", "$key"];

/** Item placeholders a parameter of this type takes inside an item template. */
export function placeholdersFor(type: string): ItemPlaceholder[] {
  const list: ItemPlaceholder[] = [];
  if (parameterAccepts(type, "integer")) list.push("$index");
  if (type === "string" || type === "integer" || type === "number") list.push("$key");
  return list;
}

export const isPlaceholder = (value: unknown): value is ItemPlaceholder => value === "$index" || value === "$key";

/** The argument for a manifest default (manifests write vec2/rect/color as arrays). */
export function argumentFromDefault(type: string, value: unknown): JsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  const numbers = (count: number) => Array.isArray(value) && value.length === count && value.every((item) => typeof item === "number" && Number.isFinite(item)) ? value as number[] : undefined;
  switch (type) {
    case "vec2": {
      const pair = numbers(2);
      return pair ? {type: "vec2", x: pair[0]!, y: pair[1]!} : undefined;
    }
    case "rect": {
      const rect = numbers(4);
      return rect ? {type: "rect", x: rect[0]!, y: rect[1]!, width: rect[2]!, height: rect[3]!} : undefined;
    }
    case "color": {
      const rgba = numbers(4);
      if (rgba) return {type: "color", value: `#${rgba.map((channel) => Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, "0")).join("").toUpperCase()}`};
      return typeof value === "string" && colorPattern.test(value) ? {type: "color", value} : undefined;
    }
    case "resource": {
      const path = typeof value === "string" ? value : isObject(value) && typeof value.path === "string" ? value.path : undefined;
      return path === undefined ? undefined : {type: "resource", value: path};
    }
    case "uuid": case "token":
      return typeof value === "string" ? {type, value} : undefined;
    default:
      return value as JsonValue;
  }
}

/** A short readable form of an argument (summaries, the default placeholder). */
export function formatArgument(value: unknown): string {
  if (value === undefined) return "";
  if (isObject(value) && typeof value.type === "string") {
    if (value.type === "vec2") return `${value.x}, ${value.y}`;
    if (value.type === "rect") return `${value.x}, ${value.y}, ${value.width} × ${value.height}`;
    if (typeof value.value === "string") return value.value;
  }
  return typeof value === "string" ? value : JSON.stringify(value);
}

// Resource filters ------------------------------------------------------------------------
// `resourceFilter` is free text in manifests: a media type ("image/*"), a
// kind ("audio"), or extensions (".png,.webp").

export type ResourceKind = "image" | "audio" | "video" | "font" | "motion" | "any";

export function resourceFilterOf(filter: string | undefined, hint?: string): {kind: ResourceKind; extensions: string[]} {
  const text = (filter ?? "").trim().toLowerCase();
  const extensions = [...text.matchAll(/(?:^|[\s,;|*])(\.[a-z0-9]+)/gu)].map((match) => match[1]!);
  if (hint === "animation" || extensions.includes(".pxmotion") || /\bmotion\b|animation/u.test(text)) return {kind: "motion", extensions};
  if (/\bimage\b|image\/|\bcg\b|picture/u.test(text)) return {kind: "image", extensions};
  if (/\baudio\b|audio\/|\bsound\b|\bbgm\b|\bse\b|\bvoice\b|music/u.test(text)) return {kind: "audio", extensions};
  if (/\bvideo\b|video\/|movie/u.test(text)) return {kind: "video", extensions};
  if (/\bfont\b|font\//u.test(text)) return {kind: "font", extensions};
  if (extensions.length > 0) {
    const image = [".png", ".jpg", ".jpeg", ".webp", ".avif", ".bmp", ".gif", ".ktx2"];
    const audio = [".ogg", ".opus", ".wav", ".mp3", ".flac"];
    if (extensions.every((item) => image.includes(item))) return {kind: "image", extensions};
    if (extensions.every((item) => audio.includes(item))) return {kind: "audio", extensions};
  }
  return {kind: "any", extensions};
}

// Checks ------------------------------------------------------------------------------------

export type ArgumentIssueKind = "missing" | "unknown" | "type" | "placeholder" | "enum" | "range";

export interface ArgumentIssue {
  /** The SDK's code for the same problem. */
  code: "PXBUILD1060" | "PXBUILD1061" | "PXBUILD1062" | "PXBUILD1063" | "PXBUILD1064";
  kind: ArgumentIssueKind;
  parameter: string;
  expected?: string;
  actual?: string;
}

/** What validateUiActionUsage reports for these arguments. */
export function checkArguments(action: CatalogAction, args: Record<string, unknown> | undefined, itemTemplate: boolean): ArgumentIssue[] {
  const issues: ArgumentIssue[] = [];
  const values = args ?? {};
  const parameters = new Map(action.parameters.map((parameter) => [parameter.name, parameter]));
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) continue;
    const parameter = parameters.get(name);
    if (!parameter) {
      issues.push({code: "PXBUILD1061", kind: "unknown", parameter: name});
      continue;
    }
    if (itemTemplate && isPlaceholder(value)) {
      if (!placeholdersFor(parameter.type).includes(value)) issues.push({code: "PXBUILD1062", kind: "placeholder", parameter: name, expected: parameter.type, actual: value});
      continue;
    }
    const actual = argumentValueType(value);
    if (!parameterAccepts(parameter.type, actual)) {
      issues.push({code: "PXBUILD1062", kind: "type", parameter: name, expected: parameter.type, actual});
      continue;
    }
    if (Array.isArray(parameter.enum) && !parameter.enum.includes(value)) issues.push({code: "PXBUILD1063", kind: "enum", parameter: name});
    const range = parameter.range;
    if (typeof value === "number" && range && ((range.minimum !== undefined && value < range.minimum) || (range.maximum !== undefined && value > range.maximum)))
      issues.push({code: "PXBUILD1064", kind: "range", parameter: name});
  }
  for (const parameter of action.parameters)
    if (parameter.required && (parameter.default === undefined || parameter.default === null) && values[parameter.name] === undefined)
      issues.push({code: "PXBUILD1060", kind: "missing", parameter: parameter.name});
  return issues;
}

/** Whether an id would need a provider the project does not declare. */
export type ActionStatus =
  | {kind: "player"}
  | {kind: "declared"; action: CatalogAction}
  /** Declared only by a manifest prismatix.json does not register. */
  | {kind: "unregistered"; action: CatalogAction}
  /** In a Player namespace the Player does not have (PXSDKUI1026). */
  | {kind: "notPlayer"}
  /** Nothing declares it: a typo, or a removed extension. */
  | {kind: "unknown"};

export function actionStatus(id: string, catalog: ActionCatalog, playerActions: Readonly<Record<string, unknown>>, playerNamespaces: ReadonlySet<string>): ActionStatus {
  if (Object.hasOwn(playerActions, id) || /^settings\.page\d$/u.test(id) || /^set\.(?:master|bgm|se|voice)\.(?:up|down)$/u.test(id)) return {kind: "player"};
  // The Player's namespaces are reserved even for declared Actions (semantic.ts unknownPlayerAction).
  const dot = id.indexOf(".");
  if (dot > 0 && playerNamespaces.has(id.slice(0, dot))) return {kind: "notPlayer"};
  const declared = catalog.declared.get(id);
  if (declared) return {kind: "declared", action: declared};
  const loose = catalog.unregistered.get(id);
  if (loose) return {kind: "unregistered", action: loose};
  return {kind: "unknown"};
}

/** The namespaces of the Player's actions (`game`, `set`, `save`...). */
export function namespacesOf(playerActions: Readonly<Record<string, unknown>>): Set<string> {
  const namespaces = new Set<string>();
  for (const id of Object.keys(playerActions)) {
    const dot = id.indexOf(".");
    if (dot > 0) namespaces.add(id.slice(0, dot));
  }
  return namespaces;
}

// Every action in a layout ---------------------------------------------------------------------

export type ActionProp = "action" | "backdropAction";

export interface PlacedAction {
  node: StudioNode;
  prop: ActionProp;
  id: string;
  arguments: Record<string, unknown>;
  /** Inside an ItemsGrid/ItemsList/ItemsPlaced template, where $index/$key work. */
  itemTemplate: boolean;
}

const itemContainers = new Set(["ItemsGrid", "ItemsList", "ItemsPlaced"]);

export function placedActions(doc: StudioDocument): PlacedAction[] {
  const list: PlacedAction[] = [];
  const templated = new Set<string>();
  walk(doc.nodes, (node, parent) => {
    const inside = parent !== null && (itemContainers.has(parent.type) || templated.has(parent.id));
    if (inside) templated.add(node.id);
    for (const prop of ["action", "backdropAction"] as const) {
      const value = node.props[prop];
      const action = typeof value === "string" ? {id: value} : isObject(value) && typeof value.id === "string" ? value as {id: string; arguments?: unknown} : undefined;
      if (!action || !action.id) continue;
      list.push({node, prop, id: action.id, arguments: isObject(action.arguments) ? action.arguments : {}, itemTemplate: inside});
    }
  });
  return list;
}

export interface ActionProblem {
  action: PlacedAction;
  severity: "error" | "warning";
  /** The SDK's code, or PXSTUDIO-ACTION for what only the Studio can tell. */
  code: string;
  status: ActionStatus;
  issue?: ArgumentIssue;
  declaration?: CatalogAction;
}

/** Every action in the layout the SDK would reject, or that nothing declares. */
export function actionProblems(doc: StudioDocument, catalog: ActionCatalog, playerActions: Readonly<Record<string, unknown>>, playerNamespaces: ReadonlySet<string>): ActionProblem[] {
  const problems: ActionProblem[] = [];
  for (const action of placedActions(doc)) {
    const status = actionStatus(action.id, catalog, playerActions, playerNamespaces);
    if (status.kind === "player") continue;
    if (status.kind === "notPlayer") problems.push({action, severity: "error", code: "PXSDKUI1026", status});
    else if (status.kind === "unknown") problems.push({action, severity: "warning", code: "PXSTUDIO-ACTION", status});
    else if (status.kind === "unregistered") problems.push({action, severity: "warning", code: "PXSTUDIO-ACTION", status, declaration: status.action});
    else for (const issue of checkArguments(status.action, action.arguments, action.itemTemplate))
      problems.push({action, severity: "error", code: issue.code, status, issue, declaration: status.action});
  }
  return problems;
}
