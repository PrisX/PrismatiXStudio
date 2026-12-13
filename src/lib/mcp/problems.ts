import {isLocale, type Locale} from "@/lib/i18n";
import {displayDiagnostic} from "@/lib/project/diagnostic-display";
import {useProject} from "@/lib/project/store";

// A problem as an assistant gets it: the Studio's own wording (what is wrong,
// what to do, the details), and where (project-relative file, 1-based line),
// as the problem list shows it to the author.

export interface ProblemOut {
  severity: string;
  code?: string;
  what: string;
  todo?: string;
  details?: string;
  file?: string;
  line?: number;
}

export interface ProblemIn {
  severity?: string;
  code?: string;
  message?: string;
  hint?: unknown;
  details?: unknown;
  /** Absolute path. */
  file?: string;
  line?: number;
}

export function localeOf(value: unknown): Locale {
  return typeof value === "string" && isLocale(value) ? value : "en";
}

export function problemsOf(list: readonly ProblemIn[], language: unknown = "en", limit = 200): ProblemOut[] {
  const locale = localeOf(language);
  const rel = (path: string) => useProject.getState().rel(path);
  const order = (severity?: string) => (severity === "error" ? 0 : severity === "warning" ? 1 : 2);
  return [...list].sort((a, b) => order(a.severity) - order(b.severity)).slice(0, limit).map((item) => {
    const shown = displayDiagnostic(item, locale);
    return {
      severity: item.severity ?? "error",
      ...(item.code ? {code: item.code} : {}),
      what: shown.headline,
      ...(shown.hint ? {todo: shown.hint} : {}),
      ...(shown.details ? {details: shown.details} : {}),
      ...(item.file ? {file: rel(item.file)} : {}),
      ...(typeof item.line === "number" ? {line: item.line} : {}),
    };
  });
}
