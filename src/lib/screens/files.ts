// The project's screens: every uiEntryPoints route and uiComponents entry,
// plus UI files in Content/UI that nothing registers yet, with whether the
// Studio owns each one (a .studio.json beside a generated TSX).

import type {FileEntry} from "@/lib/host/bridge";
import type {ProjectManifest} from "@/lib/project/types";
import {generatedPrefix} from "./model.ts";
import {builtInPlayerRoutes} from "../story/sdk/player-builtins.js";
import type {PackScreen} from "./pack-screens.ts";

export {packScreens, type PackScreen} from "./pack-screens.ts";

export type ScreenStatus =
  /** Content/UI/X.studio.json + generated X.tsx: edited in the Studio. */
  | "studio"
  /** The .studio.json exists but the TSX no longer carries the generated header. */
  | "detached"
  /** Hand-written TSX. */
  | "code"
  /** Canonical .pxui / .pxuicomponent JSON. */
  | "canonical"
  | "missing";

export interface ScreenEntry {
  /** Stable key: the route, `component:<id>`, or `file:<rel>`. */
  key: string;
  route?: string;
  component?: {id: string; name?: string};
  /** Project-relative source path as the manifest writes it. */
  source: string;
  /** Absolute source path. */
  path: string;
  /** Absolute path of the Studio layout beside it. */
  studioPath: string;
  hasStudio: boolean;
  exists: boolean;
  registered: boolean;
  /** Shown by `player.splashes` (a startup screen); such a screen needs no route to be used. */
  startup?: boolean;
  kind: "scene" | "component";
  label: string;
  /** A screen an installed extension brings for its route (its compiled .pxui, inside the package: not edited in place). */
  pack?: {id: string; manifest: string};
  /** The controls the project adds to a place on a screen (prismatix.json uiSlots): "hud.corner". */
  slot?: string;
}

/** The routes the stock Player registers whatever a project declares (the SDK's builtInPlayerRoutes). */
export const stockRoutes: readonly string[] = builtInPlayerRoutes;
export type StockRoute = string;
/** The built-in screens `prismatix eject ui` copies into a project (the Licenses screen is the Player's own and is not copied). */
export const ejectableStockRoutes: readonly StockRoute[] = stockRoutes.filter((route) => route !== "licenses");

export function studioPathFor(path: string): string {
  return path.replace(/\.(?:tsx|jsx|pxui|pxuicomponent)$/iu, ".studio.json");
}

export function tsxPathFor(path: string): string {
  return path.replace(/\.(?:tsx|jsx|pxui|pxuicomponent)$/iu, ".tsx");
}

const uiFile = /\.(?:tsx|jsx|pxui|pxuicomponent)$/iu;

export function listScreens(root: string, manifest: ProjectManifest | null, files: readonly FileEntry[], packs: readonly PackScreen[] = [], slotLabel?: (slot: string) => string): ScreenEntry[] {
  const present = new Set(files.map((file) => file.path));
  const abs = (rel: string) => `${root}/${rel}`.replaceAll("\\", "/").replace(/\/{2,}/gu, "/");
  const entries: ScreenEntry[] = [];
  const seen = new Set<string>();
  const add = (entry: Omit<ScreenEntry, "path" | "studioPath" | "hasStudio" | "exists">) => {
    const path = abs(entry.source);
    const studioPath = studioPathFor(path);
    seen.add(path);
    entries.push({...entry, path, studioPath, hasStudio: present.has(studioPath), exists: present.has(path)});
  };
  // A screen made in the Studio is listed by the name the author gave it (settings["studio.screenNames"]), its route behind it.
  const named = manifest?.settings?.["studio.screenNames"];
  const names = named && typeof named === "object" && !Array.isArray(named) ? named as Record<string, unknown> : {};
  for (const [route, source] of Object.entries(manifest?.uiEntryPoints ?? {})) {
    if (typeof source !== "string") continue;
    add({key: route, route, source, registered: true, kind: "scene", label: typeof names[route] === "string" && names[route] ? names[route] as string : route});
  }
  for (const component of manifest?.uiComponents ?? []) {
    if (!component?.source) continue;
    add({key: `component:${component.id}`, component: {id: component.id, name: component.name}, source: component.source, registered: true, kind: "component", label: component.name ?? component.id});
  }
  // Screens extensions bring, for routes the project does not name itself (the project's own wins, as in the build).
  for (const pack of packs) {
    if (Object.hasOwn(manifest?.uiEntryPoints ?? {}, pack.route) || entries.some((entry) => entry.route === pack.route)) continue;
    add({key: `pack:${pack.route}`, route: pack.route, source: pack.source, registered: true, kind: "scene", label: pack.route, pack: {id: pack.id, manifest: pack.manifest}});
  }
  // The controls the project adds to places (uiSlots): used through the place, without a route.
  for (const [index, item] of (Array.isArray(manifest?.uiSlots) ? manifest.uiSlots : []).entries()) {
    // A switched-off extension place ({slot, extension, off}) has no screen of the project's.
    if (!item || typeof item.slot !== "string" || !("screen" in item) || typeof item.screen !== "string" || seen.has(abs(item.screen))) continue;
    add({key: `slot:${item.slot}:${index}`, source: item.screen, registered: true, kind: "scene", label: slotLabel?.(item.slot) ?? item.slot, slot: item.slot});
  }
  // Startup screens are used through player.splashes, without a route.
  const splashes = Array.isArray(manifest?.settings?.["player.splashes"]) ? manifest.settings["player.splashes"] as unknown[] : [];
  const startup = new Set(splashes.map((entry) => (entry && typeof entry === "object" && typeof (entry as {scene?: unknown}).scene === "string" ? (entry as {scene: string}).scene : null)).filter((scene) => scene !== null));
  for (const entry of entries) if (startup.has(entry.source)) entry.startup = true;
  // Unregistered screens in Content/UI (helpers such as Shared.tsx are listed
  // too; they open as code and can be registered with one click).
  for (const file of files) {
    if (file.kind !== "file" || !uiFile.test(file.path) || seen.has(file.path)) continue;
    const rel = file.path.startsWith(`${root}/`) ? file.path.slice(root.length + 1) : file.path;
    if (!rel.startsWith("Content/UI/")) continue;
    const stem = rel.split("/").pop()!.replace(uiFile, "");
    const shown = startup.has(rel);
    add({key: `file:${rel}`, source: rel, registered: shown, ...(shown ? {startup: true} : {}), kind: /\.pxuicomponent$/iu.test(rel) ? "component" : "scene", label: stem});
  }
  return entries;
}

/** Whether the Studio owns this screen, from the TSX's first line. */
export function screenStatus(entry: ScreenEntry, tsxText: string | null | undefined): ScreenStatus {
  if (!entry.exists) return "missing";
  if (/\.(?:pxui|pxuicomponent)$/iu.test(entry.path)) return entry.hasStudio ? "detached" : "canonical";
  if (!entry.hasStudio) return "code";
  if (tsxText === undefined) return "studio";
  return tsxText !== null && tsxText.replace(/^﻿/u, "").startsWith(generatedPrefix) ? "studio" : "detached";
}

/**
 * Whether a TSX screen uses the typed animation and behaviour API
 * (`animate={fadeIn()}`, `exit=`, `states=`, `on=`, `stateMachine({...})`,
 * docs/ui-animation.md). The Studio previews such a screen as written but
 * cannot keep that short form in a layout: converting it would turn the
 * animations into keyframe data, so it stays hand-owned code.
 */
export function usesAuthoredAnimation(tsx: string | null | undefined): boolean {
  if (!tsx) return false;
  const code = tsx.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/(^|[^:"'`])\/\/.*$/gmu, "$1");
  return /\s(?:animate|exit|states|on)=\{/u.test(code) || /\bstateMachine\s*\(/u.test(code);
}

/** Route ids are lower-case words; files are PascalCase. */
export function routeFileName(route: string): string {
  return route.split(/[^A-Za-z0-9]+/u).filter(Boolean).map((part) => part[0]!.toUpperCase() + part.slice(1)).join("") || "Screen";
}

export function validRoute(route: string): boolean {
  return /^[a-z][a-z0-9_-]{0,47}$/u.test(route);
}
