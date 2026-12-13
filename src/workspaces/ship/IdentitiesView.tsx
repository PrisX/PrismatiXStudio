import {useState} from "react";
import {CheckCircle2, CircleAlert, Fingerprint, GitCommitHorizontal, Loader2, Minus, Plus, RefreshCw, ScanSearch} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {formatDate, useLocale, useT} from "@/lib/i18n";
import {ship as messages} from "@/lib/i18n/messages/ship";
import {shell} from "@/lib/host/bridge";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {useIds} from "@/lib/ship/ids";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {EmptyState, Panel, PanelBody, PanelHeader, Pill} from "@/components/studio/primitives";
import {DiagnosticList, Facts, shortHash} from "./parts";
import {requireEngine} from "@/lib/engine-missing";
import {requireTrust} from "@/lib/project/trust";
import {appBasics} from "@/lib/i18n/messages/app";
import {PausedState} from "@/components/studio/paused-state";
import {useLineage} from "./ShipWorkspace";
import {dockedSides, useViewportWidth} from "@/lib/use-width";
import {useUiScale} from "@/lib/ui-scale";

export function IdentitiesView() {
  const t = useT(messages);
  const docked = dockedSides(useViewportWidth(), useUiScale((state) => state.scale));
  const tp = useT(appBasics);
  const ids = useIds();
  const root = useProject((state) => state.root)!;
  const manifest = useProject((state) => state.manifest);
  const [confirm, setConfirm] = useState<null | "write" | "removals">(null);
  const [reviewed, setReviewed] = useState(false);
  const lineage = useLineage();
  const sync = ids.sync;
  // A Story replaced as a whole (engine bd84de27): its rewritten lines cannot keep their IDs; accepting removals gives them new ones.
  const renewal = ids.syncDiagnostics.map((record) => record.code === "PXCLI1702" ? /^(\d+) save IDs? of /u.exec(String(record.message ?? "")) : null).find(Boolean);
  const removals = Math.max(sync?.removedOperations.length ?? 0, renewal ? Number(renewal[1]) : 0);
  const additions = sync?.addedOperations.length ?? 0;

  const write = async (acceptRemovals: boolean) => {
    setConfirm(null);
    if (!await requireEngine()) return;
    const result = await ids.write(acceptRemovals);
    if (result.ok) toast.success(result.backup ? t("ids.written", {backup: result.backup}) : t("ids.writtenNoChange"));
    else if (!result.paused) toast.error(result.diagnostics[0]?.message ?? t("ids.writeFailed"));
  };

  const openStory = (path: string, line?: number) => useNav.getState().show({workspace: "story", path: useProject.getState().abs(path), line});

  const statusTone = ids.status === "ok" ? "success" : ids.status === "changed" || ids.status === "missing" ? "warning" : ids.status === "problem" ? "danger" : "neutral";
  const contentVersion = String(manifest?.contentVersion ?? "1");
  const saveVersion = Number(manifest?.saveVersion ?? 1);
  const recorded = lineage?.lineage;
  const versionChanged = recorded && (recorded.contentVersion !== contentVersion || recorded.saveVersion !== saveVersion);

  const lineageBody = (
    <>
          <p className="text-sm leading-relaxed text-muted-foreground">{t("lineage.explain")}</p>
          {recorded ? (
            <>
              <Facts rows={[
                [t("lineage.game"), recorded.gameId ?? "—"],
                [t("lineage.fingerprint"), <span className="font-mono">{shortHash(recorded.packageFingerprint, 16)}</span>],
                [t("lineage.version"), `${recorded.contentVersion ?? "—"} / ${recorded.saveVersion ?? "—"}`],
                [t("lineage.updated"), lineage?.mtime ? formatDate(lineage.mtime, useLocale.getState().locale) : "—"],
              ]} />
              {versionChanged && (
                <p className="rounded-md bg-white/[0.05] px-2.5 py-2 text-sm leading-relaxed text-foreground" title={t("lineage.versionChangedDetail")}>
                  {t("lineage.versionChanged", {content: contentVersion, save: saveVersion})}
                </p>
              )}
              <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => lineage && void shell.reveal(lineage.path)}>{t("lineage.reveal")}</Button>
            </>
          ) : (
            <EmptyState icon={GitCommitHorizontal} title={t("lineage.none.title")} description={t("lineage.none.description")} />
          )}
          <p className="font-mono text-xs text-faint-foreground">{root.split("/").pop()}/.prismatix-release/lineage.json</p>
    </>
  );

  return (
    <>
      <Panel className="min-w-0 flex-1">
        <PanelHeader icon={Fingerprint} title={t("ids.title")} subtitle={t("ids.subtitle")}>
          <Button size="xs" variant="secondary" disabled={!!ids.busy} onClick={async () => {
            if (requireTrust(() => void ids.check()) && await requireEngine()) await ids.check();
          }}>
            {ids.busy === "check" ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" strokeWidth={1.75} />} {t("ids.check")}
          </Button>
          <Button size="xs" disabled={!!ids.busy} onClick={() => void ids.review()}>
            {ids.busy === "sync" ? <Loader2 className="size-3 animate-spin" /> : <ScanSearch className="size-3" strokeWidth={1.75} />} {t("ids.review")}
          </Button>
        </PanelHeader>
        <PanelBody className="space-y-4 p-3">
          <p className="text-sm leading-relaxed text-muted-foreground">{t("ids.explain")}</p>

          {ids.status === "paused" ? (
            <PausedState layout="inline" message={tp("restricted.ids")} className="card rounded-lg px-3 py-2.5" />
          ) : <div className="flex items-center gap-2 card rounded-lg px-3 py-2.5">
            {ids.status === "ok" ? <CheckCircle2 className="size-4 text-success" strokeWidth={1.75} /> : ids.status === "checking" ? <Loader2 className="size-4 animate-spin text-blue" /> : <CircleAlert className={cn("size-4", statusTone === "danger" ? "text-danger" : "text-warning")} strokeWidth={1.75} />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-foreground">{t(`ids.status.${ids.status}`)}</p>
              <p className="text-xs text-faint-foreground">{t(`ids.status.${ids.status}.hint`)}</p>
            </div>
            {ids.reports.length > 0 && <Pill tone={statusTone}>{t("ids.anchored", {anchored: ids.reports.reduce((sum, item) => sum + item.anchored, 0), total: ids.reports.reduce((sum, item) => sum + item.total, 0)})}</Pill>}
            {ids.status === "missing" && (
              <Button size="xs" disabled={!!ids.busy} onClick={async () => {
                if (!await requireEngine()) return;
                const result = await ids.assign();
                if (result.ok) toast.success(t("ids.assigned"));
                else if (!result.paused) toast.error(result.diagnostics[0]?.message ?? t("ids.writeFailed"));
              }}>
                {t("ids.assign")}
              </Button>
            )}
          </div>}

          {ids.status !== "ok" && ids.diagnostics.length > 0 && (
            <details className="rounded-md border border-white/[0.06] p-1" open={ids.diagnostics.length <= 6}>
              <summary className="cursor-pointer px-2 py-1 text-sm text-muted-foreground">{t("ids.details", {count: ids.diagnostics.length})}</summary>
              <DiagnosticList records={ids.diagnostics} />
            </details>
          )}

          {sync === null && ids.syncDiagnostics.length === 0 && (
            <EmptyState icon={ScanSearch} title={t("ids.noReview.title")} description={t("ids.noReview.description")} />
          )}
          {ids.syncDiagnostics.length > 0 && <DiagnosticList records={ids.syncDiagnostics} />}
          {renewal && (!sync || sync.changed === 0) && (
            <div className="flex justify-end">
              <Button size="xs" variant="destructive" disabled={!!ids.busy} onClick={() => {
                setReviewed(false);
                setConfirm("removals");
              }}>{t("ids.renew")}</Button>
            </div>
          )}

          {sync && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Pill tone="success"><Plus className="size-2.5" /> {t("ids.added", {count: additions})}</Pill>
                <Pill tone={removals > 0 ? "danger" : "neutral"}><Minus className="size-2.5" /> {t("ids.removed", {count: removals})}</Pill>
                <Pill>{t("ids.preserved", {count: sync.preserved})}</Pill>
                <div className="ml-auto flex gap-1.5">
                  {sync.changed === 0 ? (renewal ? null : <span className="text-xs text-faint-foreground">{t("ids.nothingToWrite")}</span>) : removals > 0 ? (
                    <Button size="xs" variant="destructive" disabled={!!ids.busy} onClick={() => {
                      setReviewed(false);
                      setConfirm("removals");
                    }}>{t("ids.writeRemovals")}</Button>
                  ) : (
                    <Button size="xs" disabled={!!ids.busy} onClick={() => setConfirm("write")}>{t("ids.write")}</Button>
                  )}
                </div>
              </div>

              {additions > 0 && (
                <section className="space-y-1">
                  <p className="text-sm font-medium text-muted-foreground">{t("ids.addedTitle")}</p>
                  {sync.addedOperations.map((operation) => (
                    <button key={`${operation.path}-${operation.sourceId}`} type="button" onClick={() => openStory(operation.path, operation.line)}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-white/[0.05]">
                      <Plus className="size-3 shrink-0 text-success" strokeWidth={2} />
                      <span className="w-40 shrink-0 truncate font-mono text-xs text-muted-foreground">{operation.path}:{operation.line}</span>
                      <span className="shrink-0 font-mono text-xs text-faint-foreground">{operation.command ? `[${operation.command}]` : operation.kind}</span>
                      <span className="min-w-0 flex-1 truncate text-sm text-foreground">{operation.preview}</span>
                    </button>
                  ))}
                </section>
              )}
              {removals > 0 && (
                <section className="space-y-1">
                  <p className="text-sm font-medium text-muted-foreground">{t("ids.removedTitle")}</p>
                  <p className="text-sm leading-relaxed text-warning">{t("ids.removedHint")}</p>
                  {sync.removedOperations.map((operation) => (
                    <button key={`${operation.path}-${operation.identity}`} type="button" onClick={() => openStory(operation.path)}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-white/[0.05]">
                      <Minus className="size-3 shrink-0 text-danger" strokeWidth={2} />
                      <span className="w-40 shrink-0 truncate font-mono text-xs text-muted-foreground">{operation.path}</span>
                      <span className="shrink-0 font-mono text-xs text-faint-foreground">#{operation.oldOperation} {operation.command ? `[${operation.command}]` : operation.kind}</span>
                      <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{operation.identity}</span>
                    </button>
                  ))}
                </section>
              )}
            </div>
          )}
          {/* Narrow: the last release under the identities instead of beside them. */}
          {!docked.right && (
            <section className="card space-y-3 rounded-lg p-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-foreground"><GitCommitHorizontal className="size-4 text-muted-foreground" strokeWidth={1.75} />{t("lineage.title")}</p>
              {lineageBody}
            </section>
          )}
        </PanelBody>
      </Panel>

      {docked.right && (
        <Panel className="w-[16.25rem] xl:w-80 shrink-0">
          <PanelHeader icon={GitCommitHorizontal} title={t("lineage.title")} />
          <PanelBody className="space-y-3 p-3">{lineageBody}</PanelBody>
        </Panel>
      )}

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === "removals" ? t("ids.confirmRemovals.title") : t("ids.confirmWrite.title")}</AlertDialogTitle>
            <AlertDialogDescription>{confirm === "removals" ? t("ids.confirmRemovals.body", {count: removals}) : t("ids.confirmWrite.body", {count: additions})}</AlertDialogDescription>
          </AlertDialogHeader>
          {confirm === "removals" && (
            <label className="flex items-start gap-2 text-sm text-foreground">
              <Checkbox checked={reviewed} onCheckedChange={(value) => setReviewed(value === true)} className="mt-0.5" />
              {t("ids.confirmRemovals.check")}
            </label>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t("dialog.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={confirm === "removals" && !reviewed}
              className={confirm === "removals" ? "bg-destructive text-white hover:bg-destructive/90" : undefined}
              onClick={() => void write(confirm === "removals")}
            >
              {confirm === "removals" ? t("ids.writeRemovals") : t("ids.write")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
