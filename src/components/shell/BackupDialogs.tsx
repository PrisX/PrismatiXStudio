import {useEffect, useState} from "react";
import {Archive, ArchiveRestore, FolderOpen, Loader2} from "lucide-react";
import {toast} from "sonner";
import {useT} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {project, shell} from "@/lib/host/bridge";
import {isTauri, pickFiles, pickFolder, platform} from "@/lib/host/native";
import {getPref, setPref} from "@/lib/prefs";
import {dirname, join, useProject} from "@/lib/project/store";
import {middleTruncate} from "@/lib/project/recent";
import {openProject} from "@/lib/project/leave";
import {trustRestored} from "@/lib/project/trust";
import {errorText, showError} from "@/components/studio/error-toast";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {inputClass} from "@/components/studio/fields";

// Back up project… (project menu): one dated zip of the project's own files
// in a folder the author picks (a Backups folder next to the project by
// default, then the last one used). Restore from backup…: unpacks a backup
// into a new folder and opens it; a backup made elsewhere opens as an
// untrusted project (bridge/backup.ts).

/** Where a backup of `root` goes by default: the last folder used, else "Backups" next to the project. */
export function defaultBackupFolder(root: string): string {
  return getPref("backupFolder") ?? join(dirname(root), "Backups");
}

/** One line for a folder: the full path on hover, a "Change" next to it. */
function FolderLine({label, value, onChange, pick}: {label: string; value: string; onChange(value: string): void; pick: () => Promise<string | null>}) {
  const t = useT(appBasics);
  const [editing, setEditing] = useState(false);
  if (editing || !isTauri()) {
    return (
      <label className="block space-y-1">
        <span className="text-sm text-muted-foreground">{label}</span>
        <input value={value} onChange={(event) => onChange(event.target.value)} className={`${inputClass} h-8 font-mono`} spellCheck={false} />
      </label>
    );
  }
  return (
    <p className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
      <span className="min-w-0 truncate" title={value}>{label}: {middleTruncate(value, 46)}</span>
      <button
        type="button"
        className="shrink-0 text-blue hover:underline"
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

export function BackupDialog({open, onClose}: {open: boolean; onClose(): void}) {
  const t = useT(appBasics);
  const root = useProject((state) => state.root);
  const name = useProject((state) => state.manifest?.name) ?? "project";
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{path: string; files: number} | null>(null);
  useEffect(() => {
    if (open && root) {
      setFolder(defaultBackupFolder(root));
      setDone(null);
    }
  }, [open, root]);
  if (!root) return null;
  const run = async () => {
    setBusy(true);
    try {
      const target = folder.trim().replaceAll("\\", "/");
      // Everything is saved first, so the backup has what the author sees.
      await useProject.getState().saveAll();
      const result = await project.backup(root, target, name);
      void setPref("backupFolder", target);
      setDone({path: result.path, files: result.files});
    } catch (error) {
      showError(t("backup.failed", {message: errorText(error)}), error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="glass-strong max-w-md border-white/10 bg-popover p-5">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Archive className="size-4" strokeWidth={1.75} />{t("backup.title")}</DialogTitle>
          <DialogDescription className="text-sm">{t("backup.description")}</DialogDescription>
        </DialogHeader>
        {done ? (
          <div className="space-y-2 rounded-md bg-success/[0.07] px-3 py-2.5">
            <p className="text-sm text-foreground">{t("backup.done", {count: done.files})}</p>
            <p className="truncate font-mono text-meta text-muted-foreground" title={done.path}>{middleTruncate(done.path, 60)}</p>
          </div>
        ) : (
          <FolderLine label={t("backup.folder")} value={folder} onChange={setFolder} pick={() => pickFolder(t("backup.folder"))} />
        )}
        <DialogFooter>
          {done ? (
            <>
              <Button variant="ghost" onClick={onClose}>{t("backup.close")}</Button>
              <Button onClick={() => void shell.reveal(done.path)}>
                <FolderOpen /> {t(platform === "macos" ? "backup.reveal.mac" : "backup.reveal")}
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={onClose} disabled={busy}>{t("backup.cancel")}</Button>
              <Button onClick={() => void run()} disabled={busy || !folder.trim()}>
                {busy ? <Loader2 className="animate-spin" /> : <Archive />} {t("backup.run")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RestoreDialog({open, onClose}: {open: boolean; onClose(): void}) {
  const t = useT(appBasics);
  const root = useProject((state) => state.root);
  const [zip, setZip] = useState("");
  const [parent, setParent] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setZip("");
    setParent(getPref("lastProjectLocation") ?? (root ? dirname(root) : ""));
  }, [open, root]);
  const choose = async () => {
    const [picked] = await pickFiles({title: t("restore.title"), extensions: ["zip"], name: t("restore.zipFilter")});
    if (picked) setZip(picked);
  };
  const run = async () => {
    setBusy(true);
    try {
      const file = zip.trim().replaceAll("\\", "/");
      const base = (file.split("/").pop() ?? "project").replace(/\.zip$/iu, "").replace(/ \d{4}-\d{2}-\d{2} \d{4}( \d+)?$/u, "");
      const result = await project.restore(file, parent.trim().replaceAll("\\", "/"), base);
      // Made by this Studio on this machine: trusted as it was; any other backup asks first, like any project from elsewhere.
      if (result.madeHere) await trustRestored(result.root, result.identity);
      toast(t("restore.done", {folder: result.root.split("/").pop() ?? result.root}));
      onClose();
      await openProject(result.root);
    } catch (error) {
      showError(t("restore.failed", {message: errorText(error)}), error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="glass-strong max-w-md border-white/10 bg-popover p-5">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ArchiveRestore className="size-4" strokeWidth={1.75} />{t("restore.title")}</DialogTitle>
          <DialogDescription className="text-sm">{t("restore.description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {isTauri() ? (
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => void choose()}>{t("restore.choose")}</Button>
              <span className="min-w-0 truncate text-sm text-muted-foreground" title={zip}>{zip ? middleTruncate(zip, 40) : t("restore.none")}</span>
            </div>
          ) : (
            <label className="block space-y-1">
              <span className="text-sm text-muted-foreground">{t("restore.zip")}</span>
              <input value={zip} onChange={(event) => setZip(event.target.value)} className={`${inputClass} h-8 font-mono`} spellCheck={false} />
            </label>
          )}
          <FolderLine label={t("restore.into")} value={parent} onChange={setParent} pick={() => pickFolder(t("restore.into"))} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t("backup.cancel")}</Button>
          <Button onClick={() => void run()} disabled={busy || !zip.trim() || !parent.trim()}>
            {busy ? <Loader2 className="animate-spin" /> : <ArchiveRestore />} {t("restore.run")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
