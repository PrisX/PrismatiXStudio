// The interface languages and the data shapes every message table and
// localized text share. No React, no DOM: node tests and node-run modules
// (lib/screens) import it directly; the rest of the Studio reads it through
// lib/i18n.

export type Locale = "zh-TW" | "zh-CN" | "ja" | "en";

/** The interface languages, each named in itself (the language menus list them in this order). */
export const locales: readonly {locale: Locale; name: string}[] = [
  {locale: "zh-TW", name: "繁體中文"},
  {locale: "zh-CN", name: "简体中文"},
  {locale: "ja", name: "日本語"},
  {locale: "en", name: "English"},
];

export const isLocale = (value: unknown): value is Locale => locales.some((entry) => entry.locale === value);

/** The column of a message table (or field of a `Localized`) each language reads. */
export type Column = "zh" | "en" | "ja" | "zhCN";

export const columnOf: Record<Locale, Column> = {"zh-TW": "zh", "zh-CN": "zhCN", ja: "ja", en: "en"};

export interface MessageTable<K extends string> {
  zh: Record<K, string>;
  en: Record<K, string>;
  ja: Record<K, string>;
  zhCN: Record<K, string>;
}

export function defineMessages<const Z extends Record<string, string>>(table: {
  zh: Z;
  en: {[K in keyof Z]: string};
  ja: {[K in keyof Z]: string};
  zhCN: {[K in keyof Z]: string};
}): MessageTable<Extract<keyof Z, string>> {
  return table as MessageTable<Extract<keyof Z, string>>;
}

/** A text in each interface language, kept beside its data (help tasks, lessons, Library items). */
export interface Localized {
  zh: string;
  en: string;
  ja: string;
  zhCN: string;
}

/** `text` in `locale`. */
export function pick<T>(text: {zh: T; en: T; ja: T; zhCN: T}, locale: Locale): T {
  return text[columnOf[locale]];
}

/** Every language's version of `text`, for searches that match whichever language the author types in. */
export function allOf(text: Localized): string {
  return `${text.zh} ${text.zhCN} ${text.ja} ${text.en}`;
}

/**
 * The language to start in when the author has not picked one: the system's.
 * Japanese reads the Japanese tables; Chinese written in Simplified
 * characters (zh-Hans, or a region that writes them: mainland China,
 * Singapore, Malaysia) the Simplified ones; any other Chinese (zh-Hant,
 * Taiwan, Hong Kong, Macau, or no region) the Traditional ones; anything else
 * English.
 */
export function localeFor(languages: readonly string[]): Locale {
  const first = languages.find((language) => typeof language === "string" && language.trim() !== "");
  if (!first) return "en";
  const parts = first.trim().toLowerCase().split(/[-_]/u);
  if (parts[0] === "ja") return "ja";
  if (parts[0] !== "zh") return "en";
  if (parts.includes("hant")) return "zh-TW";
  if (parts.includes("hans") || parts.some((part) => part === "cn" || part === "sg" || part === "my")) return "zh-CN";
  return "zh-TW";
}
