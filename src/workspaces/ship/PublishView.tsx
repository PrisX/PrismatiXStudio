import {useEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {
  AlertTriangle, ArrowRight, Check, CheckCircle2, ChevronRight, CircleX, Copy, ExternalLink, FolderOpen, Globe, Hammer, Loader2,
  Play, Settings2, Square, UploadCloud,
} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {formatDate, useLocale, useT} from "@/lib/i18n";
import {publish as messages} from "@/lib/i18n/messages/publish";
import {ship as shipMessages} from "@/lib/i18n/messages/ship";
import {common} from "@/lib/i18n/messages/common";
import {fs, shell, type CliRecord} from "@/lib/host/bridge";
import {join, useProject} from "@/lib/project/store";
import {formatBytes, useTasks, type Task} from "@/lib/ship/tasks";
import {
  existingWebBuild, publishTask, publishWeb, servedPortMove, serveUrl, serveWeb, sizeParts, stopServing, webResultOf, webStep, webWarnings, type SizeKind,
  type WebPublishResult,
} from "@/lib/ship/publish";
import {showError} from "@/components/studio/error-toast";
import {Button} from "@/components/ui/button";
import {InfoTip} from "@/components/studio/info-tip";
import {Panel, PanelBody, PanelHeader, Pill} from "@/components/studio/primitives";
import {DiagnosticList, TaskLog} from "./parts";
import type {ShipView} from "./ShipWorkspace";

// Ship → 上線: the web version, one button: build, then a result card with
// its size, warnings worded with what to do (itch.io's limits among them), a
// try of the exact folder, and how to put it on itch.io, GitHub Pages or
// Netlify. The author uploads it; the Studio uploads nothing.
// lib/ship/publish.ts runs the commands.

export function PublishView({onShow}: {onShow(view: ShipView): void}) {
  const t = useT(messages);
  // The try serves until the author leaves this view (or the Studio closes and the bridge ends its processes).
  useEffect(() => {
    const leave = () => void stopServing();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);
  return (
    <Panel className="min-w-0 flex-1">
      <PanelHeader icon={UploadCloud} title={t("title")} subtitle={t("subtitle")} />
      <PanelBody className="p-3">
        <div className="mx-auto max-w-3xl space-y-3">
          <WebDestination onShow={onShow} />
        </div>
      </PanelBody>
    </Panel>
  );
}

function Destination({icon: Icon, title, about, actions, children}: {
  icon: typeof Globe;
  title: string;
  about: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="card overflow-hidden rounded-lg">
      <header className="flex items-center gap-3 px-4 py-3">
        <Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <h3 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{title}</h3>
          <InfoTip label={title}>{about}</InfoTip>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
      </header>
      {children && <div className="space-y-3 border-t border-edge bg-surface px-4 py-3.5">{children}</div>}
    </section>
  );
}

function CancelButton({taskKey}: {taskKey: string}) {
  const ts = useT(shipMessages);
  return (
    <Button size="xs" variant="secondary" onClick={() => void useTasks.getState().cancel(taskKey)}>
      <Square className="size-3 fill-current" /> {ts("pipeline.cancel")}
    </Button>
  );
}

/** A bar that fills, with a line of what is happening (the release flow's progress style). */
function Progress({ratio, text, detail}: {ratio: number | null; text: string; detail?: string}) {
  return (
    <div className="space-y-1.5" role="status">
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Loader2 className="size-3.5 shrink-0 animate-spin" />
        <span className="min-w-0 truncate">{text}</span>
        {detail && <span className="ml-auto shrink-0 font-mono text-xs text-faint-foreground tabular-nums">{detail}</span>}
      </p>
      <div className="h-1 overflow-hidden rounded-full bg-white/[0.06]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ratio === null ? undefined : Math.round(ratio * 100)}>
        {ratio === null
          ? <div className="h-full w-1/3 rounded-full bg-blue/60 motion-safe:animate-pulse" />
          : <div className="h-full rounded-full bg-blue transition-[width] duration-200" style={{width: `${Math.max(2, ratio * 100)}%`}} />}
      </div>
    </div>
  );
}

/** A failed step: what the engine said, worded, with its output one click away. */
function Failure({task, title, skip = []}: {task: Task; title: string; skip?: string[]}) {
  const tc = useT(common);
  const shown = task.diagnostics.filter((record) => !skip.includes(record.code ?? ""));
  return (
    <div role="alert" className="space-y-1.5 rounded-md border border-danger/25 bg-danger/[0.05] px-3 py-2">
      <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
        <CircleX className="size-3.5 shrink-0 text-danger" strokeWidth={1.75} /> {title}
      </p>
      {shown.length > 0 && <DiagnosticList records={shown} />}
      {task.error && <p className="selectable text-sm text-danger">{task.error}</p>}
      <details className="group text-sm text-muted-foreground">
        <summary className="flex w-fit cursor-pointer list-none items-center gap-1 select-none hover:text-foreground">
          <ChevronRight className="size-3 transition-transform group-open:rotate-90" strokeWidth={1.75} />
          {tc("diag.details")}
        </summary>
        <TaskLog lines={task.lines} className="mt-1.5 h-48" />
      </details>
    </div>
  );
}

// The web version ---------------------------------------------------------------------------

/** A web version on disk from an earlier session: checked again (no build, no new .zip) so its card shows. */
const checkKey = "ship.publish.web.check";

function useWebResult(): {result: WebPublishResult | null; builtAt: number | null; zipExists: boolean; thisSession: boolean} {
  const root = useProject((state) => state.root)!;
  const task = useTasks((state) => state.tasks[publishTask.web]);
  const check = useTasks((state) => state.tasks[checkKey]);
  const [disk, setDisk] = useState<{builtAt: number | null; zipExists: boolean}>({builtAt: null, zipExists: false});
  const built = task?.status === "success" ? webResultOf(task.result) : null;
  const checked = !built && check?.status === "success" ? webResultOf(check.result) : null;
  const result = built ?? checked;
  // Nothing built this session: the web version an earlier one left, checked quietly.
  useEffect(() => {
    if (task || check) return;
    let live = true;
    void existingWebBuild(root).then((folder) => {
      if (live && folder && !useTasks.getState().tasks[publishTask.web])
        void useTasks.getState().run(checkKey, ["publish", "web", "--project", root, "--from", folder, "--no-zip", "--json"], {projectRoot: root});
    });
    return () => {
      live = false;
    };
  }, [root]); // eslint-disable-line react-hooks/exhaustive-deps
  const zip = result?.zip ?? (result ? join(result.output.slice(0, result.output.lastIndexOf("/")), `${result.gameId || "web"}-web.zip`) : null);
  useEffect(() => {
    if (!result) return;
    let live = true;
    void Promise.all([fs.stat(join(result.output, "web-export.json")).catch(() => null), zip ? fs.stat(zip).catch(() => null) : null]).then(([info, zipInfo]) => {
      if (live) setDisk({builtAt: info?.mtime ?? null, zipExists: !!zipInfo?.exists});
    });
    return () => {
      live = false;
    };
  }, [result?.output, zip]); // eslint-disable-line react-hooks/exhaustive-deps
  return {result: result && zip && !result.zip && disk.zipExists ? {...result, zip} : result, builtAt: built ? task!.startedAt : disk.builtAt, zipExists: disk.zipExists, thisSession: !!built};
}

function WebDestination({onShow}: {onShow(view: ShipView): void}) {
  const t = useT(messages);
  const task = useTasks((state) => state.tasks[publishTask.web]);
  const editedAt = useProject((state) => state.editedAt);
  const {result, builtAt, thisSession} = useWebResult();
  const running = task?.status === "running";
  const step = webStep(task);
  const playerMissing = task?.status === "failed" && task.diagnostics.some((record) => record.code === "PXCLI1262");
  // Edits are known from this session only (the Studio's own writes count too): a build from an earlier one is not judged.
  const stale = !!result && thisSession && builtAt !== null && editedAt > builtAt;

  const build = () => void publishWeb();

  return (
    <Destination
      icon={Globe}
      title={t("web.title")}
      about={t("web.about")}
      actions={(
        <>
          <Button size="xs" variant="ghost" className="text-muted-foreground" title={t("web.settingsHint")} onClick={() => onShow("targets")}>
            <Settings2 className="size-3" strokeWidth={1.75} /> {t("web.settings")}
          </Button>
          {running ? <CancelButton taskKey={publishTask.web} /> : (
            <Button size="xs" variant={result && !stale ? "secondary" : "default"} onClick={build} data-help="ship-publish-web">
              <Hammer className="size-3" strokeWidth={1.75} /> {result ? t("web.rebuild") : t("web.build")}
            </Button>
          )}
        </>
      )}
    >
      {running && step && (
        <Progress
          ratio={step.step === "zip" && step.total ? (step.current ?? 0) / step.total : null}
          text={step.step === "zip" ? t("web.step.zip", {done: formatBytes(step.current ?? 0), total: formatBytes(step.total ?? 0)}) : t(`web.step.${step.step}`)}
        />
      )}
      {playerMissing && !running ? (
        <div role="alert" className="flex items-center gap-2 rounded-md border border-warning/25 bg-warning/[0.06] px-3 py-2">
          <AlertTriangle className="size-3.5 shrink-0 text-warning" strokeWidth={1.75} />
          <p className="min-w-0 flex-1 text-sm text-foreground">{t("web.playerMissing")}</p>
          <Button size="xs" variant="secondary" onClick={() => onShow("targets")}>{t("web.playerInstall")} <ArrowRight className="size-3" /></Button>
        </div>
      ) : task?.status === "failed" && !running ? <Failure task={task} title={t("web.failed")} /> : null}
      {task?.status === "cancelled" && !result && <p className="text-sm text-muted-foreground">{t("web.cancelled")}</p>}
      {result && !running && <WebResult result={result} builtAt={builtAt} stale={stale} />}
      {!result && !task && <p className="text-sm text-faint-foreground">{t("web.idle")}</p>}
    </Destination>
  );
}

const sizeColors: Record<SizeKind, string> = {
  player: "bg-white/25",
  fonts: "bg-cat-flow",
  images: "bg-cat-stage",
  audio: "bg-cat-audio",
  video: "bg-cat-effect",
  other: "bg-cat-system",
};

/** The size as one bar: the engine and what the game is made of, each part named below it. */
function SizeBar({result}: {result: WebPublishResult}) {
  const t = useT(messages);
  const parts = sizeParts(result);
  const total = parts.reduce((sum, part) => sum + part.bytes, 0) || 1;
  return (
    <div className="space-y-1.5">
      <div className="flex h-2 overflow-hidden rounded-full bg-white/[0.06]" role="img" aria-label={parts.map((part) => `${t(`size.${part.kind}`)} ${formatBytes(part.bytes)}`).join(", ")}>
        {parts.map((part) => (
          <span key={part.kind} className={cn("h-full border-r border-surface last:border-r-0", sizeColors[part.kind])} style={{width: `${(part.bytes / total) * 100}%`}} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-3.5 gap-y-1 text-sm text-muted-foreground">
        {parts.map((part) => (
          <li key={part.kind} className="flex items-center gap-1.5" title={formatBytes(part.bytes)}>
            <span className={cn("size-2 shrink-0 rounded-[2px]", sizeColors[part.kind])} />
            {t(`size.${part.kind}`)}
            <span className="font-mono text-xs text-faint-foreground tabular-nums">{Math.max(1, Math.round((part.bytes / total) * 100))}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function WebResult({result, builtAt, stale}: {result: WebPublishResult; builtAt: number | null; stale: boolean}) {
  const t = useT(messages);
  const ts = useT(shipMessages);
  const locale = useLocale((state) => state.locale);
  const resolution = useProject((state) => state.manifest?.resolution);
  const serve = useTasks((state) => state.tasks[publishTask.serve]);
  const url = serveUrl(serve);
  const moved = servedPortMove(serve);
  const serving = serve?.status === "running";
  const warnings = useMemo(() => webWarnings(result), [result]);
  // Open the browser once the server says where it is (the try was asked for, not a server left from before).
  const openWhenReady = useRef(false);
  useEffect(() => {
    if (url && openWhenReady.current) {
      openWhenReady.current = false;
      void shell.openUrl(url).catch((error: unknown) => showError(null, error));
    }
  }, [url]);
  const [copied, setCopied] = useState(false);
  const zipName = result.zip ? result.zip.slice(result.zip.lastIndexOf("/") + 1) : `${result.gameId || "game"}-web.zip`;

  const tryIt = () => {
    if (url) {
      void shell.openUrl(url).catch((error: unknown) => showError(null, error));
      return;
    }
    openWhenReady.current = true;
    serveWeb(result.output);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <CheckCircle2 className="size-4 shrink-0 text-success" strokeWidth={1.75} />
        <p className="text-sm font-medium text-foreground">{t("web.ready")}</p>
        <p className="text-sm text-muted-foreground tabular-nums">{t("web.size", {size: formatBytes(result.bytes), files: result.files})}</p>
        {result.hosts.itch.ok ? <Pill tone="success">{t("web.itchOk")}</Pill> : <Pill tone="warning">{t("web.itchNo")}</Pill>}
        {builtAt !== null && (
          <span className={cn("ml-auto text-sm", stale ? "text-warning" : "text-faint-foreground")}>
            {stale ? t("web.stale") : t("web.builtAt", {time: formatDate(builtAt, locale, {timeStyle: "short"})})}
          </span>
        )}
      </div>
      <SizeBar result={result} />
      {warnings.length > 0 && <div className="rounded-md border border-warning/20 bg-warning/[0.04] p-1"><DiagnosticList records={warnings as CliRecord[]} /></div>}
      <div className="flex flex-wrap items-center gap-1.5">
        {serving ? (
          <>
            <span className="flex min-w-0 items-center gap-1.5 text-sm text-success">
              {url ? <Play className="size-3 shrink-0 fill-current" /> : <Loader2 className="size-3 shrink-0 animate-spin" />}
              {url ? t("web.trying") : t("web.step.serve")}
              {url && <span className="truncate font-mono text-xs">{url}</span>}
            </span>
            {url && <Button size="xs" variant="secondary" onClick={tryIt}><ExternalLink className="size-3" /> {t("web.openAgain")}</Button>}
            <Button size="xs" variant="ghost" onClick={() => void stopServing()}><Square className="size-3 fill-current" /> {t("web.stopTry")}</Button>
          </>
        ) : (
          <Button size="xs" title={t("web.tryHint")} onClick={tryIt}><Play className="size-3" /> {t("web.try")}</Button>
        )}
        <Button size="xs" variant="secondary" onClick={() => void shell.reveal(result.output)}><FolderOpen className="size-3" /> {ts("pipeline.openFolder")}</Button>
        <Button size="xs" variant="secondary" disabled={!result.zip} title={result.zip ?? t("web.noZip")} onClick={() => {
          if (!result.zip) return;
          // As the system writes paths (C:\\…\\game-web.zip on Windows), ready to paste into an upload dialog.
          const native = /^[A-Za-z]:\//u.test(result.zip) ? result.zip.replaceAll("/", "\\") : result.zip;
          void navigator.clipboard.writeText(native).then(() => {
            setCopied(true);
            toast.success(t("web.copied"));
            window.setTimeout(() => setCopied(false), 1500);
          });
        }}>
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />} {t("web.copyZip")}
        </Button>
      </div>
      {serving && url && moved?.port != null && (
        <p className="flex items-center gap-1.5 text-sm text-warning">
          <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.75} />
          {t(`web.portMoved.${moved.problem}`, {requested: moved.requested, port: moved.port})}
          <InfoTip>{t("web.portMovedHint", {requested: moved.requested})}</InfoTip>
        </p>
      )}
      {serve?.status === "failed" && <Failure task={serve} title={t("web.tryFailed")} />}
      <HostNotes zip={zipName} width={resolution?.width ?? 1280} height={resolution?.height ?? 720} />
    </div>
  );
}

function Expander({title, children}: {title: string; children: ReactNode}) {
  return (
    <details className="group rounded-md border border-edge">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2.5 py-1.5 text-sm text-muted-foreground select-none hover:text-foreground">
        <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" strokeWidth={1.75} />
        {title}
      </summary>
      <div className="space-y-1 px-3 pt-0.5 pb-2.5 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </details>
  );
}

function HostNotes({zip, width, height}: {zip: string; width: number; height: number}) {
  const t = useT(messages);
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-muted-foreground">{t("host.title")}</p>
      <Expander title={t("host.itch")}>
        <ol className="list-decimal space-y-1 pl-4">
          <li>{t("host.itch1")}</li>
          <li>{t("host.itch2", {zip})}</li>
          <li>{t("host.itch3", {width, height})}</li>
        </ol>
      </Expander>
      <Expander title={t("host.github")}><p>{t("host.github1")}</p><p className="text-faint-foreground">{t("host.update")}</p></Expander>
      <Expander title={t("host.netlify")}><p>{t("host.netlify1")}</p><p className="text-faint-foreground">{t("host.update")}</p></Expander>
    </div>
  );
}
