import {useEffect, useMemo, useState} from "react";
import {
  ArrowRight, ChevronRight, CircleX, FolderOpen, Hammer, ListChecks, Loader2, Package, Play, Rocket, Settings2, ShieldCheck,
  Square, UploadCloud, type LucideIcon,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {ship as messages} from "@/lib/i18n/messages/ship";
import {shell} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {useTasks, formatBytes, formatElapsed} from "@/lib/ship/tasks";
import {deriveStages, desktopOutput, runStage, runSteps, stages, taskKey, useShipOptions, type StageId, type StageView} from "@/lib/ship/pipeline";
import {Button} from "@/components/ui/button";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Field, NumberInput, SwitchInput} from "@/components/studio/fields";
import {Panel, PanelBody, PanelHeader, Segmented} from "@/components/studio/primitives";
import {DiagnosticList, PathField, ProgressLine, runPublishedGame, TaskLog, TaskStatusIcon} from "./parts";
import {useNow} from "@/lib/use-now";
import type {ShipView} from "./ShipWorkspace";
import {InfoTip} from "@/components/studio/info-tip";
import {failureAdvice, type FailureAdvice} from "@/lib/project/diagnostic-family";
import {useProblemsPopover} from "@/components/shell/ValidationPill";
import {checkProject} from "@/lib/engine-missing";
import {useNav} from "@/lib/nav";
import type {CliRecord} from "@/lib/host/bridge";
import {DiagnosticDetails, DiagnosticFix, DiagnosticHintLine, diagnosticHeadline, fixKindOf} from "@/components/studio/diagnostic-text";

const icons: Record<StageId, LucideIcon> = {check: ListChecks, build: Hammer, pack: Package, verify: ShieldCheck, release: Rocket};

export function PipelineView({onShow}: {onShow(view: ShipView): void}) {
  const t = useT(messages);
  const tasks = useTasks((state) => state.tasks);
  const root = useProject((state) => state.root)!;
  const manifest = useProject((state) => state.manifest);
  const options = useShipOptions();
  const views = useMemo(() => deriveStages(tasks), [tasks]);
  const [selected, setSelected] = useState<StageId>("release");
  const [stepping, setStepping] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const running = stages.some((stage) => views[stage].status === "running") || stepping;
  const now = useNow(running, 250);

  // Follow the step that is running.
  useEffect(() => {
    const active = stages.find((stage) => views[stage].status === "running");
    if (active) setSelected(active);
  }, [views]);

  // A finished release, or a pack that the Verify step then checked.
  const result = views.release.status === "success" && views.release.result ? views.release.result
    : views.pack.status === "success" && views.verify.status === "success" && views.pack.source === "step" ? views.pack.result : null;
  const output = typeof result?.output === "string" ? result.output.replaceAll("\\", "/") : desktopOutput(root, manifest, options);
  const player = typeof result?.player === "string" ? result.player.replaceAll("\\", "/") : null;
  const view = views[selected];
  const failed = stages.find((stage) => views[stage].status === "failed") ?? null;
  // What stopped it decides the advice and its button (lib/project/diagnostic-family.ts).
  const advice = useMemo(() => failureAdvice(failed ? views[failed].diagnostics : []), [failed, views]);

  const cancelAll = () => {
    for (const stage of stages) void useTasks.getState().cancel(taskKey(stage));
  };

  const steps = async () => {
    setStepping(true);
    try {
      await runSteps();
    } finally {
      setStepping(false);
    }
  };

  return (
    <Panel className="min-w-0 flex-1">
      <PanelHeader icon={Rocket} title={t("pipeline.title")} subtitle={t("pipeline.output", {path: output.startsWith(root) ? output.slice(root.length + 1) : output})}>
        <OptionsButton />
      </PanelHeader>
      <PanelBody className="@container flex flex-col gap-3 p-3">
        <div className="card flex flex-wrap items-center gap-3 rounded-lg p-3">
          <Rocket className="size-4.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <p className="text-sm font-semibold tracking-[-0.01em] text-foreground">{t("pipeline.hero")}</p>
            <InfoTip label={t("pipeline.hero")}>{t("pipeline.heroHint")}</InfoTip>
          </div>
          {running ? (
            <Button size="sm" variant="secondary" onClick={cancelAll}>
              <Square className="size-3 fill-current" /> {t("pipeline.cancel")}
            </Button>
          ) : (
            <>
              <Button size="sm" variant="secondary" onClick={() => void steps()}>
                <ListChecks className="size-3.5" strokeWidth={1.75} /> {t("pipeline.steps")}
              </Button>
              <Button size="sm" data-help="ship-release" onClick={() => void runStage("release")}>
                <Rocket className="size-3.5" strokeWidth={1.75} /> {t("pipeline.release")}
              </Button>
            </>
          )}
        </div>

        {/* A failed export: one line in the author's language and what to do; the packager's own lines stay in the step's log below. */}
        {failed && !running && (
          <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-danger/25 bg-danger/[0.07] px-3 py-2.5">
            <CircleX className="size-4 shrink-0 text-danger" strokeWidth={1.75} />
            <div className="min-w-0 flex-1">
              <p className="text-sm text-foreground">
                {t("failure.summary", {step: t(`stage.${failed}`)})}{" "}
                <span className="text-muted-foreground">{advice.family ? t(`failure.advice.${advice.family}`) : t("failure.seeLog")}</span>
              </p>
              {/* What stopped it and what to do, as the engine says it (worded in the author's language when the Studio knows it). */}
              {advice.record && <p className="mt-0.5 text-sm text-foreground">{diagnosticHeadline(advice.record)}</p>}
              {advice.record && <DiagnosticHintLine record={advice.record} />}
              {advice.record && <DiagnosticDetails record={advice.record} className="mt-1" />}
            </div>
            {advice.record && fixKindOf(advice.record) ? (
              <DiagnosticFix record={advice.record} className="h-6" />
            ) : advice.family && advice.family !== "packaging" ? (
              <Button size="xs" variant="secondary" onClick={() => adviceAction(advice, onShow)}>{t(`failure.action.${advice.family}`)}</Button>
            ) : (
              // Packing failed (or nothing the Studio can place): the step's full output says what happened.
              <Button size="xs" variant="secondary" onClick={() => {
                setSelected(failed);
                setLogOpen(true);
              }}>{t("failure.details")}</Button>
            )}
            <Button size="xs" onClick={() => void runStage(failed)}>{t("failure.retry")}</Button>
          </div>
        )}

        {/* Five steps in a row when there is room; two per row in a narrow panel, without the arrows. */}
        <div className="grid grid-cols-2 gap-2 @[44rem]:grid-cols-5">
          {stages.map((stage, index) => (
            <StageCard
              key={stage}
              view={views[stage]}
              now={now}
              selected={selected === stage}
              last={index === stages.length - 1}
              disabled={running}
              onSelect={() => setSelected(stage)}
              onRun={() => void runStage(stage)}
            />
          ))}
        </div>

        {result ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-success/20 bg-success/[0.06] px-3 py-2.5">
            <Rocket className="size-4 text-success" strokeWidth={1.75} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-foreground">{t("pipeline.ready")}</p>
              <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                {output}{typeof result?.rawBytes === "number" ? ` · ${t("pipeline.resources", {count: Number(result.resources ?? 0), size: formatBytes(result.rawBytes)})}` : ""}
              </p>
            </div>
            <Button size="xs" variant="secondary" onClick={() => void shell.reveal(player ?? output)}><FolderOpen className="size-3" /> {t("pipeline.openFolder")}</Button>
            {player && <Button size="xs" variant="secondary" onClick={() => runPublishedGame(player, t("pipeline.runFailed"))}><Play className="size-3" /> {t("pipeline.runGame")}</Button>}
            <Button size="xs" variant="secondary" onClick={() => onShow("publish")}><UploadCloud className="size-3" strokeWidth={1.75} /> {t("pipeline.putOnline")}</Button>
            <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => onShow("output")}>{t("pipeline.allOutputs")}</Button>
            {/* The licences the game ships travel with it (docs/shipping.md "Licences and media formats"). */}
            <p className="flex w-full items-center gap-1 text-sm text-muted-foreground">
              {t("pipeline.notices")}
              <InfoTip label={t("pipeline.notices")}>{t("pipeline.noticesHint")}</InfoTip>
            </p>
          </div>
        ) : null}

        <div className="flex min-h-[16.25rem] flex-1 flex-col gap-2">
          <div className="flex items-center gap-2">
            <TaskStatusIcon status={view.status} />
            <p className="text-sm font-medium text-foreground">{t(`stage.${selected}`)}</p>
            <p className="truncate text-xs text-faint-foreground">{t(`stage.${selected}.detail`)}</p>
            {view.task && <span className="ml-auto truncate font-mono text-xs text-faint-foreground">$ prismatix {view.task.args.slice(0, 1).join(" ")}</span>}
          </div>
          {view.diagnostics.length > 0 && (
            <div className="max-h-44 overflow-auto rounded-md border border-white/[0.06] p-1">
              <DiagnosticList records={view.diagnostics} />
            </div>
          )}
          {view.task?.error && view.status !== "failed" && <p className="text-sm text-danger">{view.task.error}</p>}
          {view.status === "failed" ? (
            // The raw output is for whoever wants it: collapsed.
            <details className="group" open={logOpen} onToggle={(event) => setLogOpen(event.currentTarget.open)}>
              <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
                <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" strokeWidth={1.75} />
                {t("failure.details")}
              </summary>
              {view.task?.error && <p className="mt-1.5 font-mono text-meta text-danger">{view.task.error}</p>}
              <TaskLog lines={view.lines} className="mt-1.5 h-60" />
            </details>
          ) : <TaskLog lines={view.lines} className="min-h-40 flex-1" />}
        </div>
      </PanelBody>
    </Panel>
  );
}

/** The one action that fixes a failed export of this kind. */
function adviceAction(advice: FailureAdvice<CliRecord>, onShow: (view: ShipView) => void) {
  if (advice.family === "story") {
    useProblemsPopover.setState({open: true});
    if (useProject.getState().validation.state !== "done") void checkProject();
  } else if (advice.family === "assets") {
    const record = advice.record;
    const path = record?.span?.path ?? (typeof record?.path === "string" && record.path !== "." ? record.path : undefined);
    // A media file named by the problem opens in Assets; otherwise (a file that is gone) Assets lists the missing files.
    const media = path && /\.(?:png|jpe?g|webp|avif|gif|bmp|ogg|opus|mp3|wav|flac|m4a|mp4|webm|ttf|otf|ttc|woff2?|ico)$/iu.test(path);
    useNav.getState().show(media ? {workspace: "assets", path: useProject.getState().abs(path)} : {workspace: "assets", item: "missing"});
  } else if (advice.family === "platform" || advice.family === "signing") {
    onShow("targets");
  }
}

function StageCard({view, now, selected, last, disabled, onSelect, onRun}: {
  view: StageView;
  now: number;
  selected: boolean;
  last: boolean;
  disabled: boolean;
  onSelect(): void;
  onRun(): void;
}) {
  const t = useT(messages);
  const Icon = icons[view.stage];
  const elapsed = view.startedAt ? (view.status === "running" ? now : view.endedAt ?? now) - view.startedAt : null;
  const errors = view.diagnostics.filter((record) => record.severity === "error").length;
  const warnings = view.diagnostics.length - errors;
  return (
    <div className="relative">
      <div
        role="button"
        tabIndex={0}
        onClick={onSelect}
        onKeyDown={(event) => (event.key === "Enter" ? onSelect() : undefined)}
        className={cn(
          "group flex h-full cursor-pointer flex-col overflow-hidden rounded-lg border bg-surface-2 shadow-[var(--shadow-card)] transition-[border-color,box-shadow] duration-150",
          selected ? "border-blue shadow-[0_0_0_1px_var(--blue)]" : "border-edge hover:border-edge-hover",
          view.status === "failed" && !selected && "border-danger/40",
        )}
      >
        <div className="flex h-10 items-center gap-2 border-b border-edge px-2.5">
          <Icon className={cn("size-4 shrink-0 text-muted-foreground", view.status === "success" && "text-success", view.status === "failed" && "text-danger")} strokeWidth={1.75} />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold tracking-[-0.01em] text-foreground">{t(`stage.${view.stage}`)}</span>
          <TaskStatusIcon status={view.status} />
        </div>
        <div className="flex flex-1 flex-col gap-1.5 px-2.5 py-2">
          <p className="line-clamp-2 min-h-[2lh] text-sm leading-snug text-muted-foreground">{t(`stage.${view.stage}.detail`)}</p>
          {view.status === "running" ? <ProgressLine progress={view.progress} running /> : (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              {view.status === "idle" ? t("stage.notRun") : t(`status.${view.status}`)}
              {errors > 0 && <span className="text-danger">· {t("stage.errors", {count: errors})}</span>}
              {warnings > 0 && <span className="text-warning">· {t("stage.warnings", {count: warnings})}</span>}
            </p>
          )}
        </div>
        <div className="flex h-9 items-center gap-1 border-t border-edge bg-surface px-2.5">
          <span className="font-mono text-xs text-faint-foreground tabular-nums">{elapsed !== null ? formatElapsed(elapsed) : "—"}</span>
          {view.source === "release" && view.stage !== "release" && <span className="truncate text-xs text-faint-foreground">· {t("stage.viaRelease")}</span>}
          <button
            type="button"
            disabled={disabled}
            onClick={(event) => {
              event.stopPropagation();
              onRun();
            }}
            className="-mr-1 ml-auto flex h-6 shrink-0 items-center gap-1 rounded-md border border-edge-strong bg-surface-2 px-1.5 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:border-edge-hover hover:text-foreground disabled:opacity-40"
            title={t(`stage.${view.stage}.run`)}
          >
            {view.status === "running" ? <Loader2 className="size-3 animate-spin" /> : <Play className="size-3" strokeWidth={1.75} />}
            {t("stage.run")}
          </button>
        </div>
      </div>
      {!last && <span className="absolute top-1/2 -right-[0.5625rem] z-10 hidden size-4 @[44rem]:flex -translate-y-1/2 items-center justify-center rounded-full border border-edge-strong bg-background"><ArrowRight className="size-2.5 text-muted-foreground" strokeWidth={2} /></span>}
    </div>
  );
}

function OptionsButton() {
  const t = useT(messages);
  const options = useShipOptions();
  const set = options.set;
  const changed = !!(options.output || options.compression || options.archiveShards !== undefined || options.encrypt || options.publisherKey || options.noTranscode || options.ignoreDiskSpace);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="xs" variant={changed ? "secondary" : "ghost"} className={cn(!changed && "text-muted-foreground")}>
          <Settings2 className="size-3" strokeWidth={1.75} /> {t("options.title")}{changed ? " ·" : ""}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[26.25rem] space-y-3 p-4">
        <p className="text-sm leading-relaxed text-muted-foreground">{t("options.hint")}</p>
        <Field label={t("options.output")}><PathField value={options.output} onChange={(value) => set({output: value})} placeholder={t("options.outputPlaceholder")} /></Field>
        <Field label={t("options.compression")}>
          <Segmented<string>
            size="xs"
            value={options.compression || "default"}
            onChange={(value) => set({compression: value === "default" ? "" : value as "none" | "fast" | "balanced" | "maximum"})}
            options={[
              {value: "default", label: t("options.default")},
              {value: "none", label: t("options.compression.none")},
              {value: "fast", label: t("options.compression.fast")},
              {value: "balanced", label: t("options.compression.balanced")},
              {value: "maximum", label: t("options.compression.maximum")},
            ]}
          />
        </Field>
        <Field label={t("options.shards")} hint={t("options.shardsHint")}>
          <NumberInput value={options.archiveShards} min={1} max={64} placeholder="1" onCommit={(value) => set({archiveShards: value})} />
        </Field>
        <Field label={t("options.publisherKey")} hint={t("options.publisherKeyHint")}>
          <PathField mode="file" value={options.publisherKey} onChange={(value) => set({publisherKey: value})} placeholder="public-key.txt" />
        </Field>
        <div className="grid grid-cols-2 gap-x-3">
          <SwitchInput value={options.encrypt} onCommit={(value) => set({encrypt: value})} label={t("options.encrypt")} />
          <SwitchInput value={options.noTranscode} onCommit={(value) => set({noTranscode: value})} label={t("options.noTranscode")} />
          <SwitchInput value={options.ignoreDiskSpace} onCommit={(value) => set({ignoreDiskSpace: value})} label={t("options.ignoreDisk")} />
        </div>
        <div className="flex justify-end">
          <Button size="xs" variant="ghost" disabled={!changed} onClick={() => options.reset()}>{t("options.reset")}</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
