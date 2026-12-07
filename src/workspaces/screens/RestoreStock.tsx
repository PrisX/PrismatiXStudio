import {useState} from "react";
import {Loader2, RotateCcw} from "lucide-react";
import {toast} from "sonner";
import {useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {historyStep, undoEdit} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import type {ScreenEntry} from "@/lib/screens/files";
import {restoreStock} from "@/lib/screens/project";
import {showError} from "@/components/studio/error-toast";
import {Button} from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {screensHistory} from "./Dialogs";

// "Restore the built-in version": a customised stock screen (save, settings,
// the HUD...) goes back to the Player's own. The project's version moves to
// the project's trash and the step can be undone; nothing is lost silently.

export function RestoreStockButton({entry, onRestored}: {entry: ScreenEntry; onRestored(): void}) {
  const t = useT(screens);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const root = useProject((state) => state.root) ?? "";
  const route = entry.route ?? "";
  const restore = async () => {
    setBusy(true);
    try {
      await historyStep(screensHistory, t("restore.step", {route}), () => restoreStock(entry));
      setOpen(false);
      onRestored();
      toast.success(t("restore.done", {route}), {
        description: t("restore.trash"),
        duration: 12000,
        action: {label: t("restore.undo"), onClick: () => void undoEdit(screensHistory)},
      });
    } catch (failure) {
      showError(t("restore.failed"), failure);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button size="sm" variant="ghost" className="-mx-2 w-[calc(100%+1rem)] justify-start text-muted-foreground" onClick={() => setOpen(true)} data-testid="restore-stock">
        <RotateCcw />{t("restore.button")}
      </Button>
      <AlertDialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <AlertDialogContent className="glass-strong max-w-md border-white/10 bg-popover">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("restore.title", {route})}</AlertDialogTitle>
            <AlertDialogDescription>{t("restore.body")}</AlertDialogDescription>
          </AlertDialogHeader>
          <p className="truncate font-mono text-xs text-muted-foreground" title={entry.path}>{entry.path.slice(root.length + 1)}</p>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t("restore.cancel")}</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={(event) => {
              event.preventDefault();
              void restore();
            }}>
              {busy && <Loader2 className="animate-spin" />}{t("restore.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
