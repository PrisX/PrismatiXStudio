import {useEffect, useMemo, useState} from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {Bug, Copy, ExternalLink, Loader2, Save} from "lucide-react";
import {toast} from "sonner";
import {useLocale, useT} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {fs, shell} from "@/lib/host/bridge";
import {isTauri} from "@/lib/host/native";
import {useProject} from "@/lib/project/store";
import {studioVersions, versionsText, type StudioVersions} from "@/lib/about";
import {buildReport, logTail, pageErrors, redactHome} from "@/lib/report";
import {newIssueUrl} from "@/lib/studio-links";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {SwitchInput} from "@/components/studio/fields";

// Help > Report a problem: shows the whole report before anything leaves the
// computer (lib/report.ts). The author copies or saves it and opens the issue
// page themselves; the Studio uploads nothing.

export default function ReportDialog({open, onClose}: {open: boolean; onClose(): void}) {
  const t = useT(appBasics);
  const locale = useLocale((state) => state.locale);
  const project = useProject((state) => state.root);
  const [versions, setVersions] = useState<StudioVersions | null>(null);
  const [log, setLog] = useState<string | null | undefined>(undefined);
  const [redact, setRedact] = useState(true);

  useEffect(() => {
    if (!open) return;
    setLog(undefined);
    void Promise.all([studioVersions(), logTail()]).then(([nextVersions, info]) => {
      setVersions(nextVersions);
      setLog(info?.tail ?? null);
    });
  }, [open]);

  const report = useMemo(() => {
    if (!versions || log === undefined) return null;
    const system = typeof navigator === "undefined" ? "" : navigator.userAgent;
    const text = buildReport({
      versions: versionsText(versions),
      system: `${versions.platform ?? "?"} ${versions.arch ?? ""} · ${system}`,
      locale: `${locale} (system ${typeof navigator === "undefined" ? "?" : navigator.language})`,
      log,
      errors: pageErrors(),
      project,
      at: new Date(),
    });
    return redact ? redactHome(text, versions.home) : text;
  }, [versions, log, locale, project, redact]);

  const copy = () => {
    if (!report) return;
    void navigator.clipboard.writeText(report).then(() => toast.success(t("report.copied")));
  };

  const save = async () => {
    if (!report) return;
    const name = `prismatix-studio-report-${new Date().toISOString().slice(0, 10)}.txt`;
    if (!isTauri()) {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([report], {type: "text/plain"}));
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      return;
    }
    try {
      const {save: pick} = await import("@tauri-apps/plugin-dialog");
      const target = await pick({title: t("report.save"), defaultPath: name, filters: [{name: "Text", extensions: ["txt"]}]});
      if (!target) return;
      await fs.write(target.replaceAll("\\", "/"), report);
      toast.success(t("report.saved", {path: target}));
    } catch (error) {
      showError(t("report.saveFailed", {message: errorText(error)}), error);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="glass-strong flex max-h-[min(88vh,51.25rem)] max-w-2xl flex-col border-white/10 bg-popover sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Bug className="size-4.5" strokeWidth={1.75} /> {t("report.title")}</DialogTitle>
          <DialogDescription>{t("report.intro")}</DialogDescription>
        </DialogHeader>
        <label className="flex items-start gap-3 text-sm">
          <SwitchInput value={redact} onCommit={setRedact} />
          <span>
            <span className="block text-foreground">{t("report.redact")}</span>
            <span className="block text-xs text-muted-foreground">{t("report.redact.hint")}</span>
          </span>
        </label>
        <pre className="selectable min-h-40 flex-1 overflow-auto rounded-md bg-black/40 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
          {report ?? <span className="flex items-center gap-2"><Loader2 className="size-3.5 animate-spin" /> {t("report.loading")}</span>}
        </pre>
        <DialogFooter className="flex-wrap gap-2">
          <Button variant="ghost" onClick={() => void shell.openUrl(newIssueUrl)}>
            <ExternalLink /> {t("report.issue")}
          </Button>
          <Button variant="secondary" disabled={!report} onClick={() => void save()}>
            <Save /> {t("report.save")}
          </Button>
          <Button disabled={!report} onClick={copy}>
            <Copy /> {t("report.copy")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
