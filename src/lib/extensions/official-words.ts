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
  labels?: LocalizedText;
  descriptions?: LocalizedText;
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

/**
 * The pack's command the pack is named after: the one whose English label
 * (or display name) is the pack's display name, else its first command.
 */
function mainCommand(pack: OfficialPack) {
  const same = (value: string | undefined) => value?.trim().toLowerCase() === pack.displayName.trim().toLowerCase();
  return pack.commands.find((command) => same(command.labels?.en) || same(command.displayName));
}

/**
 * The pack's name in the interface language: its pxext.json's own words when
 * it gives them, else the words of the command it is named after (Map select
 * is 地圖選擇 as its [map.open] is), else its display name.
 */
export function packTitle(pack: OfficialPack, locale: Locale): string {
  return pack.labels?.[locale] ?? mainCommand(pack)?.labels?.[locale] ?? pack.displayName;
}

/** Its one line: its own words, else its English description, else its main command's description in this language. */
export function packSummary(pack: OfficialPack, locale: Locale): string | undefined {
  const own = pack.descriptions?.[locale];
  if (own) return own;
  if (locale === "en" && pack.description) return pack.description;
  return mainCommand(pack)?.descriptions?.[locale] ?? pack.description;
}
