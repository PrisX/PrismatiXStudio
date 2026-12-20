import * as React from "react";
import {BookOpen, Download, ExternalLink, FileKey2, Loader2, PackageCheck, PackageOpen, PencilLine, Trash2} from "lucide-react";
import {toast} from "sonner";
import {useLocale, useT} from "@/lib/i18n";
import {extensionPackages as messages} from "@/lib/i18n/messages/extension-packages";
import {fileUrl, fs, shell} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {errorText, showError} from "@/components/studio/error-toast";
import {errorLine} from "@/lib/error-wording";
import type {Locale} from "@/lib/i18n/locale";
import {officialPacks, packSummary, packTitle, useOfficialPacks, type OfficialPack} from "@/lib/extensions/official";
import {packages, type InstalledPackage} from "@/lib/extensions/packages";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {IssueLine, TextButton} from "@/components/studio/form-bits";
import {InfoTip} from "@/components/studio/info-tip";
import {Pill} from "@/components/studio/primitives";
import {Markdown} from "@/workspaces/project/ui/Markdown";
import {RemovePackageDialog, type useInstallFlow} from "./PackageDialogs";
import {usePackEditors} from "@/workspaces/packs/state";
import {packMessages} from "@/lib/i18n/messages/packs";

/** A folder's or a pack's problem in the author's language (its English text stays as the tooltip). */
const problemText = (problem: {code: string; message: string}, locale: Locale) => errorLine(Object.assign(new Error(problem.message), {code: problem.code}), locale);

/** The official packs whose content has an editor in the Studio. */
const editors: Record<string, () => void> = {
  "prisx/tips": () => usePackEditors.getState().openTips(),
  "prisx/phone": () => usePackEditors.getState().openPhone(),
};

/**
 * 官方擴充包: the packs of PrisX/prismatix-extensions the Studio comes with
 * (bridge/official-packs.ts), as cards with a picture, the pack's name and
 * one line in the interface language (its own words), Install / Remove, and
 * its guide. Installing is the same prompt as any .pxext (inspect, what it
 * may do, native code consent, confirm, `extension add`).
 */
export function OfficialPacksSection({installed, flow, paused, onRemoved}: {
  installed: InstalledPackage[];
  flow: ReturnType<typeof useInstallFlow>;
  /** The project is not trusted: nothing can be installed yet. */
  paused: boolean;
  onRemoved(): void;
}) {
  const t = useT(messages);
  const locale = useLocale((state) => state.locale);
  const official = useOfficialPacks();
  const [guide, setGuide] = React.useState<OfficialPack | null>(null);
  const packs = official.value?.packs ?? [];
  if (official.value && packs.length === 0 && !official.value.problem) return null;
  return (
    <section className="space-y-3" data-testid="official-packs">
      <div className="flex items-center gap-1">
        <h3 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{t("official.title")}</h3>
        <InfoTip label={t("official.title")}>{t("official.hint")}</InfoTip>
      </div>
      {official.error && <IssueLine level="error">{official.error}</IssueLine>}
      {official.value?.problem && <IssueLine level="error"><span title={official.value.problem.message}>{problemText(official.value.problem, locale)}</span></IssueLine>}
      {!official.value && !official.error && <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /></div>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">
        {packs.map((pack) => (
          <PackCard key={pack.id} pack={pack} have={installed.find((item) => item.id === pack.id)} flow={flow} paused={paused}
            onGuide={() => setGuide(pack)} onRemoved={onRemoved} />
        ))}
      </div>
      <GuideDialog pack={guide} sourceRoot={official.value?.source?.root ?? null} onClose={() => setGuide(null)} />
    </section>
  );
}

function PackCard({pack, have, flow, paused, onGuide, onRemoved}: {
  pack: OfficialPack;
  have: InstalledPackage | undefined;
  flow: ReturnType<typeof useInstallFlow>;
  paused: boolean;
  onGuide(): void;
  onRemoved(): void;
}) {
  const t = useT(messages);
  const locale = useLocale((state) => state.locale);
  const root = useProject((state) => state.root) ?? "";
  const tp = useT(packMessages);
  const [busy, setBusy] = React.useState<"prepare" | "remove" | null>(null);
  const title = packTitle(pack, locale);
  const summary = packSummary(pack, locale);
  const newer = have && have.version !== pack.version ? pack.version : null;

  const install = async () => {
    setBusy("prepare");
    try {
      const {file} = await officialPacks.file(pack.name);
      void flow.request(file, title, undefined, {displayName: title, ...(summary ? {description: summary} : {})});
    } catch (error) {
      showError(t("official.prepareFailed", {name: title, message: errorText(error)}), error);
    } finally {
      setBusy(null);
    }
  };
  const [asking, setAsking] = React.useState(false);
  const remove = async () => {
    setAsking(false);
    if (!have) return;
    setBusy("remove");
    try {
      await useProject.getState().saveAll();
      await packages.remove(root, have.id);
      await useProject.getState().reload();
      toast.success(t("removed", {id: have.id}));
      onRemoved();
    } catch (error) {
      showError(t("failed", {message: errorText(error)}), error);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="card flex flex-col overflow-hidden rounded-lg" data-testid={`official-pack-${pack.name}`}>
      <RemovePackageDialog id={asking && have ? have.id : null} onCancel={() => setAsking(false)} onConfirm={() => void remove()} />
      <div className="relative aspect-video w-full overflow-hidden border-b border-edge bg-black">
        {pack.preview
          ? <img src={fileUrl(pack.preview)} alt="" draggable={false} className="size-full object-cover" />
          : <div className="flex size-full items-center justify-center"><PackageOpen className="size-6 text-faint-foreground" strokeWidth={1.5} /></div>}
        {/* On a dark backing: the pack's picture can be light anywhere. */}
        {have && <span className="absolute top-2 right-2 rounded-full bg-black/80"><Pill tone="success"><PackageCheck className="size-3" />{t("official.installed", {version: have.version})}</Pill></span>}
      </div>
      <div className="flex flex-1 flex-col gap-1 px-3 pt-2.5 pb-2">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-sm font-semibold tracking-[-0.01em] text-foreground">{title}</span>
          <span className="ml-auto shrink-0 font-mono text-xs text-faint-foreground">{pack.version}</span>
        </div>
        <span className="truncate font-mono text-xs text-faint-foreground">{pack.id}</span>
        {summary && <p className="line-clamp-2 text-sm leading-snug text-muted-foreground" title={summary}>{summary}</p>}
        {pack.userFiles && pack.userFiles.length > 0 && <UserFilesNote files={pack.userFiles} />}
        {pack.problem && <IssueLine level="error"><span title={pack.problem.message}>{problemText(pack.problem, locale)}</span></IssueLine>}
      </div>
      <div className="flex items-center gap-1 border-t border-edge bg-surface px-2 py-1.5">
        <TextButton icon={BookOpen} disabled={!pack.guide && !pack.homepage} onClick={onGuide}>{t("official.guide")}</TextButton>
        <span className="ml-auto flex items-center gap-1">
          {busy && <Loader2 className="size-3.5 animate-spin text-faint-foreground" />}
          {have ? (
            <>
              {/* A pack with an editor in the Studio (lib/packs/declarations.ts): its content, edited as forms. */}
              {editors[pack.id] && <TextButton icon={PencilLine} onClick={editors[pack.id]}>{tp("data.edit")}</TextButton>}
              {newer && <Button size="sm" variant="secondary" disabled={busy !== null || paused} onClick={() => void install()}><Download />{t("official.newer", {version: newer})}</Button>}
              <TextButton icon={Trash2} tone="danger" disabled={busy !== null || paused} onClick={() => setAsking(true)} aria-label={t("remove")} title={t("remove")} />
            </>
          ) : (
            <Button size="sm" disabled={busy !== null || paused || !pack.file} title={paused ? t("official.untrusted") : undefined} onClick={() => void install()}>
              <Download />{busy === "prepare" ? t("official.preparing", {name: title}) : t("official.install")}
            </Button>
          )}
        </span>
      </div>
    </div>
  );
}

/**
 * A file the pack cannot bring (a vendor runtime such as Live2D's Cubism
 * Core): the author gets it from its maker and accepts its licence. The
 * pack's own note (manifest `userFiles[].hint`) is one step away.
 */
function UserFilesNote({files}: {files: {name: string; hint?: string}[]}) {
  const t = useT(messages);
  const names = files.map((file) => file.name).join(", ");
  return (
    <div className="mt-1 flex items-start gap-1.5 rounded-md border border-warning/30 bg-warning/5 px-2 py-1.5 text-sm leading-snug text-foreground" data-testid="official-user-files">
      <FileKey2 className="mt-0.5 size-3.5 shrink-0 text-warning" strokeWidth={1.75} />
      <span className="min-w-0 flex-1">{t("official.userFiles", {names})}</span>
      <InfoTip label={t("official.userFiles", {names})}>
        <span className="block">{t("official.userFilesHint")}</span>
        {files.filter((file) => file.hint).map((file) => <span key={file.name} className="mt-1.5 block text-muted-foreground">{file.hint}</span>)}
      </InfoTip>
    </div>
  );
}

/** The pack's guide in the Studio's reader, with its page on the web one click away. */
function GuideDialog({pack, sourceRoot, onClose}: {pack: OfficialPack | null; sourceRoot: string | null; onClose(): void}) {
  const t = useT(messages);
  const locale = useLocale((state) => state.locale);
  const [source, setSource] = React.useState<string | null>(null);
  React.useEffect(() => {
    setSource(null);
    if (!pack?.guide) return;
    let cancelled = false;
    void fs.read(pack.guide).then((text) => !cancelled && setSource(text)).catch(() => !cancelled && setSource(""));
    return () => {
      cancelled = true;
    };
  }, [pack?.guide]);
  const roots = React.useMemo(() => [sourceRoot, pack?.guide ? pack.guide.slice(0, pack.guide.lastIndexOf("/")) : null], [sourceRoot, pack?.guide]);
  return (
    <Dialog open={pack !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="glass-strong flex max-h-[86vh] max-w-3xl flex-col border-white/10 sm:max-w-3xl">
        {pack && (
          <>
            <DialogHeader>
              <DialogTitle className="text-base">{packTitle(pack, locale)}</DialogTitle>
              <DialogDescription className="flex items-center gap-2 text-sm">
                <span className="font-mono">{pack.id}</span>
                {pack.homepage && <TextButton icon={ExternalLink} className="ml-auto" onClick={() => void shell.openUrl(pack.homepage!)}>{t("official.guideOnline")}</TextButton>}
              </DialogDescription>
            </DialogHeader>
            <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6 pb-2">
              {source === null && pack.guide ? <Loader2 className="size-4 animate-spin text-faint-foreground" />
                : source ? <Markdown source={source} path={pack.guide!} roots={roots} onLink={(target) => {
                  if (target.kind === "external") void shell.openUrl(target.url);
                }} /> : null}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
