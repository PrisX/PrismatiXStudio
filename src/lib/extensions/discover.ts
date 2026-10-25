import {useEffect, useMemo, useState} from "react";
import {useShallow} from "zustand/react/shallow";
import {cli, fs} from "@/lib/host/bridge";
import {dirname, join, useProject} from "@/lib/project/store";
import type {ExtensionManifest} from "./manifest";

// Every runtime extension of the open project: the manifests prismatix.json
// registers plus any .pxextension file lying in the project that is not
// registered yet (so the author can register it with one click). It reads
// only those files' texts from the store, so a project loading hundreds of
// Story documents does not recompute it for each one.

export interface ExtensionEntry {
  /** Absolute path of the .pxextension file. */
  path: string;
  /** Project-relative path, as `extensions` lists it. */
  rel: string;
  registered: boolean;
  exists: boolean;
  text: string | null;
  manifest: ExtensionManifest | null;
  parseError: string | null;
  /** Absolute path of the entry script, when the manifest names one. */
  entryPath: string | null;
  modulePaths: string[];
}

export function useExtensions(): ExtensionEntry[] {
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const files = useProject((state) => state.files);
  const loadText = useProject((state) => state.loadText);

  const {paths, present} = useMemo(() => {
    if (!root) return {paths: [] as {path: string; rel: string; registered: boolean}[], present: new Set<string>()};
    const registered = (manifest?.extensions ?? []).map((rel) => ({path: join(root, rel), rel, registered: true}));
    const known = new Set(registered.map((item) => item.path));
    const manifests = files.filter((file) => file.kind === "file" && file.path.endsWith(".pxextension"));
    const loose = manifests
      .filter((file) => !known.has(file.path) && !file.path.includes("/.prismatix"))
      .map((file) => ({path: file.path, rel: file.path.slice(root.length + 1), registered: false}));
    return {paths: [...registered, ...loose], present: new Set(manifests.map((file) => file.path))};
  }, [root, manifest, files]);
  const texts = useProject(useShallow((state) => paths.map((item) => state.documents[item.path]?.text ?? null)));

  useEffect(() => {
    for (const item of paths) void loadText(item.path).catch(() => undefined);
  }, [paths, loadText]);

  return useMemo(() => paths.map((item, at) => {
    const text = texts[at] ?? null;
    const exists = present.has(item.path);
    let parsed: ExtensionManifest | null = null;
    let parseError: string | null = null;
    if (text !== null) {
      try {
        parsed = JSON.parse(text) as ExtensionManifest;
      } catch (error) {
        parseError = (error as Error).message;
      }
    }
    const folder = dirname(item.path);
    const entryPath = parsed && typeof parsed.entry === "string" ? join(folder, parsed.entry) : null;
    const modulePaths = parsed && Array.isArray(parsed.modules) ? parsed.modules.filter((module): module is string => typeof module === "string").map((module) => join(folder, module)) : [];
    return {...item, exists, text, manifest: parsed, parseError, entryPath, modulePaths};
  }), [paths, texts, present]);
}

/** The engine version of the CLI this project builds with (for requiredEngineVersion). */
export function useEngineVersion(): string {
  const root = useProject((state) => state.root);
  const [version, setVersion] = useState("0.1.0");
  useEffect(() => {
    if (!root) return;
    let cancelled = false;
    void (async () => {
      const located = await cli.locate(root).catch(() => null);
      // `<package>/dist/src/index.js` -> `<package>/package.json`.
      const packageOf = (entry: string | null | undefined) => (entry ? join(dirname(dirname(dirname(entry))), "package.json") : null);
      const candidates = [packageOf(located?.sdk), packageOf(located?.cli)].filter((item): item is string => item !== null);
      for (const candidate of candidates) {
        try {
          const parsed = JSON.parse(await fs.read(candidate)) as {version?: string};
          if (parsed.version && !cancelled) {
            setVersion(parsed.version);
            return;
          }
        } catch {
          // Try the next candidate.
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [root]);
  return version;
}
