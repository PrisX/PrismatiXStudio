import * as React from "react";
import {
  Blocks, Bot, Braces, BookOpen, Gamepad2, Info, Languages, MonitorCog, ScrollText, SlidersHorizontal, Settings2, type LucideIcon,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {useRegisterCommands} from "@/lib/commands";
import {useEditHistory} from "@/lib/project/history";
import {HistoryButtons} from "@/lib/project/history-buttons";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {IconButton, Panel, PanelBody, PanelHeader, ShortcutKeys} from "@/components/studio/primitives";
import {dockedSides, useViewportWidth} from "@/lib/use-width";
import {useUiScale} from "@/lib/ui-scale";
import {GeneralSection} from "./sections/GeneralSection";
import {StorySection} from "./sections/StorySection";
import {CommandsSection} from "./sections/CommandsSection";
import {PlayerSection} from "./sections/PlayerSection";
import {GameSection} from "./sections/GameSection";
import {LocalizationSection} from "./sections/LocalizationSection";
import {isRawJsonFile, RawFilesSection} from "./sections/RawFilesSection";
import {DocsSection} from "./sections/DocsSection";
import {PreferencesSection} from "./sections/PreferencesSection";
import {AssistantSection} from "./sections/AssistantSection";
import {AboutSection} from "./sections/AboutSection";

// Project: everything about the game that is not a scene or a screen, one
// page per concern, each a structured lens on prismatix.json and the
// project's other JSON files, plus the engine docs and Studio preferences.

export type ProjectSectionId = "general" | "story" | "commands" | "player" | "game" | "localization" | "raw" | "docs" | "assistant" | "preferences" | "about";

/**
 * In the order they are listed. Each keeps its own Alt key, so a section
 * added to the list never moves another's (自訂指令 came later: Alt+0).
 */
const sections: {id: ProjectSectionId; icon: LucideIcon; group: "project" | "reference" | "studio"; key: string; full?: boolean}[] = [
  {id: "general", icon: Settings2, group: "project", key: "alt+1"},
  {id: "story", icon: ScrollText, group: "project", key: "alt+2"},
  {id: "commands", icon: Blocks, group: "project", key: "alt+0"},
  {id: "player", icon: SlidersHorizontal, group: "project", key: "alt+3"},
  {id: "game", icon: Gamepad2, group: "project", key: "alt+4"},
  {id: "localization", icon: Languages, group: "project", key: "alt+5", full: true},
  {id: "raw", icon: Braces, group: "project", key: "alt+6", full: true},
  {id: "docs", icon: BookOpen, group: "reference", key: "alt+7", full: true},
  {id: "assistant", icon: Bot, group: "studio", key: "alt+a"},
  {id: "preferences", icon: MonitorCog, group: "studio", key: "alt+8"},
  {id: "about", icon: Info, group: "studio", key: "alt+9"},
];

const sectionIds = new Set<string>(sections.map((section) => section.id));

/** The last reveal request acted on, so remounting does not replay it. */
let handledReveal = 0;

export default function ProjectWorkspace() {
  const t = useT(messages);
  const docked = dockedSides(useViewportWidth(), useUiScale((state) => state.scale));
  const root = useProject((state) => state.root);
  const reveal = useNav((state) => state.reveal);
  const [active, setActive] = React.useState<ProjectSectionId>(() => {
    try {
      const stored = sessionStorage.getItem("prismatix.project.section");
      if (stored && sectionIds.has(stored)) return stored as ProjectSectionId;
    } catch {
      // Session storage is a convenience only.
    }
    return "general";
  });
  const [rawPath, setRawPath] = React.useState<string | null>(null);
  const [rawGoto, setRawGoto] = React.useState<{line: number; nonce: number} | null>(null);
  const [docRequest, setDocRequest] = React.useState<{path?: string; anchor?: string; nonce: number} | null>(null);

  const open = React.useCallback((id: ProjectSectionId) => {
    setActive(id);
    try {
      sessionStorage.setItem("prismatix.project.section", id);
    } catch {
      // Not remembered; still opens.
    }
  }, []);

  // Other workspaces ask for a file (open it as JSON at a line) or a page.
  React.useEffect(() => {
    if (!reveal || reveal.workspace !== "project" || reveal.nonce === handledReveal) return;
    handledReveal = reveal.nonce;
    if (reveal.item && sectionIds.has(reveal.item)) open(reveal.item as ProjectSectionId);
    if (reveal.path) {
      if (/\.md$/iu.test(reveal.path)) {
        open("docs");
        setDocRequest({path: reveal.path, anchor: reveal.label, nonce: reveal.nonce});
      } else if (isRawJsonFile(reveal.path)) {
        open("raw");
        setRawPath(reveal.path);
        setRawGoto(reveal.line ? {line: reveal.line, nonce: reveal.nonce} : null);
      }
    }
  }, [reveal, open]);

  useRegisterCommands(() => sections.map((section) => ({
    id: `project.section.${section.id}`,
    title: t("command.openSection", {section: t(`section.${section.id}`)}),
    group: t("command.group"),
    icon: section.icon,
    shortcut: section.key,
    keywords: `${section.id} settings project 設定 專案`,
    run: () => open(section.id),
  })), [t, open]);

  // Undo covers every project file written here; the JSON and Markdown editors keep their own while typing.
  const history = useEditHistory("project", {group: t("command.group")});

  const current = sections.find((section) => section.id === active) ?? sections[0]!;
  const groups: {id: "project" | "reference" | "studio"; label: string}[] = [
    {id: "project", label: t("nav.project")},
    {id: "reference", label: t("nav.reference")},
    {id: "studio", label: t("nav.studio")},
  ];

  if (!root) return null;
  return (
    <>
      {!docked.left ? (
        // A small window or a large interface size: the sections as a narrow column of named icons (lib/use-width.ts dockedSides).
        <Panel className="w-12 shrink-0 items-center gap-0.5 overflow-y-auto py-1.5 [scrollbar-width:none]" aria-label={t("workspace.title")}>
          <div className="flex flex-col items-center gap-0.5 pb-1"><HistoryButtons history={history} /></div>
          {sections.map((section) => (
            <IconButton key={section.id} icon={section.icon} label={t(`section.${section.id}`)} side="right" active={section.id === active}
              aria-current={section.id === active ? "page" : undefined} onClick={() => open(section.id)} />
          ))}
        </Panel>
      ) : (
      <Panel className="w-[13rem] xl:w-[17.5rem] shrink-0">
        <PanelHeader title={t("workspace.title")}>
          <HistoryButtons history={history} />
        </PanelHeader>
        <PanelBody className="px-1.5 py-1">
          {groups.map((group) => (
            <div key={group.id} className="pb-2">
              <p className="px-2 pt-2 pb-1 text-xs font-medium tracking-wide text-faint-foreground">{group.label}</p>
              {sections.filter((section) => section.group === group.id).map((section) => {
                const Icon = section.icon;
                const selected = section.id === active;
                return (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => open(section.id)}
                    aria-current={selected ? "page" : undefined}
                    className={cn(
                      "group/nav flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors duration-150",
                      selected ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground",
                    )}
                  >
                    <Icon className={cn("size-3.5 shrink-0", selected ? "text-foreground" : "text-faint-foreground")} strokeWidth={1.75} />
                    <span className="min-w-0 flex-1 truncate">{t(`section.${section.id}`)}</span>
                    <ShortcutKeys shortcut={section.key} className="invisible group-hover/nav:visible group-focus-visible/nav:visible" />
                  </button>
                );
              })}
            </div>
          ))}
        </PanelBody>
      </Panel>
      )}
      <Panel className="min-w-0 flex-1">
        {current.full ? (
          <div className="min-h-0 flex-1">
            {active === "localization" && <LocalizationSection />}
            {active === "raw" && <RawFilesSection path={rawPath} onSelect={(path) => {
              setRawPath(path);
              setRawGoto(null);
            }} goto={rawGoto} />}
            {active === "docs" && <DocsSection request={docRequest} />}
          </div>
        ) : (
          <PanelBody key={active}>
            {active === "general" && <GeneralSection />}
            {active === "story" && <StorySection />}
            {active === "commands" && <CommandsSection />}
            {active === "player" && <PlayerSection />}
            {active === "game" && <GameSection />}
            {active === "assistant" && <AssistantSection />}
            {active === "preferences" && <PreferencesSection />}
            {active === "about" && <AboutSection />}
          </PanelBody>
        )}
      </Panel>
    </>
  );
}
