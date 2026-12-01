import {useEffect} from "react";
import {Loader2} from "lucide-react";
import {toast} from "sonner";
import {t, useT} from "@/lib/i18n";
import {saving as messages} from "@/lib/i18n/messages/saving";
import {isTauri} from "@/lib/host/native";
import {basename, onSaveProblems, useProject} from "@/lib/project/store";
import {saveBeforeLeaving, setLeaveUi} from "@/lib/project/leave";
import {journalNow} from "@/lib/project/recovery";
import {runningWork, type WorkKind} from "@/lib/running-work";
import {askClose, questionSurfaceMounted, useCloseAsk} from "@/lib/close-questions";
import {useTasks} from "@/lib/ship/tasks";
import {usePlay} from "@/lib/play";
import {ConflictDialog, useConflictReview} from "@/components/studio/document-conflict";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

// Keeps edits from being lost: failed saves and files changed on disk show a
// toast that stays until they are dealt with, and closing the desktop window
// first saves everything (asking before it closes with edits that could not
// be saved).

const lockedFile = /\b(?:EPERM|EBUSY|EACCES)\b|operation not permitted|resource busy|permission denied/iu;

function showProblems({failed, conflicts}: {failed: string[]; conflicts: string[]}) {
  if (failed.length === 0) toast.dismiss("save-error");
  else {
    const documents = useProject.getState().documents;
    const reason = failed.map((path) => documents[path]?.error ?? "").find(Boolean) ?? "";
    toast.error(failed.length === 1 ? t(messages, "error.title", {name: basename(failed[0]!)}) : t(messages, "error.titleMany", {count: failed.length}), {
      id: "save-error",
      duration: Infinity,
      description: t(messages, lockedFile.test(reason) ? "error.locked" : "error.retrying"),
      action: {label: t(messages, "error.retry"), onClick: () => void useProject.getState().retrySaves()},
    });
  }
  if (conflicts.length === 0) toast.dismiss("save-conflict");
  else {
    toast.warning(conflicts.length === 1 ? t(messages, "conflict.title", {name: basename(conflicts[0]!)}) : t(messages, "conflict.titleMany", {count: conflicts.length}), {
      id: "save-conflict",
      duration: Infinity,
      description: t(messages, "conflict.body"),
      action: {label: t(messages, "conflict.review"), onClick: () => useConflictReview.getState().open(conflicts[0]!)},
    });
  }
}


/** Asks before closing with files that could not be saved; true closes anyway. */
function askToClose(unsaved: number): Promise<boolean> {
  // Nothing on screen can ask (the crash screen): the close goes ahead with
  // what could be saved, rather than waiting for an answer that can never come.
  return askClose({question: "unsaved", unsaved});
}

/** Asks once before closing over a build, a release or the running game; true goes ahead. */
function askToStop(running: WorkKind[]): Promise<boolean> {
  if (running.length === 0) return Promise.resolve(true);
  return askClose({question: "running", running});
}

function workRunningNow(): WorkKind[] {
  return runningWork(Object.values(useTasks.getState().tasks), usePlay.getState().status);
}

/** The close listener, registered once for the window's life (a crash screen still saves on Alt+F4). */
let closeGuard: Promise<() => void> | null = null;

/** The desktop window saves before it closes; the title bar's close, Alt+F4 and the taskbar all come here. */
function guardWindowClose(): Promise<() => void> | null {
  if (closeGuard || !isTauri()) return closeGuard;
  closeGuard = (async () => {
    const {getCurrentWindow} = await import("@tauri-apps/api/window");
    let closing = false;
    // Without preventDefault the window is destroyed once this returns.
    return getCurrentWindow().onCloseRequested(async (event) => {
      if (closing) {
        event.preventDefault();
        return;
      }
      closing = true;
      try {
        if (!(await askToStop(workRunningNow()))) {
          event.preventDefault();
          return;
        }
        useCloseAsk.setState({saving: true});
        const unsaved = await saveBeforeLeaving();
        useCloseAsk.setState({saving: false});
        if (unsaved.length > 0) {
          if (!(await askToClose(unsaved.length))) event.preventDefault();
          // Closing anyway: what could not be saved is kept for the next open (lib/project/recovery.ts).
          else await journalNow().catch(() => undefined);
        }
      } finally {
        useCloseAsk.setState({saving: false});
        closing = false;
      }
    });
  })();
  // A registration that failed is tried again the next time SaveGuard mounts.
  closeGuard.catch(() => {
    closeGuard = null;
  });
  return closeGuard;
}

// A module reload during development registers afresh instead of stacking listeners.
import.meta.hot?.dispose(() => {
  void closeGuard?.then((unlisten) => unlisten(), () => undefined);
  closeGuard = null;
});

export function SaveGuard() {
  useEffect(() => onSaveProblems(showProblems), []);
  // Closing the project or opening another saves first and asks the same question (lib/project/leave.ts).
  useEffect(() => {
    // Closing the project with nothing on screen to ask keeps it open (the edits stay).
    setLeaveUi({saving: (on) => useCloseAsk.setState({saving: on}), ask: (unsaved) => askClose({question: "unsaved", unsaved: unsaved.length}, false)});
    return () => setLeaveUi(null);
  }, []);
  useEffect(() => {
    void guardWindowClose()?.catch((error: unknown) => console.error("PrismatiX Studio: could not guard the window close", error));
  }, []);
  return (
    <>
      <ConflictDialog />
      <CloseAsk />
    </>
  );
}

function CloseAsk() {
  const tr = useT(messages);
  const {question, unsaved, running, saving, answer} = useCloseAsk();
  // Unmounted mid-question (the app crashed): the question counts as "stay", which frees the guard.
  useEffect(() => questionSurfaceMounted(), []);
  return (
    <>
      {saving && (
        <div className="pointer-events-none fixed inset-x-0 bottom-10 z-50 flex justify-center">
          <span className="glass-strong flex items-center gap-2 rounded-md border border-white/10 bg-popover px-3 py-1.5 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> {tr("close.saving")}
          </span>
        </div>
      )}
      <AlertDialog open={answer !== null} onOpenChange={(open) => !open && answer?.(false)}>
        <AlertDialogContent className="glass-strong max-w-sm border-white/10 bg-popover">
          <AlertDialogHeader>
            <AlertDialogTitle>{tr(question === "running" ? "quit.title" : "close.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {question === "running" ? tr("quit.body", {list: running.map((kind) => tr(`running.${kind}`)).join(tr("list.separator"))}) : tr("close.body", {count: unsaved})}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => answer?.(false)}>{tr("close.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => answer?.(true)}>{tr(question === "running" ? "quit.stop" : "close.anyway")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
