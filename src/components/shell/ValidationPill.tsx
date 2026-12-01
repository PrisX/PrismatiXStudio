import {AlertTriangle, CheckCircle2, CircleX, Loader2, RefreshCw, ShieldAlert} from "lucide-react";
import {appBasics} from "@/lib/i18n/messages/app";
import {askTrust} from "@/lib/project/trust";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {useProject, type Diagnostic} from "@/lib/project/store";
import {useNav} from "@/lib/nav";
import {checkProject} from "@/lib/engine-missing";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {ShortcutKeys} from "@/components/studio/primitives";
import {VirtualList} from "@/components/studio/virtual-list";
import {DiagnosticFix, DiagnosticHintLine, diagnosticHeadline, diagnosticTitle} from "@/components/studio/diagnostic-text";

export function revealDiagnostic(diagnostic: Diagnostic) {
  if (!diagnostic.file) return;
  const nav = useNav.getState();
  if (diagnostic.file.endsWith(".pxstory")) nav.show({workspace: "story", path: diagnostic.file, line: diagnostic.line});
  else if (diagnostic.file.endsWith(".tsx")) nav.show({workspace: "screens", path: diagnostic.file, line: diagnostic.line});
  else if (diagnostic.file.endsWith(".pxcharacter")) nav.show({workspace: "cast", path: diagnostic.file});
  // Extension scripts (an error the game reported at its TypeScript line).
  else if (/\.[cm]?[jt]s$/u.test(diagnostic.file)) nav.show({workspace: "extensions", path: diagnostic.file, line: diagnostic.line});
  else nav.show({workspace: "project", path: diagnostic.file, line: diagnostic.line});
}

export function DiagnosticRow({diagnostic, onSelect}: {diagnostic: Diagnostic; onSelect?: () => void}) {
  const rel = useProject((state) => state.rel);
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
          <span className="block text-xs leading-snug text-foreground">{diagnosticHeadline(diagnostic)}</span>
          <DiagnosticHintLine record={diagnostic} />
          <span className="mt-0.5 block truncate font-mono text-2xs text-faint-foreground">
            {diagnostic.code}
            {diagnostic.file && ` · ${rel(diagnostic.file)}${diagnostic.line ? `:${diagnostic.line}` : ""}`}
          </span>
        </span>
      </button>
      <DiagnosticFix record={diagnostic} className="mb-1.5 ml-[30px]" />
    </div>
  );
}

export function ValidationPill() {
  const t = useT(common);
  const validation = useProject((state) => state.validation);
  const diagnostics = useProject((state) => state.diagnostics);
  const errors = diagnostics.filter((item) => item.severity === "error").length;
  const warnings = diagnostics.length - errors;
  const running = validation.state === "running";
  const ta = useT(appBasics);
  // Not trusted: nothing is checked, and the panel says so rather than "no problems".
  const paused = useProject((state) => state.codeTrust === "restricted" || state.codeTrust === "ask");

  const icon = paused ? <ShieldAlert className="size-3.5 text-warning" />
    : running ? <Loader2 className="size-3.5 animate-spin" />
    : validation.state === "failed" ? <CircleX className="size-3.5 text-danger" />
    : errors > 0 ? <CircleX className="size-3.5 text-danger" />
    : warnings > 0 ? <AlertTriangle className="size-3.5 text-warning" />
    : validation.state === "done" ? <CheckCircle2 className="size-3.5 text-success" />
    : <RefreshCw className="size-3.5" />;

  const label = paused ? ta("restricted.pill")
    : running ? t("status.validating")
    : validation.state === "failed" ? t("status.checkFailed")
    : validation.state === "idle" ? t("status.notChecked")
    : errors + warnings === 0 ? t("status.valid")
    : `${errors > 0 ? errors : warnings}`;

  return (
    <Popover>
      <PopoverTrigger
        data-tour="validation"
        className={cn(
          "flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground",
        )}
      >
        {icon}
        <span className="tabular-nums">{label}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[420px] p-0">
        <div className="hairline-b flex h-10 items-center gap-2 px-3">
          <span className="text-xs font-medium">{validation.state === "done" ? t("status.problems", {errors, warnings}) : label}</span>
          <button
            type="button"
            onClick={() => void checkProject()}
            disabled={running}
            className="ml-auto flex h-6 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:bg-white/[0.07] hover:text-foreground disabled:opacity-50"
          >
            <RefreshCw className={cn("size-3", running && "animate-spin")} />
            {t("action.validate")}
            <ShortcutKeys shortcut="mod+shift+b" />
          </button>
        </div>
        {paused ? (
          <div className="flex flex-col items-center gap-2 px-3 py-6 text-center">
            <p className="text-sm text-muted-foreground">{ta("restricted.problems")}</p>
            <button type="button" onClick={() => askTrust()} className="rounded-md border border-edge-strong px-2.5 py-1 text-xs text-foreground hover:bg-white/[0.06]">
              {ta("restricted.trust")}
            </button>
          </div>
        ) : diagnostics.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-muted-foreground">{validation.state === "done" ? t("status.valid") : t("status.notChecked")}</p>
        ) : (
          // A ported project can report thousands: only the rows on screen are drawn.
          <VirtualList
            className="max-h-96 overflow-y-auto p-1"
            count={diagnostics.length}
            estimateSize={() => 48}
            renderRow={(index) => <DiagnosticRow diagnostic={diagnostics[index]!} />}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}
