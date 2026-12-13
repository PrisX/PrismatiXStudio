import type {Locale} from "../i18n/locale.ts";

// The words the Studio shows for an official extension pack, from the pack's
// own files only (bridge/methods-official.ts reads them): a new pack needs no
// Studio code to be named in the interface language.

export type LocalizedText = Partial<Record<Locale, string>>;

export interface OfficialPack {
  name: string;
  id: string;
  version: string;
  displayName: string;
  description?: string;
  /** pxext.json's displayNames and descriptions, per interface language. */
  displayNames?: LocalizedText;
  descriptions?: LocalizedText;
  /** pxext.json's screenshots that exist, as files (the first is `preview`). */
  screenshots?: string[];
  license?: string;
  homepage?: string;
  commands: {id: string; displayName?: string; labels?: LocalizedText; descriptions?: LocalizedText}[];
  routes: string[];
  capabilities: string[];
  preview: string | null;
  guide: string | null;
  file: string | null;
}

export interface OfficialPacks {
  engine: {root: string; kind: "checkout" | "bundled"} | null;
  packs: OfficialPack[];
}

/** The pack's name in the interface language: pxext.json's displayNames (engine 6295f158), else its displayName. */
export function packTitle(pack: OfficialPack, locale: Locale): string {
  return pack.displayNames?.[locale] ?? pack.displayName;
}

/** Its one line: pxext.json's descriptions in this language, else its description. */
export function packSummary(pack: OfficialPack, locale: Locale): string | undefined {
  return pack.descriptions?.[locale] ?? pack.description;
}
