import {useEffect, useRef, useState} from "react";
import {Archive, ArchiveRestore, ChevronRight, FolderOpen, KeyRound, Loader2, RotateCcw, Share2, TriangleAlert} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {fs, project, shell, type BackupResult, type BridgeError} from "@/lib/host/bridge";
import {isTauri, pickFiles, pickFolder, platform} from "@/lib/host/native";
import {getPref, setPref} from "@/lib/prefs";
import {dirname, join, useProject} from "@/lib/project/store";
import {middleTruncate} from "@/lib/project/recent";
import {openProject} from "@/lib/project/leave";
import {trustRestored} from "@/lib/project/trust";
import {backupFailureLine, restoreFailureLine} from "@/lib/project/backup-wording";
import {errorText, showError} from "@/components/studio/error-toast";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {inputClass} from "@/components/studio/fields";
import {openAppDialog} from "./AppDialogs";

// The project menu's two zips (bridge/backup.ts):
// - Back up project…: complete, for the author (signing keys included; .git
//   on request), in a folder the author picks (a Backups folder next to the
//   project by default, then the last one used);
// - Export a copy to share…: without .git, keys, passwords or per-user state.
// Restore from backup…: unpacks a backup into a new folder and opens it; only
// a backup this Studio wrote of a trusted project comes back trusted.
// Long work: Cancel (and Esc) stop it at once, and what it wrote is removed.

/** Where a backup of `root` goes by default: the last folder used, else "Backups" next to the project. */
export function defaultBackupFolder(root: string): string {
  return getPref("backupFolder") ?? join(dirname(root), "Backups");
}

const newJob = () => `backup-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** One line for a folder: the full path on hover, a "Change" next to it. */
function FolderLine({label, value, onChange, pick, disabled}: {label: string; value: string; onChange(value: string): void; pick: () => Promise<string | null>; disabled?: boolean}) {
  const t = useT(appBasics);
  const [editing, setEditing] = useState(false);
  if (editing || !isTauri()) {
    return (
      <label className="block space-y-1">
        <span className="text-sm text-muted-foreground">{label}</span>
        <input value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} className={`${inputClass} h-8 font-mono`} spellCheck={false} />
      </label>
    );
  }
  return (
    <p className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
      <span className="min-w-0 truncate" title={value}>{label}: {middleTruncate(value, 46)}</span>
      <button
        type="button"
        disabled={disabled}
        className="shrink-0 text-blue hover:underline disabled:opacity-50"
        onClick={async () => {
          const picked = await pick();
          if (picked) onChange(picked);
          else setEditing(true);
        }}
      >
        {t("backup.change")}
      </button>
    </p>
  );
}

/** A count line with the names behind a visible expand. */
function NameList({line, title, names, tone}: {line: string; title: string; names: string[]; tone: "warning" | "muted"}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-1">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${line} ${title}`}
        onClick={() => setOpen((value) => !value)}
        className={cn("flex items-start gap-1 text-left text-sm", tone === "warning" ? "text-warning" : "text-muted-foreground")}
      >
        <ChevronRight className={cn("mt-0.5 size-3.5 shrink-0 transition-transform duration-150", open && "rotate-90")} strokeWidth={1.75} />
        <span>{line}</span>
      </button>
      {open && (
        <ul aria-label={title} className="max-h-32 space-y-0.5 overflow-y-auto pl-5 font-mono text-sm text-muted-foreground">
          {names.map((name) => <li key={name} className="truncate" title={name}>{name}</li>)}
        </ul>
      )}
    </div>
  );
}

export function BackupDialog({kind = "full", open, onClose}: {kind?: "full" | "share"; open: boolean; onClose(): void}) {
  const t = useT(appBasics);
  const root = useProject((state) => state.root);
  const name = useProject((state) => state.manifest?.name) ?? "project";
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<BackupResult | null>(null);
  const [includeGit, setIncludeGit] = useState(false);
  const [hasGit, setHasGit] = useState(false);
  const job = useRef<string | null>(null);
  const share = kind === "share";
  useEffect(() => {
    if (!open || !root) return;
    setFolder(defaultBackupFolder(root));
    setDone(null);
    setIncludeGit(getPref("backupIncludeGit") ?? false);
    let alive = true;
    // The version history is offered only when the project has one.
    void fs.stat(join(root, ".git")).then((info) => alive && setHasGit(info.exists && info.kind === "directory")).catch(() => alive && setHasGit(false));
    return () => {
      alive = false;
    };
  }, [open, root]);
  if (!root) return null;
  const run = async () => {
    const id = newJob();
    job.current = id;
    setBusy(true);
    setDone(null);
    try {
      const target = folder.trim().replaceAll("\\", "/");
      // Everything is saved first, so the backup has what the author sees.
      await useProject.getState().saveAll();
      const result = await project.backup(root, target, name, {
        kind, job: id, includeGit: !share && hasGit && includeGit, fileLabel: share ? `${name} ${t("share.fileLabel")}` : undefined,
      });
      void setPref("backupFolder", target);
      if (job.current === id) setDone(result);
    } catch (error) {
      if ((error as BridgeError).code === "cancelled") toast(t("backup.cancelled"));
      else showError(backupFailureLine(error, t) ?? t(share ? "share.failed" : "backup.failed", {message: errorText(error)}), error);
    } finally {
      if (job.current === id) {
        job.current = null;
        setBusy(false);
      }
    }
  };
  /** Cancel and Esc: a running backup stops (its half-written zip is removed) and the dialog closes. */
  const close = () => {
    if (job.current) void project.cancelBackup(job.current).catch(() => undefined);
    onClose();
  };
  const Icon = share ? Share2 : Archive;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="glass-strong flex max-w-md flex-col gap-4 overflow-hidden border-white/10 bg-popover p-5">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Icon className="size-4" strokeWidth={1.75} />{t(share ? "share.title" : "backup.title")}</DialogTitle>
          <DialogDescription className="text-sm">{t(share ? "share.description" : "backup.description")}</DialogDescription>
        </DialogHeader>
        {/* On a small window the body scrolls and the buttons stay in view. */}
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        {done ? (
          <div className="space-y-2">
            <div className={cn("space-y-1 rounded-md px-3 py-2.5", done.incomplete ? "bg-warning/[0.08]" : "bg-success/[0.07]")}>
              <p className="text-sm text-foreground">{t(share ? "share.done" : "backup.done", {count: done.files})}</p>
              <p className="truncate font-mono text-meta text-muted-foreground" title={done.path}>{middleTruncate(done.path, 60)}</p>
            </div>
            {done.skipped.length > 0 && (
              <NameList tone="warning" line={t("backup.skipped", {count: done.skipped.length})} title={t("backup.skipped.list")} names={done.skipped.map((item) => item.name)} />
            )}
            {share && done.leftOut.length > 0 && (
              <NameList tone="muted" line={t("share.leftOut", {count: done.leftOut.length})} title={t("share.leftOut.list")} names={done.leftOut} />
            )}
            {!share && done.secrets.length > 0 && (
              <div className="flex items-start gap-2 text-sm text-warning">
                <KeyRound className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} />
                <div className="min-w-0 space-y-1">
                  <p>{t("backup.secrets")}</p>
                  <button type="button" className="text-blue hover:underline" onClick={() => {
                    onClose();
                    openAppDialog("share");
                  }}>
                    {t("backup.secrets.next")}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <FolderLine label={t("backup.folder")} value={folder} onChange={setFolder} pick={() => pickFolder(t("backup.folder"))} disabled={busy} />
            {!share && hasGit && (
              <label className="flex items-center gap-2 text-sm text-foreground">
                <Checkbox checked={includeGit} disabled={busy} onCheckedChange={(value) => {
                  setIncludeGit(value === true);
                  void setPref("backupIncludeGit", value === true);
                }} />
                {t("backup.git")}
              </label>
            )}
            {busy && (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> {t(share ? "share.busy" : "backup.busy")}
              </p>
            )}
          </div>
        )}
        </div>
        <DialogFooter>
          {done ? (
            <>
              {done.skipped.length > 0 && (
                <Button variant="secondary" onClick={() => void run()}><RotateCcw /> {t("backup.retry")}</Button>
              )}
              <Button variant="ghost" onClick={onClose}>{t("backup.close")}</Button>
              <Button onClick={() => void shell.reveal(done.path)}>
                <FolderOpen /> {t(platform === "macos" ? "backup.reveal.mac" : "backup.reveal")}
              </Button>
            </>
          ) : (
            <>
              {/* Never disabled: while it runs, Cancel stops it. */}
              <Button variant="ghost" onClick={close}>{t("backup.cancel")}</Button>
              <Button onClick={() => void run()} disabled={busy || !folder.trim()}>
                {busy ? <Loader2 className="animate-spin" /> : <Icon />} {t(share ? "share.run" : "backup.run")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Encoding = "utf-8" | "shift_jis" | "gbk" | "big5";

export function RestoreDialog({open, onClose}: {open: boolean; onClose(): void}) {
  const t = useT(appBasics);
  const root = useProject((state) => state.root);
  const [zip, setZip] = useState("");
  const [parent, setParent] = useState("");
  const [busy, setBusy] = useState(false);
  // The zip's names carry no encoding and it is not clear which: the author picks from a preview.
  const [choices, setChoices] = useState<{encoding: Encoding; sample: string[]}[] | null>(null);
  const [encoding, setEncoding] = useState<Encoding | null>(null);
  const job = useRef<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setZip("");
    setChoices(null);
    setEncoding(null);
    // The folder chosen last for a project, while it is still there and can take one; else beside the open project.
    const fallback = root ? dirname(root) : "";
    const remembered = getPref("lastProjectLocation");
    setParent(remembered ?? fallback);
    let live = true;
    if (remembered) void fs.usableFolder(remembered).then((usable) => live && !usable && setParent((shown) => (shown === remembered ? fallback : shown)));
    return () => {
      live = false;
    };
  }, [open, root]);
  const choose = async () => {
    const [picked] = await pickFiles({title: t("restore.title"), extensions: ["zip"], name: t("restore.zipFilter")});
    if (picked) {
      setZip(picked);
      setChoices(null);
      setEncoding(null);
    }
  };
  const run = async () => {
    const id = newJob();
    job.current = id;
    setBusy(true);
    try {
      const file = zip.trim().replaceAll("\\", "/");
      const base = (file.split("/").pop() ?? "project").replace(/\.zip$/iu, "").replace(/ \d{4}-\d{2}-\d{2} \d{4}(\d{2})?( \d+)?$/u, "");
      const result = await project.restore(file, parent.trim().replaceAll("\\", "/"), base, {job: id, ...(encoding ? {encoding} : {})});
      // Trusted again only when this Studio wrote this exact zip from a trusted project; anything else asks first.
      await trustRestored(result.root, result.identity, result.trust);
      toast(t("restore.done", {folder: result.root.split("/").pop() ?? result.root}), result.incomplete ? {description: t("restore.incomplete")} : undefined);
      onClose();
      await openProject(result.root);
    } catch (error) {
      const failure = error as BridgeError;
      if (failure.code === "names-ambiguous" && Array.isArray(failure.data?.choices)) {
        const list = (failure.data.choices as {encoding: Encoding; sample: string[]}[]).filter((item) => typeof item?.encoding === "string");
        setChoices(list);
        setEncoding(list[0]?.encoding ?? null);
      } else if (failure.code === "cancelled") toast(t("restore.cancelled"));
      else showError(restoreFailureLine(error, t) ?? t("restore.failed", {message: errorText(error)}), error);
    } finally {
      if (job.current === id) {
        job.current = null;
        setBusy(false);
      }
    }
  };
  const close = () => {
    if (job.current) void project.cancelBackup(job.current).catch(() => undefined);
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="glass-strong flex max-w-md flex-col gap-4 overflow-hidden border-white/10 bg-popover p-5">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ArchiveRestore className="size-4" strokeWidth={1.75} />{t("restore.title")}</DialogTitle>
          <DialogDescription className="text-sm">{t("restore.description")}</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 min-h-0 flex-1 space-y-3 overflow-y-auto px-1">
          {isTauri() ? (
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => void choose()}>{t("restore.choose")}</Button>
              <span className="min-w-0 truncate text-sm text-muted-foreground" title={zip}>{zip ? middleTruncate(zip, 40) : t("restore.none")}</span>
            </div>
          ) : (
            <label className="block space-y-1">
              <span className="text-sm text-muted-foreground">{t("restore.zip")}</span>
              <input value={zip} disabled={busy} onChange={(event) => {
                setZip(event.target.value);
                setChoices(null);
                setEncoding(null);
              }} className={`${inputClass} h-8 font-mono`} spellCheck={false} />
            </label>
          )}
          <FolderLine label={t("restore.into")} value={parent} onChange={setParent} pick={() => pickFolder(t("restore.into"))} disabled={busy} />
          {choices && (
            <fieldset className="space-y-1.5">
              <legend className="flex items-center gap-1.5 text-sm text-foreground"><TriangleAlert className="size-3.5 text-warning" strokeWidth={1.75} />{t("restore.encoding.title")}</legend>
              <p className="text-sm text-muted-foreground">{t("restore.encoding.hint")}</p>
              {choices.map((choice) => (
                <label key={choice.encoding} className={cn("flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-1.5", encoding === choice.encoding ? "border-blue bg-blue/10" : "border-edge")}>
                  <input type="radio" name="restore-encoding" className="mt-1" checked={encoding === choice.encoding} disabled={busy} onChange={() => setEncoding(choice.encoding)} />
                  <span className="min-w-0">
                    <span className="block text-sm text-foreground">{t(`restore.encoding.${choice.encoding}` as const)}</span>
                    <span className="block truncate font-mono text-sm text-muted-foreground" title={choice.sample.join("\n")}>{choice.sample.slice(0, 3).join("　")}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {busy && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> {t("restore.busy")}
            </p>
          )}
        </div>
        <DialogFooter>
          {/* Never disabled: while it runs, Cancel stops it and removes the half-made folder. */}
          <Button variant="ghost" onClick={close}>{t("backup.cancel")}</Button>
          <Button onClick={() => void run()} disabled={busy || !zip.trim() || !parent.trim() || (choices !== null && !encoding)}>
            {busy ? <Loader2 className="animate-spin" /> : <ArchiveRestore />} {t("restore.run")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
