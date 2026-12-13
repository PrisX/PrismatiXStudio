import * as React from "react";
import {ArrowUpRight, CheckCircle2, CircleX, FileDown, FileUp, FolderOpen, Loader2, AlertTriangle} from "lucide-react";
import {toast} from "sonner";
import {useT} from "@/lib/i18n";
import {l10n as messages} from "@/lib/i18n/messages/l10n";
import {shell, type CliRecord} from "@/lib/host/bridge";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {l10nExport, l10nImport, problemLine, type ExportFormat, type ExportResult, type ExportScope, type ImportResult, type LocaleProgress, type Outcome} from "@/lib/l10n/engine";
import {pickTranslationFile} from "@/lib/l10n/pick";
import {useL10n} from "@/lib/l10n/store";
import {diagnosticHeadline, diagnosticHint} from "@/components/studio/diagnostic-text";
import {Card, CardFooter, CardHeader, Pill, Segmented} from "@/components/studio/primitives";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {useTranslateUi} from "./ui-state";

// A language at a glance: how much is translated (by file), the file for a
// translator, and the file that comes back, checked line by line first.

export function ProgressBar({value, className}: {value: {total: number; translated: number; stale: number}; className?: string}) {
  const share = (count: number) => `${value.total === 0 ? 0 : (count / value.total) * 100}%`;
  return (
    <div className={cn("flex h-1.5 overflow-hidden rounded-full bg-surface-3", className)} aria-hidden>
      <span className="bg-success" style={{width: share(value.translated)}} />
      <span className="bg-warning" style={{width: share(value.stale)}} />
    </div>
  );
}

export const percent = (value: {total: number; translated: number}) => (value.total === 0 ? 100 : Math.floor((value.translated * 100) / value.total));

function Counts({value, onPick}: {value: {translated: number; stale: number; missing: number}; onPick?(filter: "translated" | "stale" | "missing"): void}) {
  const t = useT(messages);
  const item = (state: "translated" | "stale" | "missing", dot: string) => (
    <button type="button" disabled={!onPick || state === "translated"} onClick={() => onPick?.(state)}
      title={state === "translated" ? undefined : t(`state.${state}.hint`)}
      className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-sm text-muted-foreground enabled:hover:bg-white/[0.06] enabled:hover:text-foreground">
      <span className={cn("size-2 rounded-full", dot)} />{t(`state.${state}`)}<span className="font-mono tabular-nums text-foreground">{value[state]}</span>
    </button>
  );
  return <div className="flex flex-wrap items-center gap-1">{item("translated", "bg-success")}{item("stale", "bg-warning")}{item("missing", "bg-edge-hover")}</div>;
}

function ProgressCard({progress}: {progress: LocaleProgress}) {
  const t = useT(messages);
  const open = (filter: "stale" | "missing" | "all", file = "") => useTranslateUi.setState({tab: "translate", filter, file, query: ""});
  return (
    <Card>
      <CardHeader title={t("progress.title")} meta={<span className="font-mono text-sm tabular-nums text-muted-foreground">{progress.translated}/{progress.total} · {percent(progress)}%</span>} />
      <div className="space-y-3 px-3 py-3">
        <ProgressBar value={progress} className="h-2" />
        <Counts value={progress} onPick={(filter) => open(filter === "translated" ? "all" : filter)} />
        {progress.orphaned > 0 && <p className="text-sm text-faint-foreground">{t("progress.orphaned", {count: progress.orphaned})}</p>}
      </div>
      {progress.files.length > 0 && (
        <div className="border-t border-edge">
          <p className="px-3 pt-2 pb-1 text-sm font-semibold">{t("progress.files")}</p>
          <ul className="pb-1.5">
            {progress.files.map((file) => (
              <li key={file.file}>
                <button type="button" onClick={() => open(file.missing > 0 ? "missing" : file.stale > 0 ? "stale" : "all", file.file)}
                  className="grid w-full grid-cols-[minmax(0,1fr)_7rem_5.5rem] items-center gap-3 px-3 py-1.5 text-left hover:bg-white/[0.04]">
                  <span className="truncate font-mono text-xs text-muted-foreground" title={file.file}>
                    {file.file.startsWith("Content/Localization/") ? <span className="font-sans text-sm">{t("progress.uiText")}</span> : file.file}
                  </span>
                  <ProgressBar value={file} />
                  <span className="text-right font-mono text-xs tabular-nums text-muted-foreground">{file.translated}/{file.total}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

const formats: {value: ExportFormat; label: string; tools: "send.tools.csv" | "send.tools.xliff" | "send.tools.xliff2"}[] = [
  {value: "csv", label: "CSV", tools: "send.tools.csv"},
  {value: "xliff", label: "XLIFF 1.2", tools: "send.tools.xliff"},
  {value: "xliff2", label: "XLIFF 2.0", tools: "send.tools.xliff2"},
];

function SendCard({root, progress}: {root: string; progress: LocaleProgress}) {
  const t = useT(messages);
  const [format, setFormat] = React.useState<ExportFormat>("xliff");
  const [only, setOnly] = React.useState<ExportScope>("all");
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<Outcome<ExportResult> | null>(null);
  const run = async () => {
    setBusy(true);
    setDone(null);
    await useProject.getState().saveAll();
    const result = await l10nExport(root, {locale: progress.locale, format, only});
    setBusy(false);
    setDone(result);
    if (result.status === "ok") void useL10n.getState().refresh();
  };
  const tools = formats.find((entry) => entry.value === format)!.tools;
  const todo = progress.stale + progress.missing;
  return (
    <Card>
      <CardHeader icon={FileDown} title={t("send.title")} />
      <div className="space-y-3 px-3 py-3">
        <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-3">
          <span className="pt-0.5 text-sm text-muted-foreground">{t("send.format")}</span>
          <div className="min-w-0 space-y-1">
            <Segmented<ExportFormat> value={format} onChange={setFormat} options={formats.map((entry) => ({value: entry.value, label: entry.label}))} />
            <p className="text-sm text-faint-foreground">{t(tools)}</p>
          </div>
          <span className="pt-0.5 text-sm text-muted-foreground">{t("send.lines")}</span>
          <div className="min-w-0"><Segmented<ExportScope> value={only} onChange={setOnly} options={[
            {value: "all", label: <>{t("send.all")} <span className="font-mono text-faint-foreground">{progress.total}</span></>},
            {value: "missing", label: <>{t("send.missing")} <span className="font-mono text-faint-foreground">{todo}</span></>},
            {value: "changed", label: t("send.changed"), title: t("send.changed.hint")},
          ]} /></div>
        </div>
      </div>
      <CardFooter>
        {done?.status === "ok" ? (
          <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
            <CheckCircle2 className="size-3.5 shrink-0 text-success" />
            <span className="truncate" title={done.value.exported}>{t("send.done", {count: done.value.units})} · <span className="font-mono text-xs">{done.value.exported.replaceAll("\\", "/").split("/").slice(-2).join("/")}</span></span>
            <Button size="xs" variant="ghost" onClick={() => void shell.reveal(done.value.exported)}><FolderOpen />{t("send.reveal")}</Button>
          </span>
        ) : done && done.status !== "paused" ? (
          <span className="flex min-w-0 items-center gap-1.5 text-sm text-danger"><CircleX className="size-3.5 shrink-0" />{done.status === "failed" ? (done.problems[0] ? diagnosticHeadline(done.problems[0]) : done.message) : t("unsupported")}</span>
        ) : null}
        <Button size="sm" className="ml-auto" disabled={busy} onClick={() => void run()}>
          {busy ? <Loader2 className="animate-spin" /> : <FileDown />}{busy ? t("send.exporting") : t("send.export")}
        </Button>
      </CardFooter>
    </Card>
  );
}

function ProblemRow({record, onJump}: {record: CliRecord; onJump?(): void}) {
  const t = useT(messages);
  const where = problemLine(record);
  const root = useProject((state) => state.root);
  const error = record.severity === "error";
  return (
    <li className="flex items-start gap-2 px-3 py-2">
      {error ? <CircleX className="mt-0.5 size-3.5 shrink-0 text-danger" /> : <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />}
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug break-words text-foreground">{diagnosticHeadline(record)}</p>
        {diagnosticHint(record) && <p className="mt-0.5 text-sm leading-snug text-muted-foreground">{diagnosticHint(record)}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {where && onJump && <Button size="xs" variant="ghost" onClick={onJump}>{t("back.jump")}</Button>}
        {where?.file && where.line && root && (
          <Button size="xs" variant="ghost" title={t("back.story")} aria-label={t("back.story")}
            onClick={() => useNav.getState().show({workspace: "story", path: `${root}/${where.file}`, line: where.line})}><ArrowUpRight /></Button>
        )}
      </div>
    </li>
  );
}

function BringBackCard({root, locale}: {root: string; locale: string}) {
  const t = useT(messages);
  const [file, setFile] = React.useState<{name: string; path: string} | null>(null);
  const [busy, setBusy] = React.useState<"check" | "import" | null>(null);
  const [check, setCheck] = React.useState<Outcome<ImportResult> | null>(null);
  const [imported, setImported] = React.useState<Outcome<ImportResult> | null>(null);

  const choose = async () => {
    const picked = await pickTranslationFile(root, t("back.dialog")).catch((error: unknown) => {
      toast.error(t("back.failed"), {description: error instanceof Error ? error.message : String(error)});
      return null;
    });
    if (!picked) return;
    setFile(picked);
    setImported(null);
    setCheck(null);
    setBusy("check");
    await useProject.getState().saveAll();
    setCheck(await l10nImport(root, picked.path, {locale, check: true}));
    setBusy(null);
  };
  const run = async () => {
    if (!file) return;
    setBusy("import");
    const result = await l10nImport(root, file.path, {locale});
    setBusy(null);
    setImported(result);
    setCheck(null);
    if (result.status === "ok") {
      toast.success(t("back.imported", {count: result.value.imported}));
      await useProject.getState().refreshFiles();
      void useL10n.getState().refresh();
      void useL10n.getState().loadUnits(true);
    }
  };
  const jump = (id: string) => useTranslateUi.setState({tab: "translate", focus: {id}});

  const shown = imported ?? check;
  const value = shown?.status === "ok" ? shown.value : null;
  const ready = check?.status === "ok" ? check.value.valid ?? 0 : 0;
  const problems = shown && (shown.status === "ok" || shown.status === "failed") ? shown.problems.filter((record) => record.code !== "PXCLI1706") : [];
  const stale = problems.filter((record) => record.code === "PXCLI1709").length;
  return (
    <Card>
      <CardHeader icon={FileUp} title={t("back.title")}>
        <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => void choose()}>{t("back.choose")}</Button>
      </CardHeader>
      {(busy === "check" || shown) && (
        <div className="space-y-2 px-3 py-3">
          {busy === "check" ? (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{t("back.checking", {file: file?.name ?? ""})}</p>
          ) : value ? (
            <>
              <p className="text-sm font-medium text-foreground">
                {imported ? t("back.imported", {count: value.imported}) : ready > 0 ? t("back.valid", {file: file?.name ?? "", count: ready}) : t("back.nothing", {file: file?.name ?? ""})}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {value.unchanged > 0 && <Pill>{t("back.count.unchanged", {count: value.unchanged})}</Pill>}
                {value.empty > 0 && <Pill>{t("back.count.empty", {count: value.empty})}</Pill>}
                {value.moved > 0 && <Pill tone="blue">{t("back.count.moved", {count: value.moved})}</Pill>}
                {stale > 0 && <Pill tone="warning">{t("back.count.stale", {count: stale})}</Pill>}
                {value.rejected > 0 && <Pill tone="danger">{t("back.count.rejected", {count: value.rejected})}</Pill>}
              </div>
            </>
          ) : shown?.status === "failed" ? (
            <p className="flex items-center gap-1.5 text-sm text-danger"><CircleX className="size-3.5" />{t("back.failed")}</p>
          ) : shown?.status === "unsupported" ? (
            <p className="text-sm text-muted-foreground">{t("unsupported")}</p>
          ) : null}
        </div>
      )}
      {problems.length > 0 && (
        <ul className="max-h-80 divide-y divide-edge overflow-y-auto border-t border-edge">
          {problems.map((record, index) => {
            const where = problemLine(record);
            return <ProblemRow key={index} record={record} onJump={where ? () => jump(where.id) : undefined} />;
          })}
        </ul>
      )}
      {check?.status === "ok" && ready > 0 && (
        <CardFooter>
          <Button size="sm" variant="ghost" className="ml-auto" disabled={busy !== null} onClick={() => setCheck(null)}>{t("back.cancel")}</Button>
          <Button size="sm" disabled={busy !== null} onClick={() => void run()}>
            {busy === "import" ? <Loader2 className="animate-spin" /> : <FileUp />}{busy === "import" ? t("back.importing") : t("back.import", {count: ready})}
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}

export function TranslateOverview({root, progress}: {root: string; progress: LocaleProgress}) {
  return (
    <div className="mx-auto w-full max-w-[52rem] space-y-5 px-4 py-4">
      <ProgressCard progress={progress} />
      <SendCard key={`send-${progress.locale}`} root={root} progress={progress} />
      <BringBackCard key={`back-${progress.locale}`} root={root} locale={progress.locale} />
    </div>
  );
}
