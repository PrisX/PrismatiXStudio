import {useEffect, useState} from "react";
import {fs} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {decodeValue, parseArgs, tokenize} from "@/lib/story/args";

// A quick read of every Story in the project (one bridge call), for things the
// editor needs across scenes: declared variables and each scene's labels.
// Open documents are read from the store so unsaved edits count.

export interface ScannedVariable {
  name: string;
  type: "boolean" | "integer" | "number" | "string";
  value: string;
  scope?: string;
  sceneId: string;
  line: number;
}

export interface ProjectScan {
  variables: ScannedVariable[];
  labels: Map<string, string[]>;
  texts: Map<string, string>;
}

const empty: ProjectScan = {variables: [], labels: new Map(), texts: new Map()};
let cached: {key: string; value: ProjectScan} | null = null;
let pending: Promise<ProjectScan> | null = null;

function inferType(value: string, declared?: string): ScannedVariable["type"] {
  if (declared === "boolean" || declared === "integer" || declared === "number" || declared === "string") return declared;
  if (value === "true" || value === "false") return "boolean";
  if (/^-?\d+$/u.test(value)) return "integer";
  if (/^-?\d*\.\d+$/u.test(value)) return "number";
  return "string";
}

export function scanText(sceneId: string, text: string, into: ProjectScan) {
  const labels: string[] = [];
  const lines = text.split(/\r?\n/u);
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (line.startsWith("*")) labels.push(line.slice(1).trim());
    else if (line.startsWith("[var ") && line.endsWith("]")) {
      const {tokens} = tokenize(line.slice(5, -1));
      const args = parseArgs(tokens);
      const type = args.find((arg) => arg.name === "type")?.raw;
      const scope = args.find((arg) => arg.name === "scope")?.raw;
      for (const arg of args) {
        if (!arg.name || arg.name === "type" || arg.name === "scope") continue;
        const value = decodeValue(arg.raw);
        into.variables.push({name: arg.name, value, type: inferType(arg.raw, type), scope, sceneId, line: index + 1});
      }
    }
  });
  into.labels.set(sceneId, labels);
}

async function runScan(key: string): Promise<ProjectScan> {
  const {scenes, documents} = useProject.getState();
  const paths = scenes.map((scene) => scene.path).filter(Boolean);
  const missing = paths.filter((path) => documents[path] === undefined);
  const read = missing.length > 0 ? await fs.readMany(missing).catch(() => ({} as Record<string, string | null>)) : {};
  const result: ProjectScan = {variables: [], labels: new Map(), texts: new Map()};
  const latest = useProject.getState().documents;
  for (const scene of scenes) {
    const text = latest[scene.path]?.text ?? read[scene.path] ?? null;
    if (text === null) continue;
    result.texts.set(scene.path, text);
    scanText(scene.id, text, result);
  }
  const seen = new Set<string>();
  result.variables = result.variables.filter((variable) => (seen.has(variable.name) ? false : (seen.add(variable.name), true)));
  cached = {key, value: result};
  return result;
}

function scanKey(): string {
  const {scenes, revision, documents} = useProject.getState();
  const open = scenes.map((scene) => documents[scene.path]?.text.length ?? -1).join(",");
  return `${revision}|${scenes.length}|${open}`;
}

/** Scans the project (cached until files or open documents change). */
export function scanProject(): Promise<ProjectScan> {
  const key = scanKey();
  if (cached?.key === key) return Promise.resolve(cached.value);
  pending ??= runScan(key).finally(() => {
    pending = null;
  });
  return pending;
}

export function useProjectScan(enabled = true): ProjectScan {
  const [scan, setScan] = useState<ProjectScan>(cached?.value ?? empty);
  const revision = useProject((state) => state.revision);
  const scenes = useProject((state) => state.scenes);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const timer = setTimeout(() => {
      void scanProject().then((value) => {
        if (alive) setScan(value);
      });
    }, 150);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [enabled, revision, scenes]);
  return scan;
}
