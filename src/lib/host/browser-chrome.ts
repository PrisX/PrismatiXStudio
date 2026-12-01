// The desktop window is an app, not a web page: the WebView's own keys and
// menu (reload, print, find, Back/Refresh/Inspect) must not reload the
// Studio, which would lose the undo history and the edits typed in the last
// moment. Keys the Studio uses (F5 plays the game) still reach their
// commands; the app's own context menus and the cut/copy/paste menu of text
// fields stay. A development run keeps reload and the inspector.
//
// Windows release builds also turn the WebView2 browser keys off natively
// (src-tauri/src/main.rs); this covers every platform and the menu.

import {commandForKey, normalizeEvent} from "@/lib/commands";
import {platform} from "./native";

/** Keys a browser acts on by itself (`mod` is Ctrl, or ⌘ on macOS). */
const browserKeys = new Set([
  // Reload
  "f5", "shift+f5", "mod+f5", "mod+r", "mod+shift+r",
  // Print, save page, view source, open file, find
  "mod+p", "mod+shift+p", "mod+s", "mod+u", "mod+o", "mod+f", "mod+g", "mod+shift+g", "f3", "shift+f3",
  // Developer tools
  "f12", "mod+shift+i", "mod+shift+j", "mod+shift+c", "mod+alt+i",
  // Back and forward (the media keys)
  "browserback", "browserforward", "browserrefresh",
]);

/**
 * Alt+Left/Right go back and forward in a Windows or Linux browser; on macOS
 * they are Option+arrow, word by word in every text field, and in a text
 * field anywhere they belong to the field.
 */
const backForward = new Set(["alt+arrowleft", "alt+arrowright"]);

const developerKeys = new Set(["f5", "mod+r", "mod+shift+r", "f12", "mod+shift+i", "mod+shift+j", "mod+shift+c", "mod+alt+i"]);

/** Whether the WebView would act on this key itself (and should not, in the app). */
export function isBrowserKey(combo: string, development: boolean, context: {platform?: "windows" | "macos" | "linux"; editable?: boolean} = {}): boolean {
  if (backForward.has(combo)) return context.platform !== "macos" && !context.editable;
  if (!browserKeys.has(combo)) return false;
  return !(development && developerKeys.has(combo));
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.closest("input, textarea, select, .cm-editor") !== null;
}

interface MenuTarget {
  closest(selector: string): unknown;
  isContentEditable?: boolean;
}

/** Editable text keeps the WebView's own menu (cut, copy, paste, select all). */
export function keepsNativeMenu(target: MenuTarget | null, selectedText: string): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  if (target.closest("input, textarea, [contenteditable=''], [contenteditable='true'], .cm-editor")) return true;
  // Selected text the author can copy (paths, logs, details).
  return selectedText.trim() !== "" && target.closest(".selectable") !== null;
}

/** Installs the guard; returns how to remove it. */
export function installBrowserChromeGuard(options: {development: boolean}): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    const combo = normalizeEvent(event);
    if (!isBrowserKey(combo, options.development, {platform, editable: isEditable(event.target)})) return;
    // A Studio command with this key runs (and stops the browser) itself.
    if (commandForKey(event)) return;
    event.preventDefault();
  };
  const onMenu = (event: MouseEvent) => {
    // The app's own menus already took the event.
    if (event.defaultPrevented) return;
    // Shift+right-click keeps the inspector during development.
    if (options.development && event.shiftKey) return;
    const target = event.target instanceof Element ? event.target as Element & MenuTarget : null;
    if (keepsNativeMenu(target, window.getSelection()?.toString() ?? "")) return;
    event.preventDefault();
  };
  // Bubble phase on window: after every handler of the page had its say.
  window.addEventListener("keydown", onKey);
  window.addEventListener("contextmenu", onMenu);
  return () => {
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("contextmenu", onMenu);
  };
}
