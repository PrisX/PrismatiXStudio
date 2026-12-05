import {useEffect, useRef, useState} from "react";
import {ChevronRight, Cpu, ShieldQuestion} from "lucide-react";
import {showError, errorText} from "@/components/studio/error-toast";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {basename, useProject} from "@/lib/project/store";
import {chooseEngine, restrictProject, trustProject, useTrustUi, type ProjectEngine} from "@/lib/project/trust";
import {useQuestionTurn} from "@/lib/onboarding";
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {Button} from "@/components/ui/button";

// Every project not created by this Studio and not trusted before is asked
// about once when it opens (lib/project/trust.ts). The safe answer comes
// first and is what Esc does: the project opens restricted and none of its
// code runs. The name comes from the project's own manifest and could say
// anything, so the folder is shown under it. Trusting a project with its own
// engine then asks which engine to use; Esc there picks the Studio's.

/** `text` shortened in the middle to about `max` characters, so both ends of a path stay readable. */
export function middleTruncate(text: string, max = 60): string {
  if (text.length <= max) return text;
  const keep = max - 1;
  const head = Math.ceil(keep / 2);
  return `${text.slice(0, head)}…${text.slice(text.length - (keep - head))}`;
}

export function TrustPrompt() {
  const t = useT(appBasics);
  const wantsTrust = useProject((state) => state.codeTrust === "ask" && !state.loading);
  // One question at a time, in the launch queue (lib/onboarding.ts): nothing shows over it.
  const asking = useQuestionTurn("trust", wantsTrust) && wantsTrust;
  const root = useProject((state) => state.root);
  const name = useProject((state) => state.manifest?.name ?? (state.root ? basename(state.root) : ""));
  const engineQuestion = useTrustUi((state) => state.engineQuestion);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const safe = useRef<HTMLButtonElement>(null);
  const studioEngine = useRef<HTMLButtonElement>(null);
  const wantsEngine = engineQuestion !== null && engineQuestion === root;
  const engineOpen = useQuestionTurn("engineChoice", wantsEngine) && wantsEngine;
  // The engine question opens as the trust question closes, and that one hands focus back to the page when it
  // goes: take it once it has gone, so the keyboard is in the question that is on screen.
  useEffect(() => {
    if (!engineOpen) return;
    const take = () => {
      const button = studioEngine.current;
      if (button && !button.closest("[role=alertdialog]")?.contains(document.activeElement)) button.focus();
    };
    const timers = [0, 120, 300, 500].map((delay) => window.setTimeout(take, delay));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [engineOpen]);

  const trust = async () => {
    if (!root) return;
    setBusy(true);
    try {
      await trustProject(root);
    } catch (error) {
      showError(t("restricted.cantTrust"), error);
    } finally {
      setBusy(false);
    }
  };

  const engine = async (choice: ProjectEngine) => {
    if (!engineQuestion) return;
    setBusy(true);
    try {
      await chooseEngine(engineQuestion, choice);
    } catch (error) {
      showError(t("trust.saveFailed", {message: errorText(error)}), error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <AlertDialog open={asking} onOpenChange={(open) => !open && !busy && restrictProject()}>
        <AlertDialogContent
          className="glass-strong max-w-md border-white/10 bg-popover"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            safe.current?.focus();
          }}
          // Esc is the safe answer (Radix closes on Esc; onOpenChange restricts).
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <ShieldQuestion className="size-4.5 shrink-0 text-warning" strokeWidth={1.75} />
              {t("trust.title")}
            </AlertDialogTitle>
            <div className="min-w-0 space-y-0.5 text-left">
              <p className="truncate text-sm font-medium text-foreground">{name}</p>
              {root && <p className="selectable font-mono text-xs text-muted-foreground" title={root}>{middleTruncate(root)}</p>}
            </div>
            <AlertDialogDescription>{t("trust.body")}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="text-sm">
            <button
              type="button"
              aria-expanded={more}
              onClick={() => setMore((value) => !value)}
              className="flex items-center gap-1 rounded px-1 py-0.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <ChevronRight className={cn("size-3.5 transition-transform", more && "rotate-90")} strokeWidth={1.75} />
              {t("trust.more")}
            </button>
            {more && <p className="mt-1.5 pl-5 text-sm leading-relaxed text-muted-foreground">{t("trust.details")}</p>}
          </div>
          <AlertDialogFooter>
            <Button variant="ghost" disabled={busy} onClick={() => void trust()}>{t("trust.trust")}</Button>
            <Button ref={safe} disabled={busy} onClick={() => restrictProject()}>{t("trust.restricted")}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={engineOpen} onOpenChange={(open) => !open && !busy && void engine("bundled")}>
        <AlertDialogContent
          className="glass-strong max-w-sm border-white/10 bg-popover"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            studioEngine.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Cpu className="size-4.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              {t("engine.title")}
            </AlertDialogTitle>
            <AlertDialogDescription>{t("engine.body", {name})}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="ghost" disabled={busy} onClick={() => void engine("project")}>{t("engine.project")}</Button>
            <Button ref={studioEngine} disabled={busy} onClick={() => void engine("bundled")}>{t("engine.bundled")}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
