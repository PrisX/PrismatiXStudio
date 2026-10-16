import {useProject} from "@/lib/project/store";
import type {ProjectManifest} from "@/lib/project/types";

// Helpers for editing prismatix.json (or project.pxproject) losslessly: every
// write goes through `updateManifest`, changes one key and keeps every other
// key, known or not, exactly as it was.

export const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
export const localePattern = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u;
const safePathPattern = /^(?!asset:)(?![A-Za-z]:)(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))(?!.*\\).+$/u;

export function isIdentifier(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 256 && identifierPattern.test(value);
}

/** A project-relative path the engine accepts (no drive, no leading /, no `..`, no `\`). */
export function isSafePath(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 4096 && safePathPattern.test(value);
}

/** Stricter form used by storyAssets, storyMacros and resourceIncludes. */
export function isSafeAuthorPath(value: unknown): value is string {
  return isSafePath(value) && !value.includes(":") && value.split("/").every((part) => part.length > 0 && part !== ".");
}

export function isLocale(value: unknown): value is string {
  return typeof value === "string" && localePattern.test(value);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function getIn(value: unknown, path: readonly string[]): unknown {
  let current = value;
  for (const key of path) {
    if (!isPlainObject(current)) return undefined;
    current = current[key];
  }
  return current;
}

/**
 * Returns a copy of `target` with `path` set to `value`; `undefined` removes
 * the key, and objects left empty by the removal are removed too.
 */
export function setIn<T extends Record<string, unknown>>(target: T, path: readonly string[], value: unknown): T {
  if (path.length === 0) return target;
  const [head, ...rest] = path as [string, ...string[]];
  const next: Record<string, unknown> = {...target};
  if (rest.length === 0) {
    if (value === undefined) delete next[head];
    else next[head] = value;
    return next as T;
  }
  const child = isPlainObject(next[head]) ? (next[head] as Record<string, unknown>) : {};
  const updated = setIn(child, rest, value);
  if (Object.keys(updated).length === 0) delete next[head];
  else next[head] = updated;
  return next as T;
}

/** Writes one manifest key (nested by path). */
export function patchManifest(path: readonly string[], value: unknown): Promise<void> {
  return useProject.getState().updateManifest((manifest) => setIn(manifest, path, value));
}

/** Writes one entry of `settings` (`player.options`, `authoring.actionContract`, ...). */
export function patchSetting(key: string, value: unknown): Promise<void> {
  return patchManifest(["settings", key], value);
}

export function settingOf<T = unknown>(manifest: ProjectManifest | null, key: string): T | undefined {
  return (manifest?.settings as Record<string, unknown> | undefined)?.[key] as T | undefined;
}

/** What the engine assumes when a key is left out (project-normalization.ts). */
export const manifestDefaults = {
  version: "0.1.0",
  contentVersion: "1",
  saveVersion: 1,
  width: 1280,
  height: 720,
  gameCatalog: "Content/game.pxgame",
  storyIndex: "Story/story.pxindex",
  defaultLocale: "en-US",
} as const;

export const resolutionPresets: {id: string; width: number; height: number}[] = [
  {id: "hd", width: 1280, height: 720},
  {id: "hdplus", width: 1600, height: 900},
  {id: "fhd", width: 1920, height: 1080},
  {id: "qhd", width: 2560, height: 1440},
  {id: "uhd", width: 3840, height: 2160},
  {id: "classic", width: 1024, height: 768},
  {id: "portrait", width: 1080, height: 1920},
];

export const commonLocales = [
  "zh-TW", "zh-CN", "zh-HK", "ja-JP", "ko-KR", "en-US", "en-GB", "fr-FR", "de-DE", "es-ES", "it-IT",
  "pt-BR", "ru-RU", "th-TH", "vi-VN", "id-ID",
];

/** Author-only keys that never reach the published project.pxproject. */
export const authorOnlyKeys = ["storyAssets", "storyMacros", "resourceIncludes", "distribution"] as const;

/** Every key prismatix.json may hold (project.schema.json plus the author-only keys). */
export const knownManifestKeys = new Set([
  "format", "schemaRevision", "id", "name", "version", "contentVersion", "saveVersion", "graphicsTier", "effects",
  "saveMigrations", "engineCompatibility", "resolution", "entry", "defaultLocale", "supportedLocales", "storyIndex",
  "gameCatalog", "extensions", "uiEntryPoints", "assets", "characters", "uiComponents", "settings", ...authorOnlyKeys,
]);

/** Moves an item in a list (for ordered lists such as roots and fonts). */
export function move<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}
