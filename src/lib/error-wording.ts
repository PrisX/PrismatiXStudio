import {translate, type Locale} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {wordDiagnostic} from "@/lib/project/diagnostic-wording";

// A short line in the author's language for an error whose message is the
// system's or the engine's (usually English, often technical). The raw text
// stays available behind an expand (components/studio/error-toast.tsx).
// Engine problems with a code use the Problems panel's wording
// (lib/project/diagnostic-wording.ts); system errors are named by their code.

const engineCode = /\b(PX[A-Z]+\d{3,5})\b:?\s*(.*)$/su;

/**
 * The bridge's error codes an author can meet, each with its own line (the
 * bridge's text is English and stays for the details). A code not listed (a
 * call the page got wrong: bad-path, bad-params…) says "Something went wrong".
 */
const bridgeCodes = [
  "not-exported", "not-a-game", "not-a-project", "outside-project", "exists", "conflict", "too-large", "trash-failed", "no-cli", "no-sdk",
  "no-npm", "install-failed", "package-settings", "still-running", "no-editor", "not-allowed", "bad-url", "stopping", "incomplete",
  "official-unavailable", "official-checksum", "official-index", "no-psd", "psd-unreadable", "psd-unusable", "bad-alias", "name-taken",
  "no-project", "not-json",
] as const;
type BridgeCode = (typeof bridgeCodes)[number];
const isBridgeCode = (code: string | null): code is BridgeCode => (bridgeCodes as readonly string[]).includes(code ?? "");

/** The error's text as it came. */
export function rawText(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function codeOf(error: unknown): string | null {
  for (let at: unknown = error; at instanceof Error; at = at.cause) {
    const code = (at as Error & {code?: unknown}).code;
    if (typeof code === "string" && code !== "") return code;
  }
  return null;
}

/** The short line for `error` in `locale`. */
export function errorLine(error: unknown, locale: Locale): string {
  const code = codeOf(error);
  const text = rawText(error);
  const line = (key: keyof typeof appBasics.en) => translate(appBasics, locale, key);
  if (code === "settings-unreadable" || error instanceof Error && error.name === "SettingsUnreadableError") return line("error.settings");
  if (code === "bridge-down" || code === "bridge-unreachable") return line("error.bridgeDown");
  if (code === "untrusted") return line("restricted.notice");
  if (isBridgeCode(code)) return line(`error.code.${code}`);
  if (code === "ENOENT" || /\bENOENT\b|no such file or directory/iu.test(text)) return line("error.notFound");
  if (code === "ENOSPC" || /\bENOSPC\b|no space left/iu.test(text)) return line("error.diskFull");
  if (["EPERM", "EACCES", "EBUSY"].includes(code ?? "") || /\b(?:EPERM|EACCES|EBUSY)\b|operation not permitted|permission denied|resource busy/iu.test(text)) return line("error.permission");
  if (/failed to fetch|networkerror|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN/iu.test(text)) return line("error.network");
  const engine = engineCode.exec(text);
  if (engine) {
    const worded = wordDiagnostic({code: engine[1], message: engine[2]!.split("\n")[0]}, locale);
    if (worded) return worded.message;
  }
  // Text already in the author's language (the Studio's own words, thrown in
  // that language) can show as it is.
  if (locale !== "en" && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) && text.length <= 120) return text;
  return line("error.generic");
}
