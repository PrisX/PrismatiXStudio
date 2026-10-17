import {useState, type ReactNode} from "react";
import {FileDiff, GitBranch, KeyRound, Layers, PackageCheck, Play, ShieldCheck, Square} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {ship as messages} from "@/lib/i18n/messages/ship";
import {useProject} from "@/lib/project/store";
import {useTasks, formatBytes, type Task} from "@/lib/ship/tasks";
import {Button} from "@/components/ui/button";
import {Field, SwitchInput, TextInput} from "@/components/studio/fields";
import {Panel, PanelBody, PanelHeader, Pill, Segmented} from "@/components/studio/primitives";
import {DiagnosticList, Facts, PathField, ProgressLine, TaskLog, TaskStatusIcon, shortHash} from "./parts";

type Tool = "compare" | "bundle" | "overlay" | "verify";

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
            {value: "bundle", label: t("updates.bundle"), icon: PackageCheck},
            {value: "overlay", label: t("updates.overlay"), icon: Layers},
            {value: "verify", label: t("updates.verify"), icon: ShieldCheck},
          ]}
        />
      </PanelHeader>
      <PanelBody className="p-3">
        <div className="mx-auto max-w-3xl space-y-3">
          <p className="text-xs leading-relaxed text-muted-foreground">{t("updates.explain")}</p>
          {tool === "compare" && <CompareTool />}
          {tool === "bundle" && <BundleTool />}
          {tool === "overlay" && <OverlayTool />}
          {tool === "verify" && <VerifyTool />}
        </div>
      </PanelBody>
    </Panel>
  );
}

function ToolCard({title, description, children, taskKey, args, runLabel, ready, result}: {
  title: string;
  description: string;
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

function BundleTool() {
  const t = useT(messages);
  const [base, setBase] = useState("");
  const [target, setTarget] = useState("");
  const [output, setOutput] = useState("");
  const args = base && target && output ? ["create-patch", "--base", base, "--target", target, "--output", output, "--json"] : null;
  return (
    <ToolCard title={t("updates.bundle.title")} description={t("updates.bundle.description")} taskKey="ship.patch" args={args} ready runLabel={t("updates.bundle.run")}
      result={(task) => <Facts rows={Object.entries(task.result ?? {}).filter(([, value]) => typeof value !== "object").slice(0, 8).map(([key, value]) => [key, String(value)])} />}>
      <Field label={t("updates.base")} hint={t("updates.baseHint")}><PathField value={base} onChange={setBase} placeholder="release/v1" /></Field>
      <Field label={t("updates.target")} hint={t("updates.targetHint")}><PathField value={target} onChange={setTarget} placeholder="release/v2" /></Field>
      <Field label={t("updates.output")} hint={t("updates.bundle.outputHint")}><PathField value={output} onChange={setOutput} placeholder="release/update-v1-v2" /></Field>
      <p className="text-2xs leading-relaxed text-faint-foreground">{t("updates.bundle.apply")}</p>
    </ToolCard>
  );
}

function OverlayTool() {
  const t = useT(messages);
  const root = useProject((state) => state.root)!;
  const [privateKey, setPrivateKey] = useState("");
  const [publicKey, setPublicKey] = useState("");
  const [base, setBase] = useState("");
  const [source, setSource] = useState<"artifact" | "target">("artifact");
  const [from, setFrom] = useState(`${root}/.prismatix/artifact`);
  const [output, setOutput] = useState("");
  const [signingKey, setSigningKey] = useState("");
  const [updatesDir, setUpdatesDir] = useState("");
  const [optionalId, setOptionalId] = useState("");
  const [dryRun, setDryRun] = useState(true);
  const [patch, setPatch] = useState("");
  const [requireSignature, setRequireSignature] = useState(true);

  const keygen = privateKey && publicKey ? ["overlay-keygen", "--private", privateKey, "--public", publicKey, "--json"] : null;
  const create = base && from && (dryRun || output) ? [
    "create-overlay", "--base", base, source === "artifact" ? "--artifact" : "--target", from,
    ...(dryRun ? ["--check"] : ["--output", output]),
    ...(signingKey ? ["--signing-key", signingKey] : []),
    ...(updatesDir ? ["--updates-dir", updatesDir] : []),
    ...(optionalId ? ["--optional-id", optionalId] : []),
    "--json",
  ] : null;
  const verify = base && (patch || output) ? ["verify-overlay", "--base", base, "--patch", patch || output, ...(updatesDir ? ["--updates-dir", updatesDir] : []), ...(requireSignature ? ["--require-signature"] : []), "--json"] : null;
  const insideProject = privateKey.replaceAll("\\", "/").startsWith(`${root}/`);

  return (
    <div className="space-y-3">
      <ToolCard title={t("updates.keygen.title")} description={t("updates.keygen.description")} taskKey="ship.keygen" args={keygen} ready={!insideProject} runLabel={t("updates.keygen.run")}>
        <Field label={t("updates.keygen.private")} hint={insideProject ? undefined : t("updates.keygen.privateHint")}>
          <PathField mode="file" value={privateKey} onChange={setPrivateKey} placeholder="~/keys/first-light-private.txt" />
        </Field>
        {insideProject && <p className="text-2xs text-danger">{t("updates.keygen.inside")}</p>}
        <Field label={t("updates.keygen.public")} hint={t("updates.keygen.publicHint")}>
          <PathField mode="file" value={publicKey} onChange={setPublicKey} placeholder="keys/public-key.txt" />
        </Field>
      </ToolCard>

      <ToolCard title={t("updates.overlay.title")} description={t("updates.overlay.description")} taskKey="ship.overlay" args={create} ready
        runLabel={dryRun ? t("updates.overlay.check") : t("updates.overlay.run")}
        result={(task) => <Facts rows={Object.entries(task.result ?? {}).filter(([, value]) => typeof value !== "object").slice(0, 10).map(([key, value]) => [key, String(value)])} />}>
        <Field label={t("updates.base")} hint={t("updates.overlay.baseHint")}><PathField value={base} onChange={setBase} placeholder="release/v1" /></Field>
        <Field label={t("updates.overlay.from")}>
          <Segmented<"artifact" | "target"> size="xs" value={source} onChange={setSource}
            options={[{value: "artifact", label: t("updates.overlay.fromArtifact")}, {value: "target", label: t("updates.overlay.fromTarget")}]} />
        </Field>
        <Field label={source === "artifact" ? t("updates.overlay.artifact") : t("updates.target")} hint={source === "artifact" ? t("updates.overlay.artifactHint") : t("updates.targetHint")}>
          <PathField value={from} onChange={setFrom} />
        </Field>
        <Field label={t("updates.overlay.signingKey")} hint={t("updates.overlay.signingKeyHint")}>
          <PathField mode="file" value={signingKey} onChange={setSigningKey} placeholder={t("targets.optional")} />
        </Field>
        <Field label={t("updates.overlay.updatesDir")} hint={t("updates.overlay.updatesDirHint")}>
          <PathField value={updatesDir} onChange={setUpdatesDir} placeholder={t("targets.optional")} />
        </Field>
        <Field label={t("updates.overlay.optionalId")} hint={t("updates.overlay.optionalIdHint")}>
          <TextInput mono value={optionalId} onCommit={(value) => setOptionalId(value.trim())} placeholder={t("targets.optional")} />
        </Field>
        <SwitchInput value={dryRun} onCommit={setDryRun} label={t("updates.overlay.dryRun")} />
        {!dryRun && (
          <Field label={t("updates.output")} hint={t("updates.overlay.outputHint")}>
            <PathField mode="file" value={output} onChange={setOutput} placeholder="release/patch.pdx" />
          </Field>
        )}
      </ToolCard>

      <ToolCard title={t("updates.verifyOverlay.title")} description={t("updates.verifyOverlay.description")} taskKey="ship.verifyOverlay" args={verify} ready runLabel={t("updates.verifyOverlay.run")}>
        <Field label={t("updates.verifyOverlay.patch")}><PathField mode="file" value={patch} onChange={setPatch} placeholder={output || "release/patch.pdx"} /></Field>
        <SwitchInput value={requireSignature} onCommit={setRequireSignature} label={t("updates.verifyOverlay.require")} />
      </ToolCard>
    </div>
  );
}

function VerifyTool() {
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
