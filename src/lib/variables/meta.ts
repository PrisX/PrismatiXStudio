// What the Studio knows about Story variables beyond their name and value,
// all of it the engine's own (since acaab5c8):
//
//   the [var] line          `[var 體力=80 min=0 max=100 clamp]` a number's
//                           range (a meter's ends) and whether every value
//                           set stays inside it; `[var 背包=[] catalog=items]`
//                           a list of a catalogue's ids
//   prismatix.json settings["player.variableNotices"]  {<name>: text}: the
//                           notice when the Story changes the variable
//                           ("學力 {change}"; {value}, {old}, {change})
//   the game catalog        Content/game.pxgame `catalogs`: {<catalogue>:
//                           {records: [{id, name, description, picture,
//                           fields}]}}, names and descriptions per language;
//                           a list holding a catalogue's ids shows each
//                           record's picture, name and description on screens
//
// Projects made before kept the range in settings["studio.variables"] and
// the items in settings["studio.items"]; migrate.ts moves them.
//
// No React or app imports: the bridge and node tests run it.

import {decodeValue, parseArgs, tokenize} from "../story/args.ts";
import type {StoryArg} from "../story/model.ts";

export type StoryValueType = "boolean" | "integer" | "number" | "string" | "list" | "table";

export interface VariableMeta {
  min?: number;
  max?: number;
  /** Every value set stays inside min and max. */
  clamp?: boolean;
  /** A list's or table's catalogue. */
  catalog?: string;
  /** A notice when the value changes (player.variableNotices): its text, with {value}, {old} and {change} (numbers). */
  notify?: string;
}

/** Text per game language (`zh-TW`, `en-US`, ...). */
export type GameText = Record<string, string>;

export interface CatalogueItem {
  /** What the list holds for this item (`[list.add 背包 "herb"]`). */
  id: string;
  /** One text, or one per language. */
  name?: GameText | string;
  /** A project path (Assets/...). */
  picture?: string;
  description?: GameText | string;
  /** Free fields (a price, a kind): kept as the author wrote them. */
  fields?: Record<string, unknown>;
}

export const noticesKey = "player.variableNotices";
/** The catalogue a new list of items uses. */
export const defaultCatalogue = "items";
/** Where the Studio kept ranges and items before the engine had them (migrate.ts). */
export const legacyVariablesKey = "studio.variables";
export const legacyItemsKey = "studio.items";

/** [var]'s own options: never a variable's name. */
export const declarationOptions = new Set(["type", "scope", "min", "max", "clamp", "catalog"]);

/** The notice a new variable gets: "學力 {change}" for a number, "日期：{value}" for the rest. */
export function defaultNotice(name: string, numeric: boolean): string {
  return numeric ? `${name} {change}` : `${name}：{value}`;
}

type Settings = Record<string, unknown> | undefined;

const finite = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const texts = (value: unknown): GameText | string | undefined => {
  if (typeof value === "string") return value.trim() ? value : undefined;
  const found = record(value);
  if (!found) return undefined;
  const result: GameText = {};
  for (const [key, text] of Object.entries(found)) if (typeof text === "string" && text.trim()) result[key] = text;
  return Object.keys(result).length > 0 ? result : undefined;
};

/** A [var] line's range, clamp and catalogue (its args). */
export function declarationMeta(args: readonly StoryArg[]): VariableMeta {
  const meta: VariableMeta = {};
  for (const arg of args) {
    if (arg.name === "min" || arg.name === "max") {
      const value = Number(decodeValue(arg.raw));
      if (Number.isFinite(value)) meta[arg.name] = value;
    } else if (arg.name === "clamp") {
      if (arg.raw !== "false") meta.clamp = true;
    } else if (arg.name === "catalog") {
      const value = decodeValue(arg.raw).trim();
      if (value) meta.catalog = value;
    } else if (arg.name === undefined && arg.raw === "clamp") meta.clamp = true;
  }
  return meta;
}

/** The meta of a [var] line's text (`[var 體力=80 min=0 max=100 clamp]`). */
export function lineMeta(line: string): VariableMeta {
  const trimmed = line.trim();
  if (!trimmed.startsWith("[var ") || !trimmed.endsWith("]")) return {};
  return declarationMeta(parseArgs(tokenize(trimmed.slice(5, -1)).tokens));
}

/** Each variable's notice, from the project's settings. */
export function readNotices(settings: Settings): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(record(settings?.[noticesKey]) ?? {})) {
    const text = typeof value === "string" ? value : record(value)?.text;
    const shown = typeof text === "string" ? text : Object.values(record(text) ?? {}).find((item): item is string => typeof item === "string");
    if (shown) result[name] = shown;
  }
  return result;
}

/** Settings with one variable's notice set (undefined: removed); a notice in another form keeps it unless its text changes. */
export function withNotice(settings: Settings, name: string, notify: string | undefined, renamedFrom?: string): Record<string, unknown> {
  const next: Record<string, unknown> = {...(settings ?? {})};
  const notices: Record<string, unknown> = {...(record(settings?.[noticesKey]) ?? {})};
  const before = readNotices(settings)[renamedFrom ?? name];
  const kept = notices[renamedFrom ?? name];
  if (renamedFrom !== undefined) delete notices[renamedFrom];
  if (notify?.trim()) notices[name] = notify === before && kept !== undefined ? kept : notify;
  else delete notices[name];
  if (Object.keys(notices).length > 0) next[noticesKey] = notices;
  else delete next[noticesKey];
  return next;
}

/** Ranges kept by Studios before the engine had them (settings["studio.variables"]). */
export function readLegacyRanges(settings: Settings): Record<string, {min?: number; max?: number}> {
  const result: Record<string, {min?: number; max?: number}> = {};
  for (const [name, value] of Object.entries(record(settings?.[legacyVariablesKey]) ?? {})) {
    const entry = record(value);
    if (!entry) continue;
    const min = finite(entry.min);
    const max = finite(entry.max);
    if (min !== undefined || max !== undefined) result[name] = {...(min !== undefined ? {min} : {}), ...(max !== undefined ? {max} : {})};
  }
  return result;
}

function readItems(list: unknown): CatalogueItem[] {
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
    const fields = record(entry.fields);
    if (fields && Object.keys(fields).length > 0) item.fields = fields;
    items.push(item);
  }
  return items;
}

/** Items kept by Studios before the engine had catalogues (settings["studio.items"]). */
export function readLegacyItems(settings: Settings): CatalogueItem[] {
  return readItems(settings?.[legacyItemsKey]);
}

/** Every catalogue of a game catalog (`.pxgame` JSON), by name. */
export function readCatalogues(game: unknown): Record<string, CatalogueItem[]> {
  const result: Record<string, CatalogueItem[]> = {};
  for (const [name, value] of Object.entries(record(record(game)?.catalogs) ?? {})) result[name] = readItems(record(value)?.records);
  return result;
}

/** A game catalog with one catalogue replaced (an empty one removed); everything else as it was. */
export function withCatalogueIn(game: unknown, name: string, items: readonly CatalogueItem[]): Record<string, unknown> {
  const base = record(game) ?? {format: "PrismatiXGame", schemaRevision: 1, variables: [], gallery: [], unlockables: []};
  const catalogs: Record<string, unknown> = {...(record(base.catalogs) ?? {})};
  if (items.length > 0) catalogs[name] = {...(record(catalogs[name]) ?? {}), records: items.map((item) => ({...item}))};
  else delete catalogs[name];
  const next: Record<string, unknown> = {...base};
  if (Object.keys(catalogs).length > 0) next.catalogs = catalogs;
  else delete next.catalogs;
  return next;
}

/** The text for a game language: that language, the same language elsewhere, any. */
export function pickText(text: GameText | string | undefined, locale: string, fallback = ""): string {
  if (text === undefined) return fallback;
  if (typeof text === "string") return text || fallback;
  const base = locale.split("-")[0] ?? locale;
  const exact = text[locale];
  if (exact) return exact;
  const sameLanguage = Object.entries(text).find(([key]) => key.split("-")[0] === base)?.[1];
  return sameLanguage ?? Object.values(text)[0] ?? fallback;
}

/** A text with one language's words set (empty: removed); a plain text becomes one per language. */
export function withText(text: GameText | string | undefined, locale: string, value: string, source: string): GameText | undefined {
  const base: GameText = typeof text === "string" ? {[source]: text} : {...(text ?? {})};
  if (value.trim()) base[locale] = value;
  else delete base[locale];
  return Object.keys(base).length > 0 ? base : undefined;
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

/**
 * A [var] line with its range, clamp and catalogue replaced (the rest kept
 * as written): `min`/`max` undefined drops them, `clamp` only with both ends
 * and a start inside them (else the build refuses it, PXSTORY1250).
 */
export function withDeclarationMeta(line: string, meta: Pick<VariableMeta, "min" | "max" | "clamp" | "catalog">): string {
  const match = /^(\s*)\[var\s+(.*)\]\s*$/u.exec(line);
  if (!match) return line;
  const args = parseArgs(tokenize(match[2]!).tokens);
  const kept = args.filter((arg) => !(arg.name !== undefined && ["min", "max", "clamp", "catalog"].includes(arg.name)) && !(arg.name === undefined && arg.raw === "clamp"));
  const pair = kept.find((arg) => arg.name !== undefined && !declarationOptions.has(arg.name));
  const start = Number(decodeValue(pair?.raw ?? ""));
  const extra: string[] = [];
  if (meta.min !== undefined) extra.push(`min=${meta.min}`);
  if (meta.max !== undefined) extra.push(`max=${meta.max}`);
  if (meta.clamp && meta.min !== undefined && meta.max !== undefined && meta.min <= meta.max && start >= meta.min && start <= meta.max) extra.push("clamp");
  if (meta.catalog) extra.push(`catalog=${meta.catalog}`);
  const written = kept.map((arg) => (arg.name === undefined ? arg.raw : `${arg.name}=${arg.raw}`));
  return `${match[1]}[var ${[...written, ...extra].join(" ")}]`;
}
