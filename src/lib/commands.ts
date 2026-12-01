import {useEffect, useRef} from "react";
import {create} from "zustand";
import type {LucideIcon} from "lucide-react";
import {platform} from "@/lib/host/native";
import {isImeKey} from "@/lib/utils";

// Every action a user can take by keyboard is a command: it shows in the
// command palette (with its shortcut) and runs from the global key handler.
// Workspaces register their commands while they are on screen.

export interface Command {
  id: string;
  title: string;
  /** Section heading in the palette. */
  group?: string;
  icon?: LucideIcon;
  /** e.g. "mod+s", "mod+shift+p", "f5", "alt+arrowup". `mod` is Ctrl, or ⌘ on macOS. */
  shortcut?: string;
  keywords?: string;
  run(): void;
  /** When false the command is hidden from the palette and its key ignored. */
  enabled?: () => boolean;
  /** Fire even while typing in a text field. */
  allowInInput?: boolean;
  /** Not listed in the palette (still bound to its key). */
  hidden?: boolean;
}

interface CommandState {
  commands: Map<string, Command>;
  register(commands: Command[]): () => void;
}

export const useCommands = create<CommandState>((set, get) => ({
  commands: new Map(),
  register(commands) {
    const next = new Map(get().commands);
    for (const command of commands) next.set(command.id, command);
    set({commands: next});
    return () => {
      const current = new Map(get().commands);
      for (const command of commands) if (current.get(command.id) === command) current.delete(command.id);
      set({commands: current});
    };
  },
}));

const ranListeners = new Set<(command: Command) => void>();

/** Called after any command runs, from its key or from the palette (the Story tutorial watches these). */
export function onCommandRun(listener: (command: Command) => void): () => void {
  ranListeners.add(listener);
  return () => void ranListeners.delete(listener);
}

export function runCommand(command: Command) {
  command.run();
  for (const listener of ranListeners) listener(command);
}

/** Registers commands for as long as the calling component is mounted. */
export function useRegisterCommands(factory: () => Command[], deps: unknown[]) {
  const factoryRef = useRef(factory);
  factoryRef.current = factory;
  useEffect(() => useCommands.getState().register(factoryRef.current()), deps); // eslint-disable-line react-hooks/exhaustive-deps
}

const shiftedPunctuation: Record<string, string> = {
  BracketLeft: "[", BracketRight: "]", Equal: "=", Minus: "-", Quote: "'", Semicolon: ";", Comma: ",", Period: ".", Backslash: "\\", Backquote: "`",
};

export function normalizeEvent(event: KeyboardEvent): string {
  const parts: string[] = [];
  const mod = platform === "macos" ? event.metaKey : event.ctrlKey;
  if (mod) parts.push("mod");
  if (platform === "macos" && event.ctrlKey) parts.push("ctrl");
  if (event.altKey) parts.push("alt");
  if (event.shiftKey) parts.push("shift");
  let key = event.key.toLowerCase();
  if (key === " ") key = "space";
  if (event.code.startsWith("Digit")) key = event.code.slice(5);
  else if (event.code.startsWith("Key")) key = event.code.slice(3).toLowerCase();
  // Shift turns "]" into "}" (and "=" into "+"): name the key, not the character,
  // so "mod+shift+]" matches. (Slash is left alone: "shift+?" is the help key.)
  else if (event.shiftKey && shiftedPunctuation[event.code]) key = shiftedPunctuation[event.code]!;
  parts.push(key);
  return parts.join("+");
}

const glyphs: Record<string, string> = platform === "macos"
  ? {mod: "⌘", shift: "⇧", alt: "⌥", ctrl: "⌃", enter: "↩", backspace: "⌫", delete: "⌦", escape: "Esc", arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→", space: "Space", tab: "⇥"}
  : {mod: "Ctrl", shift: "Shift", alt: "Alt", ctrl: "Ctrl", enter: "Enter", backspace: "Backspace", delete: "Del", escape: "Esc", arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→", space: "Space", tab: "Tab"};

/** "mod+shift+p" -> ["Ctrl", "Shift", "P"] for display. */
export function shortcutKeys(shortcut: string): string[] {
  return shortcut.split("+").map((part) => glyphs[part] ?? (part.length === 1 ? part.toUpperCase() : part.replace(/^f(\d+)$/u, "F$1")));
}

// Inputs that hold text the author types (and undoes with the field's own undo).
const textInputTypes = new Set(["", "text", "search", "email", "url", "tel", "password", "number", "date", "time", "datetime-local", "month", "week"]);

/**
 * Focus is in a text field: plain keys type there and mod+z is the field's
 * own undo, so commands stand back unless they `allowInInput`. Other form
 * controls (checkboxes, sliders, selects) and read-only fields keep only the
 * plain keys they use themselves; shortcuts with mod still reach commands, so
 * Undo works right after toggling a switch or dragging a slider.
 */
function typingTarget(target: EventTarget | null, combo: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.closest(".cm-editor") !== null) return true;
  const plainKey = !combo.startsWith("mod+");
  if (target instanceof HTMLTextAreaElement) return !target.readOnly || plainKey;
  if (target instanceof HTMLInputElement) return (textInputTypes.has(target.type.toLowerCase()) && !target.readOnly) || plainKey;
  if (target instanceof HTMLSelectElement) return plainKey;
  return false;
}

/** The command a key press runs, if any (the newest registration wins). */
export function commandForKey(event: KeyboardEvent): Command | null {
  if (isImeKey(event)) return null;
  const combo = normalizeEvent(event);
  const typing = typingTarget(event.target, combo);
  const commands = [...useCommands.getState().commands.values()].reverse();
  for (const command of commands) {
    if (command.shortcut !== combo) continue;
    if (typing && !command.allowInInput) continue;
    if (command.enabled && !command.enabled()) continue;
    return command;
  }
  return null;
}

export function installGlobalShortcuts(): () => void {
  const handler = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    const command = commandForKey(event);
    if (!command) return;
    event.preventDefault();
    runCommand(command);
  };
  window.addEventListener("keydown", handler);
  return () => window.removeEventListener("keydown", handler);
}
