// The project's screens: every uiEntryPoints route and uiComponents entry,
// plus UI files in Content/UI that nothing registers yet, with whether the
// Studio owns each one (a .studio.json beside a generated TSX).

import type {FileEntry} from "@/lib/host/bridge";
import type {ProjectManifest} from "@/lib/project/types";
import {generatedPrefix} from "./model.ts";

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
  kind: "scene" | "component";
  label: string;
}

export const stockRoutes = ["title", "hud", "backlog", "save", "load", "gallery", "settings", "video"] as const;
export type StockRoute = (typeof stockRoutes)[number];

export function studioPathFor(path: string): string {
  return path.replace(/\.(?:tsx|jsx|pxui|pxuicomponent)$/iu, ".studio.json");
}

export function tsxPathFor(path: string): string {
  return path.replace(/\.(?:tsx|jsx|pxui|pxuicomponent)$/iu, ".tsx");
}

const uiFile = /\.(?:tsx|jsx|pxui|pxuicomponent)$/iu;

export function listScreens(root: string, manifest: ProjectManifest | null, files: readonly FileEntry[]): ScreenEntry[] {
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
  for (const [route, source] of Object.entries(manifest?.uiEntryPoints ?? {})) {
    if (typeof source !== "string") continue;
    add({key: route, route, source, registered: true, kind: "scene", label: route});
  }
  for (const component of manifest?.uiComponents ?? []) {
    if (!component?.source) continue;
    add({key: `component:${component.id}`, component: {id: component.id, name: component.name}, source: component.source, registered: true, kind: "component", label: component.name ?? component.id});
  }
  // Unregistered screens in Content/UI (helpers such as Shared.tsx are listed
  // too; they open as code and can be registered with one click).
  for (const file of files) {
    if (file.kind !== "file" || !uiFile.test(file.path) || seen.has(file.path)) continue;
    const rel = file.path.startsWith(`${root}/`) ? file.path.slice(root.length + 1) : file.path;
    if (!rel.startsWith("Content/UI/")) continue;
    const stem = rel.split("/").pop()!.replace(uiFile, "");
    add({key: `file:${rel}`, source: rel, registered: false, kind: /\.pxuicomponent$/iu.test(rel) ? "component" : "scene", label: stem});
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

/** Route ids are lower-case words; files are PascalCase. */
export function routeFileName(route: string): string {
  return route.split(/[^A-Za-z0-9]+/u).filter(Boolean).map((part) => part[0]!.toUpperCase() + part.slice(1)).join("") || "Screen";
}

export function validRoute(route: string): boolean {
  return /^[a-z][a-z0-9_-]{0,47}$/u.test(route);
}
