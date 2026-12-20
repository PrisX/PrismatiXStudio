// TIPS and character profiles (prisx/tips): Content/Tips/tips.json as the
// Studio edits it, and where the Story unlocks each entry and fact. The
// shapes are the pack's own (PrisX/prismatix-extensions tips/main.ts); every text
// is one string or words per language.

import type {Localized} from "./declarations.ts";
import {pickText} from "./declarations.ts";

export interface TipsCategory {
  id: string;
  name: Localized;
}

export interface TipsEntry {
  id: string;
  category: string;
  title: Localized;
  text: Localized;
  /** Beside tips.json, or a project path (Assets/…). */
  picture?: string;
}

export interface ProfileFact {
  id: string;
  label: Localized;
  text: Localized;
  /** Known as soon as the profile is open. */
  open?: boolean;
}

export interface Profile {
  id: string;
  name: Localized;
  category?: string;
  portrait?: string;
  caption?: Localized;
  facts: ProfileFact[];
}

export interface TipsDocument {
  format: "PrismatiXTips";
  categories: TipsCategory[];
  entries?: TipsEntry[];
  profiles?: Profile[];
  [key: string]: unknown;
}

export const tipsFile = "Content/Tips/tips.json";

/** The words a new glossary starts with, per language the project has. */
const starter: Record<string, {people: string; terms: string}> = {
  "zh-TW": {people: "人物", terms: "用語"},
  "zh-CN": {people: "人物", terms: "用语"},
  ja: {people: "人物", terms: "用語"},
  en: {people: "People", terms: "Terms"},
};

/** Words for each of the project's languages (the ones the Studio has words for; others take English). */
export function wordsFor(locales: readonly string[], pick: (words: {people: string; terms: string}) => string): Record<string, string> {
  return Object.fromEntries(locales.map((locale) => [locale, pick(starter[locale] ?? starter[locale.split("-")[0] ?? ""] ?? starter.en!)]));
}

/** An empty glossary with the two categories the pack lists by default (people for profiles, terms). */
export function emptyTips(locales: readonly string[]): TipsDocument {
  return {
    format: "PrismatiXTips",
    categories: [{id: "people", name: wordsFor(locales, (words) => words.people)}, {id: "terms", name: wordsFor(locales, (words) => words.terms)}],
    entries: [],
    profiles: [],
  };
}

/** A tips.json read leniently: anything that is not a glossary is null. */
export function readTips(text: string | undefined): TipsDocument | null {
  if (text === undefined) return null;
  try {
    const value = JSON.parse(text) as Partial<TipsDocument>;
    if (value?.format !== "PrismatiXTips" || !Array.isArray(value.categories)) return null;
    return {...value, categories: value.categories, entries: Array.isArray(value.entries) ? value.entries : [],
      profiles: Array.isArray(value.profiles) ? value.profiles.map((profile) => ({...profile, facts: Array.isArray(profile.facts) ? profile.facts : []})) : []} as TipsDocument;
  } catch {
    return null;
  }
}

/** An id not used yet among `taken`: `base`, `base2`, ... (ids are what the Story writes). */
export function freshId(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const stem = base.trim().replace(/[\s[\]=]+/gu, "_") || "entry";
  if (!used.has(stem)) return stem;
  for (let index = 2; ; index += 1) if (!used.has(`${stem}${index}`)) return `${stem}${index}`;
}

/** Every id an entry or profile has (the Story's [tips.open entry=…] takes both). */
export function itemIds(document: TipsDocument): string[] {
  return [...(document.entries ?? []).map((entry) => entry.id), ...(document.profiles ?? []).map((profile) => profile.id)];
}

/** Sets one language's words in a localized text, keeping the others (a plain string becomes the words of `fallback`'s language). */
export function withWords(value: Localized | undefined, locale: string, words: string, fallback: string): Localized {
  const current: Record<string, string> = typeof value === "string" ? (value === "" ? {} : {[fallback]: value}) : {...(value ?? {})};
  if (words === "") delete current[locale];
  else current[locale] = words;
  return current;
}

/** The words in one language only (no fallback): what that language's field shows. */
export function wordsIn(value: Localized | undefined, locale: string, fallback: string): string {
  if (value === undefined) return "";
  if (typeof value === "string") return locale === fallback ? value : "";
  return value[locale] ?? "";
}

export {pickText};

/** The items of a category in the screen's order: profiles first, then entries, each in the file's order (the pack's itemsOf). */
export function itemsOfCategory(document: TipsDocument, category: string): ({kind: "profile"; profile: Profile} | {kind: "entry"; entry: TipsEntry})[] {
  return [
    ...(document.profiles ?? []).filter((profile) => (profile.category ?? "people") === category).map((profile) => ({kind: "profile" as const, profile})),
    ...(document.entries ?? []).filter((entry) => entry.category === category).map((entry) => ({kind: "entry" as const, entry})),
  ];
}

/** Where the Story unlocks something: a line of a scene. */
export interface UnlockPlace {
  path: string;
  line: number;
  /** The command, as written. */
  command: "tips.unlock" | "profile.reveal" | "tips.open";
  /** The entry or profile id; with `fact` for a profile's fact. */
  id: string;
  fact?: string;
}

const commandPattern = /\[(tips\.unlock|profile\.reveal|tips\.open)\b([^\]]*)\]/gu;
const argPattern = /(\w+)=("([^"\\]|\\.)*"|[^\s\]]+)/gu;

/** Every [tips.unlock], [profile.reveal] and [tips.open] of a scene's text, with its line (1-based). */
export function unlockPlaces(path: string, text: string): UnlockPlace[] {
  const places: UnlockPlace[] = [];
  text.split(/\r?\n/u).forEach((line, index) => {
    if (/^\s*;/u.test(line)) return;
    for (const match of line.matchAll(commandPattern)) {
      const args: Record<string, string> = {};
      for (const arg of match[2]!.matchAll(argPattern)) args[arg[1]!] = arg[2]!.replace(/^"|"$/gu, "");
      const id = match[1] === "profile.reveal" ? args.character : args.entry;
      if (!id) continue;
      places.push({path, line: index + 1, command: match[1] as UnlockPlace["command"], id, ...(args.fact ? {fact: args.fact} : {})});
    }
  });
  return places;
}

/** What the Story names that the glossary does not have (each an error the build would show at that line). */
export function unknownNames(document: TipsDocument, places: readonly UnlockPlace[]): UnlockPlace[] {
  const entries = new Set((document.entries ?? []).map((entry) => entry.id));
  const profiles = new Map((document.profiles ?? []).map((profile) => [profile.id, profile]));
  return places.filter((place) => {
    if (place.command === "tips.unlock") return !entries.has(place.id);
    if (place.command === "tips.open") return !entries.has(place.id) && !profiles.has(place.id);
    const profile = profiles.get(place.id);
    return !profile || (place.fact !== undefined && !profile.facts.some((fact) => fact.id === place.fact));
  });
}
