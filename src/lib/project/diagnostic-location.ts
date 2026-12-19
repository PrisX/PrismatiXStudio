import type {ProjectManifest} from "./types.ts";
import {sceneTitleOf} from "./scene-title.ts";
import {placeLabel, placeNames, type SlotLocale} from "../screens/ui-slots.ts";

// Where a problem is, in the author's words: the scene, screen, place or
// character it is in and its line, not the file path (the path stays for a
// hover). No React: node tests run it.

export interface LocationContext {
  root: string;
  manifest: ProjectManifest | null;
  scenes: readonly {id: string; title?: string; path: string; sources?: Readonly<Record<string, string>>}[];
  characters: readonly {path: string; displayName: string}[];
  locale: SlotLocale;
  /** A stock screen's name (`stock.<route>`), or undefined for a route of the project's own. */
  stockScreen(route: string): string | undefined;
  words: {line(line: number): string; project: string};
}

const stem = (path: string) => (path.split("/").pop() ?? path).replace(/\.(?:studio\.json|[^.]+)$/u, "");
const withoutExtension = (path: string) => path.replace(/\.(?:tsx|jsx|pxui|pxuicomponent|studio\.json)$/u, "");

/** The problem's place in words (`main · 第 12 行`), or null when it names no file. */
export function diagnosticLocation(diagnostic: {file?: string; line?: number}, context: LocationContext): string | null {
  const file = diagnostic.file?.replaceAll("\\", "/");
  if (!file) return null;
  const rel = file.startsWith(`${context.root}/`) ? file.slice(context.root.length + 1) : file;
  const where = whereIs(file, rel, context);
  return diagnostic.line ? `${where} · ${context.words.line(diagnostic.line)}` : where;
}

function whereIs(file: string, rel: string, context: LocationContext): string {
  if (rel.endsWith(".pxstory")) {
    const scene = context.scenes.find((item) => item.path === file || Object.values(item.sources ?? {}).includes(file));
    return scene ? sceneTitleOf(scene) : stem(rel);
  }
  if (/\.(?:tsx|jsx|pxui|pxuicomponent|studio\.json)$/u.test(rel)) {
    const same = (source: string) => withoutExtension(source) === withoutExtension(rel);
    const route = Object.entries(context.manifest?.uiEntryPoints ?? {}).find(([, source]) => same(source))?.[0];
    if (route) return context.stockScreen(route) ?? route;
    const slot = (context.manifest?.uiSlots ?? []).find((entry) => "screen" in entry && same(entry.screen))?.slot;
    if (slot) return placeLabel(slot, context.locale, placeNames(context.manifest));
    return stem(rel);
  }
  if (rel.endsWith(".pxcharacter")) return context.characters.find((item) => item.path === file)?.displayName ?? stem(rel);
  if (rel === "prismatix.json" || rel === "project.pxproject") return context.words.project;
  return rel.split("/").pop() ?? rel;
}
