import {useEffect, useMemo} from "react";
import {useProject} from "@/lib/project/store";
import {scanProject, useProjectScan} from "@/workspaces/story/scan";
import {defaultCatalogue, lineMeta, readCatalogues, readNotices, withCatalogueIn, withDeclarationMeta, withNotice, type CatalogueItem, type VariableMeta} from "./meta";

// The open project's variable meta and catalogues (meta.ts), all of it the
// engine's own: a variable's range, clamp and catalogue from its [var] line
// (the Story scan), its notice from prismatix.json's player.variableNotices,
// and the catalogues from the game catalog's `catalogs`.

/** The game catalog the project uses (prismatix.json `gameCatalog`, else Content/game.pxgame). */
export function gameCatalogPath(root: string | null, gameCatalog: string | undefined): string | null {
  if (!root) return null;
  return `${root}/${(gameCatalog ?? "Content/game.pxgame").replace(/^\.?\/+/u, "")}`;
}

/** The game catalog's text (loaded once the project opens; null while it has none). */
function useGameCatalog(): {path: string | null; game: unknown} {
  const root = useProject((state) => state.root);
  const gameCatalog = useProject((state) => state.manifest?.gameCatalog);
  const path = gameCatalogPath(root, gameCatalog);
  const text = useProject((state) => (path ? state.documents[path]?.text : undefined));
  useEffect(() => {
    if (path && text === undefined) void useProject.getState().loadText(path).catch(() => undefined);
  }, [path, text]);
  const game = useMemo(() => {
    try {
      return text ? JSON.parse(text) as unknown : null;
    } catch {
      return null;
    }
  }, [text]);
  return {path, game};
}

/** Every catalogue of the project, by name. */
export function useCatalogues(): Record<string, CatalogueItem[]> {
  const {game} = useGameCatalog();
  return useMemo(() => readCatalogues(game), [game]);
}

/** Each variable's meta: its [var] line's range, clamp and catalogue, and its notice. */
export function useVariableMeta(): Record<string, VariableMeta> {
  const scan = useProjectScan(true);
  const settings = useProject((state) => state.manifest?.settings);
  return useMemo(() => {
    const notices = readNotices(settings);
    const result: Record<string, VariableMeta> = {};
    for (const variable of scan.variables) {
      const meta: VariableMeta = {...(variable.meta ?? {})};
      if (notices[variable.name] !== undefined) meta.notify = notices[variable.name];
      result[variable.name] = meta;
    }
    for (const [name, notify] of Object.entries(notices)) result[name] ??= {notify};
    return result;
  }, [scan, settings]);
}

/** The project's variable meta and the items of a catalogue (the default one unless named). */
export function useStoryData(catalogue = defaultCatalogue) {
  const meta = useVariableMeta();
  const catalogues = useCatalogues();
  return useMemo(() => ({meta, items: catalogues[catalogue] ?? [], catalogues}), [meta, catalogues, catalogue]);
}

/** Saves one variable's notice (undefined: none); `renamedFrom` moves it with a renamed variable. */
export async function saveNotice(name: string, notify: string | undefined, renamedFrom?: string) {
  await useProject.getState().updateManifest((manifest) => ({...manifest, settings: withNotice(manifest.settings, name, notify, renamedFrom)}));
}

/**
 * Saves a catalogue in the game catalog: the new list, or a change applied
 * to the one the file holds when it is written (two quick edits never undo
 * each other). A project without a game catalog gets Content/game.pxgame.
 */
export async function saveCatalogue(items: readonly CatalogueItem[] | ((current: CatalogueItem[]) => CatalogueItem[]), catalogue = defaultCatalogue) {
  const store = useProject.getState();
  if (!store.root) return;
  if (!store.manifest?.gameCatalog) await store.updateManifest((manifest) => ({...manifest, gameCatalog: "Content/game.pxgame"}));
  const path = gameCatalogPath(store.root, useProject.getState().manifest?.gameCatalog);
  if (!path) return;
  let current: unknown = null;
  try {
    const text = useProject.getState().documents[path]?.text ?? await useProject.getState().loadText(path);
    current = JSON.parse(text) as unknown;
  } catch {
    current = null;
  }
  const before = readCatalogues(current)[catalogue] ?? [];
  const next = withCatalogueIn(current, catalogue, typeof items === "function" ? items(before) : items);
  await useProject.getState().writeJson(path, next);
}

/**
 * Changes a variable's range, clamp or catalogue on its [var] line, wherever
 * it is declared (from a screen's 變數 section or a tool); false when the
 * Story has no such line.
 */
export async function saveDeclaration(name: string, change: (meta: VariableMeta) => Pick<VariableMeta, "min" | "max" | "clamp" | "catalog">): Promise<boolean> {
  const scan = await scanProject();
  const variable = scan.variables.find((item) => item.name === name);
  const scene = variable ? useProject.getState().scenes.find((item) => item.id === variable.sceneId) : undefined;
  if (!variable || !scene?.path) return false;
  const store = useProject.getState();
  const text = store.documents[scene.path]?.text ?? await store.loadText(scene.path).catch(() => null);
  if (text === null) return false;
  const lines = text.split("\n");
  const at = variable.line - 1;
  const line = lines[at] ?? "";
  if (!/^\s*\[var\s/u.test(line)) return false;
  const next = withDeclarationMeta(line.replace(/\r$/u, ""), change(lineMeta(line.replace(/\r$/u, "")))) + (line.endsWith("\r") ? "\r" : "");
  if (next === line) return true;
  lines[at] = next;
  useProject.getState().setText(scene.path, lines.join("\n"), {immediate: true});
  return true;
}
