import {useState} from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {toast} from "sonner";
import {FilePlus2, ImagePlus, Loader2, ScrollText, Settings2, Type, Wrench} from "lucide-react";
import {missingAssetCategory, replaceInLine, suggestedReplacement, type Replacement} from "@/lib/project/diagnostic-fixes";
import {writeWithHistory} from "@/lib/project/history";
import {useNav} from "@/lib/nav";
import {cn} from "@/lib/utils";
import {t as translate, useLocale, useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import type {CliRecord} from "@/lib/host/bridge";
import {syncStoryIds, useProject} from "@/lib/project/store";
import {runtimeFromOtherBuild, wordDiagnostic, type DiagnosticRecord, type Worded} from "@/lib/project/diagnostic-wording";
import {addLanguageFonts} from "@/lib/project/language-fonts";
import {addLicensesButton} from "@/lib/screens/licenses-route";
import {addLicenceFile} from "@/lib/ship/add-licence";
import {licenceTarget} from "@/lib/ship/licence-files";
import {screens as screensMessages} from "@/lib/i18n/messages/screens";
import {useEngineMissing} from "@/lib/engine-missing";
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

/** The one-click fix the Studio offers for a problem, or null (lib/project/diagnostic-wording.ts words them). */
type CommonKey = typeof common extends {zh: infer Z} ? keyof Z & string : never;

export type FixKind = "syncIds" | "addFonts" | "addLicenses" | "addLicence" | "engineSettings";

export function fixKindOf(record: CliRecord & {file?: string}): FixKind | null {
  if (idsFixTarget(record)) return "syncIds";
  const hint = typeof record.hint === "string" ? record.hint : "";
  // Missing characters the language's own stock font has (the engine's hint names prismatix add fonts).
  if (record.code === "PXCLI1060" && /prismatix add fonts/u.test(hint)) return "addFonts";
  if (record.code === "PXCLI1229") return "addLicenses";
  // A font or a native extension released without its licence: pick the file, the Studio puts it where the engine looks.
  if (licenceTarget(record)) return "addLicence";
  if (record.code === "PXCLI1204" && runtimeFromOtherBuild(`${hint} ${typeof record.details === "string" ? record.details : ""}`)) return "engineSettings";
  return null;
}

async function runFix(kind: FixKind, record: CliRecord & {file?: string}): Promise<void> {
  const t = (key: CommonKey, values?: Record<string, string | number>) => translate(common, key, values);
  if (kind === "syncIds") {
    await syncIdsFor(idsFixTarget(record)!);
    toast(t("diag.synced"));
  } else if (kind === "addFonts") {
    if ((await addLanguageFonts()).ok) await useProject.getState().validate();
  } else if (kind === "addLicence") {
    const written = await addLicenceFile(record, t("diag.addLicence"), (stem) => t("diag.licenceAssetName", {name: stem}));
    if (written) toast(t("diag.licenceAdded", {path: written}));
  } else if (kind === "addLicenses") {
    const fixed = await addLicensesButton("screens", t("diag.addLicenses"));
    if (fixed.done === "added") {
      toast(t("diag.licensesAdded", {screen: translate(screensMessages, `stock.${fixed.route}` as "stock.title")}));
      useNav.getState().show({workspace: "screens", path: fixed.path});
    } else if (fixed.done === "open") {
      toast(t("diag.licensesOpen"));
      useNav.getState().show({workspace: "screens", path: fixed.path});
    } else {
      useNav.getState().show({workspace: "screens"});
    }
  } else {
    useEngineMissing.getState().setOpen(true);
  }
}

const fixIcons = {syncIds: Wrench, addFonts: Type, addLicenses: ScrollText, addLicence: FilePlus2, engineSettings: Settings2} as const;

/** The fix for a problem the Studio can fix itself (sync save IDs, add a font, add a Licenses button, engine settings); nothing for any other. */
export function DiagnosticFix({record, className}: {record: CliRecord & {file?: string}; className?: string}) {
  const t = useT(common);
  const [busy, setBusy] = useState(false);
  const kind = fixKindOf(record);
  if (!kind) return null;
  const Icon = fixIcons[kind];
  const label = {syncIds: t("diag.syncIds"), addFonts: t("diag.addFonts"), addLicenses: t("diag.addLicenses"), addLicence: t("diag.addLicence"), engineSettings: t("diag.engineSettings")}[kind];
  return (
    <button
      type="button"
      disabled={busy}
      onClick={(event) => {
        event.stopPropagation();
        setBusy(true);
        void runFix(kind, record)
          .catch((error: unknown) => showError(kind === "syncIds" ? t("diag.syncFailed", {message: errorText(error)}) : errorText(error), error))
          .finally(() => setBusy(false));
      }}
      className={cn("inline-flex h-5 items-center gap-1 rounded-[5px] bg-white/[0.06] px-1.5 text-sm text-foreground/90 transition-colors hover:bg-white/[0.11] disabled:opacity-60", className)}
    >
      {busy ? <Loader2 className="size-3 animate-spin" /> : <Icon className="size-3" strokeWidth={1.75} />}
      {label}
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
