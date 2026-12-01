import {useEffect, useMemo, useState} from "react";
import {useShallow} from "zustand/react/shallow";
import {fs} from "@/lib/host/bridge";
import {missingFiles, useProject} from "@/lib/project/store";
import {catalogPath, type GameCatalog} from "@/lib/project-settings/game";
import {isRestrictedScreen, useCompiledScreens} from "@/lib/screens/client";
import {listScreens, screenStatus, type ScreenEntry, type ScreenStatus} from "@/lib/screens/files";
import {importCanonical} from "@/lib/screens/import";
import {isStudioDocument} from "@/lib/screens/model";
import {buildGameFlow, navigationButtons, type FlowButton, type GameFlow, type InputActionEntry, type ScreenInfo} from "@/lib/gameflow/model";

// Reads everything the game's navigation depends on and builds the graph:
// the routes and settings in prismatix.json, every registered screen's
// buttons (Studio layouts from their .studio.json, hand-written screens from
// their compiled tree), Content/game.pxgame's input actions and the story
// index. Studio layouts and the catalog are read through the project store,
// so an edit anywhere shows here at once.

export interface FlowData {
  flow: GameFlow;
  /** The registered screen of each route. */
  entries: Map<string, ScreenEntry>;
  statusOf(route: string): ScreenStatus | "stock" | undefined;
  catalog: GameCatalog | null;
  catalogFile: string;
  /** Still reading screens. */
  loading: boolean;
}

const uiSource = /\.[jt]sx$/iu;

/** Read-only screens get button keys that survive a recompile (node ids are generated anew each time). */
function stableKeys(buttons: FlowButton[]): FlowButton[] {
  return buttons.map((button, index) => ({...button, key: `${index}:${button.name}`}));
}

export function useGameFlowData(): FlowData {
  const root = useProject((state) => state.root) ?? "";
  const manifest = useProject((state) => state.manifest);
  const files = useProject((state) => state.files);
  const revision = useProject((state) => state.revision);
  const storyIndex = useProject((state) => state.storyIndex);
  const scenes = useProject((state) => state.scenes);

  const entries = useMemo(() => {
    const map = new Map<string, ScreenEntry>();
    for (const entry of listScreens(root, manifest, files)) if (entry.route) map.set(entry.route, entry);
    return map;
  }, [root, manifest, files]);

  // The first line of each TSX says whether the Studio owns it.
  const [heads, setHeads] = useState<Record<string, string | null>>({});
  useEffect(() => {
    const paths = [...entries.values()].filter((entry) => entry.exists && uiSource.test(entry.path)).map((entry) => entry.path);
    if (paths.length === 0) return;
    let cancelled = false;
    void fs.readMany(paths).then((texts) => {
      if (!cancelled) setHeads(Object.fromEntries(paths.map((path) => [path, texts[path]?.slice(0, 200) ?? null])));
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [entries, revision]);

  // Generated TSX the store holds already (just written) is newer than the heads read from disk.
  const tsxTexts = useProject(useShallow((state) => [...entries.values()].map((entry) => state.documents[entry.path.replace(/\.[jt]sx$/iu, ".tsx")]?.text?.slice(0, 200) ?? null)));
  const statuses = useMemo(() => {
    const result = new Map<string, ScreenStatus>();
    [...entries.values()].forEach((entry, index) => {
      const head = tsxTexts[index] ?? (uiSource.test(entry.path) ? heads[entry.path] : undefined);
      result.set(entry.route!, screenStatus(entry, uiSource.test(entry.path) ? head : undefined));
    });
    return result;
  }, [entries, heads, tsxTexts]);

  // Studio layouts, through the store.
  const studioPaths = useMemo(
    () => [...entries.values()].filter((entry) => statuses.get(entry.route!) === "studio").map((entry) => entry.studioPath),
    [entries, statuses],
  );
  useEffect(() => {
    for (const path of studioPaths)
      if (!useProject.getState().documents[path]) void useProject.getState().loadText(path).catch(() => undefined);
  }, [studioPaths]);
  const studioTexts = useProject(useShallow((state) => studioPaths.map((path) => state.documents[path]?.text ?? null)));

  // Hand-written screens: their compiled tree.
  const compile = useCompiledScreens((state) => state.compile);
  const compiled = useCompiledScreens((state) => state.entries);
  useEffect(() => {
    if (!root) return;
    for (const entry of entries.values()) {
      const status = statuses.get(entry.route!);
      if (status === "code" || status === "canonical" || status === "detached") void compile(root, entry.path, revision);
    }
  }, [root, entries, statuses, revision, compile]);

  // The game catalog (input actions).
  const catalogFile = catalogPath(root, manifest);
  useEffect(() => {
    if (!root) return;
    void useProject.getState().loadText(catalogFile).catch(() => missingFiles.add(catalogFile));
  }, [root, catalogFile, revision]);
  const catalogText = useProject((state) => state.documents[catalogFile]?.text);
  const catalog = useMemo(() => {
    try {
      return catalogText ? JSON.parse(catalogText) as GameCatalog : null;
    } catch {
      return null;
    }
  }, [catalogText]);

  const screenInfo = useMemo(() => {
    const result = new Map<string, ScreenInfo>();
    const studioText = new Map(studioPaths.map((path, index) => [path, studioTexts[index] ?? null]));
    for (const [route, entry] of entries) {
      const status = statuses.get(route) ?? "missing";
      const info: ScreenInfo = {route, source: entry.source, status, buttons: null};
      if (status === "studio") {
        const text = studioText.get(entry.studioPath);
        if (text) {
          try {
            const parsed = JSON.parse(text) as unknown;
            info.buttons = isStudioDocument(parsed) ? navigationButtons(parsed.nodes) : [];
          } catch {
            info.buttons = [];
            info.error = "layout";
          }
        }
      } else if (status === "missing") {
        info.buttons = [];
      } else {
        const result = compiled[entry.path];
        if (result && !result.loading) {
          if (result.result?.document) {
            const imported = importCanonical(result.result.document, {seeds: result.result.seeds, documentIdentity: result.result.documentIdentity});
            info.buttons = stableKeys(navigationButtons(imported.document.nodes));
          } else if (isRestrictedScreen(result.result)) {
            // Not trusted: read once it is; no buttons known, and no error either.
            info.buttons = [];
            info.paused = true;
          } else {
            info.buttons = [];
            info.error = result.error ?? result.result?.diagnostics.find((item) => item.severity === "error")?.message ?? "compile";
          }
        } else if (result?.result?.document) {
          const imported = importCanonical(result.result.document, {seeds: result.result.seeds, documentIdentity: result.result.documentIdentity});
          info.buttons = stableKeys(navigationButtons(imported.document.nodes));
        }
      }
      result.set(route, info);
    }
    return result;
  }, [entries, statuses, studioPaths, studioTexts, compiled]);

  const flow = useMemo(() => {
    const entry = manifest?.entry as {ui?: unknown} | undefined;
    return buildGameFlow({
      uiEntryPoints: manifest?.uiEntryPoints ?? {},
      entryUi: typeof entry?.ui === "string" ? entry.ui : undefined,
      settings: (manifest?.settings ?? {}) as Record<string, unknown>,
      screens: screenInfo,
      inputActions: catalog?.inputActions as InputActionEntry[] | undefined,
      inputBindings: catalog?.inputBindings,
      entryScene: storyIndex?.entryScene ?? scenes[0]?.id,
      scenes: storyIndex ? scenes.map((scene) => scene.id) : undefined,
    });
  }, [manifest, screenInfo, catalog, storyIndex, scenes]);

  const loading = [...screenInfo.values()].some((info) => info.buttons === null);
  return {
    flow, entries, catalog, catalogFile, loading,
    statusOf: (route) => statuses.get(route) ?? (flow.byId.has(`screen:${route}`) ? "stock" : undefined),
  };
}
