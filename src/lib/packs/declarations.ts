// What the Studio knows of an official pack's data file: where it is, which
// folder the build must ship, and which command parameters name one of its
// items (an entry, a profile, a thread), so the Story editor offers them in
// a picker instead of a free text field.
//
// The packs declare their data only as TypeScript interfaces in their
// scripts (extensions/official/<name>/main.ts), which the Studio cannot
// read; these declarations stand in for one until a manifest can carry
// them. They use the same shape a manifest's `optionsFrom` would, so the
// pickers, the problems and the editors below work from them alone.

/** Items at a JSON pointer of the data file: each one's id is `key`, its name `label` (a string or words per language). */
export interface DataList {
  pointer: string;
  key: string;
  label?: string;
}

/**
 * A parameter's options from a pack's data file: the items of every list;
 * with `within`, the items under the one item whose key is the value of
 * another parameter (a profile's facts under the profile `character` names).
 */
export interface PackDataSource {
  data: {
    file: string;
    lists: DataList[];
    within?: {parameter: string; list: DataList; pointer: string};
  };
}

export type PackParameter = {kind: "options"; source: PackDataSource} | {kind: "variable"};

export interface PackDeclaration {
  /** The package id (`prisx/tips`). */
  id: string;
  /** The data file, project-relative. */
  file: string;
  /** Its `format`. */
  format: string;
  /** The folder `resourceIncludes` must list so the build ships the file. */
  include: string;
  /** `command.parameter` → what it names. */
  parameters: Record<string, PackParameter>;
}

const tipsFile = "Content/Tips/tips.json";
const entries: DataList = {pointer: "/entries", key: "id", label: "title"};
const profiles: DataList = {pointer: "/profiles", key: "id", label: "name"};
const phoneFile = "Content/Phone/phone.json";

export const packDeclarations: readonly PackDeclaration[] = [
  {
    id: "prisx/tips",
    file: tipsFile,
    format: "PrismatiXTips",
    include: "Content/Tips",
    parameters: {
      "tips.unlock.entry": {kind: "options", source: {data: {file: tipsFile, lists: [entries]}}},
      "tips.open.entry": {kind: "options", source: {data: {file: tipsFile, lists: [entries, profiles]}}},
      "profile.reveal.character": {kind: "options", source: {data: {file: tipsFile, lists: [profiles]}}},
      "profile.reveal.fact": {kind: "options", source: {data: {file: tipsFile, lists: [],
        within: {parameter: "character", list: profiles, pointer: "/facts"}}}},
    },
  },
  {
    id: "prisx/phone",
    file: phoneFile,
    format: "PrismatiXPhone",
    include: "Content/Phone",
    parameters: {
      "phone.open.thread": {kind: "options", source: {data: {file: phoneFile, lists: [
        {pointer: "/contacts", key: "id", label: "name"}, {pointer: "/groups", key: "id", label: "name"},
      ]}}},
      "phone.reply.var": {kind: "variable"},
    },
  },
];

/** The package id of an installed extension from its manifest's place (`Extensions/prisx/tips/tips.pxextension`). */
export function packageIdOf(rel: string): string | null {
  const match = /^Extensions\/([^/]+)\/([^/]+)\//u.exec(rel.replaceAll("\\", "/"));
  return match ? `${match[1]}/${match[2]}` : null;
}

export function packDeclaration(id: string | null | undefined): PackDeclaration | undefined {
  return id ? packDeclarations.find((declaration) => declaration.id === id) : undefined;
}

/** The declaration of the pack a command belongs to (`tips.unlock` → prisx/tips), among the installed ones. */
export function declarationOfCommand(command: string, installed: readonly string[]): PackDeclaration | undefined {
  return packDeclarations.find((declaration) => installed.includes(declaration.id) &&
    Object.keys(declaration.parameters).some((key) => key.startsWith(`${command}.`)));
}

// Reading the lists ------------------------------------------------------------------

export type Localized = string | Readonly<Record<string, string>>;

/** A pack's words in one language, as its script picks them: that language, its base, English, the first. */
export function pickText(value: unknown, locale: string): string {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return "";
  const words = value as Record<string, unknown>;
  const base = locale.split("-")[0] ?? locale;
  const found = [words[locale], words[base], locale.startsWith("zh") ? words[locale === "zh-CN" ? "zh-CN" : "zh-TW"] : undefined, words.en, ...Object.values(words)]
    .find((item) => typeof item === "string" && item !== "");
  return typeof found === "string" ? found : "";
}

function at(document: unknown, pointer: string): unknown {
  let value = document;
  for (const part of pointer.split("/").slice(1).map((piece) => piece.replaceAll("~1", "/").replaceAll("~0", "~"))) {
    if (value === null || typeof value !== "object") return undefined;
    value = (value as Record<string, unknown>)[part];
  }
  return value;
}

function itemsOf(document: unknown, list: DataList, locale: string): {value: string; label?: string}[] {
  const items = at(document, list.pointer);
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const key = (item as Record<string, unknown>)[list.key];
    if (typeof key !== "string" || key === "") return [];
    const label = list.label ? pickText((item as Record<string, unknown>)[list.label], locale) : "";
    return [{value: key, ...(label && label !== key ? {label} : {})}];
  });
}

/** The options a pack's data gives a parameter; `parameters` are the command's other arguments. */
export function packOptions(source: PackDataSource, document: unknown, parameters: Record<string, unknown>, locale: string): {value: string; label?: string}[] {
  const {lists, within} = source.data;
  const options = lists.flatMap((list) => itemsOf(document, list, locale));
  if (within) {
    const owner = parameters[within.parameter];
    const items = at(document, within.list.pointer);
    const item = Array.isArray(items) ? items.find((entry) => entry && typeof entry === "object" && (entry as Record<string, unknown>)[within.list.key] === owner) : undefined;
    if (item) options.push(...itemsOf(item, {pointer: within.pointer, key: "id", label: "label"}, locale));
  }
  return options;
}
