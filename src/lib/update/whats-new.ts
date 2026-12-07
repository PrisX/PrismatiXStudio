// "What's new" after the Studio was updated: which version's highlights to
// show on this start, if any. No Tauri or React here (tests/update covers it);
// the highlights themselves are in lib/i18n/messages/whats-new.ts and the
// dialog in components/shell/WhatsNew.tsx.

import {isNewer, isVersion} from "./logic.ts";

/** A version's highlights for authors: three to six short lines, each a benefit, in every interface language. */
export interface Highlights {
  zh: readonly string[];
  en: readonly string[];
  ja: readonly string[];
  zhCN: readonly string[];
  /** A picture for the dialog, for later (a path under public/). */
  picture?: string;
}

export type HighlightTable = Readonly<Record<string, Highlights>>;

/** The highlights of `version`, or null when nobody wrote any. */
export function highlightsFor(table: HighlightTable, version: string): Highlights | null {
  const entry = table[version.replace(/^v/u, "")];
  return entry && entry.zh.length > 0 && entry.en.length > 0 && entry.ja.length > 0 && entry.zhCN.length > 0 ? entry : null;
}

export interface WhatsNewDecision {
  /** Show the dialog now. */
  show: boolean;
  /** The version to store as last seen, or null to leave the setting as it is. */
  record: string | null;
}

/**
 * Whether this start shows What's new. `lastSeen` is the version stored the
 * last time the Studio started (undefined when it never stored one).
 *
 * - No version stored: a first install. The welcome and the tour have this
 *   moment; this version is stored and nothing shows.
 * - A newer version than stored: shown once, when it has highlights; stored
 *   either way.
 * - The same version or an older one: nothing.
 * - `forced` (testing): shown whenever there are highlights; nothing stored.
 */
export function whatsNewOnStart(options: {current: string; lastSeen: unknown; table: HighlightTable; forced?: boolean}): WhatsNewDecision {
  const {current, lastSeen, table} = options;
  if (!isVersion(current)) return {show: false, record: null};
  const entry = highlightsFor(table, current);
  if (options.forced) return {show: entry !== null, record: null};
  if (!isVersion(lastSeen)) return {show: false, record: current};
  if (!isNewer(current, lastSeen)) return {show: false, record: null};
  return {show: entry !== null, record: current};
}
