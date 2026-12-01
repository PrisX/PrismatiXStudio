import {useState} from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {toast} from "sonner";
import {Loader2, Wrench} from "lucide-react";
import {cn} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import type {CliRecord} from "@/lib/host/bridge";
import {syncStoryIds, useProject} from "@/lib/project/store";
import {wordDiagnostic, type DiagnosticRecord, type Worded} from "@/lib/project/diagnostic-wording";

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

/** The advice under the message, when the problem carries some. */
export function diagnosticHint(record: DiagnosticRecord): string | undefined {
  const wording = wordingOf(record);
  if (wording) return wording.hint;
  const hint = record.hint;
  return typeof hint === "string" && hint.trim() !== "" ? hint.trim() : undefined;
}

/** The line to show first: what is wrong. */
export function diagnosticHeadline(record: DiagnosticRecord): string {
  const wording = wordingOf(record);
  if (wording) return wording.message;
  const hint = typeof record.hint === "string" && record.hint.trim() !== "" ? record.hint.trim() : undefined;
  return record.message || hint || record.code || "";
}

/** The hint on its own line under the message; nothing when the problem has none. */
export function DiagnosticHintLine({record, className}: {record: CliRecord; className?: string}) {
  // Rendered again when the language changes.
  useLocale((state) => state.locale);
  const hint = record.message ? diagnosticHint(record) : undefined;
  if (!hint) return null;
  return <span className={cn("mt-0.5 block text-xs leading-snug text-muted-foreground", className)}>{hint}</span>;
}

/** The full text behind hover: the hint and the details. */
export function diagnosticTitle(record: CliRecord): string | undefined {
  const details = wordingOf(record)?.details === null ? undefined : record.details;
  const parts = [record.message ? diagnosticHint(record) : undefined, typeof details === "string" ? details : undefined]
    .filter((part): part is string => !!part && part.trim() !== "");
  return parts.length > 0 ? parts.join("\n") : undefined;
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
      className={cn("inline-flex h-5 items-center gap-1 rounded-[5px] bg-white/[0.06] px-1.5 text-2xs text-foreground/90 transition-colors hover:bg-white/[0.11] disabled:opacity-60", className)}
    >
      {busy ? <Loader2 className="size-3 animate-spin" /> : <Wrench className="size-3" strokeWidth={1.75} />}
      {t("diag.syncIds")}
    </button>
  );
}
