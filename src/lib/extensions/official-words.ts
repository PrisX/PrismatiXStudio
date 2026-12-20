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
  /** Its names and descriptions per interface language (the release folder's index.json). */
  displayNames?: LocalizedText;
  descriptions?: LocalizedText;
  /** Its screenshots, as files (the first is `preview`). */
  screenshots?: string[];
  license?: string;
  homepage?: string;
  commands: {id: string; displayName?: string; labels?: LocalizedText; descriptions?: LocalizedText}[];
  routes: string[];
  capabilities: string[];
  preview: string | null;
  guide: string | null;
  /** The checked .pxext; null when it is missing or does not match its SHA-256 (`problem`). */
  file: string | null;
  /** It loads native code. */
  native?: boolean;
  nativePlatforms?: string[];
  /** Files the author gets from their maker for this computer (a vendor runtime such as Live2D's Cubism Core). */
  userFiles?: {name: string; hint?: string}[];
  signature?: "none" | "throwaway" | "release";
  problem?: {code: string; message: string};
}

export interface OfficialPacks {
  /** The release folder of PrisX/prismatix-extensions they come from. */
  source: {root: string; kind: "environment" | "bundled" | "sibling"; engineVersion: string; commit: string | null; builtAt: string | null} | null;
  packs: OfficialPack[];
  /** The folder is there but cannot be used (index.json missing, malformed or not matching SHA256SUMS). */
  problem?: {code: string; message: string};
}

/** The pack's name in the interface language, else its displayName. */
export function packTitle(pack: OfficialPack, locale: Locale): string {
  return pack.displayNames?.[locale] ?? pack.displayName;
}

/** Its one line in this language, else its description. */
export function packSummary(pack: OfficialPack, locale: Locale): string | undefined {
  return pack.descriptions?.[locale] ?? pack.description;
}
