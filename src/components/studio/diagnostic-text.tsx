import {useState} from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {toast} from "sonner";
import {ImagePlus, Loader2, Wrench} from "lucide-react";
import {missingAssetCategory, replaceInLine, suggestedReplacement, type Replacement} from "@/lib/project/diagnostic-fixes";
import {writeWithHistory} from "@/lib/project/history";
import {useNav} from "@/lib/nav";
import {cn} from "@/lib/utils";
import {t as translate, useLocale, useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import type {CliRecord} from "@/lib/host/bridge";
import {syncStoryIds, useProject} from "@/lib/project/store";
import {wordDiagnostic, type DiagnosticRecord, type Worded} from "@/lib/project/diagnostic-wording";
import {diagnosticFamily} from "@/lib/project/diagnostic-family";

// How a problem reads wherever the Studio lists one (the Problems popovers,
// the Story editor, Screens, Ship's checks): the message says what is wrong,
// the hint ("did you mean …", what to do) follows on its own line, and the
// code stays small. The problems a beginner meets are worded by the Studio in
// the author's language (lib/project/diagnostic-wording.ts); any other keeps
// the engine's text. Problems the Studio can fix itself get a button for it.

const worded = new WeakMap<object, {locale: string; value: Worded | null}>();

/** The Studio's wording of a problem in the current language; null: the engine's own text. */
function wordingOf(record: DiagnosticRecord): Worded | null {
  const locale = useLocale.getState().locale;
  const known = worded.get(record);
  if (known && known.locale === locale) return known.value;
  const value = wordDiagnostic(record, locale);
  worded.set(record, {locale, value});
  return value;
}

/**
 * A problem the Studio has no wording for, shown in Chinese: the engine wrote
 * it in English, so the list shows a plain sentence in the author's language
 * and keeps the engine's text under "Details".
 */
export function untranslated(record: DiagnosticRecord): boolean {
  return useLocale.getState().locale !== "en" && wordingOf(record) === null && isEnglishOnly(record);
}

/** The engine's own text, for the Details of an untranslated problem. */
export function diagnosticOriginal(record: DiagnosticRecord): string {
  const hint = typeof record.hint === "string" ? record.hint.trim() : "";
  return [record.message, hint].filter(Boolean).join("\n");
}

/** The advice under the message, when the problem carries some. */
export function diagnosticHint(record: DiagnosticRecord): string | undefined {
  const wording = wordingOf(record);
  if (wording) return wording.hint;
  if (untranslated(record)) return undefined;
  const hint = record.hint;
  return typeof hint === "string" && hint.trim() !== "" ? hint.trim() : undefined;
}

/** The line to show first: what is wrong. */
export function diagnosticHeadline(record: DiagnosticRecord): string {
  const wording = wordingOf(record);
  if (wording) return wording.message;
  if (untranslated(record)) {
    // At least what kind of problem it is, in the author's language (an export's packaging error is not "something here").
    const family = diagnosticFamily(record.code);
    return translate(common, family ? `diag.generic.${family}` : "diag.generic");
  }
  const hint = typeof record.hint === "string" && record.hint.trim() !== "" ? record.hint.trim() : undefined;
  return record.message || hint || record.code || "";
}

/** The hint on its own line under the message; nothing when the problem has none. */
export function DiagnosticHintLine({record, className}: {record: CliRecord; className?: string}) {
  // Rendered again when the language changes.
  useLocale((state) => state.locale);
  const t = useT(common);
  if (untranslated(record)) {
    return (
      <details className={cn("mt-0.5 text-sm text-muted-foreground", className)} onClick={(event) => event.stopPropagation()}>
        <summary className="cursor-pointer select-none">{t("diag.details")}</summary>
        <span className="block font-mono text-meta whitespace-pre-wrap text-faint-foreground">{diagnosticOriginal(record)}{record.code ? `\n${record.code}` : ""}</span>
      </details>
    );
  }
  const hint = record.message ? diagnosticHint(record) : undefined;
  if (!hint) return null;
  return <span className={cn("mt-0.5 block text-sm leading-snug text-muted-foreground", className)}>{hint}</span>;
}

/** The full text behind hover: the hint and the details. */
export function diagnosticTitle(record: CliRecord): string | undefined {
  const details = wordingOf(record)?.details === null ? undefined : record.details;
  const parts = [record.message ? diagnosticHint(record) : undefined, typeof details === "string" ? details : undefined]
    .filter((part): part is string => !!part && part.trim() !== "");
  return parts.length > 0 ? parts.join("\n") : undefined;
}

/** The record's text is the engine's English (no CJK in it). */
function isEnglishOnly(record: DiagnosticRecord): boolean {
  const text = `${record.message ?? ""} ${typeof record.hint === "string" ? record.hint : ""}`;
  return text.trim() !== "" && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
}

/** Story lines without a save ID yet, or whose IDs are out of step: what saving a Story already brings in line. */
const unsyncedIdCodes = new Set(["PXSTORY1405", "PXSTORY1408", "PXSTORY1409"]);

/** The Story (absolute path) whose save IDs would fix this problem, or null. */
export function idsFixTarget(record: CliRecord & {file?: string}): string | null {
  if (!unsyncedIdCodes.has(record.code ?? "")) return null;
  const root = useProject.getState().root;
  const path = record.file ?? record.span?.path ?? (typeof record.path === "string" ? record.path : undefined);
  if (!root || !path || !path.endsWith(".pxstory")) return null;
  return /^[A-Za-z]:|^\//u.test(path) ? path : useProject.getState().abs(path);
}

/** Saves, brings the Story's save IDs in line with it (as every save does), and checks the project again. */
export async function syncIdsFor(path: string): Promise<void> {
  const root = useProject.getState().root;
  if (!root) return;
  await useProject.getState().saveAll();
  await syncStoryIds(root, path);
  await useProject.getState().validate();
}

/** "Sync IDs" for a problem that it fixes; nothing for any other problem. */
export function DiagnosticFix({record, className}: {record: CliRecord & {file?: string}; className?: string}) {
  const t = useT(common);
  const [busy, setBusy] = useState(false);
  const target = idsFixTarget(record);
  if (!target) return null;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={(event) => {
        event.stopPropagation();
        setBusy(true);
        void syncIdsFor(target)
          .then(() => toast(t("diag.synced")), (error: unknown) => showError(t("diag.syncFailed", {message: errorText(error)}), error))
          .finally(() => setBusy(false));
      }}
      className={cn("inline-flex h-5 items-center gap-1 rounded-[5px] bg-white/[0.06] px-1.5 text-sm text-foreground/90 transition-colors hover:bg-white/[0.11] disabled:opacity-60", className)}
    >
      {busy ? <Loader2 className="size-3 animate-spin" /> : <Wrench className="size-3" strokeWidth={1.75} />}
      {t("diag.syncIds")}
    </button>
  );
}

/** Replaces the wrong name on the problem's line with the suggested one (with undo). */
export async function applyReplacement(record: CliRecord & {file?: string; line?: number}, replacement: Replacement): Promise<boolean> {
  const file = record.file;
  const line = record.line;
  if (!file || !line) return false;
  const store = useProject.getState();
  const text = await store.loadText(file);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/u);
  const next = lines[line - 1] === undefined ? null : replaceInLine(lines[line - 1]!, replacement);
  if (next === null) return false;
  lines[line - 1] = next;
  return writeWithHistory(file, lines.join(eol));
}

const actionClass = "inline-flex h-6 items-center gap-1 rounded-[5px] bg-white/[0.07] px-2 text-sm text-foreground/90 transition-colors hover:bg-white/[0.12]";

/** The one-click fixes a problem's own text allows: "change to …" for a "did you mean", a picker for a missing file. */
export function DiagnosticActions({record, className}: {record: CliRecord & {file?: string; line?: number}; className?: string}) {
  const t = useT(common);
  useLocale((state) => state.locale);
  const replacement = suggestedReplacement(record);
  const category = missingAssetCategory(record);
  if (!replacement && !category) return null;
  return (
    <div className={cn("flex flex-wrap gap-1.5", className)}>
      {replacement && (
        <button
          type="button"
          className={actionClass}
          onClick={(event) => {
            event.stopPropagation();
            void applyReplacement(record, replacement).then((done) => (done ? toast(t("diag.replaced", {name: replacement.to})) : toast(t("diag.replaceFailed"))));
          }}
        >
          <Wrench className="size-3" strokeWidth={1.75} />{t("diag.replaceWith", {name: replacement.to})}
        </button>
      )}
      {category && record.file?.endsWith(".pxstory") && record.line && (
        <button
          type="button"
          className={actionClass}
          onClick={(event) => {
            event.stopPropagation();
            useNav.getState().show({workspace: "story", path: record.file, line: record.line, edit: true});
          }}
        >
          <ImagePlus className="size-3" strokeWidth={1.75} />{t(category === "bg" || category === "sprite" ? "diag.pickImage" : "diag.pickFile")}
        </button>
      )}
    </div>
  );
}
