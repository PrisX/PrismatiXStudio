import {create} from "zustand";
import {Maximize2, ZoomIn, ZoomOut, type LucideIcon} from "lucide-react";
import {useCommands, type Command} from "@/lib/commands";
import {getPref, setPref} from "@/lib/prefs";

// Interface size: the whole Studio at 90–150 %. It is one root variable,
// `--ui-scale` on <html>, which sets the root font size (styles/globals.css);
// every text size, spacing and control size is in rem, so they all follow.
//
// Why rem and not CSS `zoom` (or the WebView's own zoom): with rem the page
// is laid out at its real size, so everything that measures the page —
// CodeMirror's caret and selection, Radix/floating-ui popper positions,
// virtual lists measuring their rows, canvases sizing their backing store
// from getBoundingClientRect — sees one coordinate space. `zoom` on the root
// makes getBoundingClientRect, pointer coordinates and offset sizes disagree
// in ways those libraries handle differently, and the WebView's own zoom does
// not exist in a browser development run and is switched off in the desktop
// app (src-tauri/src/main.rs). Pixel values computed in script (fixed row
// heights) multiply by `uiScale()`.

export const uiScales = [0.9, 1, 1.1, 1.25, 1.5] as const;
export type UiScale = (typeof uiScales)[number];

export function isUiScale(value: unknown): value is UiScale {
  return typeof value === "number" && (uiScales as readonly number[]).includes(value);
}

/** The stored value, or 100 % when there is none (first launch) or it is not one of the steps. */
export function storedUiScale(value: unknown): UiScale {
  return isUiScale(value) ? value : 1;
}

/** The next step up (+1) or down (-1), staying at the ends. */
export function stepUiScale(current: number, direction: 1 | -1): UiScale {
  const index = uiScales.indexOf(storedUiScale(current));
  return uiScales[Math.min(uiScales.length - 1, Math.max(0, index + direction))]!;
}

/** "110%" */
export function uiScaleLabel(scale: number): string {
  return `${Math.round(scale * 100)}%`;
}

interface Target {
  style: {setProperty(name: string, value: string): void};
  dataset?: Record<string, string | undefined>;
}

function rootElement(): Target | null {
  return typeof document === "undefined" ? null : document.documentElement;
}

/** Sets the root variable (and a data attribute for styles and tests). */
export function applyUiScale(scale: UiScale, target: Target | null = rootElement()): void {
  if (!target) return;
  target.style.setProperty("--ui-scale", String(scale));
  if (target.dataset) target.dataset.uiScale = String(scale);
}

export const useUiScale = create<{scale: UiScale}>(() => ({scale: 1}));

/** The current factor, for pixel values computed in script. */
export function uiScale(): number {
  return useUiScale.getState().scale;
}

/** Changes the interface size now and stores it in the settings file. */
export function setUiScale(scale: UiScale): Promise<void> {
  applyUiScale(scale);
  useUiScale.setState({scale});
  return setPref("uiScale", scale === 1 ? undefined : scale);
}

export function bumpUiScale(direction: 1 | -1 | 0): Promise<void> {
  return setUiScale(direction === 0 ? 1 : stepUiScale(useUiScale.getState().scale, direction));
}

/** Applies the stored size once the preferences are read (main.tsx). */
export function applyStoredUiScale(): void {
  const scale = storedUiScale(getPref("uiScale"));
  applyUiScale(scale);
  useUiScale.setState({scale});
}

/**
 * The interface-size keys: mod+= / mod++ larger, mod+- smaller, mod+0 back to
 * 100 %. They are Studio commands (lib/commands.ts), so a workspace with its
 * own canvas zoom on the same keys (Screens) wins while it is open, and the
 * key never reaches the WebView's own zoom.
 */
export const uiScaleShortcuts = {
  larger: ["mod+=", "mod+shift+=", "mod++"],
  smaller: ["mod+-", "mod+shift+-"],
  reset: ["mod+0"],
} as const;

/**
 * The interface-size commands. Each stands back (is disabled) while another
 * command claims the same key, so a canvas zoom on mod+= keeps working.
 */
export function uiScaleCommands(titles: {larger: string; smaller: string; reset: string}, group: string): Command[] {
  const free = (shortcut: string) => () => ![...useCommands.getState().commands.values()].some((command) =>
    command.shortcut === shortcut && !command.id.startsWith("ui.scale.") && (!command.enabled || command.enabled()));
  const make = (kind: keyof typeof uiScaleShortcuts, direction: 1 | -1 | 0, icon: LucideIcon) =>
    uiScaleShortcuts[kind].map((shortcut, index): Command => ({
      id: `ui.scale.${kind}${index === 0 ? "" : `.${index}`}`,
      title: titles[kind],
      shortcut,
      icon,
      group,
      allowInInput: true,
      hidden: index > 0,
      keywords: "zoom interface size font text bigger smaller 介面 大小 縮放 字體 放大 縮小",
      enabled: free(shortcut),
      run: () => void bumpUiScale(direction),
    }));
  return [...make("larger", 1, ZoomIn), ...make("smaller", -1, ZoomOut), ...make("reset", 0, Maximize2)];
}
