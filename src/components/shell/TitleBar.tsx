import {Archive, ArchiveRestore, Share2, Lightbulb, BookOpen, Bug, Check, ChevronDown, CircleArrowUp, CircleHelp, Command as CommandIcon, Compass, Gift, GraduationCap, Info, Keyboard, Languages, Library, Sparkles, Minus, MonitorCog, Square, X, Copy, FolderOpen, LogOut, LayoutGrid, Settings2} from "lucide-react";
import {toast} from "sonner";
import {appBasics} from "@/lib/i18n/messages/app";
import {openAppDialog} from "./AppDialogs";
import {openLogsFolder} from "@/lib/report";
import {startTutorialInNewProject} from "@/lib/home-requests";
import {useId} from "react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {closeProject} from "@/lib/project/leave";
import {isTauri, platform, windowAction} from "@/lib/host/native";
import {useWindowFrame} from "@/lib/host/window-frame";
import {shell} from "@/lib/host/bridge";
import {ShortcutKeys} from "@/components/studio/primitives";
import {ValidationPill} from "./ValidationPill";
import {UpdateIndicator} from "./UpdateIndicator";
import {openWhatsNew} from "./WhatsNew";
import {LanguageItems, useLanguageName} from "./LanguageMenu";
import {update as updateMessages} from "@/lib/i18n/messages/update";
import {useUpdate} from "@/lib/update/store";
import {PlayButton} from "./PlayButton";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {useAppearance} from "@/lib/appearance";
import {useWorkspaceMode} from "@/lib/workspace-mode";
import {useHelp} from "@/lib/help";
import {help} from "@/lib/i18n/messages/help";
import {library} from "@/lib/i18n/messages/library";
import {tutorial} from "@/lib/i18n/messages/tutorial";
import {useTutorial} from "@/lib/story/tutorial/store";
import {openLibrary} from "@/components/library/store";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";

/** The PrismatiX mark: a faceted prism, lit from the upper left. */
export function PrismMark({className}: {className?: string}) {
  const id = useId();
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1=".1" y1="0" x2=".9" y2="1">
          <stop offset="0" stopColor="#c3b2ff" />
          <stop offset=".5" stopColor="#7fd6ee" />
          <stop offset="1" stopColor="#ffb0c6" />
        </linearGradient>
      </defs>
      <path d="M32 8 56 52 32 40Z" fill={`url(#${id})`} />
      <path d="M32 8 32 40 8 52Z" fill={`url(#${id})`} />
      <path d="M32 8 32 40 8 52Z" fill="#fff" fillOpacity=".35" />
      <path d="M8 52 32 40 56 52Z" fill={`url(#${id})`} />
      <path d="M8 52 32 40 56 52Z" fill="#000" fillOpacity=".45" />
    </svg>
  );
}

export function TitleBar() {
  const t = useT(common);
  const ta = useT(appBasics);
  const languageName = useLanguageName();
  const manifest = useProject((state) => state.manifest);
  const root = useProject((state) => state.root);
  const setPaletteOpen = useNav((state) => state.setPaletteOpen);
  const {ambient, setAmbient} = useAppearance();
  const {mode, setMode} = useWorkspaceMode();
  const native = isTauri();
  const mac = platform === "macos";
  const maximized = useWindowFrame((state) => state.maximized);

  return (
    <header
      data-tauri-drag-region
      className={cn("drag-region relative z-20 flex h-11 shrink-0 items-center gap-2 pr-1.5", mac && native ? "pl-20" : "pl-3")}
    >
      <div className="no-drag flex items-center gap-2">
        <PrismMark className="size-[1.125rem]" />
        {root ? (
          <DropdownMenu>
            <DropdownMenuTrigger data-help="project-menu" aria-label={t("action.projectMenu", {name: manifest?.name ?? t("common.untitled")})} className="flex h-7 items-center gap-1 rounded-md px-1.5 text-sm font-semibold tracking-[-0.01em] text-foreground hover:bg-white/[0.06]">
              <span className="max-w-56 truncate">{manifest?.name ?? t("common.untitled")}</span>
              <ChevronDown className="size-3 text-faint-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              <DropdownMenuItem onSelect={() => void shell.reveal(useProject.getState().manifestPath ?? root)}>
                <FolderOpen /> {t("action.reveal")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void navigator.clipboard.writeText(root)}>
                <Copy /> {t("action.copyPath")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => openAppDialog("backup")}>
                <Archive /> {ta("backup.menu")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => openAppDialog("share")}>
                <Share2 /> {ta("share.menu")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => openAppDialog("restore")}>
                <ArchiveRestore /> {ta("restore.menu")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => useNav.getState().go("project")}>
                <Settings2 /> {t("action.openProject")}
                <ShortcutKeys shortcut="mod+," className="ml-auto" />
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={(event) => {
                event.preventDefault();
                setMode(mode === "full" ? "simple" : "full");
              }}>
                <LayoutGrid /> {t("mode.full")}
                {mode === "full" && <Check className="ml-auto" />}
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Languages /> {t("action.language")}
                  <span className="ml-auto pl-3 text-muted-foreground">{languageName}</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="min-w-36">
                  <LanguageItems />
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem onSelect={(event) => {
                event.preventDefault();
                setAmbient(!ambient);
              }}>
                <Sparkles /> {t("action.ambient")}
                {ambient && <Check className="ml-auto" />}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void closeProject()}>
                <LogOut /> {t("action.closeProject")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className="text-sm font-medium text-muted-foreground">{t("app.name")}</span>
        )}
      </div>

      {root && (
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          data-tour="palette"
          className="no-drag mx-auto flex h-7 w-[min(26.25rem,24vw)] min-w-[2.25rem] shrink items-center gap-2 overflow-hidden rounded-md border border-edge-strong bg-surface px-2.5 text-sm text-muted-foreground transition-colors hover:border-edge-hover hover:text-muted-foreground"
        >
          <CommandIcon className="size-3.5 shrink-0" strokeWidth={1.75} />
          <span className="min-w-0 truncate">{t("palette.placeholder")}</span>
          <ShortcutKeys shortcut="mod+k" className="ml-auto shrink-0" />
        </button>
      )}

      {/* The search box sits between the two groups (mx-auto) and gives way on a narrow window: it never covers the problems pill. */}
      <div className={cn("no-drag flex shrink-0 items-center gap-1.5", !root && "ml-auto")}>
        <UpdateIndicator />
        {root && <ValidationPill />}
        {root && <LibraryButton />}
        <HelpMenu />
        {root && <PlayButton />}
        {native && !mac && (
          <div className="ml-1 flex items-center">
            <button type="button" aria-label={t("window.minimize")} onClick={() => void windowAction("minimize")} className="flex h-8 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
              <Minus className="size-3.5" />
            </button>
            <button type="button" aria-label={t(maximized ? "window.restore" : "window.maximize")} title={t(maximized ? "window.restore" : "window.maximize")} onClick={() => void windowAction("toggleMaximize")} className="flex h-8 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
              {maximized ? <Copy className="size-3 -scale-x-100" /> : <Square className="size-3" />}
            </button>
            <button type="button" aria-label={t("window.close")} onClick={() => void windowAction("close")} className="flex h-8 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-danger/80 hover:text-white">
              <X className="size-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}

/** Opens the preset library (範本庫). */
function LibraryButton() {
  const t = useT(library);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={t("title")}
          onClick={() => openLibrary()}
          data-tour="library"
          className="flex h-7 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
        >
          <Library className="size-4" strokeWidth={1.75} />
          <span className="hidden lg:inline">{t("title")}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent>{t("open")}</TooltipContent>
    </Tooltip>
  );
}

function HelpMenu() {
  const t = useT(help);
  const ta = useT(appBasics);
  const tl = useT(library);
  const tt = useT(tutorial);
  const tu = useT(updateMessages);
  const root = useProject((state) => state.root);
  const setCheatsheetOpen = useHelp((state) => state.setCheatsheetOpen);
  const startTour = useHelp((state) => state.startTour);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("menu")}
        data-tour="help"
        className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
      >
        <CircleHelp className="size-4" strokeWidth={1.75} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem onSelect={() => openAppDialog("howto")}>
          <Lightbulb /> {ta("howto.menu")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => setCheatsheetOpen(true)}>
          <Keyboard /> {t("shortcuts")}
          <ShortcutKeys shortcut="f1" className="ml-auto" />
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!root} onSelect={() => startTour()}>
          <Compass /> {t("tour")}
        </DropdownMenuItem>
        {/* Without a project the tutorial starts in a new one. */}
        <DropdownMenuItem onSelect={() => (root ? useTutorial.getState().show() : startTutorialInNewProject())}>
          <GraduationCap /> {tt("title")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {root && (
          <DropdownMenuItem onSelect={() => openLibrary()}>
            <Library /> {tl("title")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => openAppDialog("docs")}>
          <BookOpen /> {ta("howto.devDocs")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openAppDialog("preferences")}>
          <MonitorCog /> {ta("help.preferences")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openAppDialog("report")}>
          <Bug /> {ta("help.report")}
        </DropdownMenuItem>
        {isTauri() && (
          <DropdownMenuItem onSelect={() => void openLogsFolder().then((opened) => opened || toast.error(ta("help.logs.none")))}>
            <FolderOpen /> {ta("help.logs")}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openWhatsNew()}>
          <Gift /> {tu("whatsNew")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void useUpdate.getState().check(true)}>
          <CircleArrowUp /> {tu("check")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openAppDialog("about")}>
          <Info /> {ta("help.about")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
