import {useMemo, useState} from "react";
import {AlertTriangle, Check, GitCompare, HardDriveDownload, Loader2} from "lucide-react";
import {create} from "zustand";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {saving as messages} from "@/lib/i18n/messages/saving";
import {basename, useDocument, useProject} from "@/lib/project/store";
import {diffStats, lineDiff, type DiffLine} from "@/lib/project/text-diff";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {TextButton} from "./form-bits";

// A document whose file changed on disk while it had unsaved edits (another
// editor, git) is not autosaved until the author keeps one version: the
// banner sits above its editor, the dialog compares the two.

/** The document being compared, if any. */
export const useConflictReview = create<{path: string | null; open(path: string): void; close(): void}>((set) => ({
  path: null,
  open: (path) => set({path}),
  close: () => set({path: null}),
}));

function useResolve(path: string) {
  const [busy, setBusy] = useState<"mine" | "disk" | null>(null);
  const resolve = async (keep: "mine" | "disk") => {
    setBusy(keep);
    try {
      await useProject.getState().resolveConflict(path, keep);
      if (useConflictReview.getState().path === path) useConflictReview.getState().close();
    } finally {
      setBusy(null);
    }
  };
  return {busy, resolve};
}

function Hinted({hint, children}: {hint: string; children: React.ReactElement}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="bottom">{hint}</TooltipContent>
    </Tooltip>
  );
}

/** Above a document's editor while the document conflicts with its file; nothing otherwise. */
export function ConflictBanner({path, className}: {path: string | null | undefined; className?: string}) {
  const document = useDocument(path);
  if (!path || !document?.conflict) return null;
  return <Banner path={path} className={className} />;
}

function Banner({path, className}: {path: string; className?: string}) {
  const t = useT(messages);
  const {busy, resolve} = useResolve(path);
  return (
    <div role="alert" className={cn("flex shrink-0 items-center gap-2 border-b border-warning/20 bg-warning/[0.06] px-3 py-1.5 text-xs", className)}>
      <AlertTriangle className="size-3.5 shrink-0 text-warning" strokeWidth={1.75} />
      <span className="min-w-0 flex-1 truncate text-warning">{t("conflict.banner")}</span>
      <TextButton icon={GitCompare} onClick={() => useConflictReview.getState().open(path)}>{t("conflict.compare")}</TextButton>
      <Hinted hint={t("conflict.loadDisk.hint")}>
        <TextButton icon={busy === "disk" ? Loader2 : HardDriveDownload} disabled={busy !== null} onClick={() => void resolve("disk")}>{t("conflict.loadDisk")}</TextButton>
      </Hinted>
      <Hinted hint={t("conflict.keepMine.hint")}>
        <TextButton tone="primary" icon={busy === "mine" ? Loader2 : Check} disabled={busy !== null} onClick={() => void resolve("mine")}>{t("conflict.keepMine")}</TextButton>
      </Hinted>
    </div>
  );
}

/** Lines of context kept around each change. */
const context = 3;

type Row = DiffLine | {kind: "skip"; count: number};

/** The diff with long unchanged runs folded. */
export function foldUnchanged(lines: DiffLine[]): Row[] {
  const rows: Row[] = [];
  let index = 0;
  while (index < lines.length) {
    if (lines[index]!.kind !== "same") {
      rows.push(lines[index]!);
      index += 1;
      continue;
    }
    let end = index;
    while (end < lines.length && lines[end]!.kind === "same") end += 1;
    const keepStart = index === 0 ? 0 : context;
    const keepEnd = end === lines.length ? 0 : context;
    if (end - index > keepStart + keepEnd + 1) {
      rows.push(...lines.slice(index, index + keepStart));
      rows.push({kind: "skip", count: end - index - keepStart - keepEnd});
      rows.push(...lines.slice(end - keepEnd, end));
    } else {
      rows.push(...lines.slice(index, end));
    }
    index = end;
  }
  return rows;
}

/** Compares the editor's text with the file on disk; mounted once in the shell. */
export function ConflictDialog() {
  const path = useConflictReview((state) => state.path);
  const close = useConflictReview((state) => state.close);
  return (
    <Dialog open={path !== null} onOpenChange={(open) => !open && close()}>
      {path && <ConflictCompare path={path} />}
    </Dialog>
  );
}

function ConflictCompare({path}: {path: string}) {
  const t = useT(messages);
  const document = useDocument(path);
  const {busy, resolve} = useResolve(path);
  const lines = useMemo(() => (document ? lineDiff(document.disk ?? "", document.text) : []), [document]);
  const rows = useMemo(() => foldUnchanged(lines), [lines]);
  const stats = diffStats(lines);
  return (
    <DialogContent className="glass-strong flex max-h-[80vh] max-w-3xl flex-col gap-3 border-white/10 bg-popover">
      <DialogHeader>
        <DialogTitle>{t("conflict.dialogTitle", {name: basename(path)})}</DialogTitle>
        <DialogDescription className="flex items-center gap-3">
          <span className="truncate font-mono text-2xs">{useProject.getState().rel(path)}</span>
          <span className="ml-auto shrink-0 font-mono text-2xs"><span className="text-success">+{stats.added}</span> <span className="text-danger">−{stats.removed}</span></span>
        </DialogDescription>
      </DialogHeader>
      <div className="well min-h-0 flex-1 overflow-auto rounded-md py-1 font-mono text-[11px] leading-[17px]">
        {document?.disk === undefined ? (
          <p className="px-3 py-2 text-faint-foreground">{t("conflict.gone")}</p>
        ) : stats.added + stats.removed === 0 ? (
          <p className="px-3 py-2 text-faint-foreground">{t("conflict.same")}</p>
        ) : <DiffRows rows={rows} />}
      </div>
      <DialogFooter className="items-center sm:justify-between">
        <span className="text-2xs text-faint-foreground">{t("conflict.legend")}</span>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" disabled={busy !== null || !document?.conflict} title={t("conflict.loadDisk.hint")} onClick={() => void resolve("disk")}>
            {busy === "disk" ? <Loader2 className="animate-spin" /> : <HardDriveDownload />} {t("conflict.loadDisk")}
          </Button>
          <Button size="sm" disabled={busy !== null || !document?.conflict} title={t("conflict.keepMine.hint")} onClick={() => void resolve("mine")}>
            {busy === "mine" ? <Loader2 className="animate-spin" /> : <Check />} {t("conflict.keepMine")}
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
  );
}

/** A line diff as rows, long unchanged runs folded (the conflict and recovery dialogs). */
export function DiffRows({rows}: {rows: ReturnType<typeof foldUnchanged>}) {
  const t = useT(messages);
  return (
    <>
      {rows.map((row, index) => row.kind === "skip" ? (
        <div key={index} className="px-3 py-0.5 text-faint-foreground">⋯ {t("conflict.skipped", {count: row.count})}</div>
      ) : (
        <div
          key={index}
          className={cn(
            "flex gap-3 px-3 whitespace-pre",
            row.kind === "added" && "bg-success/[0.08] text-success",
            row.kind === "removed" && "bg-danger/[0.08] text-danger",
            row.kind === "same" && "text-muted-foreground",
          )}
        >
          <span className="w-3 shrink-0 select-none">{row.kind === "added" ? "+" : row.kind === "removed" ? "−" : " "}</span>
          <span>{row.text || " "}</span>
        </div>
      ))}
    </>
  );
}
