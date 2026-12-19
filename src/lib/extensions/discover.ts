import {useEffect, useMemo, useState} from "react";
import {useShallow} from "zustand/react/shallow";
import {cli, fs} from "@/lib/host/bridge";
import {dirname, join, useProject} from "@/lib/project/store";
import {useLocale} from "@/lib/i18n";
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

/**
 * Each extension's name in the interface language, by manifest path: its
 * package's pxext.json `displayNames` (an installed package keeps it beside
 * the manifest), else a `displayName`, else its id.
 */
export function useExtensionNames(entries: ExtensionEntry[]): Map<string, string> {
  const locale = useLocale((state) => state.locale);
  const files = useProject((state) => state.files);
  const loadText = useProject((state) => state.loadText);
  const packages = useMemo(() => {
    const present = new Set(files.filter((file) => file.kind === "file").map((file) => file.path));
    return entries.map((entry) => join(dirname(entry.path), "pxext.json")).map((path) => (present.has(path) ? path : null));
  }, [entries, files]);
  const texts = useProject(useShallow((state) => packages.map((path) => (path ? state.documents[path]?.text ?? null : null))));
  useEffect(() => {
    for (const path of packages) if (path) void loadText(path).catch(() => undefined);
  }, [packages, loadText]);
  return useMemo(() => new Map(entries.map((entry, at) => [entry.path, extensionName(entry.manifest, texts[at] ?? null, locale)])), [entries, texts, locale]);
}

export function extensionName(manifest: ExtensionManifest | null, packageText: string | null, locale: string): string {
  let described: {displayName?: unknown; displayNames?: Record<string, unknown>} = {};
  try {
    if (packageText) described = JSON.parse(packageText) as typeof described;
  } catch {
    described = {};
  }
  const own = manifest as unknown as {displayName?: unknown} | null;
  const named = [described.displayNames?.[locale], described.displayName, own?.displayName].find((value): value is string => typeof value === "string" && value.trim() !== "");
  return named ?? manifest?.id ?? "";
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
