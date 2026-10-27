import {BookOpen, Check, ChevronDown, CircleHelp, Command as CommandIcon, Compass, GraduationCap, Keyboard, Languages, Library, Sparkles, Loader2, Minus, Play, Square, X, Copy, FolderOpen, LogOut, LayoutGrid, Settings2} from "lucide-react";
import {useId} from "react";
import {cn} from "@/lib/utils";
import {useT, useLocale} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {useNav} from "@/lib/nav";
import {usePlay} from "@/lib/play";
import {useProject} from "@/lib/project/store";
import {isTauri, platform, windowAction} from "@/lib/host/native";
import {shell} from "@/lib/host/bridge";
import {ShortcutKeys} from "@/components/studio/primitives";
import {ValidationPill} from "./ValidationPill";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {useStoryCursor} from "@/lib/story/cursor";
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
  const {locale, setLocale} = useLocale();
  const manifest = useProject((state) => state.manifest);
  const root = useProject((state) => state.root);
  const close = useProject((state) => state.close);
  const setPaletteOpen = useNav((state) => state.setPaletteOpen);
  const play = usePlay();
  const cursor = useStoryCursor((state) => state.at);
  const {ambient, setAmbient} = useAppearance();
  const {mode, setMode} = useWorkspaceMode();
  const running = play.status === "running" || play.status === "starting";
  const native = isTauri();
  const mac = platform === "macos";

  return (
    <header
      data-tauri-drag-region
      className={cn("drag-region relative z-20 flex h-11 shrink-0 items-center gap-2 pr-1.5", mac && native ? "pl-20" : "pl-3")}
    >
      <div className="no-drag flex items-center gap-2">
        <PrismMark className="size-[18px]" />
        {root ? (
          <DropdownMenu>
            <DropdownMenuTrigger className="flex h-7 items-center gap-1 rounded-md px-1.5 text-[13px] font-semibold tracking-[-0.01em] text-foreground hover:bg-white/[0.06]">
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
              <DropdownMenuItem onSelect={() => setLocale(locale === "en" ? "zh-TW" : "en")}>
                <Languages /> {t("action.switchLanguage")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={(event) => {
                event.preventDefault();
                setAmbient(!ambient);
              }}>
                <Sparkles /> {t("action.ambient")}
                {ambient && <Check className="ml-auto" />}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => close()}>
                <LogOut /> {t("action.closeProject")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className="text-xs font-medium text-muted-foreground">{t("app.name")}</span>
        )}
      </div>

      {root && (
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          data-tour="palette"
          className="no-drag absolute left-1/2 flex h-7 w-[min(420px,36vw)] -translate-x-1/2 items-center gap-2 rounded-md border border-edge-strong bg-surface px-2.5 text-xs text-faint-foreground transition-colors hover:border-edge-hover hover:text-muted-foreground"
        >
          <CommandIcon className="size-3.5" strokeWidth={1.75} />
          <span className="truncate">{t("palette.placeholder")}</span>
          <ShortcutKeys shortcut="mod+k" className="ml-auto" />
        </button>
      )}

      <div className="no-drag ml-auto flex items-center gap-1.5">
        {root && <ValidationPill />}
        {root && <LibraryButton />}
        <HelpMenu />
        {root && (
          <button
            type="button"
            onClick={() => (running ? void play.stop() : void play.start())}
            data-tour="play"
            title={running ? t("action.stop") : cursor ? `${t("action.play")} · ${t("action.playHere")}: Shift+F5 (${cursor})` : t("action.play")}
            className={cn(
              "flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors duration-150",
              running ? "border border-edge-strong bg-surface text-foreground hover:bg-surface-3" : "bg-primary text-primary-foreground hover:bg-[#cfcfcf]",
            )}
          >
            {play.status === "starting" ? <Loader2 className="size-3.5 animate-spin" /> : running ? <Square className="size-3 fill-current" /> : <Play className="size-3.5 fill-current" />}
            {running ? t("action.stop") : t("action.play")}
            <span className="ml-0.5 font-mono text-2xs opacity-55">F5</span>
          </button>
        )}
        {native && !mac && (
          <div className="ml-1 flex items-center">
            <button type="button" aria-label={t("window.minimize")} onClick={() => void windowAction("minimize")} className="flex h-8 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
              <Minus className="size-3.5" />
            </button>
            <button type="button" aria-label={t("window.maximize")} onClick={() => void windowAction("toggleMaximize")} className="flex h-8 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
              <Square className="size-3" />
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
          className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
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
  const tl = useT(library);
  const tt = useT(tutorial);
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
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={() => setCheatsheetOpen(true)}>
          <Keyboard /> {t("shortcuts")}
          <ShortcutKeys shortcut="f1" className="ml-auto" />
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!root} onSelect={() => startTour()}>
          <Compass /> {t("tour")}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!root} onSelect={() => useTutorial.getState().show()}>
          <GraduationCap /> {tt("title")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openLibrary()} disabled={!root}>
          <Library /> {tl("title")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => useNav.getState().show({workspace: "project", item: "docs"})} disabled={!root}>
          <BookOpen /> {t("docs")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
