// Importing a Ren'Py or KiriKiri (KAG) game as a new project: which importer
// a folder needs, the commands that make the project and convert into it, and
// the conversion report (docs/conversion-report.json) as a readable list:
// grouped by what happened, each item with where it ended up in the Story
// (the importer keeps what it could not translate as a marked comment naming
// the source line). No React: node tests run it.

export type ImportFormat = "renpy" | "kag";

/** Which importer a folder needs: `.rpy` scripts (Ren'Py's game/ folder), or `.ks` scenarios (a KAG data folder), or none. */
export function importFormatOf(entries: readonly {path: string; kind: string}[]): ImportFormat | null {
  const files = entries.filter((entry) => entry.kind === "file").map((entry) => entry.path.replaceAll("\\", "/").toLowerCase());
  if (files.some((file) => file.endsWith(".rpy"))) return "renpy";
  if (files.some((file) => file.endsWith(".ks"))) return "kag";
  return null;
}

/** `prismatix import` for a source folder into a project folder. */
export function importArgs(format: ImportFormat, source: string, project: string): string[] {
  return ["import", format, source, project, "--json"];
}

export type ReportGroup = "untranslated" | "approximated" | "unsupported" | "missingAssets";

export interface ReportItem {
  group: ReportGroup;
  /** What it is: the kind of code, the command, or the missing file. */
  what: string;
  /** Where in the source (`script.rpy:10`). */
  source?: string;
  /** A short look at the source. */
  preview?: string;
  /** How many times. */
  count: number;
}

export interface ImportReport {
  totals: {scenes: number; dialogue: number; choices: number; characters: number};
  items: ReportItem[];
}

const asRecord = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
const asNumber = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** The conversion report as items to read, grouped in the order an author fixes them. */
export function readImportReport(report: unknown, summary: Record<string, unknown> = {}): ImportReport {
  const root = asRecord(report);
  const items: ReportItem[] = [];
  const untranslated = asRecord(root.untranslated);
  for (const block of Array.isArray(untranslated.blocks) ? untranslated.blocks : []) {
    const entry = asRecord(block);
    items.push({group: "untranslated", what: String(entry.kind ?? ""), source: typeof entry.at === "string" ? entry.at : undefined,
      preview: typeof entry.preview === "string" ? entry.preview : undefined, count: asNumber(entry.lines) || 1});
  }
  for (const group of ["approximated", "unsupported", "missingAssets"] as const) {
    for (const [what, value] of Object.entries(asRecord(root[group]))) {
      const entry = asRecord(value);
      const at = Array.isArray(entry.at) ? entry.at.filter((item): item is string => typeof item === "string") : [];
      // One item per place, so each can be jumped to; a count without places stays one item.
      if (at.length === 0) items.push({group, what, count: asNumber(entry.count) || asNumber(value) || 1});
      for (const source of at) items.push({group, what, source, count: 1});
    }
  }
  const converted = asRecord(root.converted);
  return {
    totals: {
      scenes: asNumber(summary.scenes) || asNumber(root.importedScenes),
      dialogue: asNumber(summary.dialogue) || asNumber(converted.dialogue),
      choices: asNumber(summary.choices) || asNumber(converted.choice),
      characters: asNumber(summary.characters) || (Array.isArray(root.characters) ? root.characters.length : 0),
    },
    items,
  };
}

/**
 * Where a source place (`script.rpy:10`) ended up: the Story file and line
 * whose comment names it (`(game/script.rpy:10-10)`, `(game/script.rpy:5)`).
 */
export function findImported(source: string, stories: ReadonlyMap<string, string>): {path: string; line: number; sceneOnly?: true} | null {
  const match = /^(.*):(\d+)$/u.exec(source.trim());
  if (!match) return null;
  const [, file, line] = match;
  const name = file!.replaceAll("\\", "/");
  const marks = [`/${name}:${line}-`, `/${name}:${line})`, `(${name}:${line}-`, `(${name}:${line})`, ` ${name}:${line}`];
  for (const [path, text] of stories) {
    const lines = text.split(/\r?\n/u);
    const at = lines.findIndex((item) => marks.some((mark) => item.includes(mark)));
    if (at >= 0) return {path, line: at + 1};
  }
  // Lines converted in a close way carry no comment naming their source (the importer marks only
  // what it left out): the scene made from that file, from its first lines' "Imported from …".
  for (const [path, text] of stories) {
    const header = text.split(/\r?\n/u, 4).find((item) => /^; Imported from \S+ by prismatix import/u.test(item));
    const from = header ? /^; Imported from (\S+) by/u.exec(header)![1]! : undefined;
    if (from && (from === name || from.endsWith(`/${name}`))) return {path, line: 1, sceneOnly: true};
  }
  return null;
}

/** The one-line explanations a report item can have (messages `import.why.*`). */
export type ReportReason =
  | "unresolved" | "unknownLabel" | "unmapped" | "translationMissing" | "translationStructure" | "translationLanguage" | "textEffect"
  | "dynamic" | "subroutine" | "expression" | "voice" | "layout" | "untranslated" | "approximated" | "unsupported" | "missingAsset";

/**
 * What a report item means, in one line the interface can say (the
 * importer's keys, `translation.ja-JP.missing`, `text.nw`, are never shown):
 * by the key's family, else by its group. `name` fills the message (a
 * language, a file).
 */
export function reportReason(item: Pick<ReportItem, "group" | "what">): {reason: ReportReason; name?: string} {
  const key = item.what;
  if (item.group === "missingAssets") return {reason: "missingAsset", name: key};
  if (item.group === "untranslated") return {reason: "untranslated"};
  const translation = /^translation\.([^.]+)\.(missing|structure)$/u.exec(key);
  if (translation) return {reason: translation[2] === "missing" ? "translationMissing" : "translationStructure", name: translation[1]};
  if (key === "translation.language") return {reason: "translationLanguage"};
  if (/\.unresolved(?:Target|EffectTarget)?$/u.test(key)) return {reason: "unresolved"};
  if (/\.unknownLabel$/u.test(key)) return {reason: "unknownLabel"};
  if (/\.unmapped$/u.test(key) || /\.iconWithoutAsset$/u.test(key)) return {reason: "unmapped"};
  if (key.startsWith("text.")) return {reason: "textEffect"};
  if (key.startsWith("dynamic.")) return {reason: "dynamic"};
  if (key === "jump.subroutine") return {reason: "subroutine"};
  if (/^(?:eval|select|variable)\./u.test(key)) return {reason: "expression"};
  if (/^(?:vo|voice)\./u.test(key)) return {reason: "voice"};
  if (/^(?:show|scene|trans|image|bg|fg|quake|channel)\./u.test(key) || key === "graph" || key === "xchgbgm") return {reason: "layout"};
  return {reason: item.group === "approximated" ? "approximated" : "unsupported"};
}
