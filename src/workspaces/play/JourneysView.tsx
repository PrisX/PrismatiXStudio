import {useCallback, useEffect, useMemo, useState, type ReactNode} from "react";
import {
  Check, CheckCircle2, ChevronRight, CircleX, FilePlus2, FlaskConical, FolderOpen, Image as ImageIcon, Package, Play, Square,
  Wrench,
} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {play as messages} from "@/lib/i18n/messages/play";
import {fileUrl, fs, shell} from "@/lib/host/bridge";
import {historyStep, recordDiskChange, undoLatest} from "@/lib/project/history";
import {basename, join, useProject} from "@/lib/project/store";
import {storyFacts} from "@/lib/story/analyze";
import {useTasks, formatElapsed} from "@/lib/ship/tasks";
import {engineCandidates, readStudioSetting, shipHost, writeStudioSetting} from "@/lib/ship/host";
import {ensureUserFiles} from "@/lib/extensions/user-files-store";
import {Button} from "@/components/ui/button";
import {EmptyState, IconButton, Panel, PanelBody, PanelHeader} from "@/components/studio/primitives";
import {openExternally} from "@/components/studio/open-external";
import {PathField, ProgressLine, TaskLog, TaskStatusIcon} from "@/workspaces/ship/parts";

interface JourneyResult {
  name: string;
  file: string;
  passed: boolean;
  seconds: number;
  error?: string;
  logTail?: string;
  dataRoot: string;
  outputDirectory: string;
}

const qaKey = "play.qaPack";
const testKey = "play.test";

export function JourneysView() {
  const t = useT(messages);
  const root = useProject((state) => state.root)!;
  const files = useProject((state) => state.files);
  const manifest = useProject((state) => state.manifest);
  const qaTask = useTasks((state) => state.tasks[qaKey]);
  const testTask = useTasks((state) => state.tasks[testKey]);
  const [qaPlayer, setQaPlayer] = useState("");
  const [qaReady, setQaReady] = useState<boolean | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const windows = navigator.userAgent.includes("Windows");
  const qaPackage = join(root, "dist/qa");
  const qaExecutable = `${qaPackage}/PrismatiXPlayerQA${windows ? ".exe" : ""}`;

  const journeys = useMemo(() => files
    .filter((file) => file.kind === "file" && file.path.startsWith(`${root}/tests/journeys/`) && /\.(ts|js|mjs)$/u.test(file.path) && !file.path.endsWith(".d.ts"))
    .sort((a, b) => a.path.localeCompare(b.path)), [files, root]);

  useEffect(() => {
    void (async () => {
      const saved = await readStudioSetting<string>("play.qaPlayer");
      if (saved) setQaPlayer(saved);
      else {
        const found = await engineCandidates();
        if (found.qaPlayer) setQaPlayer(found.qaPlayer);
      }
    })();
  }, []);

  const checkPackage = useCallback(async () => {
    const found = await shipHost.probe([qaExecutable]).catch(() => []);
    setQaReady(found.length > 0);
  }, [qaExecutable]);
  useEffect(() => {
    void checkPackage();
  }, [checkPackage, qaTask?.status]);

  const buildQa = async () => {
    if (!qaPlayer) return;
    if (!await ensureUserFiles("host", "ship")) return;
    await useProject.getState().saveAll();
    const task = await useTasks.getState().run(qaKey, ["pack", root, "--output", qaPackage, "--player", qaPlayer, "--json"], {projectRoot: root});
    if (task.status === "success") toast.success(t("qa.built"));
  };

  const runTests = async (only?: string) => {
    await useProject.getState().saveAll();
    setShowLog(true);
    const task = await useTasks.getState().run(testKey, ["test", ...(only ? [only] : []), "--project", root, "--package", qaPackage, "--json"], {projectRoot: root});
    const outcome = task.result as {ok?: boolean} | null;
    if (outcome?.ok) toast.success(t("journeys.passed"));
    else if (task.status !== "cancelled") toast.error(t("journeys.failed"));
  };

  const createSample = async () => {
    const story = useProject.getState();
    const entry = story.storyIndex?.entryScene ?? story.scenes[0]?.id ?? "main";
    const scene = story.scenes.find((item) => item.id === entry);
    let target = entry;
    if (scene) {
      const text = await story.loadText(scene.path).catch(() => null);
      const label = text ? storyFacts(scene.path, text).facts.labels[0]?.name : undefined;
      if (label) target = `${entry}:${label}`;
    }
    const path = join(root, "tests/journeys/smoke.ts");
    if ((await fs.stat(path).catch(() => null))?.exists) {
      toast.message(t("journeys.sampleExists"));
      return;
    }
    const label = t("journeys.sampleCreated");
    await historyStep("play", label, async () => {
      await fs.write(path, sampleJourney(target));
      await recordDiskChange(path, null);
    });
    await useProject.getState().refreshFiles();
    toast.success(label, {action: {label: t("journeys.undo"), onClick: () => undoLatest("play", label)}});
    void openExternally(path);
  };

  const results = ((testTask?.result as {journeys?: JourneyResult[]} | null)?.journeys) ?? [];
  const running = testTask?.status === "running";

  return (
    <>
      <Panel className="min-w-0 flex-1">
        <PanelHeader icon={FlaskConical} title={t("journeys.title")} subtitle={t("journeys.subtitle")}>
          {running ? (
            <Button size="xs" variant="secondary" onClick={() => void useTasks.getState().cancel(testKey)}>
              <Square className="size-3 fill-current" /> {t("journeys.stop")}
            </Button>
          ) : (
            <Button size="xs" disabled={!qaReady || journeys.length === 0} onClick={() => void runTests()}>
              <Play className="size-3 fill-current" /> {t("journeys.runAll")}
            </Button>
          )}
        </PanelHeader>
        <PanelBody className="space-y-3 p-3">
          {journeys.length === 0 ? (
            <EmptyState icon={FlaskConical} title={t("journeys.empty.title")} description={t("journeys.empty.description")}>
              <Button size="sm" onClick={() => void createSample()}><FilePlus2 className="size-3.5" /> {t("journeys.createSample")}</Button>
            </EmptyState>
          ) : (
            <div className="space-y-1.5">
              {journeys.map((file) => {
                const name = basename(file.path).replace(/\.(ts|js|mjs)$/u, "");
                const result = results.find((item) => item.name === name);
                const open = expanded === name;
                return (
                  <div key={file.path} className={cn("card overflow-hidden rounded-lg", result && !result.passed && "border-danger/40")}>
                    <div className="flex h-10 items-center gap-2 px-2.5">
                      <button type="button" onClick={() => setExpanded(open ? null : name)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                        <ChevronRight className={cn("size-3 shrink-0 text-faint-foreground transition-transform duration-150", open && "rotate-90")} />
                        {running && !result ? <TaskStatusIcon status="running" />
                          : result ? (result.passed ? <CheckCircle2 className="size-3.5 text-success" strokeWidth={1.75} /> : <CircleX className="size-3.5 text-danger" strokeWidth={1.75} />)
                          : <TaskStatusIcon status="idle" />}
                        <span className="truncate text-sm font-medium text-foreground">{name}</span>
                        <span className="truncate font-mono text-xs text-faint-foreground">{file.path.slice(root.length + 1)}</span>
                      </button>
                      {result && <span className="font-mono text-xs text-faint-foreground">{result.seconds.toFixed(1)} s</span>}
                      <IconButton icon={Wrench} label={t("journeys.edit")} onClick={() => void openExternally(file.path)} />
                      <IconButton icon={Play} label={t("journeys.runOne")} disabled={!qaReady || running} onClick={() => void runTests(file.path)} />
                    </div>
                    {open && <JourneyDetail root={root} name={name} result={result} />}
                  </div>
                );
              })}
              <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => void createSample()}>
                <FilePlus2 className="size-3" /> {t("journeys.createSample")}
              </Button>
            </div>
          )}

          {testTask && (
            <div className="space-y-2">
              <button type="button" onClick={() => setShowLog((value) => !value)} className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
                <ChevronRight className={cn("size-3 transition-transform", showLog && "rotate-90")} />
                {t("journeys.log")}
                <TaskStatusIcon status={testTask.status} className="size-3" />
                {testTask.endedAt && <span className="font-mono normal-case">{formatElapsed(testTask.endedAt - testTask.startedAt)}</span>}
              </button>
              {showLog && <TaskLog lines={testTask.lines} className="h-64" />}
              {testTask.status === "failed" && results.length === 0 && testTask.error && <p className="text-sm text-danger">{testTask.error}</p>}
            </div>
          )}
        </PanelBody>
      </Panel>

      <Panel className="w-[16.25rem] xl:w-80 shrink-0">
        <PanelHeader icon={Package} title={t("qa.title")} />
        <PanelBody className="space-y-4 p-3">
          <p className="text-sm leading-relaxed text-muted-foreground">{t("qa.explain")}</p>
          <ol className="space-y-3">
            <Requirement done={journeys.length > 0} title={t("qa.req.journeys")} detail={t("qa.req.journeysDetail", {count: journeys.length})} />
            <Requirement done={!!qaPlayer} title={t("qa.req.player")} detail={t("qa.req.playerDetail")}>
              <PathField
                mode="file"
                value={qaPlayer}
                extensions={windows ? ["exe"] : undefined}
                placeholder="…/PrismatiXPlayerQA.exe"
                onChange={(value) => {
                  setQaPlayer(value);
                  void writeStudioSetting("play.qaPlayer", value);
                }}
              />
            </Requirement>
            <Requirement done={qaReady === true} title={t("qa.req.package")} detail={qaReady ? t("qa.req.packageReady") : t("qa.req.packageMissing")}>
              <div className="flex items-center gap-1.5">
                {qaTask?.status === "running" ? (
                  <Button size="xs" variant="secondary" className="flex-1" onClick={() => void useTasks.getState().cancel(qaKey)}>
                    <Square className="size-3 fill-current" /> {t("journeys.stop")}
                  </Button>
                ) : (
                  <Button size="xs" variant={qaReady ? "secondary" : "default"} className="flex-1" disabled={!qaPlayer} onClick={() => void buildQa()}>
                    <Package className="size-3" /> {qaReady ? t("qa.rebuild") : t("qa.build")}
                  </Button>
                )}
                <IconButton icon={FolderOpen} label={t("qa.reveal")} disabled={!qaReady} onClick={() => void shell.reveal(qaExecutable)} />
              </div>
              {qaTask && (qaTask.status === "running" || qaTask.status === "failed") && (
                <div className="mt-2 space-y-1.5">
                  <ProgressLine progress={qaTask.progress} running={qaTask.status === "running"} />
                  {qaTask.status === "failed" && <TaskLog lines={qaTask.lines.slice(-200)} showProgress={false} className="h-36" />}
                </div>
              )}
            </Requirement>
          </ol>
          <p className="text-xs leading-relaxed text-faint-foreground">{t("qa.note", {id: manifest?.id ?? "game"})}</p>
        </PanelBody>
      </Panel>
    </>
  );
}

function Requirement({done, title, detail, children}: {done: boolean; title: string; detail: string; children?: ReactNode}) {
  return (
    <li className="flex gap-2.5">
      <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border", done ? "border-success/40 bg-success/15 text-success" : "border-white/15 text-faint-foreground")}>
        {done && <Check className="size-2.5" strokeWidth={1.75} aria-hidden />}
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="text-xs leading-snug text-faint-foreground">{detail}</p>
        {children}
      </div>
    </li>
  );
}

function JourneyDetail({root, name, result}: {root: string; name: string; result: JourneyResult | undefined}) {
  const t = useT(messages);
  const [shots, setShots] = useState<string[]>([]);
  const directory = result?.outputDirectory?.replaceAll("\\", "/") ?? join(root, `.prismatix/test-results/${name}`);
  useEffect(() => {
    void fs.list(directory, {hidden: true}).then((entries) => setShots(entries.filter((entry) => /\.(png|jpe?g|webp)$/iu.test(entry.name)).map((entry) => `${entry.path}?${entry.mtime}`))).catch(() => setShots([]));
  }, [directory, result]);
  return (
    <div className="space-y-2.5 border-t border-edge bg-surface px-3 py-2.5">
      {!result && <p className="text-xs text-faint-foreground">{t("journeys.notRun")}</p>}
      {result?.error && <pre className="selectable max-h-48 overflow-auto rounded-md bg-danger/10 p-2 font-mono text-xs leading-[1.0625rem] whitespace-pre-wrap text-danger">{result.error}</pre>}
      {result?.logTail && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">{t("journeys.logTail")}</summary>
          <pre className="selectable well mt-1.5 max-h-48 overflow-auto rounded-md p-2 font-mono text-xs leading-[1.0625rem] whitespace-pre-wrap text-muted-foreground">{result.logTail}</pre>
        </details>
      )}
      {result && !result.passed && (
        <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => void shell.reveal(result.dataRoot)}>
          <FolderOpen className="size-3" /> {t("journeys.userData")}
        </Button>
      )}
      {shots.length > 0 ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(9.375rem,1fr))] gap-2">
          {shots.map((shot) => {
            const path = shot.split("?")[0]!;
            return (
              <button key={shot} type="button" onClick={() => void shell.open(path)} className="group overflow-hidden rounded-md ring-1 ring-white/10 hover:ring-white/30">
                <img src={fileUrl(path, shot.split("?")[1])} alt={basename(path)} className="aspect-video w-full bg-black object-contain" />
                <span className="block truncate px-1.5 py-1 text-left font-mono text-xs text-faint-foreground">{basename(path)}</span>
              </button>
            );
          })}
        </div>
      ) : result ? (
        <p className="flex items-center gap-1.5 text-xs text-faint-foreground"><ImageIcon className="size-3" /> {t("journeys.noShots")}</p>
      ) : null}
    </div>
  );
}

function sampleJourney(target: string): string {
  return `import type {PrismatixTestClient} from "@prisx/prismatix-cli/test";

// A first play test: open the game, jump into the story, read one line and
// keep a screenshot. Run it from Studio (Play > Journeys) or with
//   prismatix test --package dist/qa
export default async function smoke(px: PrismatixTestClient) {
  await px.waitFor({appState: "title", idle: true});
  await px.jump(${JSON.stringify(target)});
  await px.advance();
  await px.screenshot("opening.png");
}
`;
}
