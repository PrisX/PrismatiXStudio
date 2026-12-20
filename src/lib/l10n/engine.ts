import {call, type CliRecord} from "@/lib/host/bridge";
import {loadWithCode} from "@/lib/project/trust";
import {csvRecords} from "./text";

// The engine's translation and voice commands (`prismatix l10n`, `prismatix
// voice`, docs/localization.md "For editors"): each takes --json and prints
// one result object; problems are NDJSON diagnostics. They run through the
// bridge's l10n methods (bridge/methods-l10n.ts), one at a time per project.

export interface FileProgress {
  file: string;
  total: number;
  translated: number;
  stale: number;
  missing: number;
}

export interface LocaleProgress extends FileProgress {
  locale: string;
  orphaned: number;
  files: FileProgress[];
}

/** `l10n status --json`. */
export interface L10nStatus {
  sourceLocale: string;
  units: number;
  /** Story lines whose IDs are not written yet. */
  provisionalIds: number;
  locales: LocaleProgress[];
}

/** `l10n export --json`. */
export interface ExportResult {
  exported: string;
  locale: string;
  sourceLocale: string;
  format: ExportFormat;
  units: number;
  translated: number;
  stale: number;
  missing: number;
  changedSinceLastExport: number;
}

/** `l10n import --json` (`valid` instead of `imported` with --check). */
export interface ImportResult {
  imported: number;
  valid?: number;
  unchanged: number;
  empty: number;
  /** Translations an empty line took away (--clear-empty; absent from an engine before it). */
  cleared?: number;
  moved: number;
  rejected: number;
  errors: number;
  warnings: number;
  locale: string;
  file: string;
  written: string[];
}

export type ExportFormat = "csv" | "xliff" | "xliff2";
export type ExportScope = "all" | "missing" | "changed";
export type UnitState = "translated" | "stale" | "missing";

/** One line (or option, or UI string) as the translator gets it. */
export interface Unit {
  id: string;
  file: string;
  line: number | null;
  kind: string;
  group: string;
  speaker: string;
  before: string;
  source: string;
  target: string;
  after: string;
  state: UnitState;
  changed: boolean;
  /** An outdated line's source when it was translated. */
  previousSource: string;
  maxCharacters: number | null;
}

/** What a row of the editor is, when not a line a character says (engine 0.1.0-rc.4 added caption, notice, reason and name). */
export type UnitKindLabel = "narration" | "choice" | "string" | "caption" | "notice" | "reason" | "name";

/** The label a unit's row shows: its speaker for a line someone says, else what kind of text it is. */
export function unitKindLabel(unit: Pick<Unit, "kind" | "speaker">): {speaker: string} | {kind: UnitKindLabel} {
  switch (unit.kind) {
    case "choice": case "string": case "caption": case "notice": case "reason": case "name":
      return {kind: unit.kind};
    default:
      return unit.speaker ? {speaker: unit.speaker} : {kind: "narration"};
  }
}

export type Outcome<T> =
  | {status: "ok"; value: T; problems: CliRecord[]}
  /** The project is not trusted yet: its engine does not run. */
  | {status: "paused"}
  /** The project's engine predates the command. */
  | {status: "unsupported"}
  | {status: "failed"; problems: CliRecord[]; message: string};

type Run = {code: number | null; stdout: string; stderr: string; records: CliRecord[]};

const problemsOf = (records: readonly CliRecord[]) =>
  records.filter((record) => record.severity === "error" || record.severity === "warning");

function outcome<T>(run: Run, pick: (record: CliRecord) => boolean): Outcome<T> {
  const result = run.records.find((record) => record.severity === undefined && pick(record)) as T | undefined;
  const problems = problemsOf(run.records);
  if (result) return {status: "ok", value: result, problems};
  const error = problems.find((record) => record.severity === "error");
  if (error?.code === "PXCLI0001" && /unknown (?:command|l10n|voice)/iu.test(`${error.message ?? ""} ${String(error.hint ?? "")}`)) return {status: "unsupported"};
  return {status: "failed", problems, message: error?.message ?? (run.stderr.trim().split(/\r?\n/u).pop() || `exit ${run.code}`)};
}

async function command<T>(root: string, args: string[], pick: (record: CliRecord) => boolean, timeoutMs?: number): Promise<Outcome<T>> {
  try {
    const loaded = await loadWithCode(root, () => call<Run>("l10n.exec", {projectRoot: root, args: [...args, "--project", root, "--json"], timeoutMs}));
    if (loaded.paused) return {status: "paused"};
    return outcome<T>(loaded.value, pick);
  } catch (error) {
    return {status: "failed", problems: [], message: error instanceof Error ? error.message : String(error)};
  }
}

export const l10nStatus = (root: string) =>
  command<L10nStatus>(root, ["l10n", "status"], (record) => "sourceLocale" in record && "locales" in record);

export const l10nAdd = (root: string, locale: string) =>
  command<{added: string; sourceLocale: string; written: string[]}>(root, ["l10n", "add", locale], (record) => "added" in record);

export const l10nExport = (root: string, options: {locale: string; format: ExportFormat; only: ExportScope; output?: string}) =>
  command<ExportResult>(root, ["l10n", "export", "--locale", options.locale, "--format", options.format, "--only", options.only,
    ...(options.output ? ["--output", options.output] : [])], (record) => "exported" in record);

export const l10nImport = (root: string, file: string, options: {locale?: string; check?: boolean}) =>
  command<ImportResult>(root, ["l10n", "import", file, ...(options.locale ? ["--locale", options.locale] : []), ...(options.check ? ["--check"] : [])],
    (record) => "rejected" in record && "locale" in record);

/** Rows of an exported CSV as units. */
export function unitsFromCsv(text: string): Unit[] {
  return csvRecords(text).map((row): Unit => ({
    id: row.id ?? "",
    file: row.file ?? "",
    line: /^\d+$/u.test(row.line ?? "") ? Number(row.line) : null,
    kind: row.kind ?? "",
    group: row.group ?? "",
    speaker: row.speaker ?? "",
    before: row.before ?? "",
    source: row.source ?? "",
    target: row.target ?? "",
    after: row.after ?? "",
    state: row.state === "translated" ? "translated" : row.state === "stale" ? "stale" : "missing",
    changed: row.changed === "yes",
    previousSource: row.previous_source ?? "",
    maxCharacters: /^\d+$/u.test(row.max_characters ?? "") ? Number(row.max_characters) : null,
  })).filter((unit) => unit.id !== "");
}

/** A unit as `l10n units --json` lists it. */
interface ListedUnit {
  id: string;
  kind?: string;
  file?: string;
  line?: number;
  speaker?: string;
  group?: string;
  source?: string;
  before?: string;
  after?: string;
  maxCharacters?: number;
  state?: string;
  translation?: string;
  previousSource?: string;
  changedSinceExport?: boolean;
}

/** `l10n units --json` as units. */
export function unitsFromList(list: readonly ListedUnit[]): Unit[] {
  return list.filter((unit) => typeof unit?.id === "string" && unit.id !== "").map((unit): Unit => ({
    id: unit.id,
    file: unit.file ?? "",
    line: typeof unit.line === "number" ? unit.line : null,
    kind: unit.kind ?? "",
    group: unit.group ?? "",
    speaker: unit.speaker ?? "",
    before: unit.before ?? "",
    source: unit.source ?? "",
    target: unit.translation ?? "",
    after: unit.after ?? "",
    state: unit.state === "translated" ? "translated" : unit.state === "stale" ? "stale" : "missing",
    changed: unit.changedSinceExport === true,
    previousSource: unit.previousSource ?? "",
    maxCharacters: typeof unit.maxCharacters === "number" ? unit.maxCharacters : null,
  }));
}

/** Every line of `locale`, for the editor (`l10n units`: nothing is written). */
export async function loadUnits(root: string, locale: string): Promise<Outcome<Unit[]>> {
  try {
    const loaded = await loadWithCode(root, () => call<{code: number | null; units?: ListedUnit[] | null; csv?: string | null; records: CliRecord[]}>("l10n.units", {projectRoot: root, locale}));
    if (loaded.paused) return {status: "paused"};
    const {units, csv, records} = loaded.value;
    if (Array.isArray(units)) return {status: "ok", value: unitsFromList(units), problems: problemsOf(records)};
    if (typeof csv !== "string") return outcome<Unit[]>({code: loaded.value.code, stdout: "", stderr: "", records}, () => false);
    return {status: "ok", value: unitsFromCsv(csv), problems: problemsOf(records)};
  } catch (error) {
    return {status: "failed", problems: [], message: error instanceof Error ? error.message : String(error)};
  }
}

/** Stores the editor's lines through the import's checks. */
export async function saveUnits(root: string, locale: string, rows: {id: string; source: string; target: string}[]): Promise<Outcome<ImportResult>> {
  try {
    const loaded = await loadWithCode(root, () => call<{code: number | null; result: ImportResult | null; records: CliRecord[]}>("l10n.save", {projectRoot: root, locale, rows}));
    if (loaded.paused) return {status: "paused"};
    const {result, records} = loaded.value;
    const problems = problemsOf(records);
    if (result) return {status: "ok", value: result, problems};
    return {status: "failed", problems, message: problems.find((record) => record.severity === "error")?.message ?? "import failed"};
  } catch (error) {
    return {status: "failed", problems: [], message: error instanceof Error ? error.message : String(error)};
  }
}

/** A file picked in a browser session, put where the import can read it. */
export const stageFile = (root: string, name: string, text: string) => call<{path: string}>("l10n.stage", {projectRoot: root, name, text});

/** The line ID an import problem is about (its message starts `id (file:line)`). */
export function problemLine(record: CliRecord): {id: string; file?: string; line?: number} | null {
  const m = /^(\S+)(?: \(([^():]+)(?::(\d+))?\))?(?::| (?:is|has|was) )/u.exec(record.message ?? "");
  if (!m || !/^[\w.-]+$/u.test(m[1]!)) return null;
  return {id: m[1]!, ...(m[2] ? {file: m[2]} : {}), ...(m[3] ? {line: Number(m[3])} : {})};
}
