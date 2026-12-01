import {useEffect} from "react";
import {Loader2} from "lucide-react";
import {toast} from "sonner";
import {create} from "zustand";
import {t, useT} from "@/lib/i18n";
import {saving as messages} from "@/lib/i18n/messages/saving";
import {isTauri} from "@/lib/host/native";
import {basename, onSaveProblems, useProject} from "@/lib/project/store";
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

/** Longest the window waits for saves before asking. */
const closeTimeoutMs = 8000;

async function unsavedAfterFlush(): Promise<string[]> {
  const store = useProject.getState();
  const timeout = new Promise<string[]>((resolve) => setTimeout(() => {
    const documents = useProject.getState().documents;
    resolve(Object.keys(documents).filter((path) => documents[path]!.text !== documents[path]!.saved || documents[path]!.conflict));
  }, closeTimeoutMs));
  return Promise.race([store.flush(), timeout]);
}

const useCloseAsk = create<{unsaved: number; saving: boolean; answer: ((close: boolean) => void) | null}>(() => ({unsaved: 0, saving: false, answer: null}));

/** How many CloseAsk dialogs are mounted (0 while the app is replaced by its crash screen). */
let asksMounted = 0;

function askToClose(unsaved: number): Promise<boolean> {
  // Nothing on screen can ask: the close goes ahead with what could be saved,
  // rather than waiting for an answer that can never come.
  if (asksMounted === 0) return Promise.resolve(true);
  return new Promise((resolve) => useCloseAsk.setState({unsaved, answer: (close) => {
    useCloseAsk.setState({answer: null});
    resolve(close);
  }}));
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
      useCloseAsk.setState({saving: true});
      try {
        const unsaved = await unsavedAfterFlush();
        useCloseAsk.setState({saving: false});
        if (unsaved.length > 0 && !(await askToClose(unsaved.length))) event.preventDefault();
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
  const {unsaved, saving, answer} = useCloseAsk();
  useEffect(() => {
    asksMounted += 1;
    return () => {
      asksMounted -= 1;
      // Unmounted mid-question (the app crashed): keep the window open for the crash screen, and free the guard.
      if (asksMounted === 0) useCloseAsk.getState().answer?.(false);
    };
  }, []);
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
            <AlertDialogTitle>{tr("close.title")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("close.body", {count: unsaved})}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => answer?.(false)}>{tr("close.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => answer?.(true)}>{tr("close.anyway")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
