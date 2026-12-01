import {useCallback, useMemo} from "react";
import {create} from "zustand";

// Every visible string lives in a message table: one table per area of the
// app, each with a Traditional Chinese and an English column. A table is
// defined with `defineMessages({zh: {...}, en: {...}})` and read with
// `useT(table)`; `{name}` placeholders are filled from the second argument.

export type Locale = "zh-TW" | "en";

export interface MessageTable<K extends string> {
  zh: Record<K, string>;
  en: Record<K, string>;
}

export function defineMessages<const Z extends Record<string, string>>(table: {
  zh: Z;
  en: {[K in keyof Z]: string};
}): MessageTable<Extract<keyof Z, string>> {
  return table as MessageTable<Extract<keyof Z, string>>;
}

/**
 * The language to start in when the author has not picked one: the system's
 * (Chinese of any region reads the Traditional Chinese tables, anything else
 * English).
 */
export function localeFor(languages: readonly string[]): Locale {
  const first = languages.find((language) => typeof language === "string" && language.trim() !== "");
  return first && /^zh(?:$|[-_])/iu.test(first.trim()) ? "zh-TW" : "en";
}

function systemLocale(): Locale {
  if (typeof navigator === "undefined") return "zh-TW";
  return localeFor(navigator.languages?.length ? navigator.languages : [navigator.language]);
}

let persist: ((locale: Locale) => void) | null = null;

/** Where a chosen language is kept (the settings file, wired in main.tsx). */
export function persistLocaleWith(save: (locale: Locale) => void) {
  persist = save;
}

export const useLocale = create<{locale: Locale; setLocale(locale: Locale): void}>((set) => ({
  locale: systemLocale(),
  setLocale(locale) {
    persist?.(locale);
    if (typeof document !== "undefined") document.documentElement.lang = locale;
    set({locale});
  },
}));

/** Applies the stored language (or, with none, the system's) without storing anything. */
export function applyStoredLocale(stored: Locale | undefined) {
  const locale = stored ?? systemLocale();
  if (typeof document !== "undefined") document.documentElement.lang = locale;
  useLocale.setState({locale});
}

export type Translate<K extends string> = (key: K, values?: Record<string, string | number>) => string;

// Plurals: `{count, one {# file} other {# files}}` picks the branch the
// language's plural rule names for the number (Intl.PluralRules), `=0 {...}`
// matches an exact number first, and `#` inside a branch is the number,
// written the language's way. Chinese has only `other`.

const pluralRules = new Map<string, Intl.PluralRules>();

function pluralCategory(locale: string, value: number): string {
  let rules = pluralRules.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    pluralRules.set(locale, rules);
  }
  return rules.select(value);
}

/** The text inside the braces that open at `start` (nesting counted), and where they close. */
function braced(template: string, start: number): {body: string; end: number} | null {
  let depth = 0;
  for (let index = start; index < template.length; index += 1) {
    const char = template[index];
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return {body: template.slice(start + 1, index), end: index};
    }
  }
  return null;
}

function pluralBranches(spec: string): Map<string, string> | null {
  const branches = new Map<string, string>();
  let index = 0;
  while (index < spec.length) {
    const match = /^\s*(=\d+|zero|one|two|few|many|other)\s*/u.exec(spec.slice(index));
    if (!match || spec[index + match[0].length] !== "{") return null;
    const branch = braced(spec, index + match[0].length);
    if (!branch) return null;
    branches.set(match[1]!, branch.body);
    index = branch.end + 1;
    if (spec.slice(index).trim() === "") break;
  }
  return branches.has("other") ? branches : null;
}

function formatPlurals(template: string, values: Record<string, string | number>, locale: string): string {
  let out = "";
  let index = 0;
  for (;;) {
    const open = template.indexOf("{", index);
    if (open < 0) return out + template.slice(index);
    const head = /^\{(\w+),\s*plural\s*,|^\{(\w+),/u.exec(template.slice(open));
    const name = head?.[1] ?? head?.[2];
    const block = head && name && name in values ? braced(template, open) : null;
    const branches = block ? pluralBranches(block.body.slice(head![0].length - 1)) : null;
    if (!block || !branches) {
      out += template.slice(index, open + 1);
      index = open + 1;
      continue;
    }
    const value = Number(values[name!]);
    const chosen = branches.get(`=${value}`) ?? branches.get(Number.isFinite(value) ? pluralCategory(locale, value) : "other") ?? branches.get("other")!;
    const number = Number.isFinite(value) ? new Intl.NumberFormat(locale).format(value) : String(values[name!]);
    out += template.slice(index, open) + formatPlurals(chosen, values, locale).replaceAll("#", number);
    index = block.end + 1;
  }
}

export function format(template: string, values?: Record<string, string | number>, locale: string = "en"): string {
  if (!values) return template;
  const plural = template.includes(",") ? formatPlurals(template, values, locale) : template;
  return plural.replace(/\{(\w+)\}/gu, (match, name: string) => (name in values ? String(values[name]) : match));
}

export function translate<K extends string>(table: MessageTable<K>, locale: Locale, key: K, values?: Record<string, string | number>): string {
  const column = locale === "en" ? table.en : table.zh;
  return format(column[key] ?? table.zh[key] ?? key, values, locale);
}

export function useT<K extends string>(table: MessageTable<K>): Translate<K> {
  const locale = useLocale((state) => state.locale);
  return useCallback((key: K, values?: Record<string, string | number>) => translate(table, locale, key, values), [table, locale]);
}

/** For code outside React (toasts from stores, command registries). */
export function t<K extends string>(table: MessageTable<K>, key: K, values?: Record<string, string | number>): string {
  return translate(table, useLocale.getState().locale, key, values);
}

/** A locale code in the Studio's language: "zh-TW" → 中文（台灣） / Chinese (Taiwan). */
export function localeName(locale: string): string {
  try {
    return new Intl.DisplayNames([typeof document !== "undefined" && document.documentElement.lang || "zh-TW"], {type: "language"}).of(locale) ?? locale;
  } catch {
    return locale;
  }
}

// Dates and numbers follow the Studio's language, not the system's.

export function formatDate(value: number | Date, locale: Locale, options: Intl.DateTimeFormatOptions = {dateStyle: "medium", timeStyle: "short"}): string {
  return new Intl.DateTimeFormat(locale, options).format(value);
}

export function formatNumber(value: number, locale: Locale, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(locale, options).format(value);
}

/** Date and number formatters in the Studio's language. */
export function useFormat() {
  const locale = useLocale((state) => state.locale);
  return useMemo(() => ({
    date: (value: number | Date, options?: Intl.DateTimeFormatOptions) => formatDate(value, locale, options),
    day: (value: number | Date) => formatDate(value, locale, {dateStyle: "medium"}),
    number: (value: number) => formatNumber(value, locale),
  }), [locale]);
}
