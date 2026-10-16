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

export interface InputBinding {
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
  inputBindings?: InputBinding[];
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

/** Input actions the engine registers on its own (authoring-sdk project.ts). */
export const builtinInputActions = [
  "advance", "backlog", "toggle-auto", "toggle-skip", "toggle-ui", "quick-save", "quick-load", "save.open", "rollback",
  "pause", "menu", "accept", "cancel", "focus-next", "focus-previous", "navigate-up", "navigate-down", "navigate-left",
  "navigate-right",
];
