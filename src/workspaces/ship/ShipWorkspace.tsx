import {useEffect, useState, type ReactNode} from "react";
import {Fingerprint, FolderOutput, GitBranch, Hammer, MonitorSmartphone, PackageCheck, Rocket, Scale, ShieldCheck, UploadCloud, type LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {ship as messages} from "@/lib/i18n/messages/ship";
import {useRegisterCommands} from "@/lib/commands";
import {useEditHistory} from "@/lib/project/history";
import {HistoryButtons} from "@/lib/project/history-buttons";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {useTasks} from "@/lib/ship/tasks";
import {shipHost} from "@/lib/ship/host";
import {useIds} from "@/lib/ship/ids";
import {readLineage, runStage, runSteps, type Lineage} from "@/lib/ship/pipeline";
import {IconButton, Panel, PanelBody, PanelHeader, Pill} from "@/components/studio/primitives";
import {dockedSides, useViewportWidth} from "@/lib/use-width";
import {useUiScale} from "@/lib/ui-scale";
import {PipelineView} from "./PipelineView";
import {TargetsView} from "./TargetsView";
import {IdentitiesView} from "./IdentitiesView";
import {UpdatesView} from "./UpdatesView";
import {OutputView} from "./OutputView";
import {PublishView} from "./PublishView";
import {LicencesView} from "./LicencesView";
import {publishWeb} from "@/lib/ship/publish";
import {TaskStatusIcon} from "./parts";

// Ship: from a checked project to files players can run, and keeping the
// saves of players who already have an earlier version working.

export type ShipView = "release" | "publish" | "licences" | "targets" | "identities" | "updates" | "output";

// Each project opens on its own last view; a project never seen here opens on the release flow.
const viewKey = (root: string | null) => `prismatix.ship.view:${root ?? ""}`;

export function isShipView(value: unknown): value is ShipView {
  return value === "release" || value === "publish" || value === "licences" || value === "targets" || value === "identities" || value === "updates" || value === "output";
}

/** The view Ship opens on for `stored` (the project's last one, if any). */
export function shipViewFor(stored: string | null): ShipView {
  return isShipView(stored) ? stored : "release";
}

function initialView(root: string | null): ShipView {
  try {
    return shipViewFor(localStorage.getItem(viewKey(root)));
  } catch {
    return "release";
  }
}

export function useLineage() {
  const root = useProject((state) => state.root);
  const release = useTasks((state) => state.tasks["ship.release"]?.status);
  const pack = useTasks((state) => state.tasks["ship.pack"]?.status);
  const revision = useProject((state) => state.revision);
  const [lineage, setLineage] = useState<{path: string; lineage: Lineage | null; mtime: number | null} | null>(null);
  useEffect(() => {
    if (root) void readLineage(root).then(setLineage);
  }, [root, release, pack, revision]);
  return lineage;
}

export default function ShipWorkspace() {
  const t = useT(messages);
  const docked = dockedSides(useViewportWidth(), useUiScale((state) => state.scale));
  const root = useProject((state) => state.root);
  const [view, setViewState] = useState<ShipView>(() => initialView(root));
  const reveal = useNav((state) => state.reveal);
  const manifest = useProject((state) => state.manifest);
  const releaseTask = useTasks((state) => state.tasks["ship.release"]);
  const idsStatus = useIds((state) => state.status);
  const lineage = useLineage();

  const setView = (next: ShipView) => {
    setViewState(next);
    try {
      localStorage.setItem(viewKey(root), next);
    } catch {
      // Not remembered; harmless.
    }
  };

  // Another project: its own last view (the workspace usually opens afresh then; this covers a reuse).
  useEffect(() => setViewState(initialView(root)), [root]);
  // The output view with nothing published yet: the release flow says how to make some.
  useEffect(() => {
    if (view !== "output" || !root) return;
    let alive = true;
    void shipHost.outputsIn(`${root}/dist`).then((outputs) => {
      if (alive && outputs.length === 0) setViewState("release");
    }).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [root]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (reveal?.workspace !== "ship") return;
    const item = reveal.item;
    if (isShipView(item)) setView(item);
  }, [reveal]);

  // Checked on open; a check paused because the project was not trusted runs once it is (the workspace opens afresh then).
  useEffect(() => {
    const {status} = useIds.getState();
    if (status === "unknown" || status === "paused") void useIds.getState().check();
  }, []);

  // Targets and versions are manifest edits: undoable here.
  const history = useEditHistory("ship", {group: t("title")});

  useRegisterCommands(() => [
    {id: "ship.release", title: t("cmd.release"), icon: Rocket, group: t("title"), run: () => void runStage("release")},
    {id: "ship.steps", title: t("cmd.steps"), icon: Hammer, group: t("title"), run: () => void runSteps()},
    {id: "ship.build", title: t("cmd.build"), icon: Hammer, group: t("title"), run: () => void runStage("build")},
    {id: "ship.pack", title: t("cmd.pack"), icon: PackageCheck, group: t("title"), run: () => void runStage("pack")},
    {id: "ship.verify", title: t("cmd.verify"), icon: ShieldCheck, group: t("title"), run: () => void runStage("verify")},
    {id: "ship.check", title: t("cmd.check"), icon: ShieldCheck, group: t("title"), run: () => void runStage("check")},
    {id: "ship.publishWeb", title: t("cmd.publishWeb"), icon: UploadCloud, group: t("title"), run: () => {
      setView("publish");
      void publishWeb();
    }},
    {id: "ship.licences", title: t("cmd.licences"), icon: Scale, group: t("title"), run: () => setView("licences")},
    {id: "ship.ids", title: t("cmd.ids"), icon: Fingerprint, group: t("title"), run: () => {
      setView("identities");
      void useIds.getState().check();
    }},
  ], [t]);


  const items: {id: ShipView; icon: LucideIcon; label: string; hint: string; badge?: ReactNode}[] = [
    {id: "release", icon: Rocket, label: t("nav.release"), hint: t("nav.release.hint"), badge: releaseTask ? <TaskStatusIcon status={releaseTask.status} /> : undefined},
    {id: "publish", icon: UploadCloud, label: t("nav.publish"), hint: t("nav.publish.hint")},
    {id: "licences", icon: Scale, label: t("nav.licences"), hint: t("nav.licences.hint")},
    {id: "targets", icon: MonitorSmartphone, label: t("nav.targets"), hint: t("nav.targets.hint")},
    {id: "identities", icon: Fingerprint, label: t("nav.identities"), hint: t("nav.identities.hint"),
      badge: idsStatus === "changed" || idsStatus === "missing" ? <Pill tone="warning">!</Pill> : idsStatus === "problem" ? <Pill tone="danger">!</Pill> : undefined},
    {id: "updates", icon: GitBranch, label: t("nav.updates"), hint: t("nav.updates.hint")},
    {id: "output", icon: FolderOutput, label: t("nav.output"), hint: t("nav.output.hint")},
  ];

  return (
    <>
      {!docked.left ? (
        // A small window or a large interface size: the views as a narrow column of named icons (lib/use-width.ts dockedSides).
        <Panel className="w-12 shrink-0 items-center gap-0.5 overflow-y-auto py-1.5 [scrollbar-width:none]" aria-label={t("title")}>
          <div className="flex flex-col items-center gap-0.5 pb-1"><HistoryButtons history={history} /></div>
          {items.map((item) => (
            <span key={item.id} className="relative">
              <IconButton icon={item.icon} label={`${item.label} · ${item.hint}`} side="right" active={view === item.id}
                aria-current={view === item.id ? "page" : undefined} onClick={() => setView(item.id)} />
              {item.badge && <span className="pointer-events-none absolute -top-0.5 -right-0.5 scale-75">{item.badge}</span>}
            </span>
          ))}
        </Panel>
      ) : (
      <Panel className="w-[13rem] xl:w-[17.5rem] shrink-0">
        <PanelHeader title={t("title")}>
          <HistoryButtons history={history} />
        </PanelHeader>
        <PanelBody className="flex flex-col">
          <div className="hairline-b space-y-2 p-3">
            <p className="truncate text-sm font-medium text-foreground">{manifest?.name ?? "—"}</p>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
              <dt className="text-faint-foreground">{t("summary.id")}</dt>
              <dd className="truncate font-mono text-muted-foreground">{manifest?.id ?? "—"}</dd>
              <dt className="text-faint-foreground">{t("summary.version")}</dt>
              <dd className="truncate font-mono text-muted-foreground">{manifest?.version ?? "—"}</dd>
              <dt className="text-faint-foreground">{t("summary.lineage")}</dt>
              <dd className={cn("truncate", lineage?.lineage ? "text-success" : "text-faint-foreground")}>
                {lineage?.lineage ? t("summary.lineageRecorded") : t("summary.lineageNone")}
              </dd>
            </dl>
          </div>
          <nav className="flex flex-col gap-0.5 p-2" aria-label={t("title")}>
            {items.map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  aria-current={active ? "page" : undefined}
                  title={active ? undefined : item.hint}
                  className={cn("group flex items-start gap-2.5 rounded-md px-2.5 py-1.5 text-left transition-colors duration-150", active ? "bg-surface-3 ring-1 ring-inset ring-edge-strong" : "hover:bg-white/[0.05]")}
                >
                  <Icon className={cn("mt-[0.1875rem] size-4 shrink-0", active ? "text-blue" : "text-muted-foreground group-hover:text-foreground")} strokeWidth={1.75} />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-sm font-medium", active ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")}>{item.label}</span>
                    {/* The selected view says what it is for; the others say it on hover and are one click away. */}
                    {active && <span className="mt-0.5 block text-xs leading-snug text-faint-foreground">{item.hint}</span>}
                  </span>
                  {item.badge}
                </button>
              );
            })}
          </nav>
        </PanelBody>
      </Panel>
      )}
      {view === "release" && <PipelineView onShow={setView} />}
      {view === "publish" && <PublishView onShow={setView} />}
      {view === "licences" && <LicencesView />}
      {view === "targets" && <TargetsView onShow={setView} />}
      {view === "identities" && <IdentitiesView />}
      {view === "updates" && <UpdatesView />}
      {view === "output" && <OutputView />}
    </>
  );
}
