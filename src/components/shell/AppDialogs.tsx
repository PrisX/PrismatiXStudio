import {lazy, Suspense, useEffect, useState} from "react";
import {BookOpen, ChevronRight, Code2, Copy, Globe, ScrollText} from "lucide-react";
import {create} from "zustand";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {shell} from "@/lib/host/bridge";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {studioVersions, versionsText, type StudioVersions} from "@/lib/about";
import {siteUrl, sourceUrl} from "@/lib/studio-links";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {PrismMark} from "./TitleBar";

// About, Preferences and the documentation, reachable with or without an
// open project: from the Help menu, the macOS app menu and Home. With a
// project open, Preferences and the docs are its Project workspace pages;
// without one they open here as dialogs.

type AppDialog = "about" | "preferences" | "docs" | "report" | "backup" | "share" | "restore" | "howto";

export const useAppDialogs = create<{open: AppDialog | null}>(() => ({open: null}));

const PreferencesSection = lazy(() => import("@/workspaces/project/sections/PreferencesSection").then((module) => ({default: module.PreferencesSection})));
const DocsSection = lazy(() => import("@/workspaces/project/sections/DocsSection").then((module) => ({default: module.DocsSection})));
const ReportDialog = lazy(() => import("./ReportDialog"));
const BackupDialog = lazy(() => import("./BackupDialogs").then((module) => ({default: module.BackupDialog})));
const RestoreDialog = lazy(() => import("./BackupDialogs").then((module) => ({default: module.RestoreDialog})));
const HowToDialog = lazy(() => import("./HowTo").then((module) => ({default: module.HowToDialog})));

/** Opens About, Preferences, the docs or the problem report, in the project when one is open. */
export function openAppDialog(which: AppDialog) {
  if (useProject.getState().root && (which === "preferences" || which === "docs")) {
    useNav.getState().show({workspace: "project", item: which});
    return;
  }
  useAppDialogs.setState({open: which});
}

export function AppDialogs() {
  const open = useAppDialogs((state) => state.open);
  const close = () => useAppDialogs.setState({open: null});
  const [used, setUsed] = useState<ReadonlySet<AppDialog>>(new Set());
  useEffect(() => {
    if (open && !used.has(open)) setUsed(new Set([...used, open]));
  }, [open, used]);
  return (
    <>
      <AboutDialog open={open === "about"} onClose={close} />
      {used.has("preferences") && (
        <Dialog open={open === "preferences"} onOpenChange={(next) => !next && close()}>
          <DialogContent className="glass-strong flex h-[min(86vh,47.5rem)] max-w-[min(53.75rem,calc(100%-2rem))] flex-col gap-0 overflow-hidden border-white/10 bg-popover p-0 sm:max-w-[min(53.75rem,calc(100%-2rem))]">
            <DialogTitle className="sr-only"><PreferencesTitle /></DialogTitle>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <Suspense fallback={null}><PreferencesSection /></Suspense>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {used.has("docs") && (
        <Dialog open={open === "docs"} onOpenChange={(next) => !next && close()}>
          <DialogContent className="glass-strong flex h-[min(90vh,56.25rem)] max-w-[min(75rem,calc(100%-2rem))] flex-col gap-0 overflow-hidden border-white/10 bg-popover p-0 sm:max-w-[min(75rem,calc(100%-2rem))]">
            <DialogTitle className="sr-only"><DocsTitle /></DialogTitle>
            <div className="flex min-h-0 flex-1">
              <Suspense fallback={null}><DocsSection request={null} /></Suspense>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {used.has("report") && <Suspense fallback={null}><ReportDialog open={open === "report"} onClose={close} /></Suspense>}
      {used.has("backup") && <Suspense fallback={null}><BackupDialog kind="full" open={open === "backup"} onClose={close} /></Suspense>}
      {used.has("share") && <Suspense fallback={null}><BackupDialog kind="share" open={open === "share"} onClose={close} /></Suspense>}
      {used.has("restore") && <Suspense fallback={null}><RestoreDialog open={open === "restore"} onClose={close} /></Suspense>}
      {used.has("howto") && <Suspense fallback={null}><HowToDialog open={open === "howto"} onClose={close} /></Suspense>}
    </>
  );
}

function PreferencesTitle() {
  return <>{useT(appBasics)("help.preferences")}</>;
}

function DocsTitle() {
  return <>{useT(appBasics)("about.docs")}</>;
}

function AboutDialog({open, onClose}: {open: boolean; onClose(): void}) {
  const t = useT(appBasics);
  const [versions, setVersions] = useState<StudioVersions | null>(null);
  const [licenses, setLicenses] = useState<string | null | undefined>(undefined);
  const [showLicenses, setShowLicenses] = useState(false);
  useEffect(() => {
    if (open && !versions) void studioVersions().then(setVersions);
  }, [open, versions]);
  useEffect(() => {
    if (!showLicenses || licenses !== undefined) return;
    void fetch("/third-party-notices.txt")
      .then((response) => (response.ok ? response.text() : null))
      .then((text) => setLicenses(text && !text.trimStart().startsWith("<") ? text : null), () => setLicenses(null));
  }, [showLicenses, licenses]);

  const link = (icon: typeof Globe, label: string, onClick: () => void) => {
    const Icon = icon;
    return (
      <Button variant="ghost" size="sm" className="h-8" onClick={onClick}>
        <Icon strokeWidth={1.75} /> {label}
      </Button>
    );
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className={cn("glass-strong max-w-md border-white/10 bg-popover", showLicenses && "max-w-2xl sm:max-w-2xl")}>
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex size-12 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04]">
              <PrismMark className="size-7" />
            </div>
            <div className="min-w-0">
              <DialogTitle>PrismatiX Studio</DialogTitle>
              <DialogDescription className="mt-0.5">{versions ? t("about.version", {version: versions.studio}) : "…"}</DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="space-y-1 text-sm text-foreground">
          <p className="selectable">{versions ? (versions.engine ? t("about.engine", {version: versions.engine}) : t("about.engineNone")) : "…"}</p>
          <p className="selectable text-muted-foreground">{t("about.build", {build: versions?.build ?? "…"})}</p>
          <p className="selectable text-muted-foreground">{t("about.license")}</p>
        </div>
        <div className="-mx-2 flex flex-wrap items-center gap-1">
          {link(Globe, t("about.site"), () => void shell.openUrl(siteUrl))}
          {link(BookOpen, t("about.docs"), () => {
            onClose();
            openAppDialog("docs");
          })}
          {link(Code2, t("about.source"), () => void shell.openUrl(sourceUrl))}
          {link(Copy, t("about.copy"), () => {
            if (!versions) return;
            void navigator.clipboard.writeText(versionsText(versions)).then(() => toast.success(t("about.copied")));
          })}
        </div>
        <div>
          <button
            type="button"
            aria-expanded={showLicenses}
            onClick={() => setShowLicenses((value) => !value)}
            className="flex items-center gap-1.5 rounded px-1 py-0.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronRight className={cn("size-3.5 transition-transform", showLicenses && "rotate-90")} strokeWidth={1.75} />
            <ScrollText className="size-3.5" strokeWidth={1.75} />
            {t("about.licenses")}
          </button>
          {showLicenses && (
            licenses === null ? <p className="mt-2 text-sm text-muted-foreground">{t("about.licenses.missing")}</p> : (
              <pre className="selectable mt-2 max-h-[45vh] overflow-auto rounded-md bg-black/40 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
                {licenses ?? "…"}
              </pre>
            )
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
