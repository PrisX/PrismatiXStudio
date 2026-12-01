import * as React from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {AlertTriangle, CheckCircle2, ChevronRight, CircleAlert, FileKey, FileUp, FolderOpen, Loader2} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {nativeFiles as messages} from "@/lib/i18n/messages/native-files";
import {extensionPackages as packageMessages} from "@/lib/i18n/messages/extension-packages";
import {fs, shell} from "@/lib/host/bridge";
import {isTauri, pickFiles} from "@/lib/host/native";
import {useProject} from "@/lib/project/store";
import {
  joinPath, platformOrder, sameRequirement, userFileProblems, userFilesFolder, type UserFileCheck,
} from "@/lib/extensions/user-files";
import {supplyUserFile, UserFileRefused, useUserFileChecks, useUserFiles} from "@/lib/extensions/user-files-store";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {TextButton} from "@/components/studio/form-bits";
import {Pill} from "@/components/studio/primitives";
import {platformLabel} from "./PackageBadges";

// Files a native extension's library needs that the game's maker supplies
// (`userFiles`): the extension's list of them per platform, this computer's
// first, each with where packing finds it and a picker that checks and copies
// one in; and the dialog Play and Ship open when a build would fail without
// one.

function useRelative() {
  const root = useProject((state) => state.root) ?? "";
  return (path: string) => (path.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? path.slice(root.length + 1) : path);
}

/** A file the author picks in a browser session, where the page gets bytes rather than a path. */
function pickBrowserFile(accept: string | undefined): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    if (accept) input.accept = accept;
    input.addEventListener("change", () => resolve(input.files?.[0] ?? null), {once: true});
    input.addEventListener("cancel", () => resolve(null), {once: true});
    input.click();
  });
}

/** Choose a file for a check: picked, verified, copied, reported. Resolves true when it was added. */
function useChooseFile() {
  const t = useT(messages);
  const relative = useRelative();
  return React.useCallback(async (check: UserFileCheck): Promise<boolean> => {
    const extension = check.name.includes(".") ? check.name.slice(check.name.lastIndexOf(".") + 1) : undefined;
    let source: {path: string} | {file: File};
    if (isTauri()) {
      const [path] = await pickFiles({title: t("pick.title", {name: check.name}), ...(extension ? {extensions: [extension], name: check.name} : {})});
      if (!path) return false;
      source = {path};
    } else {
      const file = await pickBrowserFile(extension ? `.${extension}` : undefined);
      if (!file) return false;
      source = {file};
    }
    try {
      const path = await supplyUserFile(check, source);
      toast.success(t("supplied", {path: relative(path)}));
      return true;
    } catch (error) {
      if (error instanceof UserFileRefused) {
        toast.error(error.reason === "sha256"
          ? t("refused.sha256", {name: check.name, extension: check.extension, sha: error.detail.slice(0, 16)})
          : t("refused.blocked", {path: error.detail}), {duration: 12_000});
      } else {
        showError(t("failed", {message: errorText(error)}), error);
      }
      return false;
    }
  }, [t, relative]);
}

function StatusIcon({check}: {check: UserFileCheck}) {
  const state = check.status.state;
  if (state === "found") return <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" strokeWidth={1.75} />;
  if (state === "mismatch") return <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" strokeWidth={1.75} />;
  return <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-danger" strokeWidth={1.75} />;
}

/** One required file: its status, where packing finds it (or will), the author's hint and a picker. */
export function UserFileRow({check, showPlatform = false, showExtension = false, quiet = false}: {
  check: UserFileCheck;
  showPlatform?: boolean;
  showExtension?: boolean;
  /** Another platform's file: shown, but not asking for attention. */
  quiet?: boolean;
}) {
  const t = useT(messages);
  const tp = useT(packageMessages);
  const root = useProject((state) => state.root) ?? "";
  const relative = useRelative();
  const choose = useChooseFile();
  const [busy, setBusy] = React.useState(false);
  const status = check.status;
  const found = status.state === "found";
  const run = async () => {
    setBusy(true);
    try {
      await choose(check);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={cn("flex items-start gap-2.5 px-3 py-2.5", quiet && found && "opacity-80")}>
      <StatusIcon check={check} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-mono text-xs text-foreground">{check.name}</span>
          <Pill tone={found ? "success" : status.state === "mismatch" ? "warning" : quiet ? "neutral" : "danger"}>
            {t(found ? "status.found" : status.state === "mismatch" ? "status.mismatch" : "status.missing")}
          </Pill>
          {showPlatform && <span className="text-2xs text-faint-foreground">{platformLabel(tp)(check.platform)}</span>}
          {showExtension && <span className="font-mono text-2xs text-faint-foreground">{check.extension}</span>}
        </div>
        {status.state === "missing" ? (
          <p className="truncate font-mono text-2xs text-faint-foreground">{t("status.goesIn", {path: `${userFilesFolder}/${check.platform}/${check.name}`})}</p>
        ) : (
          <button type="button" onClick={() => void shell.reveal(status.path)} title={status.path}
            className={cn("block max-w-full truncate text-left font-mono text-2xs hover:underline", status.state === "mismatch" ? "text-warning" : "text-faint-foreground")}>
            {status.state === "mismatch"
              ? t("status.notAccepted", {path: relative(status.path), sha: status.sha256.slice(0, 12)})
              : t("status.using", {path: relative(status.path)})}
          </button>
        )}
        {status.state !== "missing" && status.origin === "environment" && <p className="text-2xs text-faint-foreground">{t("status.environment")}</p>}
        {check.hint && <p className="text-2xs leading-relaxed text-muted-foreground">{check.hint}</p>}
        {check.sha256s && <p className="text-2xs text-faint-foreground">{t("status.versions", {count: check.sha256s.length})}</p>}
      </div>
      <Button size="xs" variant={found || quiet ? "secondary" : "default"} disabled={busy || !root} onClick={() => void run()}>
        {busy ? <Loader2 className="animate-spin" /> : <FileUp />} {found ? t("replace") : t("choose")}
      </Button>
    </div>
  );
}

/** Opens the folder a platform's files go in (created when missing). */
async function openFolder(root: string, platform: string) {
  const folder = joinPath(root, userFilesFolder, platform);
  try {
    await fs.mkdir(folder);
    await shell.open(folder);
  } catch (error) {
    showError(null, error);
  }
}

/**
 * An extension's files to supply, in its details: this computer's platform
 * first and in full, the others (what shipping to them needs) folded away
 * until asked for or until one of them is the only thing there is.
 */
export function UserFilesSection({manifestRel}: {manifestRel: string}) {
  const t = useT(messages);
  const tp = useT(packageMessages);
  const root = useProject((state) => state.root) ?? "";
  const {checks: all, host, loaded} = useUserFileChecks();
  const checks = React.useMemo(() => all.filter((check) => check.manifest === manifestRel), [all, manifestRel]);
  const [othersOpen, setOthersOpen] = React.useState(false);
  if (!loaded || checks.length === 0) return null;
  const label = platformLabel(tp);
  const platforms = platformOrder(checks.map((check) => check.platform), host);
  const here = host ? checks.filter((check) => check.platform === host) : [];
  const others = platforms.filter((platform) => platform !== host);
  const otherMissing = checks.filter((check) => check.platform !== host && check.status.state !== "found").length;
  const showOthers = othersOpen || here.length === 0;
  return (
    <section className="hairline-b max-h-[45%] shrink-0 overflow-y-auto px-4 py-3" data-testid="user-files">
      <div className="mx-auto max-w-3xl space-y-2.5">
        <div className="flex items-start gap-2">
          <FileKey className="mt-0.5 size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-medium text-foreground">{t("section.title")}</h3>
            <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">{t("section.description")}</p>
          </div>
          <TextButton icon={FolderOpen} onClick={() => void openFolder(root, here.length > 0 ? host! : platforms[0]!)}
            title={`${userFilesFolder}/${here.length > 0 ? host : platforms[0]}`}>{t("section.openFolder")}</TextButton>
        </div>

        {host && here.length > 0 && (
          <div className="space-y-1">
            <p className="flex items-baseline gap-2 text-2xs">
              <span className="font-medium text-foreground">{t("section.host", {platform: label(host)})}</span>
              <span className="text-faint-foreground">{t("section.hostNote")}</span>
            </p>
            <div className="well divide-y divide-white/[0.04] rounded-lg">
              {here.map((check) => <UserFileRow key={check.name} check={check} />)}
            </div>
          </div>
        )}
        {host && here.length === 0 && <p className="text-2xs text-faint-foreground">{t("section.notHere", {platform: label(host)})}</p>}

        {others.length > 0 && (
          <div className="space-y-1">
            <button type="button" onClick={() => setOthersOpen((open) => !open)} disabled={here.length === 0}
              className="flex items-center gap-1.5 text-2xs text-muted-foreground hover:text-foreground disabled:pointer-events-none">
              {here.length > 0 && <ChevronRight className={cn("size-3 transition-transform", showOthers && "rotate-90")} strokeWidth={1.75} />}
              <span className="font-medium">{t("section.others")}</span>
              <span className="text-faint-foreground">{t("section.othersNote")}</span>
              {!showOthers && <span className="text-faint-foreground">· {others.map(label).join(", ")}</span>}
              {!showOthers && otherMissing > 0 && <Pill>{t("gate.remaining", {count: otherMissing})}</Pill>}
            </button>
            {showOthers && (
              <div className="well divide-y divide-white/[0.04] rounded-lg">
                {others.flatMap((platform) => checks.filter((check) => check.platform === platform))
                  .map((check) => <UserFileRow key={`${check.platform}/${check.name}`} check={check} showPlatform quiet />)}
              </div>
            )}
          </div>
        )}
        <p className="text-2xs leading-relaxed text-faint-foreground">{t("section.license")}</p>
      </div>
    </section>
  );
}

/** How many of this computer's files a registered extension is missing (for its list entry). */
export function useMissingHere(): Map<string, number> {
  const {checks, host} = useUserFileChecks();
  return React.useMemo(() => {
    const counts = new Map<string, number>();
    if (!host) return counts;
    for (const check of userFileProblems(checks, [host])) counts.set(check.manifest, (counts.get(check.manifest) ?? 0) + 1);
    return counts;
  }, [checks, host]);
}

/**
 * The question Play and Ship ask (ensureUserFiles) when a build would fail
 * without a file: the files, each with its picker, and Continue once every
 * one is in place.
 */
export function UserFilesDialog() {
  const t = useT(messages);
  const tp = useT(packageMessages);
  const gate = useUserFiles((state) => state.gate);
  const checks = useUserFiles((state) => state.checks) ?? [];
  // The files asked about stay listed as they are supplied, so the author sees each one done.
  const asked = React.useMemo(() => (gate ? userFileProblems(useUserFiles.getState().checks ?? [], gate.platforms) : []), [gate]);
  const rows = asked.map((item) => checks.find((check) => sameRequirement(check, item)) ?? item);
  const remaining = rows.filter((row) => row.status.state !== "found").length;
  const purpose = gate?.purpose ?? "play";
  const label = platformLabel(tp);
  return (
    <Dialog open={gate !== null} onOpenChange={(open) => !open && useUserFiles.getState().answer(false)}>
      <DialogContent className="glass-strong max-h-[86vh] max-w-lg grid-rows-[auto_minmax(0,1fr)_auto] border-white/10" data-testid="user-files-dialog">
        <DialogHeader>
          <DialogTitle className="text-base">{t(purpose === "ship" ? "gate.title.ship" : "gate.title.play")}</DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            {purpose === "ship"
              ? t("gate.description.ship", {platforms: (gate?.platforms ?? []).map(label).join(", ")})
              : t("gate.description.play")}
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-6 min-h-0 overflow-y-auto px-6">
          <div className="well divide-y divide-white/[0.04] rounded-lg">
            {rows.map((check) => (
              <UserFileRow key={`${check.manifest}/${check.platform}/${check.name}`} check={check} showExtension
                showPlatform={(gate?.platforms.length ?? 0) > 1} />
            ))}
          </div>
        </div>
        <DialogFooter className="items-center">
          <span className={cn("mr-auto text-2xs", remaining === 0 ? "text-success" : "text-faint-foreground")}>
            {remaining === 0 ? t("gate.ready") : t("gate.remaining", {count: remaining})}
          </span>
          <Button variant="ghost" size="sm" onClick={() => useUserFiles.getState().answer(false)}>{t("gate.cancel")}</Button>
          <Button size="sm" disabled={remaining > 0} onClick={() => useUserFiles.getState().answer(true)}>
            {t(purpose === "ship" ? "gate.continue.ship" : "gate.continue.play")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default UserFilesDialog;
