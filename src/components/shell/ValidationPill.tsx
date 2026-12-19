import {AlertTriangle, CheckCircle2, CircleX, Loader2, RefreshCw, ShieldAlert} from "lucide-react";
import {appBasics} from "@/lib/i18n/messages/app";
import {checksHeld, shownDiagnostics} from "@/lib/project/trust";
import {useEngineMatch} from "@/lib/engine-match";
import {PausedState} from "@/components/studio/paused-state";
import {cn} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {screens as screenWords} from "@/lib/i18n/messages/screens";
import {diagnosticLocation} from "@/lib/project/diagnostic-location";
import {slotLocale} from "@/lib/screens/ui-slots";
import {common} from "@/lib/i18n/messages/common";
import {useProject, type Diagnostic} from "@/lib/project/store";
import {useNav} from "@/lib/nav";
import {diagnosticElement, isScreenFile} from "@/lib/screens/diagnostic-element";
import {checkProject} from "@/lib/engine-missing";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {ShortcutKeys} from "@/components/studio/primitives";
import {VirtualList} from "@/components/studio/virtual-list";
import {DiagnosticActions, DiagnosticDetails, DiagnosticFix, DiagnosticHintLine, diagnosticHeadline, diagnosticTitle} from "@/components/studio/diagnostic-text";
import {foldProblems, type GroupedDiagnostic} from "@/lib/project/problem-fold";
import {diagnostics as diagnosticWords} from "@/lib/i18n/messages/diagnostics";
import {useShipFailure} from "@/lib/ship/failure";
import {useMemo, useState} from "react";
import {create} from "zustand";

/** Whether the title bar's Problems list is open; other places open it ("Open Problems" after a failed export). */
export const useProblemsPopover = create<{open: boolean}>(() => ({open: false}));

/** Warnings about a language's translation open where languages are translated. */
const translationCodes = new Set(["PXCLI1706", "PXCLI1710", "PXPLAYER5034"]);

export function revealDiagnostic(diagnostic: Diagnostic) {
  const nav = useNav.getState();
  if (translationCodes.has(diagnostic.code ?? "")) {
    nav.show({workspace: "translate", label: /^(\S+): \d+ of /u.exec(diagnostic.message ?? "")?.[1]});
    return;
  }
  if (!diagnostic.file) return;
  if (diagnostic.file.endsWith(".pxstory")) nav.show({workspace: "story", path: diagnostic.file, line: diagnostic.line});
  // A screen's TSX, or the document compiled from it: at its line, else at the element the finding names.
  else if (isScreenFile(diagnostic.file)) nav.show({workspace: "screens", path: diagnostic.file, line: diagnostic.line, element: diagnosticElement(diagnostic)});
  else if (diagnostic.file.endsWith(".pxcharacter")) nav.show({workspace: "cast", path: diagnostic.file});
  // Extension scripts (an error the game reported at its TypeScript line).
  else if (/\.[cm]?[jt]s$/u.test(diagnostic.file)) nav.show({workspace: "extensions", path: diagnostic.file, line: diagnostic.line});
  else nav.show({workspace: "project", path: diagnostic.file, line: diagnostic.line});
}

/** The languages a grouped PXCLI1710 row stands for, with how many lines each lacks: `ja 40 · fr 120`. */
function languageCounts(group: readonly Diagnostic[]): string {
  return group.map((item) => {
    const m = /^(\S+): (\d+) of (\d+) /u.exec(item.message ?? "");
    return m ? `${m[1]} ${m[2]}` : "";
  }).filter(Boolean).join(" · ");
}

function GroupedRow({diagnostic, onSelect}: {diagnostic: GroupedDiagnostic & {group: readonly Diagnostic[]}; onSelect?: () => void}) {
  const t = useT(diagnosticWords);
  return (
    <div className="rounded-md hover:bg-white/[0.06]">
      <button
        type="button"
        title={diagnostic.code}
        onClick={() => {
          revealDiagnostic(diagnostic);
          onSelect?.();
        }}
        className="flex w-full items-start gap-2 px-2 py-1.5 text-left"
      >
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm leading-snug text-foreground">{t("l10n.untranslatedGroup", {count: diagnostic.group.length})}</span>
          <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{t("l10n.untranslatedHint")}</span>
          <span className="mt-0.5 block truncate font-mono text-meta text-faint-foreground">{languageCounts(diagnostic.group)}</span>
        </span>
      </button>
    </div>
  );
}

/** Where a problem is in the author's words (scene, screen, place, character and line); the path is for the hover. */
function useLocationOf(diagnostic: Diagnostic): string | null {
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const scenes = useProject((state) => state.scenes);
  const characters = useProject((state) => state.characters);
  const locale = useLocale((state) => state.locale);
  const t = useT(diagnosticWords);
  const ts = useT(screenWords);
  if (!root) return null;
  return diagnosticLocation(diagnostic, {
    root, manifest, scenes, characters, locale: slotLocale(locale),
    stockScreen: (route) => {
      const key = `stock.${route}` as "stock.title";
      const name = ts(key);
      return name === key ? undefined : name;
    },
    words: {line: (line) => t("location.line", {line}), project: t("location.project")},
  });
}

export function DiagnosticRow({diagnostic, onSelect}: {diagnostic: GroupedDiagnostic; onSelect?: () => void}) {
  const rel = useProject((state) => state.rel);
  const location = useLocationOf(diagnostic);
  if (diagnostic.group && diagnostic.group.length > 1) return <GroupedRow diagnostic={diagnostic as GroupedDiagnostic & {group: readonly Diagnostic[]}} onSelect={onSelect} />;
  const error = diagnostic.severity === "error";
  return (
    <div className="rounded-md hover:bg-white/[0.06]">
      <button
        type="button"
        title={diagnosticTitle(diagnostic)}
        onClick={() => {
          revealDiagnostic(diagnostic);
          onSelect?.();
        }}
        className="flex w-full items-start gap-2 px-2 py-1.5 text-left"
      >
        {error ? <CircleX className="mt-0.5 size-3.5 shrink-0 text-danger" /> : <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />}
        <span className="min-w-0 flex-1">
          <span className="block text-sm leading-snug text-foreground">{diagnosticHeadline(diagnostic)}</span>
          <DiagnosticHintLine record={diagnostic} />
          <span className="mt-0.5 block truncate text-meta text-faint-foreground"
            title={[diagnostic.file ? `${rel(diagnostic.file)}${diagnostic.line ? `:${diagnostic.line}` : ""}` : "", diagnostic.code].filter(Boolean).join(" · ")}>
            {location ?? diagnostic.code}
          </span>
        </span>
      </button>
      <DiagnosticDetails record={diagnostic} className="mb-1.5 ml-[1.875rem]" />
      <DiagnosticFix record={diagnostic} className="mb-1.5 ml-[1.875rem]" />
      <DiagnosticActions record={diagnostic} className="mb-1.5 ml-[1.875rem]" />
    </div>
  );
}

export function ValidationPill() {
  const t = useT(common);
  const validation = useProject((state) => state.validation);
  // Not trusted: nothing is checked, and the panel says so rather than "no problems" - and shows no count from before.
  // An engine other than the one the Studio was built for holds checks the same way (lib/engine-match.ts).
  useEngineMatch((state) => state.status);
  const paused = useProject((state) => checksHeld(state));
  const all = useProject((state) => shownDiagnostics(state));
  // The same count and order as the Story editor's badge (lib/project/problem-fold.ts).
  const fold = useMemo(() => foldProblems(all), [all]);
  const [unfolded, setUnfolded] = useState(false);
  const diagnostics = unfolded ? [...fold.lead, ...fold.followers] : fold.lead;
  const errors = fold.lead.filter((item) => item.severity === "error").length;
  const warnings = fold.lead.length - errors;
  // Ship's last export failed: the title bar must not say there are no problems.
  const shipFailed = useShipFailure((state) => state.failed);
  const running = validation.state === "running" && !paused;
  const ta = useT(appBasics);
  const open = useProblemsPopover((state) => state.open);

  const icon = paused ? <ShieldAlert className="size-3.5 text-warning" />
    : running ? <Loader2 className="size-3.5 animate-spin" />
    : validation.state === "failed" ? <CircleX className="size-3.5 text-danger" />
    : errors > 0 || shipFailed ? <CircleX className="size-3.5 text-danger" />
    : warnings > 0 ? <AlertTriangle className="size-3.5 text-warning" />
    : validation.state === "done" ? <CheckCircle2 className="size-3.5 text-success" />
    : <RefreshCw className="size-3.5" />;

  const label = paused ? ta("restricted.pill")
    : running ? t("status.validating")
    : validation.state === "failed" ? t("status.checkFailed")
    : validation.state === "idle" ? t("status.notChecked")
    : errors + warnings === 0 ? (shipFailed ? t("status.exportFailed") : t("status.valid"))
    : `${errors + warnings}`;

  return (
    <Popover open={open} onOpenChange={(next) => useProblemsPopover.setState({open: next})}>
      <PopoverTrigger
        data-tour="validation"
        className={cn(
          "flex h-7 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground",
        )}
      >
        {icon}
        <span className="tabular-nums">{label}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[26.25rem] p-0">
        <div className="hairline-b flex h-10 items-center gap-2 px-3">
          <span className="text-sm font-medium">{validation.state === "done" && !paused ? t("status.problems", {errors, warnings}) : label}</span>
          {/* Paused: the one action is "Trust this project", below. */}
          {!paused && (
            <button
              type="button"
              onClick={() => void checkProject()}
              disabled={running}
              className="ml-auto flex h-6 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-white/[0.07] hover:text-foreground disabled:opacity-50"
            >
              <RefreshCw className={cn("size-3", running && "animate-spin")} />
              {t("action.validate")}
              <ShortcutKeys shortcut="mod+shift+b" />
            </button>
          )}
        </div>
        {paused ? (
          <PausedState />
        ) : diagnostics.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">{validation.state === "done" ? t("status.valid") : t("status.notChecked")}</p>
        ) : (
          <>
            {/* A ported project can report thousands: only the rows on screen are drawn. */}
            <VirtualList
              className="max-h-96 overflow-y-auto p-1"
              count={diagnostics.length}
              estimateSize={() => 52}
              renderRow={(index) => <DiagnosticRow diagnostic={diagnostics[index]!} />}
            />
            {fold.followers.length > 0 && !unfolded && (
              <button type="button" onClick={() => setUnfolded(true)} className="hairline-t w-full px-3 py-2 text-left text-sm text-muted-foreground hover:bg-white/[0.04] hover:text-foreground">
                {t("status.folded", {count: fold.followers.length})}
              </button>
            )}
          </>
        )}
        {shipFailed && !paused && (
          <button type="button" onClick={() => useNav.getState().show({workspace: "ship"})} className="hairline-t flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-danger hover:bg-white/[0.04]">
            <CircleX className="size-3.5 shrink-0" />{t("status.exportFailedOpen")}
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
