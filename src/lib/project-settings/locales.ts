import {join} from "@/lib/project/store";

// Locale files (Content/Localization/<locale>.json): UI strings, the font
// chain and per-locale resources. Contracts/locale.schema.json.

export interface LocaleDocument {
  format: "PrismatiXLocale";
  schemaRevision: 1;
  locale: string;
  fontChain?: string[];
  resources?: Record<string, string>;
  strings: Record<string, string>;
  [key: string]: unknown;
}

export const localizationFolder = "Content/Localization";

export function localePath(root: string, locale: string): string {
  return join(root, localizationFolder, `${locale}.json`);
}

/** A new language's file. Its fonts start as the source language's, as `prismatix l10n add` does (engine 0.1.0-rc.4). */
export function emptyLocale(locale: string, sourceFonts: readonly string[] = []): LocaleDocument {
  return {format: "PrismatiXLocale", schemaRevision: 1, locale, strings: {}, ...(sourceFonts.length > 0 ? {fontChain: [...sourceFonts]} : {})};
}

/** The fontChain of a locale file's text; none when it does not read. */
export function fontChainOf(text: string | null | undefined): string[] {
  try {
    const chain = (JSON.parse(text ?? "") as LocaleDocument).fontChain;
    return Array.isArray(chain) ? chain.filter((font): font is string => typeof font === "string") : [];
  } catch {
    return [];
  }
}

/** Locale ids that have a file in Content/Localization. */
export function localeFilesIn(root: string, files: readonly {path: string; kind: string}[]): string[] {
  const folder = `${join(root, localizationFolder)}/`;
  return files
    .filter((file) => file.kind === "file" && file.path.startsWith(folder) && file.path.endsWith(".json"))
    .map((file) => file.path.slice(folder.length, -5))
    .filter((name) => !name.includes("/"));
}

/** Locale string keys are identifiers (dots allowed: `ui.start`). */
export const stringKeyPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
