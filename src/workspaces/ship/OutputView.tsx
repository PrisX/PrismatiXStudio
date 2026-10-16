import {useCallback, useEffect, useState} from "react";
import {AppWindow, Boxes, FileArchive, FolderOpen, FolderOutput, Globe, Loader2, Play, RefreshCw, ShieldCheck, Smartphone, type LucideIcon} from "lucide-react";
import {useT} from "@/lib/i18n";
import {ship as messages} from "@/lib/i18n/messages/ship";
import {shell} from "@/lib/host/bridge";
import {join, useProject} from "@/lib/project/store";
import {useTasks, formatBytes} from "@/lib/ship/tasks";
import {desktopOutput, useShipOptions} from "@/lib/ship/pipeline";
import {shipHost, type OutputSummary} from "@/lib/ship/host";
import {Button} from "@/components/ui/button";
import {EmptyState, IconButton, Panel, PanelBody, PanelHeader, Pill} from "@/components/studio/primitives";
import {shortHash, TaskStatusIcon} from "./parts";

const kindIcons: Record<OutputSummary["kind"], LucideIcon> = {
  desktop: AppWindow, web: Globe, android: Smartphone, artifact: Boxes, patch: FileArchive, folder: FolderOutput,
};

export function OutputView() {
  const t = useT(messages);
  const root = useProject((state) => state.root)!;
  const manifest = useProject((state) => state.manifest);
  const options = useShipOptions();
  const tasks = useTasks((state) => state.tasks);
  const [outputs, setOutputs] = useState<OutputSummary[] | null>(null);
  const [loading, setLoading] = useState(false);

  // Refresh when a build-like task finishes.
  const finished = Object.values(tasks).filter((task) => task.status !== "running").map((task) => task.endedAt ?? 0).reduce((a, b) => Math.max(a, b), 0);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const fromTasks = Object.values(tasks).map((task) => task.result?.output).filter((value): value is string => typeof value === "string").map((value) => value.replaceAll("\\", "/"));
      const [inDist, extra] = await Promise.all([
        shipHost.outputsIn(join(root, "dist")).catch(() => []),
        shipHost.outputs([desktopOutput(root, manifest, options), join(root, ".prismatix/artifact"), ...fromTasks]).catch(() => []),
      ]);
      const seen = new Map<string, OutputSummary>();
      for (const item of [...inDist, ...extra]) seen.set(item.path.toLowerCase(), item);
      setOutputs([...seen.values()].sort((a, b) => b.mtime - a.mtime));
    } finally {
      setLoading(false);
    }
  }, [root, manifest, options, tasks]);

  useEffect(() => {
    void refresh();
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps

  const verify = (path: string) => void useTasks.getState().run(`ship.verify:${path}`, ["verify-package", path, "--json"], {projectRoot: root});

  return (
    <Panel className="min-w-0 flex-1">
      <PanelHeader icon={FolderOutput} title={t("output.title")} subtitle={t("output.subtitle")}>
        <IconButton icon={loading ? Loader2 : RefreshCw} label={t("output.refresh")} onClick={() => void refresh()} className={loading ? "[&_svg]:animate-spin" : undefined} />
        <IconButton icon={FolderOpen} label={t("output.openDist")} onClick={() => void shell.reveal(join(root, "dist"))} />
      </PanelHeader>
      <PanelBody className="p-3">
        {outputs === null ? (
          <div className="space-y-2">{[0, 1, 2].map((index) => <div key={index} className="h-16 animate-pulse rounded-lg bg-white/[0.03]" />)}</div>
        ) : outputs.length === 0 ? (
          <EmptyState icon={FolderOutput} title={t("output.empty.title")} description={t("output.empty.description")} />
        ) : (
          <div className="space-y-2">
            {outputs.map((item) => {
              const Icon = kindIcons[item.kind];
              const verifyTask = tasks[`ship.verify:${item.path}`];
              const relative = item.path.startsWith(`${root}/`) ? item.path.slice(root.length + 1) : item.path;
              return (
                <div key={item.path} className="flex items-center gap-3 rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04]">
                    <Icon className="size-4 text-muted-foreground" strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-xs font-medium text-foreground">{item.name}</span>
                      <Pill>{t(`output.kind.${item.kind}`)}</Pill>
                      {item.name === "qa" && <Pill tone="warning">QA</Pill>}
                      {verifyTask && <TaskStatusIcon status={verifyTask.status} />}
                    </div>
                    <p className="mt-0.5 truncate font-mono text-2xs text-faint-foreground">
                      {relative} · {formatBytes(item.bytes)} · {t("output.files", {count: item.files})} · {new Date(item.mtime).toLocaleString()}
                      {item.manifest?.packageFingerprint ? ` · ${shortHash(item.manifest.packageFingerprint, 10)} · v${item.manifest.contentVersion ?? "?"}/${item.manifest.saveVersion ?? "?"}` : ""}
                    </p>
                  </div>
                  {item.kind === "desktop" && (
                    <Button size="xs" variant="ghost" className="text-muted-foreground" disabled={verifyTask?.status === "running"} onClick={() => verify(item.path)}>
                      <ShieldCheck className="size-3" strokeWidth={1.75} /> {t("output.verify")}
                    </Button>
                  )}
                  {item.executable && item.kind === "desktop" && (
                    <Button size="xs" variant="secondary" onClick={() => void shell.open(item.executable!)}><Play className="size-3" /> {t("pipeline.runGame")}</Button>
                  )}
                  {item.packages[0] && <IconButton icon={Smartphone} label={t("output.revealApk")} onClick={() => void shell.reveal(item.packages[0]!)} />}
                  <IconButton icon={FolderOpen} label={t("pipeline.openFolder")} onClick={() => void shell.reveal(item.executable ?? item.path)} />
                </div>
              );
            })}
            <p className="pt-1 text-2xs leading-relaxed text-faint-foreground">{t("output.note")}</p>
          </div>
        )}
      </PanelBody>
    </Panel>
  );
}
