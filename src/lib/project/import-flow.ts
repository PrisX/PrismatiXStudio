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
  /**
   * The importer's own words: why a block stays untranslated and what to do
   * by hand (`reason`, engine bfd31802), or an approximation's note. English;
   * shown one click away.
   */
  reason?: string;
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
      preview: typeof entry.preview === "string" ? entry.preview : undefined, count: asNumber(entry.lines) || 1,
      ...(typeof entry.reason === "string" && entry.reason.trim() !== "" ? {reason: entry.reason.trim()} : {})});
  }
  for (const group of ["approximated", "unsupported", "missingAssets"] as const) {
    for (const [what, value] of Object.entries(asRecord(root[group]))) {
      const entry = asRecord(value);
      const at = Array.isArray(entry.at) ? entry.at.filter((item): item is string => typeof item === "string") : [];
      const note = typeof entry.note === "string" && entry.note.trim() !== "" ? {reason: entry.note.trim()} : {};
      // One item per place, so each can be jumped to; a count without places stays one item.
      if (at.length === 0) items.push({group, what, count: asNumber(entry.count) || asNumber(value) || 1, ...note});
      for (const source of at) items.push({group, what, source, count: 1, ...note});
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
export function findImported(source: string, stories: ReadonlyMap<string, string>, item?: Pick<ReportItem, "group" | "what">):
  {path: string; line: number; sceneOnly?: true} | null {
  const match = /^(.*):(\d+)$/u.exec(source.trim());
  if (!match) return null;
  const [, file, line] = match;
  const name = file!.replaceAll("\\", "/");
  // A translation's missing or mismatched line is a line of dialogue in that language's scene, with
  // no comment naming its source: never another item's comment that names the same place. Its scene.
  const translation = item ? /^translation\.([^.]+)\.(?:missing|structure)$/u.exec(item.what) : null;
  if (translation) return sceneFrom(name, new Map([...stories].filter(([path]) => inLocale(path, translation[1]!))));
  const marks = [`/${name}:${line}-`, `/${name}:${line})`, `(${name}:${line}-`, `(${name}:${line})`, ` ${name}:${line}`];
  for (const [path, text] of stories) {
    const lines = text.split(/\r?\n/u);
    const at = lines.findIndex((item) => marks.some((mark) => item.includes(mark)));
    if (at >= 0) return {path, line: at + 1};
  }
  // Lines converted in a close way carry no comment naming their source (the importer marks only
  // what it left out): the scene made from that file, from its first lines' "Imported from …".
  return sceneFrom(name, stories);
}

/** Whether a Story path is one of `locale`'s scenes (`Story/ja-JP/…`). */
function inLocale(path: string, locale: string): boolean {
  return path.replaceAll("\\", "/").toLowerCase().includes(`/story/${locale.toLowerCase()}/`);
}

/** The scene made from source file `name` (its first lines say "Imported from …"), at its top. */
function sceneFrom(name: string, stories: ReadonlyMap<string, string>): {path: string; line: number; sceneOnly: true} | null {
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
  | "dynamic" | "subroutine" | "expression" | "voice" | "audio" | "layout" | "untranslated" | "approximated" | "unsupported" | "missingAsset"
  // Keys of their own (engine bfd31802 added most of them).
  | "returnMixed" | "returnUnknown" | "callMissingValue" | "jumpParameters" | "dynamicParameter" | "labelParameters" | "sameStoryName"
  | "sameVariableName" | "labelDuplicate" | "noOptions" | "allHidden" | "noLinks" | "cmLinks" | "button" | "speakerFace" | "emptyValue"
  | "dynamicName" | "condInline" | "embedded" | "messageBreak" | "linkCondition" | "macroRedefined" | "menuEmpty" | "menuLabel" | "menuSet"
  | "sayAttributes" | "unknownSpeaker" | "sourceLink" | "tempVariable"
  // Untranslated kinds with a line of their own.
  | "untranslatedJump" | "untranslatedLink";

/**
 * The importers' keys that have a line of their own, by key. The coverage
 * test reads the snapshot's importer sources: a key the importers report
 * that neither this table nor a family below explains fails it.
 */
export const reportKeyReasons: Readonly<Record<string, ReportReason>> = {
  // Ren'Py.
  "return.mixed": "returnMixed", "return.unknown": "returnUnknown", "call.missingValue": "callMissingValue",
  "jump.parameters": "jumpParameters", "label.dynamicParameter": "dynamicParameter", "label.parameters": "labelParameters",
  "label.sameStoryName": "sameStoryName", "variable.sameStoryName": "sameVariableName", "value.none": "emptyValue",
  "character.dynamic": "dynamicName", "menu.empty": "menuEmpty", "menu.label": "menuLabel", "menu.set": "menuSet",
  "say.attributes": "sayAttributes", "say.unknownSpeaker": "unknownSpeaker", "hide.background": "layout",
  "audio.playlist": "audio", "queue": "audio", "layeredimage.part": "layout",
  // KAG.
  "s.noOptions": "noOptions", "s.allHidden": "allHidden", "s.withoutChoice": "noLinks", "cm.links": "cmLinks", "glink": "button",
  "button": "button", "speaker.face": "speakerFace", "value.void": "emptyValue", "label.duplicate": "labelDuplicate",
  "cond.inline": "condInline", "emb": "embedded", "l.branches": "messageBreak", "link.ifThenEval": "linkCondition",
  "macro.redefined": "macroRedefined", "variable.tf": "tempVariable", "source.link": "sourceLink", "delay": "textEffect",
  "font.color": "textEffect", "font.face": "textEffect", "freeimage.base": "layout", "move.path": "layout", "move.character": "layout",
  "xchgbgm": "audio", "graph": "layout",
  // Both.
  "jump.subroutine": "subroutine", "translation.language": "translationLanguage",
};

/** Untranslated kinds with a line of their own; any other kind says it was kept as a comment, its reason one click away. */
const kindReasons: Readonly<Record<string, ReportReason>> = {jump: "untranslatedJump", link: "untranslatedLink"};

/**
 * Untranslated kinds the importers report (engine bfd31802) whose general
 * line ("kept as a comment") is enough: the block's own `reason` says why.
 * The coverage test fails on a kind in neither list.
 */
export const plainUntranslatedKinds: readonly string[] = ["atl", "audio", "condition", "define", "emb", "eval", "extend", "iscript", "label",
  "menu", "python", "return", "scene", "screen", "statement", "style", "transform", "translate", "while"];

/**
 * What a report item means, in one line the interface can say (the
 * importer's keys, `translation.ja-JP.missing`, `text.nw`, are never shown):
 * by its key, else the key's family, else its group. `name` fills the
 * message (a language, a file).
 */
export function reportReason(item: Pick<ReportItem, "group" | "what">): {reason: ReportReason; name?: string} {
  const key = item.what;
  if (item.group === "missingAssets") return {reason: "missingAsset", name: key};
  if (item.group === "untranslated") return {reason: kindReasons[key] ?? "untranslated"};
  const own = reportKeyReasons[key];
  if (own) return {reason: own};
  const translation = /^translation\.([^.]+)\.(missing|structure)$/u.exec(key);
  if (translation) return {reason: translation[2] === "missing" ? "translationMissing" : "translationStructure", name: translation[1]};
  if (/\.unresolved(?:Target|EffectTarget)?$/u.test(key)) return {reason: "unresolved"};
  if (/\.unknownLabel$/u.test(key)) return {reason: "unknownLabel"};
  if (/\.unmapped$/u.test(key) || /\.iconWithoutAsset$/u.test(key)) return {reason: "unmapped"};
  if (key.startsWith("text.")) return {reason: "textEffect"};
  if (key.startsWith("dynamic.")) return {reason: "dynamic"};
  if (/^(?:eval|select|variable)\./u.test(key)) return {reason: "expression"};
  if (/^(?:vo|voice)\./u.test(key)) return {reason: "voice"};
  if (/^channel\./u.test(key)) return {reason: "audio"};
  if (/^(?:show|scene|trans|with|image|bg|fg|quake)\./u.test(key)) return {reason: "layout"};
  return {reason: item.group === "approximated" ? "approximated" : "unsupported"};
}
