import {useEffect, useRef, useState, type ReactNode} from "react";
import {ChevronRight, Clapperboard, FlaskConical, MonitorPlay, PanelLeftOpen, Save, SquareTerminal, Wrench, X, type LucideIcon} from "lucide-react";
import {dockedSides, useViewportWidth} from "@/lib/use-width";
import {useUiScale} from "@/lib/ui-scale";
import {useFocusTrap} from "@/lib/focus-trap";
import {common as commonMessages} from "@/lib/i18n/messages/common";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {play as messages} from "@/lib/i18n/messages/play";
import {useNav} from "@/lib/nav";
import {showLastFailure, usePlay} from "@/lib/play";
import {useEditHistory} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {EmptyState, IconButton, Panel, PanelBody, PanelHeader, Pill} from "@/components/studio/primitives";
import {PreviewControl} from "./PreviewControl";
import {ConsoleView} from "./ConsoleView";
import {StoryboardView} from "./StoryboardView";
import {LiveView} from "./LiveView";
import {JourneysView} from "./JourneysView";
import {SavesView} from "./SavesView";
import {useStoryboardTarget} from "./state";

// Play: two ways in (from the start, from this line) run the real game in its
// own window. Everything else (the live preview inside the Studio, the
// storyboard, the log, automated tests, the save viewer) sits under Tools,
// collapsed until the author opens it (both remembered).

export type PlayView = "live" | "storyboard" | "console" | "journeys" | "saves";

const viewKey = "prismatix.play.view2";
const toolsKey = "prismatix.play.tools";

function initialView(): PlayView | null {
  try {
    const stored = localStorage.getItem(viewKey);
    if (stored === "live" || stored === "storyboard" || stored === "console" || stored === "journeys" || stored === "saves") return stored;
  } catch {
    // Storage is optional.
  }
  return null;
}

function initialTools(): boolean {
  try {
    return localStorage.getItem(toolsKey) === "1";
  } catch {
    return false;
  }
}

export default function PlayWorkspace() {
  const t = useT(messages);
  const tc = useT(commonMessages);
  // A small window or a large interface size: the views as a column of named icons, the play controls in a drawer (lib/use-width.ts dockedSides).
  const docked = dockedSides(useViewportWidth(), useUiScale((state) => state.scale));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);
  useFocusTrap(drawerRef, !docked.left && drawerOpen, () => setDrawerOpen(false));
  // Play writes little (a sample journey); its undo has keys but no toolbar.
  useEditHistory("play", {group: t("title")});
  const [view, setViewState] = useState<PlayView | null>(() => (initialTools() ? initialView() : null));
  const [toolsOpen, setToolsOpenState] = useState(initialTools);
  const setToolsOpen = (open: boolean) => {
    setToolsOpenState(open);
    if (!open) setViewState(null);
    try {
      localStorage.setItem(toolsKey, open ? "1" : "0");
    } catch {
      // Not remembered; harmless.
    }
  };
  const reveal = useNav((state) => state.reveal);
  const log = usePlay((state) => state.log);
  const files = useProject((state) => state.files);
  const root = useProject((state) => state.root);

  const setView = (next: PlayView) => {
    setViewState(next);
    if (!toolsOpen) setToolsOpen(true);
    try {
      localStorage.setItem(viewKey, next);
    } catch {
      // Not remembered; harmless.
    }
  };

  // Other workspaces open a view ("console", "journeys"...) or a Story place on the storyboard.
  useEffect(() => {
    if (!reveal || reveal.workspace !== "play") return;
    if (reveal.item === "live" || reveal.item === "console" || reveal.item === "journeys" || reveal.item === "saves" || reveal.item === "storyboard") setView(reveal.item);
    if (reveal.path && reveal.path.endsWith(".pxstory")) {
      const scene = useProject.getState().scenes.find((item) => Object.values(item.sources).includes(reveal.path!) || item.path === reveal.path);
      if (scene) {
        useStoryboardTarget.getState().set({sceneId: scene.id, line: reveal.line});
        setView("storyboard");
      }
    }
  }, [reveal]);

  const problems = log.filter((entry) => entry.level === "error").length;
  const journeys = files.filter((file) => file.kind === "file" && root && file.path.startsWith(`${root}/tests/journeys/`) && /\.(ts|js|mjs)$/u.test(file.path)).length;

  const items: {id: PlayView; icon: LucideIcon; label: string; hint: string; badge?: ReactNode}[] = [
    {id: "live", icon: MonitorPlay, label: t("nav.live"), hint: t("nav.live.hint")},
    {id: "storyboard", icon: Clapperboard, label: t("nav.storyboard"), hint: t("nav.storyboard.hint")},
    {id: "console", icon: SquareTerminal, label: t("nav.console"), hint: t("nav.console.hint"),
      badge: problems > 0 ? <Pill tone="danger">{problems}</Pill> : undefined},
    {id: "journeys", icon: FlaskConical, label: t("nav.journeys"), hint: t("nav.journeys.hint"),
      badge: journeys > 0 ? <Pill>{journeys}</Pill> : undefined},
    {id: "saves", icon: Save, label: t("nav.saves"), hint: t("nav.saves.hint")},
  ];

  // A view picked in the drawer: the drawer gives way to it.
  useEffect(() => setDrawerOpen(false), [view]);

  const leftBody = (
    <>
          <PreviewControl onShowConsole={showLastFailure} />
          <button
            type="button"
            onClick={() => setToolsOpen(!toolsOpen)}
            aria-expanded={toolsOpen}
            className="mx-2 mt-2 flex h-8 items-center gap-2 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-white/[0.05] hover:text-foreground"
          >
            <ChevronRight className={cn("size-3.5 transition-transform duration-150", toolsOpen && "rotate-90")} strokeWidth={1.75} />
            <Wrench className="size-4" strokeWidth={1.75} />
            <span className="flex-1 text-left">{t("tools.title")}</span>
            {!toolsOpen && problems > 0 && <Pill tone="danger">{problems}</Pill>}
          </button>
          {toolsOpen && <nav className="flex flex-col gap-0.5 px-2 pb-2" aria-label={t("tools.title")}>
            {items.map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  aria-current={active ? "page" : undefined}
                  title={item.hint}
                  className={cn(
                    "group flex items-center gap-2.5 rounded-md py-1.5 pr-2.5 pl-7 text-left transition-colors duration-150",
                    active ? "bg-surface-3 ring-1 ring-inset ring-edge-strong" : "hover:bg-white/[0.05]",
                  )}
                >
                  <Icon className={cn("size-4 shrink-0", active ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")} strokeWidth={1.75} />
                  <span className={cn("min-w-0 flex-1 truncate text-sm", active ? "font-medium text-foreground" : "text-muted-foreground group-hover:text-foreground")}>{item.label}</span>
                  {item.badge}
                </button>
              );
            })}
          </nav>}
    </>
  );

  return (
    <>
      {docked.left ? (
        <Panel className="w-[13rem] xl:w-[17.5rem] shrink-0">
          <PanelHeader title={t("title")} />
          <PanelBody className="flex flex-col">{leftBody}</PanelBody>
        </Panel>
      ) : (
        <div className="relative flex shrink-0">
          <Panel className="w-12 items-center gap-0.5 overflow-y-auto py-1.5 [scrollbar-width:none]" aria-label={t("title")}>
            <IconButton icon={PanelLeftOpen} label={t("drawer.controls")} side="right" active={drawerOpen} aria-expanded={drawerOpen} onClick={() => setDrawerOpen(!drawerOpen)} />
            <div className="my-1 h-px w-6 shrink-0 bg-white/10" />
            {items.map((item) => (
              <span key={item.id} className="relative">
                <IconButton icon={item.icon} label={`${item.label} · ${item.hint}`} side="right" active={view === item.id}
                  aria-current={view === item.id ? "page" : undefined} onClick={() => setView(item.id)} />
                {item.badge && <span className="pointer-events-none absolute -top-0.5 -right-0.5 scale-75">{item.badge}</span>}
              </span>
            ))}
          </Panel>
          {drawerOpen && (
            <>
              <div className="fixed inset-0 z-30" onMouseDown={() => setDrawerOpen(false)} />
              <Panel ref={drawerRef} role="dialog" aria-label={t("drawer.controls")} className="glass-strong absolute top-0 bottom-0 left-0 z-40 w-[min(17.5rem,80vw)] shadow-2xl ring-1 ring-white/10">
                <PanelHeader title={t("title")}>
                  <IconButton icon={X} label={tc("window.close")} onClick={() => setDrawerOpen(false)} />
                </PanelHeader>
                <PanelBody className="flex flex-col">{leftBody}</PanelBody>
              </Panel>
            </>
          )}
        </div>
      )}
      {view === null && (
        <Panel className="min-w-0 flex-1">
          <EmptyState icon={MonitorPlay} title={t("placeholder.title")} description={t("placeholder.hint")} />
        </Panel>
      )}
      {view === "live" && <LiveView />}
      {view === "storyboard" && <StoryboardView />}
      {view === "console" && <ConsoleView focus={reveal?.workspace === "play" && reveal.item === "console" && reveal.entry !== undefined ? {entry: reveal.entry, nonce: reveal.nonce} : null} />}
      {view === "journeys" && <JourneysView />}
      {view === "saves" && <SavesView />}
    </>
  );
}
