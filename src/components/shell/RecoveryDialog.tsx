import {useEffect, useMemo, useState} from "react";
import {ArrowLeft, Copy, FileClock, GitCompare, RotateCcw, Trash2, TriangleAlert} from "lucide-react";
import {toast} from "sonner";
import {useLocale, useT} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {basename, useProject} from "@/lib/project/store";
import {lineDiff} from "@/lib/project/text-diff";
import {checkRecovery, discardEntry, restoreEntry, saveCopy, useRecovery, type Recoverable} from "@/lib/project/recovery";
import {useQuestionTurn} from "@/lib/onboarding";
import {DiffRows, foldUnchanged, useConflictReview} from "@/components/studio/document-conflict";
import {showError} from "@/components/studio/error-toast";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";

// After a project opens: text the recovery journal kept because it never
// reached the disk (lib/project/recovery.ts). Each file can be restored,
// compared with the disk, or discarded; a file that changed since is
// restored through the compare step, and one that is gone can be saved as a
// copy. "Later" keeps them all for next time.

export function RecoveryDialog() {
  const t = useT(appBasics);
  const locale = useLocale((state) => state.locale);
  const root = useProject((state) => state.root);
  const loading = useProject((state) => state.loading);
  const {root: forRoot, entries} = useRecovery();
  const [later, setLater] = useState<string | null>(null);
  const [comparing, setComparing] = useState<Recoverable | null>(null);

  useEffect(() => {
    if (root && !loading) void checkRecovery(root);
  }, [root, loading]);

  const wants = !!root && forRoot === root && entries.length > 0 && later !== root;
  // In the launch queue (lib/onboarding.ts): after the trust question, never over another dialog.
  const open = useQuestionTurn("recovery", wants) && wants;
  const when = (at: number) => new Intl.DateTimeFormat(locale, {dateStyle: "medium", timeStyle: "short"}).format(at);
  const simple = entries.filter((entry) => entry.status === "ok");

  const restore = async (entry: Recoverable) => {
    const outcome = await restoreEntry(entry);
    if (outcome === "compare") useConflictReview.getState().open(entry.path);
    else if (outcome === "restored") toast.success(t("recovery.restored", {name: basename(entry.path)}));
  };
  const copy = async (entry: Recoverable) => {
    try {
      const target = await saveCopy(entry);
      toast.success(t("recovery.copied", {name: basename(target)}));
    } catch (error) {
      showError(null, error);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && root && setLater(root)}>
      <DialogContent className="glass-strong flex max-w-2xl flex-col border-white/10 bg-popover sm:max-w-2xl">
        {comparing ? (
          <Compare entry={comparing} onBack={() => setComparing(null)} onRestore={() => {
            const entry = comparing;
            setComparing(null);
            void restore(entry);
          }} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2"><FileClock className="size-4.5" strokeWidth={1.75} /> {t("recovery.title")}</DialogTitle>
              <DialogDescription>{t("recovery.body", {count: entries.length})}</DialogDescription>
            </DialogHeader>
            <ul className="min-h-0 flex-1 divide-y divide-edge overflow-y-auto rounded-md border border-edge">
              {entries.map((entry) => (
                <li key={entry.path} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-foreground">{basename(entry.path)}</span>
                    <span className="block truncate text-sm text-muted-foreground">{t("recovery.at", {time: when(entry.at)})}</span>
                    {entry.status !== "ok" && (
                      <span className="mt-0.5 flex items-center gap-1 text-sm text-warning">
                        <TriangleAlert className="size-3 shrink-0" strokeWidth={1.75} />
                        {t(entry.status === "changed" ? "recovery.changed" : "recovery.missingFile")}
                      </span>
                    )}
                  </span>
                  {entry.status !== "missing" && <Button size="xs" variant="ghost" onClick={() => setComparing(entry)}><GitCompare /> {t("recovery.diff")}</Button>}
                  <Button size="xs" variant="ghost" className="hover:text-danger" onClick={() => void discardEntry(entry)}><Trash2 /> {t("recovery.discard")}</Button>
                  {entry.status === "missing" ? (
                    <Button size="xs" onClick={() => void copy(entry)}><Copy /> {t("recovery.saveCopy")}</Button>
                  ) : (
                    <Button size="xs" onClick={() => void restore(entry)}><RotateCcw /> {t("recovery.restore")}</Button>
                  )}
                </li>
              ))}
            </ul>
            <DialogFooter>
              <Button variant="ghost" onClick={() => root && setLater(root)}>{t("recovery.later")}</Button>
              {/* Only files unchanged since: the others need a look first. */}
              {simple.length > 1 && (
                <Button onClick={() => void Promise.all(simple.map((entry) => restore(entry)))}><RotateCcw /> {t("recovery.restoreAll")}</Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Compare({entry, onBack, onRestore}: {entry: Recoverable; onBack(): void; onRestore(): void}) {
  const t = useT(appBasics);
  const rows = useMemo(() => foldUnchanged(lineDiff(entry.disk ?? "", entry.text)), [entry.disk, entry.text]);
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <button type="button" aria-label={t("recovery.back")} onClick={onBack} className="rounded p-0.5 text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /></button>
          {basename(entry.path)}
        </DialogTitle>
        <DialogDescription>{t("recovery.legend")}</DialogDescription>
      </DialogHeader>
      <div className="well min-h-0 flex-1 overflow-auto rounded-md py-1 font-mono text-xs leading-[1.125rem]">
        <DiffRows rows={rows} />
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onBack}>{t("recovery.back")}</Button>
        <Button onClick={onRestore}><RotateCcw /> {t("recovery.restore")}</Button>
      </DialogFooter>
    </>
  );
}
