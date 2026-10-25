import {useEffect, useMemo, useState} from "react";
import {AlertTriangle, Check, ClipboardCopy, FolderOpen, Info, Loader2, PackagePlus, X} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {studioExtensions as messages} from "@/lib/i18n/messages/studio-extensions";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {formatBytes} from "@/lib/assets/format";
import {isTauri, pickFiles, pickFolder} from "@/lib/host/native";
import {fs} from "@/lib/host/bridge";
import {
  ImporterUnavailable, planImport, setEnabled, useContributedImporters, useStudioHost, type ContributedImporter,
} from "@/lib/extensions/studio/host";
import {checkPlan, copyPlan, folderName, listSource, renamed, snippetFor, type ImportPlan} from "@/lib/extensions/studio/importers";
import type {ImportSource} from "@/lib/extensions/studio/sandbox";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {copyText, useAssetDialogs} from "./actions";

// An extension's importer, run from Assets' import menu: pick, let the
// extension plan, review, copy. The extension only proposes; the user sees
// the folder, the files and the extension's notes before anything is written.

const dialogClass = "glass-strong border-white/10 bg-popover";
const invalidName = /[<>:"/\\|?*\u0000-\u001f]/u;

type Phase =
  | {kind: "picking"}
  | {kind: "working"; message: string}
  | {kind: "unavailable"; status: string}
  | {kind: "failed"; message: string}
  | {kind: "review"; source: ImportSource; plan: ImportPlan}
  | {kind: "copying"; done: number; total: number}
  | {kind: "done"; plan: ImportPlan; open?: string};

/** The file-picker filter for an importer's `accept` globs (`*.motion3.json` -> `motion3.json`). */
function extensionsOf(accept: readonly string[] | undefined): string[] | undefined {
  const extensions = (accept ?? []).map((glob) => /^\*\.([^*?]+)$/u.exec(glob)?.[1]).filter((item): item is string => item !== undefined);
  return extensions.length > 0 && extensions.length === accept?.length ? extensions : undefined;
}

type Picked = {directory: string} | {files: string[]};

export function ExtensionImportDialog({qualifiedId, picked}: {qualifiedId: string; picked?: Picked}) {
  const importer = useContributedImporters().find((item) => item.qualifiedId === qualifiedId);
  const close = () => useAssetDialogs.getState().set({extensionImport: null});
  if (!importer) return null;
  return <ImportFlow importer={importer} initial={picked} onClose={close} />;
}

function ImportFlow({importer, initial, onClose}: {importer: ContributedImporter; initial?: Picked; onClose(): void}) {
  const t = useT(messages);
  const root = useProject((state) => state.root);
  const side = useStudioHost((state) => state.sides[importer.extensionId]);
  const [phase, setPhase] = useState<Phase>({kind: "picking"});
  const [picked, setPicked] = useState<Picked | null>(initial ?? null);
  const [name, setName] = useState("");
  const [exists, setExists] = useState(false);
  const [showFiles, setShowFiles] = useState(false);
  const [copied, setCopied] = useState(false);

  // Pick once, when the dialog opens (unless the caller already did).
  useEffect(() => {
    if (initial) return;
    let alive = true;
    void (async () => {
      if (!isTauri()) {
        setPhase({kind: "failed", message: t("import.desktopOnly")});
        return;
      }
      const choice = importer.pick === "directory"
        ? await pickFolder(t("import.pickFolder", {name: importer.displayName})).then((directory) => (directory ? {directory} : null))
        : await pickFiles({title: t("import.pickFiles", {name: importer.displayName}), extensions: extensionsOf(importer.accept), name: importer.displayName})
          .then((files) => (files.length > 0 ? {files} : null));
      if (!alive) return;
      if (!choice) onClose();
      else setPicked(choice);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const plan = async (choice: NonNullable<typeof picked>) => {
    const label = "directory" in choice ? folderName(choice.directory) : choice.files.map(folderName).join(", ");
    try {
      setPhase({kind: "working", message: t("import.reading", {name: label})});
      const source = await listSource(choice);
      setPhase({kind: "working", message: t("import.planning", {extension: importer.extensionId})});
      const checked = checkPlan(await planImport(importer.qualifiedId, source), source);
      setName(folderName(checked.folder));
      setShowFiles(false);
      setPhase({kind: "review", source, plan: checked});
    } catch (error) {
      if (error instanceof ImporterUnavailable) setPhase({kind: "unavailable", status: error.status});
      else setPhase({kind: "failed", message: (error as Error).message});
    }
  };

  useEffect(() => {
    if (picked) void plan(picked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked]);

  // Waiting for consent: plan as soon as the side loads.
  useEffect(() => {
    if (phase.kind === "unavailable" && side?.status === "loaded" && picked) void plan(picked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase.kind, side?.status]);

  const review = phase.kind === "review" ? phase : null;
  const finalPlan = useMemo(() => (review && name.trim() ? renamed(review.plan, name.trim()) : review?.plan ?? null), [review, name]);
  const nameError = review && (!name.trim() || invalidName.test(name) || /[. ]$/u.test(name)) ? t("import.invalidName") : null;

  useEffect(() => {
    if (!root || !finalPlan || nameError) return;
    let alive = true;
    const timer = setTimeout(() => void fs.stat(`${root}/${finalPlan.folder}`).then((info) => alive && setExists(info.exists)), 120);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [root, finalPlan, nameError]);

  const errors = review?.plan.notes.filter((note) => note.level === "error") ?? [];
  const blocked = !finalPlan || Boolean(nameError) || exists || errors.length > 0;

  const apply = async () => {
    if (!root || !review || !finalPlan || blocked) return;
    setPhase({kind: "copying", done: 0, total: finalPlan.files.length});
    try {
      const target = await copyPlan(root, review.source, finalPlan, (done, total) => setPhase({kind: "copying", done, total}));
      void useProject.getState().refreshFiles();
      setPhase({kind: "done", plan: finalPlan, ...(finalPlan.open ? {open: `${target}/${finalPlan.open}`} : {})});
    } catch (error) {
      setPhase({kind: "failed", message: (error as Error).message});
    }
  };

  if (phase.kind === "picking" && !picked) return null;
  const totalSize = finalPlan?.files.reduce((sum, file) => sum + file.size, 0) ?? 0;
  const skipped = review ? review.source.files.length - review.plan.files.length : 0;
  const snippet = phase.kind === "done" ? snippetFor(phase.plan) : undefined;

  return (
    <Dialog open onOpenChange={(open) => !open && phase.kind !== "copying" && onClose()}>
      <DialogContent className={cn(dialogClass, "sm:max-w-lg")} data-testid="extension-import">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><PackagePlus className="size-4 text-muted-foreground" strokeWidth={1.75} />{t("import.add", {name: importer.displayName})}</DialogTitle>
          <DialogDescription className="truncate font-mono text-2xs">
            {review ? t("import.from", {path: review.source.base}) : importer.description ?? importer.extensionId}
          </DialogDescription>
        </DialogHeader>

        {phase.kind === "working" && (
          <p className="flex items-center gap-2 py-6 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{phase.message}</p>
        )}

        {phase.kind === "unavailable" && (
          <div className="space-y-3 py-2">
            <p className="text-xs leading-relaxed text-muted-foreground">
              {phase.status === "asking" || phase.status === "notAllowed"
                ? t("import.notAllowed", {extension: importer.extensionId})
                : t("import.notLoaded", {extension: importer.extensionId, status: phase.status})}
            </p>
            <div className="flex gap-2">
              {(phase.status === "asking" || phase.status === "notAllowed") && (
                <Button size="sm" onClick={() => setEnabled(importer.extensionId, true)}>{t("import.allow")}</Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => picked && void plan(picked)}>{t("import.retry")}</Button>
              <Button size="sm" variant="ghost" onClick={() => {
                onClose();
                useNav.getState().show({workspace: "extensions", item: "studio"});
              }}>{t("import.openExtensions")}</Button>
            </div>
          </div>
        )}

        {phase.kind === "failed" && (
          <p className="flex items-start gap-2 rounded-md border border-danger/25 bg-danger/8 p-2.5 text-xs text-danger">
            <X className="mt-0.5 size-3.5 shrink-0" />{t("import.failed", {message: phase.message})}
          </p>
        )}

        {review && finalPlan && (
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-2xs text-faint-foreground" htmlFor="extension-import-name">{t("import.name")}</label>
              <div className="field flex h-8 items-center rounded-md pl-2.5 text-sm">
                <span className="shrink-0 font-mono text-2xs text-faint-foreground">{finalPlan.folder.slice(0, finalPlan.folder.length - folderName(finalPlan.folder).length)}</span>
                <input
                  id="extension-import-name"
                  autoFocus
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) void apply();
                  }}
                  className="h-full min-w-0 flex-1 bg-transparent pr-2.5 font-mono text-xs text-foreground outline-none"
                />
              </div>
              {nameError && <p className="text-2xs text-danger">{nameError}</p>}
              {!nameError && exists && <p className="text-2xs text-danger">{t("import.exists", {folder: finalPlan.folder})}</p>}
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-2xs text-muted-foreground">
                <span>{t("import.summary", {count: finalPlan.files.length, size: formatBytes(totalSize)})}</span>
                <button type="button" className="text-blue hover:underline" onClick={() => setShowFiles((value) => !value)}>
                  {showFiles ? t("import.hideFiles") : t("import.showFiles")}
                </button>
              </div>
              {showFiles && (
                <div className="well max-h-44 overflow-y-auto rounded-md p-1">
                  {finalPlan.files.slice(0, 400).map((file) => (
                    <div key={file.to} className="flex justify-between gap-3 px-1.5 py-0.5 font-mono text-2xs">
                      <span className="truncate text-muted-foreground">{file.to}</span>
                      <span className="shrink-0 tabular-nums text-faint-foreground">{formatBytes(file.size)}</span>
                    </div>
                  ))}
                </div>
              )}
              {skipped > 0 && <p className="text-2xs text-faint-foreground">{t("import.skipped", {count: skipped})}</p>}
            </div>

            {review.plan.notes.length > 0 && (
              <ul className="space-y-1.5">
                {review.plan.notes.map((note, index) => (
                  <li
                    key={index}
                    className={cn("flex items-start gap-2 rounded-md border p-2 text-xs leading-relaxed",
                      note.level === "error" ? "border-danger/25 bg-danger/8 text-danger"
                        : note.level === "warning" ? "border-warning/25 bg-warning/8 text-foreground" : "border-edge bg-surface text-muted-foreground")}
                  >
                    {note.level === "info"
                      ? <Info className="mt-0.5 size-3.5 shrink-0 text-faint-foreground" />
                      : <AlertTriangle className={cn("mt-0.5 size-3.5 shrink-0", note.level === "error" ? "text-danger" : "text-warning")} />}
                    <span className="whitespace-pre-line">{note.message}</span>
                  </li>
                ))}
              </ul>
            )}
            {errors.length > 0 && <p className="text-2xs text-danger">{t("import.blocked")}</p>}
          </div>
        )}

        {phase.kind === "copying" && (
          <p className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />{t("import.copying", {done: phase.done, total: phase.total})}
          </p>
        )}

        {phase.kind === "done" && (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-xs text-foreground"><Check className="size-3.5 text-success" />{t("import.done", {folder: phase.plan.folder})}</p>
            {snippet && (
              <div className="space-y-1">
                <p className="text-2xs text-muted-foreground">{t("import.snippet")}</p>
                <div className="well flex items-start gap-2 rounded-md p-2">
                  <pre className="min-w-0 flex-1 overflow-x-auto whitespace-pre font-mono text-2xs text-foreground">{snippet}</pre>
                  <Button size="xs" variant="ghost" onClick={() => void copyText(snippet).then(() => setCopied(true))}>
                    {copied ? <Check /> : <ClipboardCopy />} {copied ? t("import.copied") : t("import.copy")}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          {phase.kind === "done" ? (
            <>
              {phase.open && (
                <Button variant="secondary" onClick={() => {
                  onClose();
                  useNav.getState().show({workspace: "assets", path: phase.open});
                }}><FolderOpen /> {t("import.reveal")}</Button>
              )}
              <Button onClick={onClose}>{t("import.close")}</Button>
            </>
          ) : (
            <>
              <Button variant="ghost" disabled={phase.kind === "copying"} onClick={onClose}>{t("import.cancel")}</Button>
              {review && <Button disabled={blocked} onClick={() => void apply()}><PackagePlus /> {t("import.apply")}</Button>}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
