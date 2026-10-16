import {useCallback} from "react";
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

function initialLocale(): Locale {
  try {
    const stored = localStorage.getItem("prismatix.locale");
    if (stored === "zh-TW" || stored === "en") return stored;
  } catch {
    // Storage can be unavailable; fall through to the default.
  }
  return "zh-TW";
}

export const useLocale = create<{locale: Locale; setLocale(locale: Locale): void}>((set) => ({
  locale: initialLocale(),
  setLocale(locale) {
    try {
      localStorage.setItem("prismatix.locale", locale);
    } catch {
      // Not persisted; the choice still applies to this session.
    }
    document.documentElement.lang = locale;
    set({locale});
  },
}));

export type Translate<K extends string> = (key: K, values?: Record<string, string | number>) => string;

export function format(template: string, values?: Record<string, string | number>): string {
  if (!values) return template;
  return template.replace(/\{(\w+)\}/gu, (match, name: string) => (name in values ? String(values[name]) : match));
}

export function translate<K extends string>(table: MessageTable<K>, locale: Locale, key: K, values?: Record<string, string | number>): string {
  const column = locale === "en" ? table.en : table.zh;
  return format(column[key] ?? table.zh[key] ?? key, values);
}

export function useT<K extends string>(table: MessageTable<K>): Translate<K> {
  const locale = useLocale((state) => state.locale);
  return useCallback((key: K, values?: Record<string, string | number>) => translate(table, locale, key, values), [table, locale]);
}

/** For code outside React (toasts from stores, command registries). */
export function t<K extends string>(table: MessageTable<K>, key: K, values?: Record<string, string | number>): string {
  return translate(table, useLocale.getState().locale, key, values);
}
