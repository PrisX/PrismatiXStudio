import {useEffect, useState, type ReactNode} from "react";
import {Clapperboard, FlaskConical, MonitorPlay, Save, SquareTerminal, type LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {play as messages} from "@/lib/i18n/messages/play";
import {useNav} from "@/lib/nav";
import {usePlay} from "@/lib/play";
import {useEditHistory} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {Panel, PanelBody, PanelHeader, Pill} from "@/components/studio/primitives";
import {PreviewControl} from "./PreviewControl";
import {ConsoleView} from "./ConsoleView";
import {StoryboardView} from "./StoryboardView";
import {LiveView} from "./LiveView";
import {JourneysView} from "./JourneysView";
import {SavesView} from "./SavesView";
import {useStoryboardTarget} from "./state";

// Play: run the game natively (Preview), play it with the engine inside the
// Studio (live), scrub through it (storyboard), run automated journeys
// against a QA build, and read saves.

export type PlayView = "live" | "storyboard" | "console" | "journeys" | "saves";

const viewKey = "prismatix.play.view";

function initialView(): PlayView {
  try {
    const stored = localStorage.getItem(viewKey);
    if (stored === "live" || stored === "storyboard" || stored === "console" || stored === "journeys" || stored === "saves") return stored;
  } catch {
    // Storage is optional.
  }
  return "storyboard";
}

export default function PlayWorkspace() {
  const t = useT(messages);
  // Play writes little (a sample journey); its undo has keys but no toolbar.
  useEditHistory("play", {group: t("title")});
  const [view, setViewState] = useState<PlayView>(initialView);
  const reveal = useNav((state) => state.reveal);
  const log = usePlay((state) => state.log);
  const files = useProject((state) => state.files);
  const root = useProject((state) => state.root);

  const setView = (next: PlayView) => {
    setViewState(next);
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

  return (
    <>
      <Panel className="w-[13rem] xl:w-[17.5rem] shrink-0">
        <PanelHeader title={t("title")} />
        <PanelBody className="flex flex-col">
          <PreviewControl onShowConsole={() => setView("console")} />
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
                  className={cn(
                    "group flex items-start gap-2.5 rounded-md px-2.5 py-1.5 text-left transition-colors duration-150",
                    active ? "bg-surface-3 ring-1 ring-inset ring-edge-strong" : "hover:bg-white/[0.05]",
                  )}
                >
                  <Icon className={cn("mt-[0.1875rem] size-4 shrink-0", active ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")} strokeWidth={1.75} />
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
      {view === "live" && <LiveView />}
      {view === "storyboard" && <StoryboardView />}
      {view === "console" && <ConsoleView />}
      {view === "journeys" && <JourneysView />}
      {view === "saves" && <SavesView />}
    </>
  );
}
