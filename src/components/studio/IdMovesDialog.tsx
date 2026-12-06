import {useState} from "react";
import {create} from "zustand";
import {toast} from "sonner";
import {AlertTriangle, ArrowRight, Loader2} from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {t as translate, useLocale, useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {useNav} from "@/lib/nav";
import {useProject, type Diagnostic} from "@/lib/project/store";
import {writeWithHistory} from "@/lib/project/history";
import {sceneTitleOf} from "@/lib/project/scene-title";
import {useIds} from "@/lib/ship/ids";
import {choicesFor, idMoveOutcome, issueKey, planOf, type IdChoice, type IdLineIssue, type IdsRecord} from "@/lib/ship/id-moves";
import {removeIdLines} from "@/lib/story/id-lines";
import {cn} from "@/lib/utils";
import {displayDiagnostic} from "@/lib/project/diagnostic-display";

// "移到存檔 ID 檔", the one-click fix for an `[id]` line (PXSTORY1419): the
// engine's `prismatix ids --write` moves every `[id]` line into the save ID
// file beside its Story. When a line cannot move, nothing is written and
// this dialog lists each such line in plain words with what helps
// (lib/ship/id-moves.ts reads the engine's per-line results):
// - the line already has a save position old saves use: keep it (the `[id]`
//   line goes) or use the name (`--replace-ids`, after a one-line warning);
// - the name is another line's: delete the marker, or rename it in the Story;
// - the save ID file is behind the Story and a problem elsewhere stops the
//   line being found: that problem, named, and a way to go to it.

interface IdMovesState {
  issues: IdLineIssue[];
  others: IdsRecord[];
  choices: Map<string, IdChoice>;
  open: boolean;
  setChoice(issue: IdLineIssue, choice: IdChoice): void;
  close(): void;
}

export const useIdMoves = create<IdMovesState>((set) => ({
  issues: [],
  others: [],
  choices: new Map(),
  open: false,
  setChoice(issue, choice) {
    set((state) => ({choices: new Map(state.choices).set(issueKey(issue), choice)}));
  },
  close() {
    set({open: false});
  },
}));

type CommonKey = typeof common extends {zh: infer Z} ? keyof Z & string : never;
const tc = (key: CommonKey, values?: Record<string, string | number>) => translate(common, key, values);
/** A problem's first line and its advice, in the author's language (lib/project/diagnostic-display.ts). */
const shown = (record: IdsRecord) => displayDiagnostic(record, useLocale.getState().locale);

/**
 * Runs `ids --write` (with `--replace-ids` when asked) and says what came of
 * it: how many save positions moved, or the dialog with the lines that did
 * not. Throws only for a failure that names no line (the caller shows it).
 */
export async function runIdMove(options: {replace?: boolean} = {}): Promise<void> {
  const result = await useIds.getState().assign(options);
  if (result.paused) return;
  const outcome = idMoveOutcome(result.code ?? (result.ok ? 0 : 1), result.value, result.diagnostics as IdsRecord[]);
  if (outcome.ok) {
    // The lines stay while the dialog fades out; the next failure replaces them.
    useIdMoves.setState({open: false, choices: new Map()});
    await useProject.getState().validate();
    toast(outcome.moved > 0 ? tc("diag.idsMoved", {count: outcome.moved}) : tc("diag.idsNoneMoved"));
    return;
  }
  if (outcome.issues.length === 0) {
    throw new Error(outcome.others[0]?.message ?? result.diagnostics.find((record) => record.severity === "error")?.message ?? tc("diag.moveIdsFailed"));
  }
  // Choices made for lines still listed stay; the rest are new.
  const kept = useIdMoves.getState().choices;
  const choices = new Map([...kept].filter(([key]) => outcome.issues.some((issue) => issueKey(issue) === key && choicesFor(issue).length > 0)));
  useIdMoves.setState({open: true, issues: outcome.issues, others: outcome.others, choices});
}

/** Deletes the `[id]` lines chosen to go (through the edit guard, one undo step per Story), then moves again. */
async function applyChoices(): Promise<void> {
  const {issues, choices} = useIdMoves.getState();
  const plan = planOf(issues, choices);
  if (!plan) return;
  const store = useProject.getState();
  for (const [path, lines] of plan.deletes) {
    const file = store.abs(path);
    const text = await store.loadText(file);
    const removed = removeIdLines(text, lines);
    if ("refused" in removed) {
      toast.error(tc("ids.move.removeFailed", {line: removed.line}));
      return;
    }
    writeWithHistory(file, removed.text);
  }
  await runIdMove({replace: plan.replace});
}

const samePath = (a: string | undefined, b: string) => !!a && a.replaceAll("\\", "/").toLowerCase() === b.replaceAll("\\", "/").toLowerCase();

/** The problem the project check reports on `line` of `file`, worded; else the engine's text. */
function blockingProblem(file: string, line: number, fallback: string): string {
  const record = useProject.getState().diagnostics.find((item: Diagnostic) => item.severity === "error" && item.line === line && samePath(item.file, file));
  return record ? shown(record).headline : fallback;
}

function goTo(file: string, line: number) {
  useIdMoves.getState().close();
  useNav.getState().show({workspace: "story", path: file, line});
}

function IssueRow({issue}: {issue: IdLineIssue}) {
  const t = useT(common);
  const choice = useIdMoves((state) => state.choices.get(issueKey(issue)));
  const scenes = useProject((state) => state.scenes);
  const abs = useProject((state) => state.abs);
  const file = abs(issue.path);
  const scene = scenes.find((item) => samePath(item.path, file));
  const record = issue.records.find((item) => item.code === {taken: "PXSTORY1422", nameTaken: "PXSTORY1423", unplaced: "PXSTORY1424"}[issue.kind]) ?? issue.records[0]!;
  const option = (value: IdChoice, label: string) => (
    <button
      key={value}
      type="button"
      aria-pressed={choice === value}
      onClick={() => useIdMoves.getState().setChoice(issue, value)}
      className={cn("min-h-8 rounded-md border px-2.5 py-1 text-left text-sm transition-colors",
        choice === value ? "border-blue bg-blue/[0.2] font-medium text-foreground" : "border-white/10 text-foreground/90 hover:bg-white/[0.06]")}
    >
      {label}
    </button>
  );
  return (
    <li className="space-y-1.5 rounded-lg border border-white/[0.08] p-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-medium text-foreground">
          {t("ids.move.where", {scene: scene ? sceneTitleOf(scene) : issue.path.split("/").pop() ?? issue.path, line: issue.line})}
        </p>
        {issue.kind !== "unplaced" && (
          <button type="button" onClick={() => goTo(file, issue.line)} className="inline-flex shrink-0 items-center gap-1 text-sm text-blue hover:underline">
            <ArrowRight className="size-3.5" strokeWidth={1.75} />{issue.kind === "nameTaken" ? t("ids.move.rename") : t("ids.move.goLine")}
          </button>
        )}
      </div>
      <p className="text-sm text-foreground/90">{shown(record).headline}</p>
      {issue.kind === "unplaced" ? (
        <>
          {issue.blocking && <p className="text-sm text-muted-foreground">{t("ids.move.blocking", {line: issue.blocking.line, problem: blockingProblem(file, issue.blocking.line, issue.blocking.message)})}</p>}
          <button type="button" onClick={() => goTo(file, issue.blocking?.line ?? issue.line)} className="inline-flex items-center gap-1 text-sm text-blue hover:underline">
            <ArrowRight className="size-3.5" strokeWidth={1.75} />{t("ids.move.goFix", {line: issue.blocking?.line ?? issue.line})}
          </button>
        </>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {choicesFor(issue).map((value) => option(value, value === "use" ? t("ids.move.use") : issue.kind === "taken" ? t("ids.move.keep") : t("ids.move.deleteMarker")))}
        </div>
      )}
      {choice === "use" && (
        <p className="flex items-start gap-1.5 text-sm text-warning"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={2} />{t("ids.move.useWarning")}</p>
      )}
    </li>
  );
}

/** The lines `ids --write` could not move, and what to do with each (mounted once, in App). */
export function IdMovesDialog() {
  const t = useT(common);
  useLocale((state) => state.locale);
  const {open, issues, others, choices} = useIdMoves();
  const [busy, setBusy] = useState(false);
  const plan = planOf(issues, choices);
  const ready = !!plan && (plan.deletes.size > 0 || plan.replace);
  const apply = async () => {
    setBusy(true);
    try {
      await applyChoices();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && !busy && useIdMoves.getState().close()}>
      <AlertDialogContent className="glass-strong max-w-lg border-white/10 bg-popover">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("ids.move.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("ids.move.body")}</AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="max-h-[50vh] space-y-2 overflow-y-auto">
          {issues.map((issue) => <IssueRow key={issueKey(issue)} issue={issue} />)}
        </ul>
        {others.length > 0 && (
          <details className="text-sm text-muted-foreground">
            <summary className="cursor-pointer select-none">{t("ids.move.others", {count: others.length})}</summary>
            <ul className="mt-1 space-y-1">
              {others.map((record, at) => (
                <li key={at}>
                  <span className="text-foreground/90">{shown(record).headline}</span>
                  {shown(record).hint && <span className="block">{shown(record).hint}</span>}
                </li>
              ))}
            </ul>
          </details>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t("ids.move.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={!ready || busy}
            onClick={(event) => {
              event.preventDefault();
              void apply();
            }}
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {t("ids.move.apply")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
