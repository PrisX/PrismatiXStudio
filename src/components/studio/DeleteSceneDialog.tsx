import {useEffect, useState} from "react";
import {toast} from "sonner";
import {AlertTriangle, CornerDownRight, FileText, Loader2} from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {useT} from "@/lib/i18n";
import {sceneMessages} from "@/lib/i18n/messages/scenes";
import {undoLatest} from "@/lib/project/history";
import {deleteScene, planSceneDeletion, type SceneDeletionPlan} from "@/lib/project/scenes";
import {useProject} from "@/lib/project/store";

// Asks before a scene is deleted, naming its files and every jump, call or
// choice that goes to it (they break once it is gone).

export function DeleteSceneDialog({sceneId, scope, onClose, onDeleted, onUndo}: {
  sceneId: string | null;
  /** The history the deletion is recorded in (Ctrl+Z there restores it). */
  scope: string;
  onClose(): void;
  onDeleted?(sceneId: string): void;
  /** The toast's Undo; defaults to undoing the step in `scope`. */
  onUndo?(label: string): void;
}) {
  const t = useT(sceneMessages);
  const rel = useProject((state) => state.rel);
  const locales = useProject((state) => state.locales);
  const [plan, setPlan] = useState<SceneDeletionPlan | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setPlan(null);
    if (!sceneId) return;
    let live = true;
    planSceneDeletion(sceneId).then((next) => live && setPlan(next), (error: Error) => {
      toast.error(t("delete.failed", {message: error.message}));
      onClose();
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneId]);

  const confirm = async () => {
    if (!plan || busy) return;
    setBusy(true);
    try {
      const label = await deleteScene(plan.sceneId, scope);
      onDeleted?.(plan.sceneId);
      onClose();
      toast(label, {action: {label: t("delete.undo"), onClick: () => (onUndo ? onUndo(label) : undoLatest(scope, label))}});
    } catch (error) {
      toast.error(t("delete.failed", {message: error instanceof Error ? error.message : String(error)}));
    } finally {
      setBusy(false);
    }
  };

  const named = plan?.references.filter((reference) => !reference.viaNext) ?? [];
  const viaNext = plan?.references.filter((reference) => reference.viaNext) ?? [];
  return (
    <AlertDialog open={sceneId !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent className="glass-strong max-w-md border-white/10 bg-popover">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("delete.title", {title: plan?.title ?? sceneId ?? ""})}</AlertDialogTitle>
          <AlertDialogDescription>{plan?.blocked ? t(plan.blocked === "only" ? "delete.only" : "delete.noIndex") : t("delete.body")}</AlertDialogDescription>
        </AlertDialogHeader>
        {!plan ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{t("delete.loading")}</p>
        ) : !plan.blocked && (
          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <p className="text-2xs font-medium text-faint-foreground">{t("delete.files")}</p>
              {plan.files.map((file) => (
                <p key={file} className="flex min-w-0 items-center gap-1.5 font-mono text-2xs text-muted-foreground">
                  <FileText className="size-3 shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{rel(file)}</span>
                </p>
              ))}
            </div>
            {plan.nextEntry && <p className="text-warning">{t("delete.entry", {next: plan.nextEntry.title})}</p>}
            {named.length > 0 && (
              <div className="space-y-1 rounded-md bg-danger/[0.07] p-2">
                <p className="flex items-center gap-1.5 text-danger"><AlertTriangle className="size-3 shrink-0" strokeWidth={2} />{t("delete.incoming", {count: named.length})}</p>
                <div className="max-h-40 space-y-0.5 overflow-y-auto">
                  {named.map((reference, at) => (
                    <p key={at} className="flex min-w-0 items-center gap-1.5 pl-4 text-2xs text-muted-foreground">
                      <span className="truncate text-foreground/90">{reference.title}</span>
                      {locales.length > 1 && <span className="shrink-0 font-mono text-faint-foreground">{rel(reference.path)}</span>}
                      <span className="shrink-0 font-mono text-faint-foreground">[{reference.kind}] · {t("delete.line", {line: reference.line})}</span>
                    </p>
                  ))}
                </div>
              </div>
            )}
            {viaNext.length > 0 && (
              <p className="flex items-start gap-1.5 text-2xs text-muted-foreground">
                <CornerDownRight className="mt-px size-3 shrink-0" strokeWidth={1.75} />
                <span><span className="text-foreground/90">{viaNext[0]!.title}</span> · {t("delete.continues")}</span>
              </p>
            )}
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t("delete.cancel")}</AlertDialogCancel>
          {!plan?.blocked && (
            <AlertDialogAction
              variant="destructive"
              disabled={!plan || busy}
              onClick={(event) => {
                event.preventDefault();
                void confirm();
              }}
            >
              {busy && <Loader2 className="size-3.5 animate-spin" />}
              {t("delete.confirm")}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
