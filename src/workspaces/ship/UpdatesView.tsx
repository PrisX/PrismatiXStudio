import {useCallback, useEffect, useState, type ReactNode} from "react";
import {Copy, FileDiff, GitBranch, KeyRound, Layers, PackagePlus, Play, RefreshCw, ShieldCheck, Square} from "lucide-react";
import {create} from "zustand";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {ship as messages} from "@/lib/i18n/messages/ship";
import {useProject} from "@/lib/project/store";
import {useTasks, formatBytes, type Task} from "@/lib/ship/tasks";
import {shipHost, type InstalledOverlays} from "@/lib/ship/host";
import {
  createOverlayArgs, defaultOverlayOutput, installedOverlays, isUpdateFileName, optionalPackCommand, overlayReport, parseOptionalPacks, validOptionalId,
  verifyOverlayArgs, type OverlayKind,
} from "@/lib/ship/overlay";
import {Button} from "@/components/ui/button";
import {Field, SwitchInput, TextInput} from "@/components/studio/fields";
import {Panel, PanelBody, PanelHeader, Pill, Segmented} from "@/components/studio/primitives";
import {DiagnosticList, Facts, PathField, ProgressLine, TaskLog, TaskStatusIcon, shortHash} from "./parts";

type Tool = "compare" | "update" | "pack" | "verify";

interface IndexedResource {
  uri: string;
  size: number;
}

export function UpdatesView() {
  const t = useT(messages);
  const [tool, setTool] = useState<Tool>("compare");
  return (
    <Panel className="min-w-0 flex-1">
      <PanelHeader icon={GitBranch} title={t("updates.title")}>
        <Segmented<Tool>
          size="xs"
          value={tool}
          onChange={setTool}
          options={[
            {value: "compare", label: t("updates.compare"), icon: FileDiff},
            {value: "update", label: t("updates.update"), icon: Layers},
            {value: "pack", label: t("updates.pack"), icon: PackagePlus},
            {value: "verify", label: t("updates.verify"), icon: ShieldCheck},
          ]}
        />
      </PanelHeader>
      <PanelBody className="p-3">
        <div className="mx-auto max-w-3xl space-y-3">
          <p className="text-xs leading-relaxed text-muted-foreground">{t("updates.explain")}</p>
          {tool === "compare" && <CompareTool />}
          {tool === "update" && <OverlayTool kind="update" />}
          {tool === "pack" && <OverlayTool kind="pack" />}
          {tool === "verify" && <VerifyTool />}
        </div>
      </PanelBody>
    </Panel>
  );
}

function ToolCard({title, description, more, children, taskKey, args, runLabel, ready, result}: {
  title: string;
  description: string;
  /** Details for whoever wants them, behind a disclosure. */
  more?: string;
  children: ReactNode;
  taskKey: string;
  args: string[] | null;
  runLabel: string;
  ready: boolean;
  result?: (task: Task) => ReactNode;
}) {
  const t = useT(messages);
  const root = useProject((state) => state.root)!;
  const task = useTasks((state) => state.tasks[taskKey]);
  const running = task?.status === "running";
  return (
    <section className="card overflow-hidden rounded-lg">
      <header className="px-4 pt-3.5 pb-3">
        <h3 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{title}</h3>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
        {more && (
          <details className="mt-1">
            <summary className="cursor-pointer text-2xs text-faint-foreground hover:text-muted-foreground">{t("updates.more")}</summary>
            <p className="mt-1 text-2xs leading-relaxed text-muted-foreground">{more}</p>
          </details>
        )}
      </header>
      <div className="space-y-3 border-t border-edge bg-surface px-4 py-3.5">
        {children}
        <div className="flex items-center gap-2">
          {args && <span className="min-w-0 flex-1 truncate font-mono text-2xs text-faint-foreground">$ prismatix {args.join(" ")}</span>}
          {!args && <span className="flex-1 text-2xs text-faint-foreground">{t("updates.fillIn")}</span>}
          {running ? (
            <Button size="xs" variant="secondary" onClick={() => void useTasks.getState().cancel(taskKey)}><Square className="size-3 fill-current" /> {t("pipeline.cancel")}</Button>
          ) : (
            <Button size="xs" disabled={!ready || !args} onClick={() => args && void useTasks.getState().run(taskKey, args, {projectRoot: root})}>
              <Play className="size-3" strokeWidth={1.75} /> {runLabel}
            </Button>
          )}
        </div>
        {task && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <TaskStatusIcon status={task.status} />
              <div className="min-w-0 flex-1">{running ? <ProgressLine progress={task.progress} running /> : <span className="text-2xs text-muted-foreground">{t(`status.${task.status}`)}</span>}</div>
            </div>
            <DiagnosticList records={task.diagnostics} />
            {task.error && <p className="text-xs text-danger">{task.error}</p>}
            {task.status === "success" && result?.(task)}
            <details open={task.status === "failed"}>
              <summary className="cursor-pointer text-2xs text-faint-foreground">{t("updates.log")}</summary>
              <TaskLog lines={task.lines} className="mt-1.5 h-48" />
            </details>
          </div>
        )}
      </div>
    </section>
  );
}

function ResourceList({title, items, tone}: {title: string; items: IndexedResource[]; tone: "success" | "warning" | "danger"}) {
  if (items.length === 0) return null;
  return (
    <details className="rounded-md border border-white/[0.06]">
      <summary className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-xs text-foreground">
        {title} <Pill tone={tone}>{items.length}</Pill>
      </summary>
      <div className="max-h-56 overflow-auto px-2.5 pb-2">
        {items.map((item) => (
          <p key={item.uri} className="flex gap-3 py-0.5 font-mono text-2xs">
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{item.uri}</span>
            <span className="shrink-0 text-faint-foreground">{formatBytes(item.size)}</span>
          </p>
        ))}
      </div>
    </details>
  );
}

function CompareTool() {
  const t = useT(messages);
  const [base, setBase] = useState("");
  const [target, setTarget] = useState("");
  const [verify, setVerify] = useState(false);
  const args = base && target ? ["plan-patch", "--base", base, "--target", target, ...(verify ? ["--verify-contents"] : []), "--json"] : null;
  return (
    <ToolCard title={t("updates.compare.title")} description={t("updates.compare.description")} taskKey="ship.plan" args={args} ready runLabel={t("updates.compare.run")}
      result={(task) => {
        const plan = (task.result?.patchPlan ?? null) as null | {
          gameId: string; baseContentVersion: string; targetContentVersion: string; basePackageFingerprint: string; targetPackageFingerprint: string;
          added: IndexedResource[]; modified: {before: IndexedResource; after: IndexedResource}[]; removed: IndexedResource[]; unchangedCount: number;
          affectedTargetArchives: string[]; changedRawBytes: string;
        };
        if (!plan) return null;
        return (
          <div className="space-y-2.5">
            <Facts rows={[
              [t("lineage.game"), plan.gameId],
              [t("updates.compare.versions"), `${plan.baseContentVersion} → ${plan.targetContentVersion}`],
              [t("updates.compare.fingerprints"), <span className="font-mono">{shortHash(plan.basePackageFingerprint)} → {shortHash(plan.targetPackageFingerprint)}</span>],
              [t("updates.compare.changedBytes"), formatBytes(Number(plan.changedRawBytes))],
              [t("updates.compare.unchanged"), String(plan.unchangedCount)],
              [t("updates.compare.archives"), plan.affectedTargetArchives.join(", ") || "—"],
            ]} />
            <ResourceList title={t("updates.compare.added")} items={plan.added} tone="success" />
            <ResourceList title={t("updates.compare.modified")} items={plan.modified.map((item) => item.after)} tone="warning" />
            <ResourceList title={t("updates.compare.removed")} items={plan.removed} tone="danger" />
          </div>
        );
      }}
    >
      <Field label={t("updates.base")} hint={t("updates.baseHint")}><PathField value={base} onChange={setBase} placeholder="release/v1" /></Field>
      <Field label={t("updates.target")} hint={t("updates.targetHint")}><PathField value={target} onChange={setTarget} placeholder="release/v2" /></Field>
      <SwitchInput value={verify} onCommit={setVerify} label={t("updates.verifyContents")} />
    </ToolCard>
  );
}

// The form keeps its paths while switching tools (and while Ship is closed).
interface OverlayForm {
  base: string;
  source: "artifact" | "target";
  from: string;
  /** Each kind keeps its own output: update.pdx is never a pack's name. */
  updateOutput: string;
  packOutput: string;
  signingKey: string;
  optionalId: string;
  update: string;
  dryRun: boolean;
  set(patch: Partial<Omit<OverlayForm, "set">>): void;
}

const useOverlayForm = create<OverlayForm>((set) => ({
  base: "", source: "artifact", from: "", updateOutput: "", packOutput: "", signingKey: "", optionalId: "", update: "", dryRun: true,
  set: (patch) => set(patch),
}));

function OverlayTool({kind}: {kind: OverlayKind}) {
  const t = useT(messages);
  const root = useProject((state) => state.root)!;
  const form = useOverlayForm();
  const from = form.from || `${root}/.prismatix/artifact`;
  const pack = kind === "pack";
  const dryRun = form.dryRun && form.source === "artifact";
  const suggested = form.base ? defaultOverlayOutput(form.base, kind, form.optionalId) : pack ? "release/dlc.pdx" : "release/update.pdx";
  const output = pack ? form.packOutput : form.updateOutput;
  const setOutput = (value: string) => form.set(pack ? {packOutput: value} : {updateOutput: value});
  const args = createOverlayArgs({...form, kind, from, output});
  const idError = pack && form.optionalId !== "" && !validOptionalId(form.optionalId);
  return (
    <div className="space-y-3">
      <ToolCard
        title={pack ? t("updates.pack.title") : t("updates.update.title")}
        description={pack ? t("updates.pack.description") : t("updates.update.description")}
        more={pack ? t("updates.pack.more") : t("updates.update.more")}
        taskKey={pack ? "ship.pack-overlay" : "ship.overlay"} args={args} ready
        runLabel={dryRun ? t("updates.overlay.check") : pack ? t("updates.pack.run") : t("updates.update.run")}
        result={(task) => <OverlayResult task={task} />}>
        {pack && (
          <Field label={t("updates.pack.id")} hint={idError ? undefined : t("updates.pack.idHint")}>
            <TextInput mono value={form.optionalId} onCommit={(value) => form.set({optionalId: value.trim()})} placeholder="voice-ja" />
            {idError && <p className="mt-1 text-2xs text-danger">{t("updates.pack.idInvalid")}</p>}
          </Field>
        )}
        <Field label={t("updates.base")} hint={t("updates.overlay.baseHint")}><PathField value={form.base} onChange={(base) => form.set({base})} placeholder="release/v1" /></Field>
        <Field label={t("updates.overlay.from")}>
          <Segmented<"artifact" | "target"> size="xs" value={form.source} onChange={(source) => form.set({source})}
            options={[{value: "artifact", label: t("updates.overlay.fromArtifact")}, {value: "target", label: t("updates.overlay.fromTarget")}]} />
        </Field>
        <Field label={form.source === "artifact" ? t("updates.overlay.artifact") : t("updates.target")} hint={form.source === "artifact" ? t("updates.overlay.artifactHint") : undefined}>
          <PathField value={from} onChange={(value) => form.set({from: value})} />
        </Field>
        {pack && form.source === "artifact" && (
          <Field label={t("updates.pack.on")} hint={t("updates.pack.onHint")}>
            <PathField mode="file" value={form.update} onChange={(update) => form.set({update})} placeholder={t("updates.pack.onBase")} />
          </Field>
        )}
        {form.source === "artifact" && <SwitchInput value={form.dryRun} onCommit={(value) => form.set({dryRun: value})} label={t("updates.overlay.dryRun")} />}
        {!dryRun && (
          <>
            <Field label={t("updates.output")} hint={pack ? t("updates.pack.outputHint") : t("updates.update.outputHint")}>
              <PathField mode="file" value={output} onChange={setOutput} placeholder={suggested} />
              {pack && isUpdateFileName(output) && <p className="mt-1 text-2xs text-danger">{t("updates.pack.notUpdateName")}</p>}
              {!output && form.base && (
                <button type="button" className="mt-1 text-2xs text-blue hover:underline" onClick={() => setOutput(suggested)}>{t("updates.useSuggested", {path: suggested.split("/").pop() ?? suggested})}</button>
              )}
            </Field>
            <Field label={t("updates.overlay.signingKey")} hint={t("updates.overlay.signingKeyHint")}>
              <PathField mode="file" value={form.signingKey} onChange={(signingKey) => form.set({signingKey})} placeholder={t("targets.optional")} />
            </Field>
          </>
        )}
      </ToolCard>

      {pack && <InstalledPacks />}
      <KeygenCard />
    </div>
  );
}

function OverlayResult({task}: {task: Task}) {
  const t = useT(messages);
  const report = overlayReport(task.result);
  if (!report) return null;
  return (
    <Facts rows={[
      ...(report.path ? [[t("updates.result.file"), <span className="font-mono">{report.path}</span>] as [ReactNode, ReactNode]] : []),
      [t("updates.result.changed"), String(report.changedResources)],
      [t("updates.result.removed"), String(report.removedResources)],
      [t("updates.result.bytes"), formatBytes(report.changedRawBytes)],
    ]} />
  );
}

/** What a distribution has in Package/updates/, and the packs this computer's player turned on. */
function InstalledPacks() {
  const t = useT(messages);
  const root = useProject((state) => state.root)!;
  const id = useProject((state) => state.manifest?.id) ?? "game";
  const [distribution, setDistribution] = useState(`${root}/dist/${id}`);
  const [state, setState] = useState<{loading: boolean; data: InstalledOverlays | null | undefined}>({loading: false, data: undefined});
  const load = useCallback(() => {
    setState((current) => ({...current, loading: true}));
    void shipHost.overlays(distribution, id).then((data) => setState({loading: false, data}), () => setState({loading: false, data: undefined}));
  }, [distribution, id]);
  useEffect(load, [load]);
  const data = state.data;
  const overlays = data ? installedOverlays(data.files) : [];
  const enabled = data?.enabled ? parseOptionalPacks(data.enabled) : [];
  const packId = useOverlayForm((form) => form.optionalId);
  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => toast.success(t("updates.installed.copied")));
  return (
    <section className="card overflow-hidden rounded-lg">
      <header className="flex items-start gap-2 px-4 pt-3.5 pb-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{t("updates.installed.title")}</h3>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t("updates.installed.description")}</p>
        </div>
        <Button size="xs" variant="ghost" className="text-muted-foreground" disabled={state.loading} onClick={load}><RefreshCw className="size-3" strokeWidth={1.75} /> {t("output.refresh")}</Button>
      </header>
      <div className="space-y-3 border-t border-edge bg-surface px-4 py-3.5">
        <Field label={t("updates.verifyPackage.dir")}><PathField value={distribution} onChange={setDistribution} /></Field>
        {data === null && <p className="text-2xs text-faint-foreground">{t("updates.installed.restartBridge")}</p>}
        {data && !data.dataRoot && <p className="text-2xs text-faint-foreground">{t("updates.installed.notDistribution")}</p>}
        {data?.dataRoot && (
          <>
            {overlays.length === 0 ? <p className="text-2xs text-faint-foreground">{t("updates.installed.none")}</p> : (
              <div className="space-y-0.5">
                {overlays.map((item) => (
                  <p key={item.name} className="flex items-center gap-2 py-0.5 text-xs">
                    <Pill tone={item.role === "update" ? "success" : "neutral"}>{item.role === "update" ? t("updates.installed.update") : t("updates.installed.pack")}</Pill>
                    <span className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground">{item.name}</span>
                    <span className="shrink-0 font-mono text-2xs text-faint-foreground">{formatBytes(item.size)}</span>
                  </p>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground" title={data.preference ?? undefined}>{t("updates.installed.enabled")}</span>
              {enabled.length === 0 ? <span className="text-2xs text-faint-foreground">{t("updates.installed.enabledNone")}</span>
                : enabled.map((pack) => <Pill key={pack} tone="success">{pack}</Pill>)}
            </div>
          </>
        )}
        <details>
          <summary className="cursor-pointer text-2xs text-faint-foreground hover:text-muted-foreground">{t("updates.installed.howToggle")}</summary>
          <div className="mt-1.5 space-y-1">
            {[true, false].map((on) => {
              const command = optionalPackCommand(validOptionalId(packId) ? packId : "<id>", on);
              return (
                <p key={String(on)} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground">{command}</span>
                  <button type="button" aria-label={t("updates.installed.copy")} className="text-faint-foreground hover:text-foreground" onClick={() => copy(command)}><Copy className="size-3" /></button>
                </p>
              );
            })}
            <p className="text-2xs leading-relaxed text-faint-foreground">{t("updates.installed.toggleNote")}</p>
          </div>
        </details>
      </div>
    </section>
  );
}

/** Signing is optional: only a game packed with a publisher key needs signed updates and packs. */
function KeygenCard() {
  const t = useT(messages);
  const root = useProject((state) => state.root)!;
  const [privateKey, setPrivateKey] = useState("");
  const [publicKey, setPublicKey] = useState("");
  const keygen = privateKey && publicKey ? ["overlay-keygen", "--private", privateKey, "--public", publicKey, "--json"] : null;
  const insideProject = privateKey.replaceAll("\\", "/").startsWith(`${root}/`);
  return (
    <details className="group">
      <summary className="flex cursor-pointer items-center gap-1.5 px-1 text-xs text-muted-foreground hover:text-foreground">
        <KeyRound className="size-3" strokeWidth={1.75} /> {t("updates.keygen.toggle")}
      </summary>
      <div className="mt-2">
        <ToolCard title={t("updates.keygen.title")} description={t("updates.keygen.description")} more={t("updates.keygen.more")}
          taskKey="ship.keygen" args={keygen} ready={!insideProject} runLabel={t("updates.keygen.run")}>
          <Field label={t("updates.keygen.private")} hint={insideProject ? undefined : t("updates.keygen.privateHint")}>
            <PathField mode="file" value={privateKey} onChange={setPrivateKey} placeholder="~/keys/first-light-private.txt" />
          </Field>
          {insideProject && <p className="text-2xs text-danger">{t("updates.keygen.inside")}</p>}
          <Field label={t("updates.keygen.public")} hint={t("updates.keygen.publicHint")}>
            <PathField mode="file" value={publicKey} onChange={setPublicKey} placeholder="keys/public-key.txt" />
          </Field>
        </ToolCard>
      </div>
    </details>
  );
}

function VerifyOverlayCard() {
  const t = useT(messages);
  const form = useOverlayForm();
  const [patch, setPatch] = useState("");
  const [update, setUpdate] = useState("");
  const [requireSignature, setRequireSignature] = useState(false);
  const overlay = patch || form.updateOutput;
  const args = verifyOverlayArgs({base: form.base, patch: overlay, update, requireSignature});
  return (
    <ToolCard title={t("updates.verifyOverlay.title")} description={t("updates.verifyOverlay.description")} taskKey="ship.verifyOverlay" args={args} ready
      runLabel={t("updates.verifyOverlay.run")} result={(task) => <OverlayResult task={task} />}>
      <Field label={t("updates.base")}><PathField value={form.base} onChange={(base) => form.set({base})} placeholder="release/v1" /></Field>
      <Field label={t("updates.verifyOverlay.patch")}><PathField mode="file" value={patch} onChange={setPatch} placeholder={form.updateOutput || "release/update.pdx"} /></Field>
      <Field label={t("updates.pack.on")} hint={t("updates.verifyOverlay.updateHint")}>
        <PathField mode="file" value={update} onChange={setUpdate} placeholder={t("targets.optional")} />
      </Field>
      <SwitchInput value={requireSignature} onCommit={setRequireSignature} label={t("updates.verifyOverlay.require")} />
    </ToolCard>
  );
}

function VerifyTool() {
  return (
    <div className="space-y-3">
      <VerifyOverlayCard />
      <VerifyPackageCard />
    </div>
  );
}

function VerifyPackageCard() {
  const t = useT(messages);
  const root = useProject((state) => state.root)!;
  const id = useProject((state) => state.manifest?.id) ?? "game";
  const [distribution, setDistribution] = useState(`${root}/dist/${id}`);
  const args = distribution ? ["verify-package", distribution, "--json"] : null;
  return (
    <ToolCard title={t("updates.verifyPackage.title")} description={t("updates.verifyPackage.description")} taskKey="ship.verifyPackage" args={args} ready runLabel={t("updates.verifyPackage.run")}
      result={(task) => (
        <p className={cn("text-xs", task.result?.verified ? "text-success" : "text-foreground")}>
          {t("updates.verifyPackage.ok", {resources: Number(task.result?.resources ?? 0), archives: Number(task.result?.archives ?? 0), size: formatBytes(Number(task.result?.rawBytes ?? 0))})}
        </p>
      )}>
      <Field label={t("updates.verifyPackage.dir")}><PathField value={distribution} onChange={setDistribution} /></Field>
      <p className="flex items-start gap-1.5 text-2xs leading-relaxed text-faint-foreground"><KeyRound className="mt-px size-3 shrink-0" />{t("updates.verifyPackage.note")}</p>
    </ToolCard>
  );
}
