import {translate, type Locale} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {authorNames, holdsInternalName} from "../story/sdk/diagnostic-hints.js";
import {diagnosticFamily} from "./diagnostic-family";
import {wordDiagnostic, type DiagnosticRecord} from "./diagnostic-wording";

// What a problem shows wherever the Studio lists one (Problems, the Story
// editor, Ship's checks and log, Play's console, error toasts): what is
// wrong (the headline), what to do (the hint, the action line), and the
// engine's own text one click away (details), never a wall of text by
// default. Since engine bfd31802 every diagnostic carries a hint, so a
// place that showed "the hint, else the details" never showed the details:
// here they are separate. Names the compiler made up (`pxchoice.…`,
// `pxscene.label.…`) never reach the author: the SDK words its own problems
// so, and text it does not see (the Player's, in Play's console) is scrubbed
// with the SDK's own words (@prisx/prismatix-authoring-sdk/diagnostic-hints).
// No React: node tests run it.

export interface DiagnosticDisplay {
  /** What is wrong, in the author's language when the Studio words it. */
  headline: string;
  /** What to do: the line under the headline (absent: nothing to say). */
  hint?: string;
  /** The engine's own text, behind "Details" (absent: nothing more). */
  details?: string;
}

const textOf = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const scrub = (text: string): string => (text !== "" && holdsInternalName(text) ? authorNames(text) : text);

/** The record with every made-up name replaced by the author's (or by words). */
function scrubbed(record: DiagnosticRecord): DiagnosticRecord {
  const message = scrub(textOf(record.message));
  const hint = scrub(textOf(record.hint));
  const details = scrub(textOf(record.details));
  return {
    ...(record.code !== undefined ? {code: record.code} : {}),
    message,
    ...(hint !== "" ? {hint} : {}),
    ...(details !== "" ? {details} : {}),
  };
}

/** The record's text is the engine's English (no CJK in it). */
export function isEnglishOnly(record: DiagnosticRecord): boolean {
  const text = `${textOf(record.message)} ${textOf(record.hint)}`;
  return text.trim() !== "" && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
}

const join = (parts: readonly (string | undefined)[]): string | undefined => {
  const kept = parts.filter((part): part is string => !!part && part.trim() !== "");
  return kept.length > 0 ? kept.join("\n") : undefined;
};

const cache = new WeakMap<object, {locale: Locale; value: DiagnosticDisplay}>();

/** How `record` reads in `locale`. */
export function displayDiagnostic(record: DiagnosticRecord, locale: Locale): DiagnosticDisplay {
  const known = cache.get(record);
  if (known && known.locale === locale) return known.value;
  const value = compute(scrubbed(record), locale);
  cache.set(record, {locale, value});
  return value;
}

function compute(record: DiagnosticRecord, locale: Locale): DiagnosticDisplay {
  const message = textOf(record.message);
  const hint = textOf(record.hint) || undefined;
  const details = textOf(record.details) || undefined;
  const worded = wordDiagnostic(record, locale);
  if (worded) {
    // An engine hint the Studio has no words for: shown as it is in English, behind Details in Chinese.
    const engineHint = worded.engineHint ? hint : undefined;
    return withoutEmpty({
      headline: worded.message,
      hint: worded.hint ?? (locale === "en" ? engineHint : undefined),
      details: join([locale === "en" ? undefined : engineHint, worded.details === null ? undefined : details]),
    });
  }
  if (locale !== "en" && isEnglishOnly(record)) {
    // At least what kind of problem it is, in the author's language; the engine's text is one click away.
    const family = diagnosticFamily(record.code);
    return withoutEmpty({
      headline: translate(common, locale, family ? `diag.generic.${family}` : "diag.generic"),
      details: join([message, hint, details]),
    });
  }
  return withoutEmpty({headline: message || hint || record.code || "", hint: message ? hint : undefined, details});
}

function withoutEmpty(display: DiagnosticDisplay): DiagnosticDisplay {
  return {
    headline: display.headline,
    ...(display.hint ? {hint: display.hint} : {}),
    ...(display.details ? {details: display.details} : {}),
  };
}

/** Every string `display` shows or keeps one click away (tests, and searching a list). */
export function shownStrings(display: DiagnosticDisplay): string[] {
  return [display.headline, display.hint, display.details].filter((part): part is string => !!part);
}
