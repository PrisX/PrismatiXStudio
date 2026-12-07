import {useEffect, useState, type ReactNode} from "react";
import {showError} from "@/components/studio/error-toast";
import {
  AppWindow, CheckCircle2, ChevronRight, CircleAlert, Download, ExternalLink, FlaskConical, FolderOpen, Globe, Hammer, Loader2, Minimize2,
  Play, Smartphone, Square,
} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {ship as messages} from "@/lib/i18n/messages/ship";
import {app, cli, fileUrl, fs, shell} from "@/lib/host/bridge";
import {appBasics} from "@/lib/i18n/messages/app";
import {checkPlatforms, checkWebPlayer as checkWebPlayerStatus, type PlatformStatus, type WebPlayerStatus} from "@/lib/ship/target-checks";
import {chosenPlatforms, platformsSetting, selectedPlatforms, withChosenPlatforms} from "@/lib/ship/platform-choice";
import {PausedState} from "@/components/studio/paused-state";
import {grantFileAccess} from "@/lib/host/access";
import {dirname, join, useProject} from "@/lib/project/store";
import type {ProjectManifest} from "@/lib/project/types";
import {formatBytes, useTasks, type Task} from "@/lib/ship/tasks";
import {useNow} from "@/lib/use-now";
import {
  carriedVersion, currentInstallStep, installCause, installFraction, installText, platformInstallArgs, refusedSettings, webPlayerInstallArgs,
  type CarriedPackages,
} from "@/lib/ship/install";
import {distribution, runStage} from "@/lib/ship/pipeline";
import {androidApplicationId, macBundleIdentifier} from "@/lib/ship/app-ids";
import {engineCandidates, readStudioSetting, shipHost, writeStudioSetting, type HostEnvironment} from "@/lib/ship/host";
import {ensureUserFiles} from "@/lib/extensions/user-files-store";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {Textarea} from "@/components/ui/textarea";
import {Field, NumberInput, SwitchInput, TextInput} from "@/components/studio/fields";
import {Panel, PanelBody, PanelHeader, Pill, Segmented} from "@/components/studio/primitives";
import {DiagnosticList, PathField, ProgressLine, runPublishedGame, TaskLog, TaskStatusIcon} from "./parts";
import {InfoTip} from "@/components/studio/info-tip";
import {common} from "@/lib/i18n/messages/common";

type Json = Record<string, unknown>;

function asObject(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Json : {};
}

function clean(value: Json): Json | undefined {
  const result = Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined && item !== "" && !(typeof item === "object" && item !== null && !Array.isArray(item) && Object.keys(item).length === 0)));
  return Object.keys(result).length > 0 ? result : undefined;
}

/** Writes `distribution.<path>` in prismatix.json, dropping empty values. */
function useDistribution() {
  const manifest = useProject((state) => state.manifest);
  const root = useProject((state) => state.root)!;
  const dist = distribution(manifest);
  const update = (patch: (current: Json) => Json) => void useProject.getState().updateManifest((current: ProjectManifest) => {
    const next = clean(patch(asObject(current.distribution)));
    const result = {...current};
    if (next) result.distribution = next;
    else delete result.distribution;
    return result;
  });
  const set = (key: string, value: unknown) => update((current) => ({...current, [key]: value}));
  /** Project-relative when inside the project, as prismatix.json writes paths. */
  const relative = (path: string) => {
    const normalized = path.replaceAll("\\", "/");
    return normalized.startsWith(`${root}/`) ? normalized.slice(root.length + 1) : normalized;
  };
  return {dist, set, update, relative, root};
}

function Card({icon: Icon, title, badge, description, children, actions}: {
  icon: typeof AppWindow;
  title: string;
  badge?: ReactNode;
  description: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="card overflow-hidden rounded-lg">
      <header className="flex items-start gap-3 px-4 pt-3.5 pb-3">
        <Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{title}</h3>
            <InfoTip label={title}>{description}</InfoTip>
            {badge}
          </div>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
      </header>
      {children && <div className="space-y-3 border-t border-edge bg-surface px-4 py-3.5">{children}</div>}
    </section>
  );
}

function TaskStrip({task}: {task: Task | undefined}) {
  const [open, setOpen] = useState(false);
  if (!task) return null;
  const running = task.status === "running";
  return (
    <div className="space-y-2">
      <button type="button" onClick={() => setOpen((value) => !value)} className="flex w-full items-center gap-2 text-left">
        <TaskStatusIcon status={task.status} />
        <span className="min-w-0 flex-1">{running ? <ProgressLine progress={task.progress} running /> : <span className="block truncate font-mono text-xs text-faint-foreground">$ prismatix {task.args.join(" ")}</span>}</span>
      </button>
      {task.diagnostics.length > 0 && <DiagnosticList records={task.diagnostics} />}
      {task.error && <p className="text-sm text-danger">{task.error}</p>}
      {(open || task.status === "failed") && <TaskLog lines={task.lines} className="h-48" />}
    </div>
  );
}

/**
 * A failed install (the Web Player, a platform's runtime): what failed as the
 * title, why in one line in the author's words (lib/ship/install.ts), and the
 * command with everything it printed behind Details.
 */
function InstallFailure({task, title}: {task: Task; title: string}) {
  const t = useT(messages);
  const tc = useT(common);
  const text = installText(task);
  const cause = installCause(text);
  const settings = cause === "settings" ? refusedSettings(text) : [];
  return (
    <div role="alert" className="space-y-1 rounded-md border border-danger/25 bg-danger/[0.05] px-3 py-2">
      <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
        <TaskStatusIcon status="failed" /> {title}
      </p>
      <p className="text-sm leading-snug text-muted-foreground">
        {settings.length > 0 ? t("install.cause.settingsFiles", {files: settings.join(", ")}) : t(`install.cause.${cause}`)}
      </p>
      <details className="group text-sm text-muted-foreground">
        <summary className="flex w-fit cursor-pointer list-none items-center gap-1 select-none hover:text-foreground">
          <ChevronRight className="size-3 transition-transform group-open:rotate-90" strokeWidth={1.75} />
          {tc("diag.details")}
        </summary>
        <div className="mt-1.5 space-y-1.5">
          <p className="selectable truncate font-mono text-xs text-faint-foreground">$ prismatix {task.args.join(" ")}</p>
          {task.error && <p className="selectable text-sm text-danger">{task.error}</p>}
          <TaskLog lines={task.lines} className="h-48" />
        </div>
      </details>
    </div>
  );
}

/**
 * The engine packages the Studio carries (null in a development run) and the
 * engine version the project's CLI is, so an install passes the folder only
 * when it holds that package at that version (lib/ship/install.ts).
 */
function useCarriedPackages(root: string): {carried: CarriedPackages | null; version: string | null} {
  const [state, setState] = useState<{carried: CarriedPackages | null; version: string | null}>({carried: null, version: null});
  useEffect(() => {
    let live = true;
    void (async () => {
      // The tarballs this Studio's engine is (the bridge reads them from what the engine ships, never from what the folder holds).
      const info = await app.info().catch(() => null);
      const directory = info?.packagesDir ?? null;
      const files = info?.packages ?? [];
      const located = await cli.locate(root).catch(() => null);
      const cliPackage = located?.cli ? join(dirname(dirname(dirname(located.cli))), "package.json") : null;
      const version = cliPackage ? await fs.read(cliPackage).then((text) => (JSON.parse(text) as {version?: string}).version ?? null, () => null) : null;
      if (live) setState({carried: directory ? {directory, files} : null, version: version ?? carriedVersion(files)});
    })();
    return () => {
      live = false;
    };
  }, [root]);
  return state;
}

/**
 * What a running install is doing, in the author's words ("正在從 GitHub
 * Release 下載 Web Player…"). The CLI says where the package comes from and,
 * while it downloads one itself, how much has arrived of how much
 * (PXCLI1241/1274 progress records, lib/ship/install.ts): then the bar is the
 * real fraction with the sizes beside it. Otherwise (a package manager's
 * download, an older engine) the bar shows activity with how long it has run.
 */
function InstallProgress({task, what}: {task: Task; what: string}) {
  const t = useT(messages);
  const current = currentInstallStep(task.lines);
  const fraction = installFraction(current);
  const now = useNow(fraction === null);
  const seconds = Math.max(0, Math.floor((now - task.startedAt) / 1000));
  return (
    <div className="space-y-1.5" role="status">
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Loader2 className="size-3.5 shrink-0 animate-spin" />
        <span className="min-w-0 truncate">{t(`install.step.${current?.step ?? "start"}`, {what})}</span>
        <span className="ml-auto shrink-0 tabular-nums text-faint-foreground">
          {fraction !== null
            ? t("install.received", {received: formatBytes(current!.received), total: formatBytes(current!.bytes!), percent: Math.floor(fraction * 100)})
            : current?.bytes ? `${formatBytes(current.bytes)} · ${t("install.elapsed", {seconds})}` : t("install.elapsed", {seconds})}
        </span>
      </p>
      {fraction !== null ? (
        <div className="h-1 overflow-hidden rounded-full bg-white/[0.06]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(fraction * 100)}>
          <div className="h-full rounded-full bg-blue/70 transition-[width] duration-200" style={{width: `${fraction * 100}%`}} />
        </div>
      ) : (
        <div className="h-1 overflow-hidden rounded-full bg-white/[0.06]">
          <div className="h-full w-1/3 rounded-full bg-blue/60 motion-safe:animate-pulse" />
        </div>
      )}
    </div>
  );
}

function RunButton({taskKey, label, icon: Icon, onRun, disabled, variant = "default"}: {
  taskKey: string;
  label: string;
  icon: typeof Hammer;
  onRun(): void;
  disabled?: boolean;
  variant?: "default" | "secondary";
}) {
  const t = useT(messages);
  const task = useTasks((state) => state.tasks[taskKey]);
  if (task?.status === "running") {
    return <Button size="xs" variant="secondary" onClick={() => void useTasks.getState().cancel(taskKey)}><Square className="size-3 fill-current" /> {t("pipeline.cancel")}</Button>;
  }
  return <Button size="xs" variant={variant} disabled={disabled} onClick={onRun}><Icon className="size-3" strokeWidth={1.75} /> {label}</Button>;
}

export function TargetsView() {
  const t = useT(messages);
  return (
    <Panel className="min-w-0 flex-1">
      <PanelHeader icon={AppWindow} title={t("targets.title")} subtitle={t("targets.subtitle")} />
      <PanelBody className="p-3">
        <div className="mx-auto max-w-3xl space-y-3">
          <div data-help="ship-desktop"><DesktopCard /></div>
          <TranscodeCard />
          <WebCard />
          <div data-help="ship-android"><AndroidCard /></div>
        </div>
      </PanelBody>
    </Panel>
  );
}

const platformLabelKeys = {
  "win32-x64": "targets.desktop.platform.win32-x64",
  "linux-x64": "targets.desktop.platform.linux-x64",
  "darwin-x64": "targets.desktop.platform.darwin-x64",
  "darwin-arm64": "targets.desktop.platform.darwin-arm64",
} as const;

/** A platform's name in the UI language; the CLI's label for one Studio does not know yet. */
function usePlatformLabel() {
  const t = useT(messages);
  return (id: string, fallback?: string) =>
    id in platformLabelKeys ? t(platformLabelKeys[id as keyof typeof platformLabelKeys]) : fallback ?? id;
}

/** One packed platform in `pack --platform --json`. */
interface PackedPlatform {
  platform: string;
  output: string;
  player?: string;
  archive?: string;
  signature?: "developer-id" | "adhoc" | "none";
  notarized?: boolean;
}

/**
 * The desktop platforms this project packs for, with which runtimes are
 * installed (`add platform --check`); undefined while checking, null when
 * the project's CLI predates `add platform`, "paused" while the project is
 * not trusted (lib/ship/target-checks.ts).
 */
function usePlatformTargets(root: string) {
  const [checked, setStatuses] = useState<PlatformStatus[] | null | undefined | "paused">(undefined);
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [archive, setArchive] = useState(false);
  const paused = checked === "paused";
  const statuses = paused ? null : checked;
  const check = async () => {
    const found = await checkPlatforms(root);
    if (Array.isArray(found) && found.length > 0) platformRowCount = found.length;
    setStatuses(found);
  };
  useEffect(() => {
    setStatuses(undefined);
    void check();
    void (async () => {
      setChosen(chosenPlatforms(await readStudioSetting<unknown>(platformsSetting), root));
      setArchive((await readStudioSetting<boolean>("ship.desktopArchive")) === true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);
  const host = statuses?.find((item) => item.host)?.platform ?? null;
  // This computer's platform is checked until the author picks others for this project.
  const selected = selectedPlatforms(chosen, statuses);
  const toggle = (id: string, on: boolean) => {
    const next = on ? [...selected.filter((item) => item !== id), id] : selected.filter((item) => item !== id);
    const ordered = (statuses ?? []).map((item) => item.platform).filter((item) => next.includes(item));
    setChosen(ordered);
    void readStudioSetting<unknown>(platformsSetting).then((saved) => writeStudioSetting(platformsSetting, withChosenPlatforms(saved, root, ordered)));
  };
  const setArchiveSetting = (value: boolean) => {
    setArchive(value);
    void writeStudioSetting("ship.desktopArchive", value);
  };
  return {statuses, paused, host, selected, toggle, archive, setArchive: setArchiveSetting, check};
}

function DesktopCard() {
  const t = useT(messages);
  const tc = useT(common);
  const {dist, set, update, relative, root} = useDistribution();
  const build = useTasks((state) => state.tasks["ship.target.desktop"]);
  const [platform, setPlatform] = useState("");
  const targets = usePlatformTargets(root);
  useEffect(() => {
    void app.info().then((info) => setPlatform(info.platform)).catch(() => undefined);
  }, []);
  const output = typeof build?.result?.output === "string" ? build.result.output.replaceAll("\\", "/") : null;
  const player = typeof build?.result?.player === "string" ? build.result.player.replaceAll("\\", "/") : null;
  const packed = Array.isArray(build?.result?.platforms) ? build.result.platforms as PackedPlatform[] : null;
  // Only this computer: `build`, into the output folder as always. Any other
  // platform: `pack --platform`, one folder per platform under dist/.
  const crossPlatform = targets.statuses != null && targets.selected.some((id) => id !== targets.host);
  const missing = targets.statuses?.filter((item) => targets.selected.includes(item.platform) && !item.installed) ?? [];
  const runBuild = async () => {
    if (!await ensureUserFiles(crossPlatform ? targets.selected : "host", "ship")) return;
    await useProject.getState().saveAll();
    const args = crossPlatform
      ? ["pack", root, "--platform", targets.selected.join(","), ...(targets.archive ? ["--archive"] : []), "--json"]
      : ["build", root, "--json"];
    const task = await useTasks.getState().run("ship.target.desktop", args, {projectRoot: root});
    if (task.status === "success")
      toast.success(crossPlatform ? t("targets.desktop.builtPlatforms", {count: targets.selected.length}) : t("targets.desktop.built"));
    // A runtime that went missing (PXCLI1270) shows up as not installed again.
    else if (task.diagnostics.some((item) => item.code === "PXCLI1270")) void targets.check();
  };
  return (
    <Card
      icon={AppWindow}
      title={t("targets.desktop.title")}
      badge={<Pill>{platform === "darwin" ? "macOS" : platform === "win32" ? "Windows" : platform || "—"}</Pill>}
      description={t("targets.desktop.description")}
      actions={(
        <>
          <RunButton taskKey="ship.build" variant="secondary" icon={Hammer} label={t("targets.desktop.artifact")} onRun={() => void runStage("build")} />
          <RunButton taskKey="ship.target.desktop" icon={Hammer} label={t("targets.desktop.build")}
            disabled={targets.selected.length === 0 || missing.length > 0} onRun={() => void runBuild()} />
        </>
      )}
    >
      <PlatformTargets targets={targets} macHost={platform === "darwin"} root={root} />
      <Field label={t("targets.desktop.exe")} hint={t("targets.desktop.exeHint")}>
        <TextInput mono value={dist.executableName as string | undefined} placeholder="PrismatiXPlayer" onCommit={(value) => set("executableName", value.trim() || undefined)} />
      </Field>
      <Field label={t("targets.desktop.icon")} hint={t("targets.desktop.iconHint")}>
        <PathField mode="file" extensions={["png", "ico"]} value={(dist.icon as string | undefined) ?? ""} placeholder="Assets/Branding/icon.png" onChange={(value) => set("icon", value ? relative(value) : undefined)} />
      </Field>
      {typeof dist.icon === "string" && dist.icon && <IconPreview path={dist.icon.startsWith("/") || /^[A-Za-z]:/u.test(dist.icon) ? dist.icon : join(root, dist.icon)} />}
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Field stacked label={t("targets.desktop.productName")}>
          <TextInput value={dist.productName as string | undefined} placeholder={useProject.getState().manifest?.name ?? ""} onCommit={(value) => set("productName", value.trim() || undefined)} />
        </Field>
        <Field stacked label={t("targets.desktop.version")}>
          <TextInput mono value={dist.version as string | undefined} placeholder={(useProject.getState().manifest as {version?: string} | null)?.version ?? "0.1.0"} onCommit={(value) => set("version", value.trim() || undefined)} />
        </Field>
        <Field stacked label={t("targets.desktop.company")}>
          <TextInput value={dist.companyName as string | undefined} placeholder={t("targets.optional")} onCommit={(value) => set("companyName", value.trim() || undefined)} />
        </Field>
        <Field stacked label={t("targets.desktop.copyright")}>
          <TextInput value={dist.copyright as string | undefined} placeholder={`© ${new Date().getFullYear()}`} onCommit={(value) => set("copyright", value.trim() || undefined)} />
        </Field>
      </div>
      <InfoTip text={tc("info.more")} className="-mt-1 -ml-1.5">{t("targets.desktop.versionInfoHint")}</InfoTip>
      {/* Bundled into an engine folder is the default; only "flat" is written to prismatix.json. */}
      <Field label={t("targets.desktop.layout")} hint={t(dist.layout === "flat" ? "targets.desktop.layoutFlatHint" : "targets.desktop.layoutBundledHint")}>
        <div className="flex items-center gap-2">
          <Segmented<string>
            size="xs"
            value={dist.layout === "flat" ? "flat" : "bundled"}
            onChange={(value) => update((current) => ({...current, layout: value === "flat" ? "flat" : undefined, engineFolder: value === "flat" ? undefined : current.engineFolder}))}
            options={[
              {value: "bundled", label: t("targets.desktop.layoutBundled")},
              {value: "flat", label: t("targets.desktop.layoutFlat")},
            ]}
          />
          {dist.layout !== "flat" && (
            <TextInput mono className="w-32" value={dist.engineFolder as string | undefined} placeholder="Engine" onCommit={(value) => set("engineFolder", value.trim() || undefined)} />
          )}
        </div>
      </Field>
      <Field label={t("targets.desktop.bundleId")} hint={t("targets.desktop.bundleIdHint")}>
        <TextInput mono value={asObject(dist.macos).bundleIdentifier as string | undefined} placeholder={macBundleIdentifier(useProject.getState().manifest?.id)} onCommit={(value) => update((current) => ({...current, macos: clean({...asObject(current.macos), bundleIdentifier: value.trim() || undefined})}))} />
      </Field>
      <Field label={t("targets.desktop.output")} hint={t("targets.desktop.outputHint")}>
        <PathField value={(dist.output as string | undefined) ?? ""} placeholder={`dist/${useProject.getState().manifest?.id ?? "game"}`} onChange={(value) => set("output", value ? relative(value) : undefined)} />
      </Field>
      <Field label={t("options.compression")} hint={t("targets.desktop.compressionHint")}>
        <Segmented<string>
          size="xs"
          value={(dist.compression as string | undefined) ?? "balanced"}
          onChange={(value) => set("compression", value === "balanced" ? undefined : value)}
          options={[
            {value: "none", label: t("options.compression.none")},
            {value: "fast", label: t("options.compression.fast")},
            {value: "balanced", label: t("options.compression.balanced")},
            {value: "maximum", label: t("options.compression.maximum")},
          ]}
        />
      </Field>
      <Field label={t("options.shards")} hint={t("options.shardsHint")}>
        <NumberInput value={dist.archiveShards as number | undefined} min={1} max={64} placeholder="1" onCommit={(value) => set("archiveShards", value === 1 ? undefined : value)} />
      </Field>
      <Field label={t("targets.desktop.linkMedia")} hint={t("targets.desktop.linkMediaHint")}>
        <SwitchInput value={dist.linkMedia === true} onCommit={(value) => set("linkMedia", value || undefined)} />
      </Field>
      <TaskStrip task={build} />
      {build?.status === "success" && packed && (
        <ul className="space-y-1.5">
          {packed.map((item) => <PackedPlatformRow key={item.platform} item={item} host={item.platform === targets.host} />)}
        </ul>
      )}
      {build?.status === "success" && !packed && output && (
        <div className="flex items-center gap-1.5">
          <CheckCircle2 className="size-3.5 text-success" strokeWidth={1.75} />
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{output}</span>
          <Button size="xs" variant="ghost" onClick={() => void shell.reveal(player ?? output)}><FolderOpen className="size-3" /> {t("pipeline.openFolder")}</Button>
          {player && <Button size="xs" variant="ghost" onClick={() => runPublishedGame(player, t("pipeline.runFailed"))}><Play className="size-3" /> {t("pipeline.runGame")}</Button>}
        </div>
      )}
    </Card>
  );
}

/** The platform checkboxes, each with its runtime's state and a one-click install. */
function PlatformTargets({targets, macHost, root}: {targets: ReturnType<typeof usePlatformTargets>; macHost: boolean; root: string}) {
  const t = useT(messages);
  const tp = useT(appBasics);
  const label = usePlatformLabel();
  const tasks = useTasks((state) => state.tasks);
  const {carried, version} = useCarriedPackages(root);
  const install = async (status: PlatformStatus) => {
    const task = await useTasks.getState().run(`ship.platform.${status.platform}`,
      platformInstallArgs(root, status.platform, carried, version), {projectRoot: root});
    await targets.check();
    if (task.status === "success") toast.success(t("targets.desktop.runtimeInstalled", {platform: label(status.platform, status.label)}));
  };
  if (targets.paused) return <PausedState layout="inline" message={tp("restricted.platforms")} />;
  if (targets.statuses === null) return <p className="text-xs leading-relaxed text-faint-foreground">{t("targets.desktop.platformsUnavailable")}</p>;
  const foreignMac = !macHost && targets.selected.some((id) => id.startsWith("darwin"));
  const windowsHost = targets.host === "win32-x64";
  const foreignUnix = windowsHost && targets.selected.some((id) => !id.startsWith("win32"));
  const crossPlatform = targets.selected.some((id) => id !== targets.host);
  return (
    <>
      <Field label={t("targets.desktop.platforms")} hint={t("targets.desktop.platformsHint")}>
        <div className="space-y-2">
          <ul className="divide-y divide-edge rounded-md border border-edge">
            {(targets.statuses ?? []).map((status) => (
              <PlatformRow key={status.platform} status={status} checked={targets.selected.includes(status.platform)}
                onCheck={(on) => targets.toggle(status.platform, on)} onInstall={() => void install(status)} />
            ))}
            {targets.statuses === undefined && <PlatformRowsLoading label={t("targets.desktop.platformsChecking")} />}
          </ul>
          {(targets.statuses ?? []).map((status) => {
            const task = tasks[`ship.platform.${status.platform}`];
            const name = label(status.platform, status.label);
            return task?.status === "failed"
              ? <InstallFailure key={status.platform} task={task} title={t("install.failed.platform", {platform: name})} />
              : task?.status === "running" ? <InstallProgress key={status.platform} task={task} what={t("install.what.platform", {platform: name})} />
              : null;
          })}
          {foreignMac && <p className="flex items-center gap-1 text-xs text-faint-foreground">{t("targets.desktop.macSigning")}<InfoTip label={t("targets.desktop.macSigning")}>{t("targets.desktop.macSigningHint")}</InfoTip></p>}
        </div>
      </Field>
      {crossPlatform && (
        <Field label={t("targets.desktop.archiveLabel")} hint={t(foreignUnix ? "targets.desktop.archiveWindowsHint" : "targets.desktop.archiveHint")}>
          <SwitchInput value={targets.archive} onCommit={targets.setArchive} label={t("targets.desktop.archive")} />
        </Field>
      )}
    </>
  );
}

/**
 * How many platforms the last check listed (the engine's six desktop
 * platforms until one ran): the rows shown while checking, so the page below
 * does not move when the real rows arrive.
 */
let platformRowCount = 6;

/** Placeholder rows of the real rows' height (PlatformRow: one h-7 line) while the runtimes are checked. */
function PlatformRowsLoading({label}: {label: string}) {
  return (
    <>
      {Array.from({length: platformRowCount}, (_, index) => (
        <li key={index} className="flex items-center gap-2.5 px-2.5 py-1.5" aria-hidden={index > 0 || undefined}>
          <span className="size-4 shrink-0 rounded-[4px] border border-edge" />
          {index === 0
            ? <span role="status" className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-faint-foreground"><Loader2 className="size-3.5 shrink-0 animate-spin" /> <span className="truncate">{label}</span></span>
            : <span className="h-3 w-28 rounded bg-muted motion-safe:animate-pulse" />}
          <span className="ml-auto flex h-7 shrink-0 items-center"><span className="h-5 w-14 rounded bg-muted motion-safe:animate-pulse" /></span>
        </li>
      ))}
    </>
  );
}

function PlatformRow({status, checked, onCheck, onInstall}: {status: PlatformStatus; checked: boolean; onCheck(on: boolean): void; onInstall(): void}) {
  const t = useT(messages);
  const label = usePlatformLabel();
  const installing = useTasks((state) => state.tasks[`ship.platform.${status.platform}`]?.status === "running");
  return (
    <li className="flex items-center gap-2.5 px-2.5 py-1.5">
      <Checkbox id={`platform-${status.platform}`} checked={checked} onCheckedChange={(value) => onCheck(value === true)} />
      <label htmlFor={`platform-${status.platform}`} className="min-w-0 flex-1 cursor-pointer">
        <span className="text-sm text-foreground" title={status.installed ? status.platform : status.install}>{label(status.platform, status.label)}</span>
        {status.host && <span className="ml-1.5 text-xs text-faint-foreground">{t("targets.desktop.thisComputer")}</span>}
        {/* The platform id and the install command are for people who type them; only a problem is worth a line. */}
        {status.host && !status.installed && status.problem && (
          <span className="block truncate text-sm text-warning" title={status.problem}>{status.problem}</span>
        )}
      </label>
      {/* As tall as the install button whichever it shows, so every row (and the placeholders while checking) is one height. */}
      <span className="flex h-7 shrink-0 items-center">
        {status.installed
          ? <Pill tone="success">{t("targets.desktop.runtimeReady")}</Pill>
          : status.host ? <Pill tone="warning">{t("targets.desktop.runtimeMissing")}</Pill>
          : installing ? <Pill><Loader2 className="size-2.5 animate-spin" /> {t("targets.desktop.runtimeInstalling")}</Pill>
          : <Button size="xs" variant={checked ? "default" : "secondary"} onClick={onInstall}><Download className="size-3" strokeWidth={1.75} /> {t("targets.desktop.installRuntime")}</Button>}
      </span>
    </li>
  );
}

function PackedPlatformRow({item, host}: {item: PackedPlatform; host: boolean}) {
  const t = useT(messages);
  const label = usePlatformLabel();
  const output = item.output.replaceAll("\\", "/");
  const archive = item.archive?.replaceAll("\\", "/");
  const player = item.player?.replaceAll("\\", "/");
  return (
    <li className="flex items-center gap-1.5">
      <CheckCircle2 className="size-3.5 shrink-0 text-success" strokeWidth={1.75} />
      <span className="w-36 shrink-0 text-sm text-foreground">{label(item.platform)}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={archive ?? output}>{archive ?? output}</span>
      {item.signature && (
        <Pill tone={item.signature === "none" ? "warning" : "neutral"}>
          {t(`targets.desktop.signature.${item.signature}`)}{item.notarized ? ` · ${t("targets.desktop.notarized")}` : ""}
        </Pill>
      )}
      <Button size="xs" variant="ghost" onClick={() => void shell.reveal(archive ?? output)}><FolderOpen className="size-3" /> {t("pipeline.openFolder")}</Button>
      {host && player && <Button size="xs" variant="ghost" onClick={() => runPublishedGame(player, t("pipeline.runFailed"))}><Play className="size-3" /> {t("pipeline.runGame")}</Button>}
    </li>
  );
}

/** The icon as players will see it, with a note when a PNG is too small or not square. */
function IconPreview({path}: {path: string}) {
  const t = useT(messages);
  const [size, setSize] = useState<{width: number; height: number} | null>(null);
  const [failed, setFailed] = useState(false);
  // An icon outside the project is served once granted (lib/host/access.ts).
  const [granted, setGranted] = useState<string | null>(null);
  useEffect(() => {
    setSize(null);
    setFailed(false);
    let live = true;
    void grantFileAccess([path]).catch(() => undefined).then(() => live && setGranted(path));
    return () => {
      live = false;
    };
  }, [path]);
  const png = path.toLowerCase().endsWith(".png");
  const warning = failed ? t("targets.desktop.iconUnreadable")
    : png && size && size.width !== size.height ? t("targets.desktop.iconNotSquare", {width: size.width, height: size.height})
    : png && size && size.width < 256 ? t("targets.desktop.iconSmall", {width: size.width, height: size.height})
    : null;
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
      <span />
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex items-end gap-2 rounded-md border border-edge bg-[repeating-conic-gradient(var(--color-muted)_0_25%,transparent_0_50%)] bg-[length:8px_8px] p-2">
          {granted === path && [48, 32, 16].map((side) => (
            <img
              key={side}
              src={fileUrl(path)}
              alt=""
              width={side}
              height={side}
              className="object-contain"
              style={{width: side, height: side}}
              onLoad={side === 48 ? (event) => setSize({width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight}) : undefined}
              onError={side === 48 ? () => setFailed(true) : undefined}
            />
          ))}
        </div>
        <div className="min-w-0 text-sm leading-relaxed">
          {size && <p className="font-mono text-faint-foreground">{size.width} × {size.height}{png ? " PNG" : " ICO"}</p>}
          {warning
            ? <p className="flex items-start gap-1 text-warning"><CircleAlert className="mt-px size-3 shrink-0" strokeWidth={1.75} /> {warning}</p>
            : size && <p className="text-faint-foreground">{t("targets.desktop.iconOutputs")}</p>}
        </div>
      </div>
    </div>
  );
}

function TranscodeCard() {
  const t = useT(messages);
  const {dist, update} = useDistribution();
  const transcode = dist.transcode === undefined ? null : asObject(dist.transcode);
  const images = asObject(transcode?.images);
  const audio = asObject(transcode?.audio);
  const exclude = Array.isArray(transcode?.exclude) ? (transcode!.exclude as string[]) : [];
  const [excludeDraft, setExcludeDraft] = useState(exclude.join("\n"));
  useEffect(() => setExcludeDraft(exclude.join("\n")), [exclude.join("\n")]); // eslint-disable-line react-hooks/exhaustive-deps
  const setTranscode = (patch: (current: Json) => Json | undefined) => update((current) => ({...current, transcode: patch(asObject(current.transcode))}));
  const setPart = (part: "images" | "audio", key: string, value: unknown) => setTranscode((current) => ({...current, [part]: clean({...asObject(current[part]), [key]: value}) ?? {}}));
  const lossless = images.quality === "lossless";
  const vorbis = audio.format === "vorbis";

  return (
    <Card
      icon={Minimize2}
      title={t("targets.transcode.title")}
      badge={transcode ? <Pill tone="success">{t("targets.on")}</Pill> : <Pill>{t("targets.off")}</Pill>}
      description={t("targets.transcode.description")}
      actions={<SwitchInput value={!!transcode} onCommit={(value) => setTranscode(() => (value ? {images: {format: "webp", quality: 90}, audio: {format: "opus", bitrate: 96}} : undefined))} />}
    >
      {transcode && (
        <>
          <p className="text-sm font-medium text-muted-foreground">{t("targets.transcode.images")}</p>
          <Field label={t("targets.transcode.quality")} hint={t("targets.transcode.qualityHint")}>
            <div className="flex items-center gap-2">
              <NumberInput className="flex-1" value={lossless ? undefined : (images.quality as number | undefined)} min={1} max={100} placeholder="90" onCommit={(value) => setPart("images", "quality", value)} />
              <SwitchInput value={lossless} onCommit={(value) => setPart("images", "quality", value ? "lossless" : 90)} label={t("targets.transcode.lossless")} />
            </div>
          </Field>
          <Field label={t("targets.transcode.effort")} hint={t("targets.transcode.effortHint")}>
            <NumberInput value={images.effort as number | undefined} min={0} max={6} placeholder="4" onCommit={(value) => setPart("images", "effort", value)} />
          </Field>
          <p className="text-sm font-medium text-muted-foreground">{t("targets.transcode.audio")}</p>
          <Field label={t("targets.transcode.format")}>
            <Segmented<string> size="xs" value={vorbis ? "vorbis" : "opus"} onChange={(value) => setTranscode((current) => ({...current, audio: value === "vorbis" ? {format: "vorbis", quality: 5} : {format: "opus", bitrate: 96}}))}
              options={[{value: "opus", label: "Opus"}, {value: "vorbis", label: "Vorbis"}]} />
          </Field>
          {vorbis ? (
            <Field label={t("targets.transcode.quality")} hint={t("targets.transcode.vorbisHint")}>
              <NumberInput value={audio.quality as number | undefined} min={-1} max={10} placeholder="5" onCommit={(value) => setPart("audio", "quality", value)} />
            </Field>
          ) : (
            <Field label={t("targets.transcode.bitrate")} hint={t("targets.transcode.bitrateHint")}>
              <NumberInput value={audio.bitrate as number | undefined} min={6} max={510} unit="kbit/s" placeholder="96" onCommit={(value) => setPart("audio", "bitrate", value)} />
            </Field>
          )}
          <Field label={t("targets.transcode.exclude")} hint={t("targets.transcode.excludeHint")} stacked>
            <Textarea
              value={excludeDraft}
              spellCheck={false}
              onChange={(event) => setExcludeDraft(event.target.value)}
              onBlur={() => setTranscode((current) => ({...current, exclude: excludeDraft.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean)}))}
              placeholder="Assets/Music/**"
              className="field min-h-16 font-mono text-xs"
            />
          </Field>
        </>
      )}
    </Card>
  );
}

function WebCard() {
  const t = useT(messages);
  const tp = useT(appBasics);
  const root = useProject((state) => state.root)!;
  const task = useTasks((state) => state.tasks["ship.target.web"]);
  const installTask = useTasks((state) => state.tasks["ship.web.install"]);
  const {carried, version} = useCarriedPackages(root);
  // The Web Player (both renderers) is the project's @prisx/prismatix-web-player,
  // installed on demand; a folder here only overrides it, for example with
  // an engine checkout's own build.
  const [webPlayer, setWebPlayer] = useState("");
  // undefined while checking; null when the check failed.
  // "paused" while the project is not trusted (lib/ship/target-checks.ts).
  const [playerCheck, setPlayerStatus] = useState<WebPlayerStatus | null | undefined | "paused">(undefined);
  const playerPaused = playerCheck === "paused";
  const playerStatus = playerPaused ? null : playerCheck;
  const [renderer, setRenderer] = useState<"webgl2" | "webgpu">("webgl2");
  const [ffmpeg, setFfmpeg] = useState("");
  const [webPackage, setWebPackage] = useState("");
  const [server, setServer] = useState<{id: string; url: string} | null>(null);
  const output = join(root, renderer === "webgpu" ? "dist/web-webgpu" : "dist/web");
  // Whether that folder holds an exported game (its index.html): the preview serves only one.
  const [exported, setExported] = useState<boolean | null>(null);
  const checkExported = async () => setExported((await fs.stat(join(output, "index.html")).catch(() => ({exists: false}))).exists);
  useEffect(() => {
    setExported(null);
    void checkExported();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [output]);
  useEffect(() => {
    void (async () => {
      setWebPlayer((await readStudioSetting<string>("ship.webPlayer")) ?? "");
      const savedRenderer = await readStudioSetting<string>("ship.webRenderer");
      if (savedRenderer === "webgpu" || savedRenderer === "webgl2") setRenderer(savedRenderer);
      setFfmpeg((await readStudioSetting<string>("ship.ffmpeg")) ?? "");
      const running = (await shipHost.servers()).find((item) => item.directory === output);
      if (running) setServer({id: running.id, url: running.url});
    })();
  }, [output]);

  const checkWebPlayer = async () => setPlayerStatus(await checkWebPlayerStatus(root));
  useEffect(() => {
    setPlayerStatus(undefined);
    void checkWebPlayer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);

  const installWebPlayer = async () => {
    const result = await useTasks.getState().run("ship.web.install", webPlayerInstallArgs(root, carried, playerStatus?.required ?? version), {projectRoot: root});
    await checkWebPlayer();
    if (result.status === "success") toast.success(t("targets.web.playerInstalled"));
  };
  const playerMissing = !webPlayer && playerStatus?.installed === false;

  const exportWeb = async () => {
    await useProject.getState().saveAll();
    if (server) {
      await shipHost.stopServe(server.id).catch(() => undefined);
      setServer(null);
    }
    const args = ["pack", root, "--target", "web", "--web-renderer", renderer, ...(webPlayer ? ["--web-player", webPlayer] : []),
      ...(webPackage ? ["--web-package", webPackage] : []), ...(ffmpeg ? ["--ffmpeg", ffmpeg] : []), "--output", output, "--json"];
    const result = await useTasks.getState().run("ship.target.web", args, {projectRoot: root});
    await checkExported();
    if (result.status === "success") toast.success(t(renderer === "webgpu" ? "targets.web.exportedWebgpu" : "targets.web.exported"));
    // The export names a missing Web Player (PXCLI1262); offer the install again.
    else if (result.diagnostics.some((item) => item.code === "PXCLI1262")) void checkWebPlayer();
  };

  const preview = async () => {
    if (!server && !exported) return;
    try {
      const started = server ?? await shipHost.serveWeb(output);
      setServer(started);
      await shell.openUrl(started.url);
    } catch (error) {
      showError(null, error);
    }
  };

  return (
    <Card
      icon={Globe}
      title={t("targets.web.title")}
      badge={<Pill tone="warning">{t("targets.web.experimental")}</Pill>}
      description={t("targets.web.description")}
      actions={<RunButton taskKey="ship.target.web" icon={Globe} label={t("targets.web.export")} disabled={playerMissing} onRun={() => void exportWeb()} />}
    >
      {!webPlayer && playerPaused && <PausedState layout="inline" message={tp("restricted.webPlayer")} />}
      {!webPlayer && playerStatus !== null && (
        <div className="flex items-center gap-2">
          <ul className="min-w-0 flex-1">
            <Requirement
              ok={playerStatus === undefined ? null : playerStatus.installed}
              label={playerStatus === undefined ? t("targets.web.player")
                : playerStatus.installed ? t("targets.web.playerReady", {version: playerStatus.version ?? ""}) : t("targets.web.playerMissing")}
              detail={playerStatus === undefined ? null : playerStatus.installed ? playerStatus.directory : playerStatus.install}
            />
          </ul>
          {playerMissing && (
            <RunButton taskKey="ship.web.install" icon={Download} label={t("targets.web.install")} onRun={() => void installWebPlayer()} />
          )}
        </div>
      )}
      {installTask?.status === "running" && <InstallProgress task={installTask} what={t("install.what.web")} />}
      {installTask?.status === "failed" && <InstallFailure task={installTask} title={t("install.failed.web")} />}
      <Field label={t("targets.web.renderer")} hint={t(renderer === "webgpu" ? "targets.web.rendererWebgpuHint" : "targets.web.rendererWebgl2Hint")}>
        <Segmented<"webgl2" | "webgpu">
          size="xs"
          value={renderer}
          onChange={(value) => {
            setRenderer(value);
            void writeStudioSetting("ship.webRenderer", value);
          }}
          options={[
            {value: "webgl2", label: "WebGL2"},
            {value: "webgpu", label: "WebGPU"},
          ]}
        />
      </Field>
      <Field label={t("targets.web.player")} hint={t("targets.web.playerHint")}>
        <PathField value={webPlayer} placeholder={t("targets.web.playerBundled")} onChange={(value) => {
          setWebPlayer(value);
          void writeStudioSetting("ship.webPlayer", value);
        }} />
      </Field>
      <Field label="FFmpeg" hint={t("targets.web.ffmpegHint")}>
        <PathField mode="file" value={ffmpeg} placeholder={t("targets.optional")} onChange={(value) => {
          setFfmpeg(value);
          void writeStudioSetting("ship.ffmpeg", value);
        }} />
      </Field>
      <Field label={t("targets.web.reuse")} hint={t("targets.web.reuseHint")}>
        <PathField value={webPackage} placeholder={t("targets.optional")} onChange={setWebPackage} />
      </Field>
      <TaskStrip task={task} />
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-faint-foreground">{output}</span>
        {server || exported ? (
          <Button size="xs" variant="secondary" disabled={task?.status === "running"} onClick={() => void preview()}>
            <ExternalLink className="size-3" /> {server ? t("targets.web.open") : t("targets.web.preview")}
          </Button>
        ) : (
          // Nothing exported yet: the button says why on hover and focus (it stays focusable, so it can).
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="xs" variant="secondary" aria-disabled="true" className="cursor-not-allowed opacity-50" onClick={(event) => event.preventDefault()}>
                <ExternalLink className="size-3" /> {t("targets.web.preview")}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-64">{t("targets.web.previewNeedsExport")}</TooltipContent>
          </Tooltip>
        )}
        {server && (
          <Button size="xs" variant="ghost" onClick={() => void shipHost.stopServe(server.id).then(() => setServer(null))}>
            <Square className="size-3 fill-current" /> {t("targets.web.stopServer")}
          </Button>
        )}
      </div>
      {server && <p className="font-mono text-xs text-success">{server.url}</p>}
      <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-faint-foreground">
        <li>{t("targets.web.host1")}</li>
        <li>{t("targets.web.host2")}</li>
        <li>{t("targets.web.host3")}</li>
      </ul>
    </Card>
  );
}

/** A thing a target needs, checked; its detail line is always there (empty while checking or when there is none), so nothing moves when the check ends. */
function Requirement({ok, label, detail}: {ok: boolean | null; label: string; detail?: string | null}) {
  return (
    <li className="flex items-start gap-2 text-sm">
      {ok === null ? <Loader2 className="mt-0.5 size-3.5 animate-spin text-faint-foreground" />
        : ok ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" strokeWidth={1.75} />
        : <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" strokeWidth={1.75} />}
      <span className="min-w-0">
        <span className="text-foreground">{label}</span>
        <span className="block h-4 truncate font-mono text-xs text-faint-foreground" title={detail ?? undefined}>{detail ?? ""}</span>
      </span>
    </li>
  );
}

function AndroidCard() {
  const t = useT(messages);
  const tc = useT(common);
  const {dist, update, relative, root} = useDistribution();
  const android = asObject(dist.android);
  const keystore = asObject(android.keystore);
  const task = useTasks((state) => state.tasks["ship.target.android"]);
  const [env, setEnv] = useState<HostEnvironment | null>(null);
  const [envError, setEnvError] = useState(false);
  const [player, setPlayer] = useState("");
  const [debug, setDebug] = useState(true);
  useEffect(() => {
    void shipHost.env().then(setEnv).catch(() => setEnvError(true));
    void (async () => setPlayer((await readStudioSetting<string>("ship.androidPlayer")) ?? (await engineCandidates()).androidPlayer ?? ""))();
  }, []);
  const setAndroid = (key: string, value: unknown) => update((current) => ({...current, android: clean({...asObject(current.android), [key]: value})}));
  const setKeystore = (key: string, value: unknown) => setAndroid("keystore", clean({...keystore, [key]: value}));
  const sdk = env?.env.ANDROID_HOME ?? env?.env.ANDROID_SDK_ROOT ?? null;
  const apk = typeof task?.result?.apk === "string" ? task.result.apk.replaceAll("\\", "/") : null;
  // Derived from this project's game id, as the macOS bundle id is (lib/ship/app-ids.ts).
  const appIdExample = androidApplicationId(useProject((state) => state.manifest?.id));

  const build = async () => {
    if (!await ensureUserFiles(["android-arm64"], "ship")) return;
    await useProject.getState().saveAll();
    const args = ["pack", root, "--target", "android", "--android-player", player, ...(debug ? ["--debug"] : []), "--json"];
    const result = await useTasks.getState().run("ship.target.android", args, {projectRoot: root});
    if (result.status === "success") toast.success(t("targets.android.built"));
  };

  return (
    <Card
      icon={Smartphone}
      title={t("targets.android.title")}
      badge={<Pill tone="warning"><FlaskConical className="size-2.5" /> {t("targets.experimental")}</Pill>}
      description={t("targets.android.description")}
      actions={<RunButton taskKey="ship.target.android" icon={Smartphone} label={t("targets.android.build")} disabled={!player || !android.applicationId} onRun={() => void build()} />}
    >
      <ul className="grid grid-cols-2 gap-x-4 gap-y-2">
        <Requirement ok={env ? !!(env.env.JAVA_HOME ?? env.tools.java) : envError ? false : null} label={t("targets.android.jdk")} detail={env?.env.JAVA_HOME ?? env?.tools.java} />
        <Requirement ok={env ? !!sdk : envError ? false : null} label={t("targets.android.sdk")} detail={sdk} />
        <Requirement ok={env ? !!env.tools.gradle : envError ? false : null} label={t("targets.android.gradle")} detail={env?.tools.gradle} />
        <Requirement ok={!!player} label={t("targets.android.player")} detail={player || null} />
      </ul>
      {envError && <p className="text-xs text-faint-foreground">{t("targets.envUnavailable")}</p>}
      <Field label={t("targets.android.playerDir")} hint={t("targets.android.playerHint")}>
        <PathField value={player} placeholder="…/android/shipped/arm64-v8a" onChange={(value) => {
          setPlayer(value);
          void writeStudioSetting("ship.androidPlayer", value);
        }} />
      </Field>
      <Field label={t("targets.android.appId")} hint={t("targets.android.appIdHint", {example: appIdExample})}>
        <TextInput mono value={android.applicationId as string | undefined} placeholder={appIdExample} onCommit={(value) => setAndroid("applicationId", value.trim() || undefined)} />
      </Field>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Field label={t("targets.android.versionCode")}>
          <NumberInput value={android.versionCode as number | undefined} min={1} placeholder="1" onCommit={(value) => setAndroid("versionCode", value)} />
        </Field>
        <Field label={t("targets.android.versionName")}>
          <TextInput mono value={android.versionName as string | undefined} placeholder={useProject.getState().manifest?.version ?? "1.0.0"} onCommit={(value) => setAndroid("versionName", value.trim() || undefined)} />
        </Field>
      </div>
      <Field label={t("targets.android.label")}>
        <TextInput value={android.label as string | undefined} placeholder={useProject.getState().manifest?.name ?? ""} onCommit={(value) => setAndroid("label", value.trim() || undefined)} />
      </Field>
      <Field label={t("targets.desktop.icon")} hint={t("targets.android.iconHint")}>
        <PathField mode="file" extensions={["png"]} value={(android.icon as string | undefined) ?? ""} placeholder="Assets/Branding/icon-512.png" onChange={(value) => setAndroid("icon", value ? relative(value) : undefined)} />
      </Field>
      <p className="pt-1 text-sm font-medium text-muted-foreground">{t("targets.android.signing")}</p>
      <InfoTip text={tc("info.more")} className="-ml-1.5">{t("targets.android.signingHint")}</InfoTip>
      <Field label={t("targets.android.keystore")}>
        <PathField mode="file" value={(keystore.path as string | undefined) ?? ""} placeholder="../keys/upload.jks" onChange={(value) => setKeystore("path", value ? relative(value) : undefined)} />
      </Field>
      <div className="grid grid-cols-3 gap-x-3 gap-y-3">
        <Field stacked label={t("targets.android.alias")}>
          <TextInput mono value={keystore.alias as string | undefined} placeholder="upload" onCommit={(value) => setKeystore("alias", value.trim() || undefined)} />
        </Field>
        <Field stacked label={t("targets.android.storeEnv")}>
          <TextInput mono value={keystore.storePasswordEnv as string | undefined} placeholder="STORE_PASSWORD" onCommit={(value) => setKeystore("storePasswordEnv", value.trim() || undefined)} />
        </Field>
        <Field stacked label={t("targets.android.keyEnv")}>
          <TextInput mono value={keystore.keyPasswordEnv as string | undefined} placeholder="KEY_PASSWORD" onCommit={(value) => setKeystore("keyPasswordEnv", value.trim() || undefined)} />
        </Field>
      </div>
      <SwitchInput value={debug} onCommit={setDebug} label={t("targets.android.debug")} />
      <TaskStrip task={task} />
      {apk && task?.status === "success" && (
        <div className={cn("flex items-center gap-1.5")}>
          <CheckCircle2 className="size-3.5 text-success" strokeWidth={1.75} />
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{apk}</span>
          <Button size="xs" variant="ghost" onClick={() => void shell.reveal(apk)}><FolderOpen className="size-3" /> {t("pipeline.openFolder")}</Button>
        </div>
      )}
      <p className="text-xs leading-relaxed text-faint-foreground">{t("targets.android.status")}</p>
    </Card>
  );
}
