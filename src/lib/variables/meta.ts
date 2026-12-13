// What the Studio keeps about Story variables beyond their `[var]` line, in
// prismatix.json (settings are free-form JSON the engine passes through):
//
//   settings["studio.variables"]  {<name>: {min, max}}: a number's range (a
//                                 meter's ends, and the Studio keeps [set]
//                                 inside it)
//   settings["player.variableNotices"]  {<name>: text}: the engine's own notice
//                                 when the Story changes the variable ("學力 {change}";
//                                 {value}, {old}, {change} filled in)
//   settings["studio.items"]      the item catalogue: [{id, name, picture,
//                                 description}], names and descriptions per
//                                 game language; a list holds item ids, and
//                                 an inventory screen shows each item's
//                                 picture, name and description
//
// No React or app imports: the bridge and node tests run it.

export type StoryValueType = "boolean" | "integer" | "number" | "string" | "list" | "table";

export interface VariableMeta {
  min?: number;
  max?: number;
  /** A notice when the value changes (player.variableNotices): its text, with {value}, {old} and {change} (numbers). */
  notify?: string;
}

/** Text per game language (`zh-TW`, `en-US`, ...). */
export type GameText = Record<string, string>;

export interface CatalogueItem {
  /** What the list holds for this item (`[list.add 背包 "麵包屑"]`). */
  id: string;
  name?: GameText;
  /** A project path (Assets/...). */
  picture?: string;
  description?: GameText;
}

export const variablesKey = "studio.variables";
export const itemsKey = "studio.items";
export const noticesKey = "player.variableNotices";

/** The notice a new variable gets: "學力 {change}" for a number, "日期：{value}" for the rest. */
export function defaultNotice(name: string, numeric: boolean): string {
  return numeric ? `${name} {change}` : `${name}：{value}`;
}

type Settings = Record<string, unknown> | undefined;

const finite = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const texts = (value: unknown): GameText | undefined => {
  const found = record(value);
  if (!found) return undefined;
  const result: GameText = {};
  for (const [key, text] of Object.entries(found)) if (typeof text === "string" && text.trim()) result[key] = text;
  return Object.keys(result).length > 0 ? result : undefined;
};

export function readVariableMeta(settings: Settings): Record<string, VariableMeta> {
  const result: Record<string, VariableMeta> = {};
  for (const [name, value] of Object.entries(record(settings?.[variablesKey]) ?? {})) {
    const entry = record(value);
    if (!entry) continue;
    const meta: VariableMeta = {};
    const min = finite(entry.min);
    const max = finite(entry.max);
    if (min !== undefined) meta.min = min;
    if (max !== undefined) meta.max = max;
    result[name] = meta;
  }
  for (const [name, value] of Object.entries(record(settings?.[noticesKey]) ?? {})) {
    const text = typeof value === "string" ? value : record(value)?.text;
    const shown = typeof text === "string" ? text : Object.values(record(text) ?? {}).find((item): item is string => typeof item === "string");
    if (shown) result[name] = {...(result[name] ?? {}), notify: shown};
  }
  return result;
}

export function readCatalogue(settings: Settings): CatalogueItem[] {
  const list = settings?.[itemsKey];
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const items: CatalogueItem[] = [];
  for (const value of list) {
    const entry = record(value);
    const id = typeof entry?.id === "string" ? entry.id.trim() : "";
    if (!entry || !id || seen.has(id)) continue;
    seen.add(id);
    const item: CatalogueItem = {id};
    const name = texts(entry.name);
    const description = texts(entry.description);
    if (name) item.name = name;
    if (typeof entry.picture === "string" && entry.picture.trim()) item.picture = entry.picture.trim();
    if (description) item.description = description;
    items.push(item);
  }
  return items;
}

function cleanMeta(meta: VariableMeta): VariableMeta | null {
  const result: VariableMeta = {};
  if (meta.min !== undefined && Number.isFinite(meta.min)) result.min = meta.min;
  if (meta.max !== undefined && Number.isFinite(meta.max)) result.max = meta.max;
  return Object.keys(result).length > 0 ? result : null;
}

/** Settings with one variable's meta replaced (null or empty: removed); its notice goes to player.variableNotices. */
export function withVariableMeta(settings: Settings, name: string, meta: VariableMeta | null): Record<string, unknown> {
  const ranges: Record<string, VariableMeta> = {};
  for (const [key, value] of Object.entries(readVariableMeta(settings))) {
    const cleaned = cleanMeta(value);
    if (cleaned) ranges[key] = cleaned;
  }
  const cleaned = meta ? cleanMeta(meta) : null;
  if (cleaned) ranges[name] = cleaned;
  else delete ranges[name];
  const next: Record<string, unknown> = {...(settings ?? {})};
  if (Object.keys(ranges).length > 0) next[variablesKey] = ranges;
  else delete next[variablesKey];
  // The notice keeps whatever form the author gave it (per language, `when`) unless its text changes.
  const notices: Record<string, unknown> = {...(record(settings?.[noticesKey]) ?? {})};
  const before = readVariableMeta(settings)[name]?.notify;
  if (meta?.notify?.trim()) {
    if (meta.notify !== before) notices[name] = meta.notify;
  } else delete notices[name];
  if (Object.keys(notices).length > 0) next[noticesKey] = notices;
  else delete next[noticesKey];
  return next;
}

/** Settings with a variable renamed in the meta. */
export function withRenamedMeta(settings: Settings, from: string, to: string): Record<string, unknown> {
  const all = readVariableMeta(settings);
  if (!all[from]) return {...(settings ?? {})};
  const meta = all[from]!;
  return withVariableMeta(withVariableMeta(settings, from, null), to, meta);
}

export function withCatalogue(settings: Settings, items: readonly CatalogueItem[]): Record<string, unknown> {
  const next: Record<string, unknown> = {...(settings ?? {})};
  if (items.length > 0) next[itemsKey] = items.map((item) => ({...item}));
  else delete next[itemsKey];
  return next;
}

/** The text for a game language: that language, the same language elsewhere, the source language, any. */
export function pickText(text: GameText | undefined, locale: string, fallback = ""): string {
  if (!text) return fallback;
  const base = locale.split("-")[0] ?? locale;
  const exact = text[locale];
  if (exact) return exact;
  const sameLanguage = Object.entries(text).find(([key]) => key.split("-")[0] === base)?.[1];
  return sameLanguage ?? Object.values(text)[0] ?? fallback;
}

/** A notice's text as the engine fills it in for a change from `before` to `value` ({value}, {old}, {change}). */
export function noticeText(format: string, before: unknown, value: unknown): string {
  const change = typeof value === "number" && typeof before === "number" ? value - before : undefined;
  const changeText = change === undefined ? "" : `${change > 0 ? "+" : ""}${Number.isInteger(change) ? change : Number(change.toFixed(2))}`;
  return format.replaceAll("{value}", valueText(value)).replaceAll("{old}", valueText(before)).replaceAll("{change}", changeText);
}

export function valueText(value: unknown): string {
  if (Array.isArray(value)) return value.map(valueText).join("、");
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
  if (value === null || value === undefined) return "";
  return String(value);
}
