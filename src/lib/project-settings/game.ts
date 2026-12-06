import {join} from "@/lib/project/store";
import type {ProjectManifest} from "@/lib/project/types";
import {manifestDefaults} from "./manifest";

// The game catalog (Content/game.pxgame): variables, gallery, unlockables and
// input actions. Shapes follow Contracts/game.schema.json; unknown keys stay.

export type VariableType = "boolean" | "integer" | "number" | "string";
export type VariableScope = "session" | "profile";

export interface CatalogVariable {
  name: string;
  type: VariableType;
  default: unknown;
  scope: VariableScope;
  description?: string;
}

export type ResourceRef = string | {id?: string; path: string; kind?: string; name?: string};

export interface GalleryItem {
  id: string;
  title?: string;
  image: ResourceRef;
  thumbnail?: ResourceRef;
  unlockFlag?: string;
}

export interface Unlockable {
  id: string;
  kind: string;
  condition: string;
  payload?: unknown;
}

/**
 * A key mapped straight to a command (`inputBindings`), which the engine
 * rejects: keys are bound by input actions. The Studio reads it only to
 * offer the one-step conversion (inputBindingsAsActions).
 */
interface InputBinding {
  key: string;
  command: string;
  argument?: string;
}

export interface InputAction {
  id: string;
  context: string;
  keys?: string[];
  wheel?: {direction: "up" | "down" | "none"; threshold?: number};
  route?: string;
  uiAction?: {command: string; argument?: string};
}

export interface GameCatalog {
  format: "PrismatiXGame";
  schemaRevision: 1;
  variables: CatalogVariable[];
  progressionFlags?: string[];
  gallery: GalleryItem[];
  unlockables: Unlockable[];
  inputActions?: InputAction[];
  extensions?: Record<string, unknown>;
  [key: string]: unknown;
}

export function emptyCatalog(): GameCatalog {
  return {format: "PrismatiXGame", schemaRevision: 1, variables: [], gallery: [], unlockables: []};
}

export function catalogPath(root: string, manifest: ProjectManifest | null): string {
  return join(root, manifest?.gameCatalog ?? manifestDefaults.gameCatalog);
}

/** The value a variable's default must have for its type. */
export function coerceDefault(type: VariableType, raw: string): unknown {
  switch (type) {
    case "boolean":
      return raw === "true" || raw === "1";
    case "integer": {
      const value = Math.trunc(Number(raw));
      return Number.isFinite(value) ? value : 0;
    }
    case "number": {
      const value = Number(raw);
      return Number.isFinite(value) ? value : 0;
    }
    default:
      return raw;
  }
}

export function defaultMatches(type: VariableType, value: unknown): boolean {
  switch (type) {
    case "boolean":
      return typeof value === "boolean";
    case "integer":
      return Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    default:
      return typeof value === "string";
  }
}

export function resourcePath(ref: ResourceRef | undefined): string {
  if (ref === undefined) return "";
  return typeof ref === "string" ? ref : ref.path;
}

/** Replaces the path of a resource reference, keeping its id and kind. */
export function withResourcePath(ref: ResourceRef | undefined, path: string): ResourceRef | undefined {
  if (!path) return undefined;
  if (ref === undefined || typeof ref === "string") return path;
  return {...ref, path};
}

// Keyboard -----------------------------------------------------------------------

const codeNames: Record<string, string> = {
  Enter: "Return", NumpadEnter: "Keypad Enter", Escape: "Escape", Space: "Space", Tab: "Tab", Backspace: "Backspace",
  Delete: "Delete", Insert: "Insert", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown",
  ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
  ShiftLeft: "Left Shift", ShiftRight: "Right Shift", ControlLeft: "Left Ctrl", ControlRight: "Right Ctrl",
  AltLeft: "Left Alt", AltRight: "Right Alt", MetaLeft: "Left GUI", MetaRight: "Right GUI",
  Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'",
  Backquote: "`", Comma: ",", Period: ".", Slash: "/", CapsLock: "CapsLock", PrintScreen: "PrintScreen",
  ScrollLock: "ScrollLock", Pause: "Pause", ContextMenu: "Menu",
  NumpadAdd: "Keypad +", NumpadSubtract: "Keypad -", NumpadMultiply: "Keypad *", NumpadDivide: "Keypad /",
  NumpadDecimal: "Keypad .", NumLock: "Numlock",
};

/** The SDL key name a key press stands for (what `keys` lists hold). */
export function sdlKeyName(event: Pick<KeyboardEvent, "code" | "key">): string | null {
  const {code} = event;
  if (/^Key[A-Z]$/u.test(code)) return code.slice(3);
  if (/^Digit\d$/u.test(code)) return code.slice(5);
  if (/^F\d{1,2}$/u.test(code)) return code;
  if (/^Numpad\d$/u.test(code)) return `Keypad ${code.slice(6)}`;
  return codeNames[code] ?? (event.key.length === 1 ? event.key.toUpperCase() : null);
}

/** An input action id made from other text: letters, digits and `.`, `_`, `-`, starting with a letter or digit. */
function actionId(text: string, taken: ReadonlySet<string>): string {
  const base = text.replace(/[^A-Za-z0-9._-]+/gu, "-").replace(/^[^A-Za-z0-9]+/u, "").slice(0, 120) || "key";
  let id = base;
  for (let index = 2; taken.has(id); index += 1) id = `${base}-${index}`;
  return id;
}

/**
 * The catalog with its `inputBindings` written as named input actions (one
 * way to bind keys), or null when it has none. `screen.open` with a route is
 * the action the Player registered for it (`screen.open.<route>` in the game
 * context, opening that route); any other command becomes an action that
 * runs it as a UI command. A key already on that action is not added twice;
 * `Enter` is written `Return`, SDL's name for it.
 */
export function inputBindingsAsActions(catalog: GameCatalog): GameCatalog | null {
  if (!("inputBindings" in catalog)) return null;
  const actions: InputAction[] = (catalog.inputActions ?? []).map((action) => ({...action}));
  const taken = new Set(actions.map((action) => action.id));
  const bindings = Array.isArray(catalog.inputBindings) ? catalog.inputBindings as Partial<InputBinding>[] : [];
  for (const binding of bindings) {
    if (typeof binding?.key !== "string" || typeof binding.command !== "string" || binding.key === "" || binding.command === "") continue;
    const key = binding.key === "Enter" ? "Return" : binding.key;
    const route = binding.command === "screen.open" && binding.argument ? binding.argument : undefined;
    const existing = route === undefined ? undefined : actions.find((action) => action.id === `screen.open.${route}`);
    if (existing) {
      if (!(existing.keys ?? []).includes(key)) existing.keys = [...(existing.keys ?? []), key];
      continue;
    }
    const id = route !== undefined ? `screen.open.${route}`
      : actionId(binding.argument ? `${binding.command}.${binding.argument}` : binding.command, taken);
    taken.add(id);
    actions.push(route !== undefined ? {id, context: "game", keys: [key], route}
      : {id, context: "game", keys: [key], uiAction: {command: binding.command, ...(binding.argument ? {argument: binding.argument} : {})}});
  }
  const {inputBindings: _bindings, ...rest} = catalog;
  const next: GameCatalog = {...rest};
  if (actions.length > 0) next.inputActions = actions;
  else delete next.inputActions;
  return next;
}

/** Input actions the engine registers on its own (authoring-sdk project.ts). */
export const builtinInputActions = [
  "advance", "backlog", "toggle-auto", "toggle-skip", "toggle-ui", "quick-save", "quick-load", "save.open", "rollback",
  "pause", "menu", "accept", "cancel", "focus-next", "focus-previous", "navigate-up", "navigate-down", "navigate-left",
  "navigate-right",
];
