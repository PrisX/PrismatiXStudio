import {useEffect, useMemo, useRef, useState} from "react";
import {fs} from "@/lib/host/bridge";
import {useDocumentTexts} from "@/lib/project/document-texts";
import {useProject} from "@/lib/project/store";
import type {GameVariable, SceneInfo} from "@/lib/project/types";
import {storyFacts} from "@/lib/story/analyze";
import {buildGraph, parsedScene, type FlowGraph, type ParsedScene} from "@/lib/flow/graph";

// Reading every scene without blocking the UI: texts arrive in batches through
// one bridge call each, and parsing runs in short slices between frames. Text
// that changes later (an edit here or in Story) is re-parsed on its own.

const batchSize = 48;
const sliceMs = 10;

/** Loads the Story texts of `paths` into the project store, a batch per call. */
function useLoadTexts(paths: readonly string[]): {missing: Set<string>} {
  const [missing, setMissing] = useState<Set<string>>(() => new Set());
  const key = paths.join("\n");
  useEffect(() => {
    let cancelled = false;
    const wanted = paths.filter((path) => path && !useProject.getState().documents[path]);
    (async () => {
      const absent = new Set<string>();
      for (let start = 0; start < wanted.length && !cancelled; start += batchSize) {
        const batch = wanted.slice(start, start + batchSize);
        let texts: Record<string, string | null>;
        try {
          texts = await fs.readMany(batch);
        } catch {
          texts = Object.fromEntries(batch.map((path) => [path, null]));
        }
        if (cancelled) return;
        useProject.setState((state) => {
          const documents = {...state.documents};
          for (const path of batch) {
            const text = texts[path];
            if (text == null) {
              absent.add(path);
              continue;
            }
            // Someone else may have opened (and edited) it meanwhile.
            if (!documents[path]) documents[path] = {text, saved: text, mtime: 0, saving: false, conflict: false};
          }
          return {documents};
        });
      }
      if (!cancelled && absent.size > 0) setMissing(absent);
    })();
    return () => {
      cancelled = true;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return {missing};
}

interface CacheEntry {
  text: string;
  parsed: ParsedScene;
}

function parse(path: string, text: string): ParsedScene {
  const {model, facts} = storyFacts(path, text);
  return parsedScene(model, facts);
}

/** Every scene's parsed Story, filled in without blocking; stale entries are kept until re-parsed. */
export function useParsedScenes(scenes: readonly SceneInfo[]): {parsed: Map<string, ParsedScene | null>; done: number; total: number; missing: Set<string>} {
  const paths = useMemo(() => scenes.map((scene) => scene.path), [scenes]);
  const {missing} = useLoadTexts(paths);
  const texts = useDocumentTexts(paths);
  const cache = useRef(new Map<string, CacheEntry>());
  const [tick, setTick] = useState(0);

  // Bulk parsing in slices.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pending = scenes.filter((scene, at) => {
      const text = texts[at];
      return text !== null && text !== undefined && cache.current.get(scene.path)?.text !== text;
    });
    if (pending.length === 0) return;
    let index = 0;
    const step = () => {
      if (cancelled) return;
      const deadline = performance.now() + sliceMs;
      while (index < pending.length && performance.now() < deadline) {
        const scene = pending[index]!;
        const text = useProject.getState().documents[scene.path]?.text;
        if (text !== undefined && cache.current.get(scene.path)?.text !== text) cache.current.set(scene.path, {text, parsed: parse(scene.path, text)});
        index += 1;
      }
      if (index < pending.length) {
        if (index % 64 < 8) setTick((value) => value + 1);
        timer = setTimeout(step, 0);
      } else setTick((value) => value + 1);
    };
    if (pending.length <= 3) step();
    else timer = setTimeout(step, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [scenes, texts]);

  const previous = useRef<{parsed: Map<string, ParsedScene | null>; done: number; total: number; missing: Set<string>} | null>(null);
  return useMemo(() => {
    const parsed = new Map<string, ParsedScene | null>();
    let done = 0;
    scenes.forEach((scene, at) => {
      const entry = cache.current.get(scene.path);
      const text = texts[at];
      // A small edit is parsed right away so the graph never shows stale facts for long.
      if (text !== null && text !== undefined && entry && entry.text !== text) {
        const fresh = {text, parsed: parse(scene.path, text)};
        cache.current.set(scene.path, fresh);
        parsed.set(scene.id, fresh.parsed);
      } else parsed.set(scene.id, entry?.parsed ?? null);
      if (entry || missing.has(scene.path)) done += 1;
    });
    // Keep the same map when nothing changed, so the graph is not rebuilt for unrelated writes.
    const last = previous.current;
    if (last && last.done === done && last.total === scenes.length && last.missing === missing && last.parsed.size === parsed.size &&
      [...parsed].every(([id, value]) => last.parsed.get(id) === value) && [...last.parsed.keys()].every((id, i) => scenes[i]?.id === id)) return last;
    previous.current = {parsed, done, total: scenes.length, missing};
    return previous.current;
  }, [scenes, texts, tick, missing]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Variables from the project's game catalog (manifest.gameCatalog), if any. */
export function useCatalogVariables(): GameVariable[] {
  const root = useProject((state) => state.root);
  const catalog = useProject((state) => state.manifest?.gameCatalog);
  const [variables, setVariables] = useState<GameVariable[]>([]);
  useEffect(() => {
    if (!root || typeof catalog !== "string") {
      setVariables([]);
      return;
    }
    let cancelled = false;
    fs.read(useProject.getState().abs(catalog))
      .then((text) => {
        const parsed = JSON.parse(text) as {variables?: GameVariable[]};
        if (!cancelled) setVariables(Array.isArray(parsed.variables) ? parsed.variables : []);
      })
      .catch(() => !cancelled && setVariables([]));
    return () => {
      cancelled = true;
    };
  }, [root, catalog]);
  return variables;
}

/** Scene ids the UI screens name in string literals (title buttons, replay): they are entry points too. */
export function useUiEntries(sceneIds: readonly string[]): Set<string> {
  const files = useProject((state) => state.files);
  const root = useProject((state) => state.root);
  const [entries, setEntries] = useState<Set<string>>(() => new Set());
  const uiFiles = useMemo(() => {
    if (!root) return [];
    const prefix = `${root}/Content/UI/`;
    return files.filter((file) => file.kind === "file" && file.path.startsWith(prefix) && /\.(tsx|ts|jsx|js)$/u.test(file.path)).map((file) => file.path);
  }, [files, root]);
  const key = `${uiFiles.join("|")}#${sceneIds.length}`;
  useEffect(() => {
    if (uiFiles.length === 0 || sceneIds.length === 0) {
      setEntries(new Set());
      return;
    }
    let cancelled = false;
    fs.readMany(uiFiles.slice(0, 200)).then((texts) => {
      if (cancelled) return;
      const known = new Set(sceneIds);
      const found = new Set<string>();
      for (const text of Object.values(texts)) {
        if (!text) continue;
        for (const match of text.matchAll(/["'`]([A-Za-z0-9][A-Za-z0-9._-]*)["'`]/gu)) if (known.has(match[1]!)) found.add(match[1]!);
      }
      setEntries(found);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return entries;
}

export interface FlowData {
  graph: FlowGraph;
  done: number;
  total: number;
  missing: Set<string>;
  uiEntries: Set<string>;
}

export function useFlowGraph(): FlowData {
  const scenes = useProject((state) => state.scenes);
  const index = useProject((state) => state.storyIndex);
  const {parsed, done, total, missing} = useParsedScenes(scenes);
  const catalogVariables = useCatalogVariables();
  const sceneIds = useMemo(() => scenes.map((scene) => scene.id), [scenes]);
  const uiEntries = useUiEntries(sceneIds);
  const graph = useMemo(
    () => buildGraph({scenes, index, parsed, catalogVariables, uiEntries}),
    [scenes, index, parsed, catalogVariables, uiEntries],
  );
  return {graph, done, total, missing, uiEntries};
}
