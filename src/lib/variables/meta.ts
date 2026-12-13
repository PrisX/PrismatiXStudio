// What the Studio keeps about Story variables beyond their `[var]` line, in
// prismatix.json (settings are free-form JSON the engine passes through):
//
//   settings["studio.variables"]  {<name>: {min, max, notify}}: a number's
//                                 range (a meter's ends by default, and the
//                                 Studio keeps [set] inside it) and the notice
//                                 shown when it changes ("學力 +1")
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
  /** A notice when the value changes: its format, with {name}, {value} and {delta} (numbers). */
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
export const defaultNotify = "{name} {delta}";
export const defaultTextNotify = "{name}：{value}";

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
    if (typeof entry.notify === "string" && entry.notify.trim()) meta.notify = entry.notify;
    result[name] = meta;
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
  if (meta.notify?.trim()) result.notify = meta.notify;
  return Object.keys(result).length > 0 ? result : null;
}

/** Settings with one variable's meta replaced (null or empty: removed). */
export function withVariableMeta(settings: Settings, name: string, meta: VariableMeta | null): Record<string, unknown> {
  const all = {...readVariableMeta(settings)};
  const cleaned = meta ? cleanMeta(meta) : null;
  if (cleaned) all[name] = cleaned;
  else delete all[name];
  const next: Record<string, unknown> = {...(settings ?? {})};
  if (Object.keys(all).length > 0) next[variablesKey] = all;
  else delete next[variablesKey];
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

/** A notice's text for a change from `before` to `value`. */
export function noticeText(format: string, name: string, before: unknown, value: unknown): string {
  const delta = typeof value === "number" && typeof before === "number" ? value - before : undefined;
  const deltaText = delta === undefined ? "" : `${delta > 0 ? "+" : ""}${Number.isInteger(delta) ? delta : Number(delta.toFixed(2))}`;
  return format.replaceAll("{name}", name).replaceAll("{value}", valueText(value)).replaceAll("{delta}", deltaText);
}

export function valueText(value: unknown): string {
  if (Array.isArray(value)) return value.map(valueText).join("、");
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
  if (value === null || value === undefined) return "";
  return String(value);
}
