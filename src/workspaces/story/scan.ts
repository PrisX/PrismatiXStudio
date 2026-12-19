import {useEffect, useState} from "react";
import {loadTexts} from "@/lib/project/load-texts";
import {useProject} from "@/lib/project/store";
import {decodeValue, parseArgs, tokenize} from "@/lib/story/args";
import {labelHead, type LabelParam} from "@/lib/story/scope";
import {declarationMeta, declarationOptions, type VariableMeta} from "@/lib/variables/meta";

// A quick read of every Story in the project (through the store), for things the
// editor needs across scenes: declared variables and each scene's labels.
// Open documents are read from the store so unsaved edits count.

export interface ScannedVariable {
  name: string;
  type: "boolean" | "integer" | "number" | "string" | "list" | "table";
  value: string;
  scope?: string;
  /** Its [var] line's range, clamp and catalogue. */
  meta?: VariableMeta;
  sceneId: string;
  line: number;
}

export interface ProjectScan {
  variables: ScannedVariable[];
  /** Each scene's labels by name (a subroutine's parameters left out). */
  labels: Map<string, string[]>;
  /** Each scene's labels that declare parameters (subroutines), with them. */
  subroutines: Map<string, {name: string; params: LabelParam[]}[]>;
  texts: Map<string, string>;
}

const empty: ProjectScan = {variables: [], labels: new Map(), subroutines: new Map(), texts: new Map()};
let cached: {key: string; value: ProjectScan} | null = null;
let pending: Promise<ProjectScan> | null = null;

export function inferType(value: string, declared?: string): ScannedVariable["type"] {
  if (declared === "boolean" || declared === "integer" || declared === "number" || declared === "string") return declared;
  const trimmed = value.trim();
  if (trimmed.startsWith("[")) return "list";
  if (trimmed.startsWith("{")) return "table";
  if (trimmed === "true" || trimmed === "false") return "boolean";
  if (/^-?\d+$/u.test(trimmed)) return "integer";
  if (/^-?\d*\.\d+$/u.test(trimmed)) return "number";
  return "string";
}

export function scanText(sceneId: string, text: string, into: ProjectScan) {
  const labels: string[] = [];
  const subroutines: {name: string; params: LabelParam[]}[] = [];
  const lines = text.split(/\r?\n/u);
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (line.startsWith("*")) {
      const head = labelHead(line.slice(1));
      labels.push(head.name);
      if (head.params.length > 0) subroutines.push(head);
    } else if (line.startsWith("[var ") && line.endsWith("]")) {
      const {tokens} = tokenize(line.slice(5, -1));
      const args = parseArgs(tokens);
      const type = args.find((arg) => arg.name === "type")?.raw;
      const scope = args.find((arg) => arg.name === "scope")?.raw;
      const meta = declarationMeta(args);
      for (const arg of args) {
        if (!arg.name || declarationOptions.has(arg.name)) continue;
        const value = decodeValue(arg.raw);
        into.variables.push({name: arg.name, value, type: inferType(arg.raw, type), scope, ...(Object.keys(meta).length > 0 ? {meta} : {}), sceneId, line: index + 1});
      }
    }
  });
  into.labels.set(sceneId, labels);
  into.subroutines.set(sceneId, subroutines);
}

async function runScan(): Promise<ProjectScan> {
  const {scenes} = useProject.getState();
  // Through the store, sharing reads under way (the macro catalog reads every scene on open).
  await loadTexts(scenes.map((scene) => scene.path).filter(Boolean)).catch(() => undefined);
  const result: ProjectScan = {variables: [], labels: new Map(), subroutines: new Map(), texts: new Map()};
  const latest = useProject.getState().documents;
  for (const scene of scenes) {
    const text = latest[scene.path]?.text ?? null;
    if (text === null) continue;
    result.texts.set(scene.path, text);
    scanText(scene.id, text, result);
  }
  const seen = new Set<string>();
  result.variables = result.variables.filter((variable) => (seen.has(variable.name) ? false : (seen.add(variable.name), true)));
  // The scenes read just now are open documents: the key includes them.
  cached = {key: scanKey(), value: result};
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
  pending ??= runScan().finally(() => {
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
