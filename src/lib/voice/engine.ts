import {call, fs, type CliRecord} from "@/lib/host/bridge";
import {loadWithCode} from "@/lib/project/trust";
import {csvRecords} from "@/lib/l10n/text";

// Voice by line ID (engine `prismatix voice`, docs/localization.md "Voice"):
// a line plays Content/Audio/Voice/<line ID>.(ogg|opus|wav|mp3), a
// language's own set in Content/Audio/Voice/<locale>/ first. `voice script`
// lists every character's lines and the file each one expects; `voice check`
// reports what is missing, orphaned, duplicated, silent, clipping or at
// another sample rate. Both run through the bridge's l10n.exec, in turn.

export const voiceFolder = "Content/Audio/Voice";
export const voiceExtensions = [".ogg", ".opus", ".wav", ".mp3"] as const;
const audioPattern = /\.(ogg|opus|wav|mp3)$/iu;
export const isVoiceFile = (name: string) => audioPattern.test(name);

/** One line of the recording script (`voice script` CSV). */
export interface VoiceLine {
  character: string;
  speaker: string;
  id: string;
  file: string;
  line: number | null;
  text: string;
  notes: string;
  before: string;
  /** Project-relative: the file to record. */
  voiceFile: string;
  recorded: boolean;
}

export interface VoiceProblem {
  file: string;
  kind: "unreadable" | "silent" | "clipping" | "sampleRate" | "leadingSilence" | "trailingSilence" | string;
  message: string;
}

export interface VoiceSet {
  locale: string;
  folder: string;
  /** The set a line without its own recording plays (null: this is the first set). */
  fallback: string | null;
  lines: number;
  expected: number;
  recorded: number;
  missing: {id: string; character: string; file: string; source: string}[];
  orphaned: string[];
  duplicates: {id: string; files: string[]}[];
  problems: VoiceProblem[];
  sampleRates: Record<string, number>;
}

export interface VoiceCheck {
  sourceLocale: string;
  sets: VoiceSet[];
}

export interface VoiceScript {
  script: string;
  format: "csv" | "html";
  locale: string;
  lines: number;
  recorded: number;
  characters: string[];
}

export type Outcome<T> =
  | {status: "ok"; value: T; problems: CliRecord[]}
  | {status: "paused"}
  | {status: "unsupported"}
  | {status: "failed"; problems: CliRecord[]; message: string};

type Run = {code: number | null; stdout: string; stderr: string; records: CliRecord[]};

async function command<T>(root: string, args: string[], pick: (record: CliRecord) => boolean): Promise<Outcome<T>> {
  try {
    const loaded = await loadWithCode(root, () => call<Run>("l10n.exec", {projectRoot: root, args: [...args, "--project", root, "--json"]}));
    if (loaded.paused) return {status: "paused"};
    const run = loaded.value;
    const problems = run.records.filter((record) => record.severity === "error" || record.severity === "warning");
    const result = run.records.find((record) => record.severity === undefined && pick(record)) as T | undefined;
    if (result) return {status: "ok", value: result, problems};
    const error = problems.find((record) => record.severity === "error");
    if (error?.code === "PXCLI0001") return {status: "unsupported"};
    return {status: "failed", problems, message: error?.message ?? (run.stderr.trim().split(/\r?\n/u).pop() || `exit ${run.code}`)};
  } catch (error) {
    return {status: "failed", problems: [], message: error instanceof Error ? error.message : String(error)};
  }
}

/** `voice check --all`: every speaking line is expected (the workspace shows each character's progress). */
export const voiceCheck = (root: string, locale?: string) =>
  command<VoiceCheck>(root, ["voice", "check", "--all", ...(locale ? ["--locale", locale] : [])], (record) => "sets" in record);

export const voiceScript = (root: string, options: {format: "csv" | "html"; locale?: string; character?: string; narration?: boolean; output?: string}) =>
  command<VoiceScript>(root, ["voice", "script", "--format", options.format, ...(options.locale ? ["--locale", options.locale] : []),
    ...(options.character ? ["--character", options.character] : []), ...(options.narration ? ["--narration"] : []),
    ...(options.output ? ["--output", options.output] : [])], (record) => "script" in record);

export function voiceLinesFromCsv(text: string): VoiceLine[] {
  return csvRecords(text).map((row): VoiceLine => ({
    character: row.character ?? "",
    speaker: row.speaker ?? "",
    id: row.id ?? "",
    file: row.file ?? "",
    line: /^\d+$/u.test(row.line ?? "") ? Number(row.line) : null,
    text: row.text ?? "",
    notes: row.notes ?? "",
    before: row.before ?? "",
    voiceFile: row.voice_file ?? "",
    recorded: /^(yes|true|1)$/iu.test(row.recorded ?? ""),
  })).filter((line) => line.id !== "");
}

/** Every character line of a voice set, read from a recording script written into the Studio's own folder. */
export async function loadVoiceLines(root: string, locale?: string): Promise<Outcome<VoiceLine[]>> {
  const output = `${root}/.prismatix/studio-voice/${locale ?? "source"}.csv`;
  const result = await voiceScript(root, {format: "csv", ...(locale ? {locale} : {}), output});
  if (result.status !== "ok") return result;
  try {
    return {status: "ok", value: voiceLinesFromCsv(await fs.read(result.value.script.replaceAll("\\", "/"))), problems: result.problems};
  } catch (error) {
    return {status: "failed", problems: [], message: error instanceof Error ? error.message : String(error)};
  }
}

/** The recording of `id` in a folder's files (project-relative paths), `.ogg` first as the Player looks. */
export function recordingOf(files: ReadonlySet<string>, folder: string, id: string): string | null {
  for (const extension of voiceExtensions) {
    const candidate = `${folder}/${id}${extension}`;
    if (files.has(candidate.toLowerCase())) return candidate;
  }
  return null;
}

/** Where a dropped recording goes: the voice set's folder, under its own name. */
export function dropTarget(folder: string, name: string): string | null {
  const base = name.split(/[\\/]/u).pop() ?? "";
  return isVoiceFile(base) ? `${folder}/${base}` : null;
}

/** The line number of a speaker block's `sub`-th text line (blank and comment lines skipped). */
export function subLine(first: number, lines: readonly string[], sub: number): number {
  let seen = -1;
  for (let at = 1; at < lines.length; at += 1) {
    const text = lines[at]!.trim();
    if (text === "" || text.startsWith(";")) continue;
    seen += 1;
    if (seen === sub) return first + at;
  }
  return first + 1 + sub;
}
