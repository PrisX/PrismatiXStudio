import path from "node:path";
import type {ScreenDiagnostic} from "./screen-compile.ts";

// A screen compiled by the engine's own permission-limited path:
// `prismatix ui compile <file> --json` (the CLI evaluates the screen in a
// child Node process under the permission model, so a screen cannot touch
// files, start programs or load addons), mapped onto the Studio's compile
// result (lib/screens/client.ts CompiledScreen).
//
// What the CLI prints: {valid, path, kind, document, nodes: [{index, id,
// name, span, identity: {seed, basis}}], diagnostics, dependencies}.
// Mapped: document; each node's JSX element start as its source; each
// diagnostic with its span's start as line and column, and the node whose
// element starts there; each node's own identity seed (the last step of the
// CLI's seed path). Not in the output (see the report): the document's own
// authored identity (an id, stableId or key on the root element), which the
// Studio's conversion keeps; it is left out here, so converting such a
// screen gives its document a new id.

interface Span {
  path?: string;
  start?: {line?: number; column?: number};
}

export interface UiCompileReport {
  valid?: boolean;
  path?: string;
  kind?: string;
  document?: unknown;
  nodes?: {index: number; id?: string; name?: string; span?: Span; identity?: {seed?: string; basis?: string}}[];
  diagnostics?: {severity?: string; code?: string; message?: string; details?: string; hint?: string; path?: string; span?: Span}[];
  dependencies?: string[];
}

/** The report among the command's stdout (the last JSON object line). */
export function readUiCompileReport(stdout: string): UiCompileReport | null {
  const lines = stdout.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line.startsWith("{"));
  for (let at = lines.length - 1; at >= 0; at -= 1) {
    try {
      const value = JSON.parse(lines[at]!) as UiCompileReport;
      if (value && typeof value === "object" && "valid" in value && Array.isArray(value.diagnostics)) return value;
    } catch {
      // Not the report (a record of another kind).
    }
  }
  return null;
}

/**
 * A node's own seed from the CLI's seed path (`root/9:TitleRoot#0/8:Backdrop#0`
 * → `Backdrop`): each step is `<length>:<seed>#<occurrence>`.
 */
export function ownSeed(seedPath: string | undefined): string | undefined {
  if (!seedPath) return undefined;
  // Steps are read from the start: a seed may itself hold "/" or "#".
  let at = seedPath.startsWith("root/") ? 5 : seedPath.startsWith("root") ? 4 : 0;
  let last: string | undefined;
  while (at < seedPath.length) {
    const colon = seedPath.indexOf(":", at);
    const length = Number(seedPath.slice(at, colon));
    if (colon < 0 || !Number.isInteger(length)) return last;
    last = seedPath.slice(colon + 1, colon + 1 + length);
    at = colon + 1 + length;
    const slash = seedPath.indexOf("/", at);
    if (slash < 0) break;
    at = slash + 1;
  }
  return last;
}

const severityOf = (value: string | undefined): ScreenDiagnostic["severity"] =>
  value === "warning" || value === "information" ? value : "error";

/** The Studio's compile result from the CLI's report. */
export function screenFromUiReport(report: UiCompileReport, options: {root: string; file: string; elapsedMs: number}) {
  const virtualPath = path.relative(options.root, options.file).replaceAll("\\", "/");
  const sources: Record<number, {path: string; line: number; column: number}> = {};
  const nodeAt = new Map<string, number>();
  const seeds: string[] = [];
  for (const node of report.nodes ?? []) {
    const start = node.span?.start;
    if (typeof start?.line === "number") {
      const where = {path: node.span?.path ?? virtualPath, line: start.line, column: start.column ?? 1};
      sources[node.index] = where;
      const key = `${where.path}:${where.line}:${where.column}`;
      if (!nodeAt.has(key)) nodeAt.set(key, node.index);
    }
    seeds[node.index] = ownSeed(node.identity?.seed) ?? node.name ?? "";
  }
  const diagnostics: ScreenDiagnostic[] = (report.diagnostics ?? []).map((item) => {
    const start = item.span?.start;
    const where = item.span?.path ?? item.path ?? virtualPath;
    const node = typeof start?.line === "number" ? nodeAt.get(`${where}:${start.line}:${start.column ?? 1}`) : undefined;
    // A type-check failure carries TypeScript's own message in its details: shown as TypeScript's, as the Studio words those.
    const typeScript = item.code === "PXCLIJSX1001" ? /^(TS\d+): ([^\n]+)$/u.exec(item.details ?? "") : null;
    return {
      severity: severityOf(item.severity),
      ...(typeScript ? {code: typeScript[1]!, message: typeScript[2]!} : {code: item.code ?? "PXCLI1700", message: item.message ?? "", ...(item.details ? {details: item.details} : {})}),
      ...(typeof item.hint === "string" && item.hint.trim() !== "" ? {hint: item.hint.trim()} : {}),
      path: where,
      ...(typeof start?.line === "number" ? {line: start.line, column: start.column ?? 1} : {}),
      ...(node !== undefined ? {node} : {}),
    };
  });
  const document = report.valid && report.document !== undefined ? report.document : null;
  return {
    path: options.file.replaceAll("\\", "/"), document, sources, diagnostics,
    ...(document ? {seeds, documentIdentity: {}} : {}),
    dependencies: report.dependencies ?? [], elapsedMs: options.elapsedMs,
  };
}
