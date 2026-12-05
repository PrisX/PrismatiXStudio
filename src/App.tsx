import {lazy, Suspense, useEffect, useState, useSyncExternalStore} from "react";
import {Archive, ArchiveRestore, Share2, Lightbulb, BookOpen, Bug, CircleArrowUp, Compass, Database, Gift, GraduationCap, Info, Keyboard, Languages, LayoutGrid, Library, Loader2, Maximize, MonitorCog, Play, RefreshCw, Save, Search} from "lucide-react";
import {toast} from "sonner";
import {Toaster} from "@/components/ui/sonner";
import {cn} from "@/lib/utils";
import {TooltipProvider} from "@/components/ui/tooltip";
import {t as translate, useLocale, useT} from "@/lib/i18n";
import {helpTasks} from "@/lib/help-tasks";
import {settingsHealth} from "@/lib/settings";
import {common} from "@/lib/i18n/messages/common";
import {help} from "@/lib/i18n/messages/help";
import {tutorial} from "@/lib/i18n/messages/tutorial";
import {useTutorial} from "@/lib/story/tutorial/store";
import {markTourOffered, tourOffered, useHelp} from "@/lib/help";
import {promptHidden, promptShown, usePromptTurn} from "@/lib/onboarding";
import {installGlobalShortcuts, shortcutKeys, useRegisterCommands} from "@/lib/commands";
import {uiScaleCommands} from "@/lib/ui-scale";
import {useNav} from "@/lib/nav";
import {loadWorkspaceMode, useWorkspaceMode} from "@/lib/workspace-mode";
import {registerUndoElsewhere} from "@/lib/project/undo-hint";
import {legacyAliases, movedShortcuts, offersFull} from "@/lib/workspace-tiers";
import {usePlay} from "@/lib/play";
import {basename, useProject} from "@/lib/project/store";
import {titleWithFolder} from "@/lib/project/recent";
import {checkProject} from "@/lib/engine-missing";
import {useStoryCursor} from "@/lib/story/cursor";
import {isTauri, platform} from "@/lib/host/native";
import {followWindowFrame, setWindowTitle, toggleFullscreen} from "@/lib/host/window-frame";
import {onNativeMenu} from "@/lib/host/desktop-events";
import {launch} from "@/lib/launch";
import {followActivity} from "@/lib/activity";
import {startRecoveryJournal} from "@/lib/project/recovery";
import {bridgeEndpointVersion, onBridgeEndpoint, onRevealedInstead} from "@/lib/host/bridge";
import {listenForStudioLinks} from "@/lib/host/links";
import "@/lib/ship/project-switch";
import {workspaces} from "@/workspaces/registry";
import {TitleBar} from "@/components/shell/TitleBar";
import {ActivityRail} from "@/components/shell/ActivityRail";
import {StatusBar} from "@/components/shell/StatusBar";
import {CommandPalette} from "@/components/shell/CommandPalette";
import {Home} from "@/components/shell/Home";
import {AmbientLight} from "@/components/shell/AmbientLight";
import {WorkspaceBoundary} from "@/components/shell/WorkspaceBoundary";
import {SaveGuard} from "@/components/shell/SaveGuard";
import {ConnectionBanner} from "@/components/shell/ConnectionBanner";
import {EngineMissingDialog} from "@/components/shell/EngineSetup";
import {TrustPrompt} from "@/components/shell/TrustPrompt";
import {RecoveryDialog} from "@/components/shell/RecoveryDialog";
import {AppDialogs, openAppDialog} from "@/components/shell/AppDialogs";
import {Cheatsheet} from "@/components/shell/Cheatsheet";
import {Tour} from "@/components/shell/Tour";
import {ExtensionCatalogSync} from "@/lib/extensions/catalog-sync";
import {StudioExtensionsHost} from "@/lib/extensions/studio/StudioExtensionsHost";
import {useUserFiles} from "@/lib/extensions/user-files-store";
import {library} from "@/lib/i18n/messages/library";
import {appBasics} from "@/lib/i18n/messages/app";
import {update as updateMessages} from "@/lib/i18n/messages/update";
import {useUpdate} from "@/lib/update/store";
import {openWhatsNew, WhatsNew} from "@/components/shell/WhatsNew";
import {openLibrary, useLibrary} from "@/components/library/store";

// The import dialog for drops outside the Assets workspace, loaded with the first project.
const GlobalImport = lazy(() => import("@/workspaces/assets/GlobalImport"));
// The preset library (範本庫), loaded the first time it opens.
const LibraryDialog = lazy(() => import("@/components/library/LibraryDialog"));
// Asks for files native extensions need before Play or Ship builds without them.
const UserFilesDialog = lazy(() => import("@/workspaces/extensions/UserFiles"));

function AppCommands() {
  const t = useT(common);
  const th = useT(help);
  const tl = useT(library);
  const tt = useT(tutorial);
  const tu = useT(updateMessages);
  const ta = useT(appBasics);
  const locale = useLocale((state) => state.locale);
  const root = useProject((state) => state.root);
  const mode = useWorkspaceMode((state) => state.mode);
  // First project ever opened: offer the tour once, without getting in the way
  // (other first-run prompts wait for it, lib/onboarding.ts).
  const [offerTour, setOfferTour] = useState(false);
  useEffect(() => {
    if (root && !tourOffered()) setOfferTour(true);
  }, [root]);
  const tourTurn = usePromptTurn("tour", offerTour && root !== null);
  useEffect(() => {
    if (!tourTurn) return;
    // Answered or closed by the author: offered for good. Stepping aside for a question (the
    // engine question, a recovery) is neither: it hides and comes back once that is answered.
    let stepping = false;
    let shown = false;
    const done = () => {
      if (stepping) return;
      markTourOffered();
      setOfferTour(false);
    };
    const timer = setTimeout(() => {
      shown = true;
      promptShown("tour");
      toast(th("tour.offer"), {
        id: "tour-offer",
        description: th("tour.offer.body"),
        duration: 12_000,
        onDismiss: done,
        onAutoClose: done,
        action: {label: th("tour.offer.start"), onClick: () => {
          done();
          useHelp.getState().startTour();
        }},
      });
    }, 1200);
    return () => {
      clearTimeout(timer);
      if (!shown) return;
      stepping = true;
      toast.dismiss("tour-offer");
      promptHidden("tour");
    };
  }, [tourTurn, th]);
  useRegisterCommands(() => [
    {id: "help.howto", title: ta("howto.menu"), icon: Lightbulb, keywords: "help how 說明 怎麼 教學 幫助", group: t("palette.group.general"),
      run: () => openAppDialog("howto")},
    // Each How do I…? task, found in the palette in either language.
    ...helpTasks.map((task) => ({
      id: `help.task.${task.id}`,
      title: `${ta("howto.prefix")}${locale === "en" ? task.en.title : task.zh.title}`,
      keywords: `${task.zh.title} ${task.en.title} ${task.keywords}`,
      icon: Lightbulb,
      group: ta("howto.title"),
      run: () => void import("@/components/shell/HowTo").then((module) => module.runHelpTask(task)),
    })),
    {id: "project.backup", title: ta("backup.menu"), icon: Archive, keywords: "backup zip 備份 備份專案 保存", group: t("palette.group.general"),
      enabled: () => root !== null, run: () => openAppDialog("backup")},
    {id: "project.restore", title: ta("restore.menu"), icon: ArchiveRestore, keywords: "restore backup zip 還原 備份", group: t("palette.group.general"),
      run: () => openAppDialog("restore")},
    {id: "project.shareCopy", title: ta("share.menu"), icon: Share2, keywords: "share export copy zip 分享 匯出 副本", group: t("palette.group.general"),
      enabled: () => root !== null, run: () => openAppDialog("share")},
    {id: "help.shortcuts", title: th("shortcuts"), icon: Keyboard, shortcut: "f1", allowInInput: true, group: t("palette.group.general"),
      run: () => useHelp.getState().setCheatsheetOpen(true)},
    {id: "help.shortcuts.question", title: th("shortcuts"), shortcut: "shift+?", hidden: true, group: t("palette.group.general"),
      run: () => useHelp.getState().setCheatsheetOpen(true)},
    {id: "help.tour", title: th("tour"), icon: Compass, group: t("palette.group.general"),
      enabled: () => root !== null, run: () => useHelp.getState().startTour()},
    {id: "help.storyTutorial", title: tt("open"), icon: GraduationCap, keywords: tt("keywords"), group: t("palette.group.general"),
      enabled: () => root !== null, run: () => useTutorial.getState().show()},
    {id: "update.check", title: tu("check"), icon: CircleArrowUp, keywords: tu("check.keywords"), group: t("palette.group.general"),
      run: () => void useUpdate.getState().check(true)},
    {id: "help.whatsNew", title: tu("whatsNew"), icon: Gift, keywords: tu("whatsNew.keywords"), group: t("palette.group.general"),
      run: () => openWhatsNew()},
    {id: "window.fullscreen", title: t("window.fullscreen"), icon: Maximize, shortcut: platform === "macos" ? "mod+ctrl+f" : "f11", allowInInput: true,
      group: t("palette.group.general"), run: () => void toggleFullscreen()},
    ...uiScaleCommands({larger: t("uiScale.larger"), smaller: t("uiScale.smaller"), reset: t("uiScale.reset")}, t("palette.group.general")),
    {id: "palette.open", title: t("palette.open"), icon: Search, shortcut: "mod+k", allowInInput: true, hidden: true,
      run: () => useNav.getState().setPaletteOpen(true)},
    {id: "palette.open.alt", title: t("palette.open"), shortcut: "mod+shift+p", allowInInput: true, hidden: true,
      run: () => useNav.getState().setPaletteOpen(true)},
    ...workspaces.map((entry) => ({
      id: `workspace.${entry.id}`,
      title: t(`ws.${entry.id}` as const),
      shortcut: entry.shortcut,
      allowInInput: true,
      hidden: true,
      icon: entry.icon,
      run: () => useNav.getState().go(entry.id),
    })),
    // Shortcuts of the previous release that no workspace has taken over (lib/workspace-tiers.ts).
    ...legacyAliases().map(({shortcut, workspace}) => ({
      id: `workspace.legacy.${workspace}`,
      title: t(`ws.${workspace}` as const),
      shortcut,
      allowInInput: true,
      hidden: true,
      run: () => useNav.getState().go(workspace),
    })),
    {id: "workspace.mode", title: t(mode === "full" ? "mode.simple" : "mode.full"), icon: LayoutGrid, keywords: "simple full basic more all workspaces 基本 全部 更多 精簡 工作區",
      group: t("palette.group.general"), run: () => useWorkspaceMode.getState().setMode(mode === "full" ? "simple" : "full")},
    {id: "library.open", title: tl("open"), icon: Library, keywords: tl("open.keywords"), group: t("palette.group.project"),
      enabled: () => root !== null, run: () => openLibrary()},
    {id: "project.save", title: t("action.saveAll"), icon: Save, shortcut: "mod+s", allowInInput: true, group: t("palette.group.project"),
      enabled: () => root !== null, run: () => void useProject.getState().saveAll()},
    {id: "project.validate", title: t("action.validate"), icon: RefreshCw, shortcut: "mod+shift+b", allowInInput: true, group: t("palette.group.project"),
      enabled: () => root !== null, run: () => void checkProject()},
    {id: "play.toggle", title: t("action.play"), icon: Play, shortcut: "f5", allowInInput: true, group: t("palette.group.project"),
      enabled: () => root !== null, run: () => {
        const play = usePlay.getState();
        // F5 plays the real game from its title, exactly as players get it.
        if (play.status === "running") void play.stop();
        else void play.start();
      }},
    // Docs and Preferences open without a project too (as dialogs).
    {id: "project.open.docs", title: t("action.openDocs"), icon: BookOpen, group: t("palette.group.general"), run: () => openAppDialog("docs")},
    {id: "project.open.preferences", title: t("action.openPreferences"), icon: MonitorCog, group: t("palette.group.general"), run: () => openAppDialog("preferences")},
    {id: "help.about", title: ta("help.about"), icon: Info, group: t("palette.group.general"), run: () => openAppDialog("about")},
    {id: "help.report", title: ta("help.report"), icon: Bug, group: t("palette.group.general"), run: () => openAppDialog("report")},
    ...([
      ["localization", t("action.openLocalization"), Languages],
      ["game", t("action.openGameData"), Database],
    ] as const).map(([item, title, icon]) => ({
      id: `project.open.${item}`, title, icon, group: t("palette.group.general"),
      enabled: () => root !== null, run: () => useNav.getState().show({workspace: "project", item}),
    })),
    {id: "play.fromCursor", title: t("action.playHere"), icon: Play, shortcut: "shift+f5", allowInInput: true, group: t("palette.group.project"),
      enabled: () => root !== null && useStoryCursor.getState().at !== null,
      run: () => void usePlay.getState().start({at: useStoryCursor.getState().at ?? undefined})},
  ], [t, th, tl, tt, tu, ta, root, mode, locale]);
  return null;
}

/**
 * Loads the saved Simple/Full mode, tells a returning user once that the
 * shortcuts moved, and offers to show every workspace when a hidden one opens
 * (from its shortcut, the palette or a link).
 */
function WorkspaceTiers() {
  const t = useT(common);
  const mode = useWorkspaceMode((state) => state.mode);
  const active = useNav((state) => state.workspace);
  const [notice, setNotice] = useState(false);
  useEffect(() => {
    void loadWorkspaceMode().then(({firstStartAfterUpdate}) => {
      if (firstStartAfterUpdate && movedShortcuts().length > 0) setNotice(true);
    });
  }, []);
  const noticeTurn = usePromptTurn("modeNotice", notice);
  useEffect(() => {
    if (!noticeTurn) return;
    let stepping = false;
    const done = () => {
      if (!stepping) setNotice(false);
    };
    promptShown("modeNotice");
    const keys = `${shortcutKeys("mod+1").join("+")}…5`;
    toast(t("mode.notice"), {
      id: "mode-notice",
      description: t("mode.notice.body", {keys}),
      duration: 15_000,
      onDismiss: done,
      onAutoClose: done,
      action: {label: t("mode.notice.action"), onClick: () => {
        done();
        useHelp.getState().setCheatsheetOpen(true);
      }},
    });
    // A question that needs an answer first: the notice steps aside and shows again after it.
    return () => {
      stepping = true;
      toast.dismiss("mode-notice");
      promptHidden("modeNotice");
    };
  }, [noticeTurn, t]);
  useEffect(() => {
    if (!offersFull(active, mode)) return;
    toast(t("mode.offer", {name: t(`ws.${active}` as const)}), {
      id: "workspace-tier",
      duration: 7000,
      action: {label: t("mode.offer.action"), onClick: () => useWorkspaceMode.getState().setMode("full")},
    });
  }, [active, mode, t]);
  return null;
}

/** Mounts the user-files dialog once a build first asks (and keeps it, so it can close with its animation). */
function UserFilesHost() {
  const asking = useUserFiles((state) => state.gate !== null);
  const [used, setUsed] = useState(false);
  useEffect(() => {
    if (asking) setUsed(true);
  }, [asking]);
  if (!asking && !used) return null;
  return <Suspense fallback={null}><UserFilesDialog /></Suspense>;
}

/** Mounts the library once it has been opened (and keeps it, so it reopens at once). */
function LibraryHost() {
  const open = useLibrary((state) => state.open);
  const root = useProject((state) => state.root);
  const [used, setUsed] = useState(false);
  useEffect(() => {
    if (open) setUsed(true);
  }, [open]);
  if (!root || (!open && !used)) return null;
  return <Suspense fallback={null}><LibraryDialog /></Suspense>;
}

function Workspace() {
  const active = useNav((state) => state.workspace);
  // A workspace keeps per-project state of its own (results, statuses, a
  // running preview server): another project mounts it afresh.
  const root = useProject((state) => state.root);
  // File URLs carry the bridge's address and token: when a restarted bridge
  // could not keep them, the workspace is drawn afresh so every image, sound
  // and font (and anything that kept one) is asked for at the new address.
  const endpoint = useSyncExternalStore(onBridgeEndpoint, bridgeEndpointVersion);
  // Trusting the project draws the workspace afresh, so what waited for it (code screens, checks) runs.
  const codeRuns = useProject((state) => state.codeTrust === "trusted");
  const entry = workspaces.find((item) => item.id === active) ?? workspaces[0]!;
  const Component = entry.component;
  return (
    <main data-tour="workspace" className="relative z-10 flex min-h-0 min-w-0 flex-1 gap-2 pr-2">
      <Suspense fallback={<div className="flex flex-1 items-center justify-center"><Loader2 className="size-4 animate-spin text-faint-foreground" /></div>}>
        <WorkspaceBoundary key={`${root}|${entry.id}|${endpoint}|${codeRuns}`} name={entry.id}>
          <Component />
        </WorkspaceBoundary>
      </Suspense>
    </main>
  );
}

/** While a project opens: its name and how far the listing got, instead of a bare spinner. */
function OpeningProject() {
  const ta = useT(appBasics);
  const name = useProject((state) => state.manifest?.name ?? (state.root ? basename(state.root) : ""));
  const files = useProject((state) => state.files.length);
  // A short open shows nothing but the name; the details come after a moment.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 600);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div role="status" className="flex flex-1 flex-col items-center justify-center gap-3 pb-10">
      <p className="text-sm text-muted-foreground">{ta("startup.opening", {name})}</p>
      <div className="relative h-0.5 w-40 overflow-hidden rounded-full bg-white/[0.08]">
        <div className="absolute inset-y-0 w-2/5 animate-[px-opening_1.2s_ease-in-out_infinite] rounded-full bg-white/40 motion-reduce:animate-none" />
      </div>
      <p className={cn("text-xs text-muted-foreground tabular-nums transition-opacity", slow && files > 0 ? "opacity-100" : "opacity-0")}>{ta("startup.files", {count: files})}</p>
    </div>
  );
}

export default function App() {
  const root = useProject((state) => state.root);
  const loading = useProject((state) => state.loading);
  const codeRuns = useProject((state) => state.codeTrust === "trusted");

  useEffect(() => installGlobalShortcuts(), []);
  // A settings file that exists but cannot be read is left untouched; the Studio runs on defaults and says so once.
  useEffect(() => {
    void settingsHealth().then((health) => {
      if (health === "unreadable") toast.warning(translate(common, "settings.unreadableStartup"), {id: "settings-unreadable", duration: 15_000});
    });
  }, []);
  useEffect(() => registerUndoElsewhere(), []);
  // A program or script the author tried to open is shown in its folder instead: one line says so.
  useEffect(() => onRevealedInstead(() => toast(translate(appBasics, "shell.refused"), {id: "shell-refused"})), []);
  // Finished tasks are kept, shown on the taskbar while they run, and notify when the window is in the background (lib/activity.ts).
  useEffect(() => followActivity(), []);
  // Text that cannot reach the disk is kept outside the project until it does (lib/project/recovery.ts).
  useEffect(() => startRecoveryJournal(), []);
  // Self-update: learns what this build can do and checks now and then (lib/update/store.ts).
  useEffect(() => void useUpdate.getState().init(), []);
  // What to open at start: a project in the address, one the system handed over, or the last one (lib/launch.ts).
  useEffect(() => void launch(workspaces.map((entry) => entry.id)), []);
  useEffect(() => {
    if (isTauri()) document.documentElement.dataset.windowEffects = "on";
  }, []);
  // The title bar's maximise/restore button and full screen follow the window.
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void followWindowFrame().then((unlisten) => {
      if (cancelled) unlisten();
      else stop = unlisten;
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  // The taskbar, Alt+Tab and the Dock name the open project.
  // With its folder's name when that differs (a restored copy is told from the original).
  const projectName = useProject((state) => (state.root ? titleWithFolder(state.manifest?.name ?? basename(state.root), state.root) : null));
  useEffect(() => void setWindowTitle(projectName), [projectName]);
  // The macOS app menu's About, Settings and Help open the Studio's own.
  useEffect(() => {
    const stops = [
      onNativeMenu("about", () => openAppDialog("about")),
      onNativeMenu("preferences", () => openAppDialog("preferences")),
      onNativeMenu("help", () => openAppDialog("docs")),
    ];
    return () => stops.forEach((stop) => stop());
  }, []);
  // prismatix:// links from the registry's website ("Open in Studio").
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void listenForStudioLinks().then((unlisten) => {
      if (cancelled) unlisten();
      else stop = unlisten;
    }).catch((error: unknown) => console.error("PrismatiX Studio: prismatix:// links are unavailable", error));
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  // A browser tab saves what it can as it closes and asks to stay; the desktop
  // window waits for its saves instead (SaveGuard).
  useEffect(() => {
    if (isTauri()) return;
    const handler = (event: BeforeUnloadEvent) => {
      const dirty = Object.values(useProject.getState().documents).some((doc) => doc.text !== doc.saved);
      if (dirty) {
        void useProject.getState().saveAll();
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  return (
    <TooltipProvider delayDuration={350} skipDelayDuration={150}>
      <AmbientLight />
      <div className="relative flex h-full flex-col">
        <TitleBar />
        {root && !loading ? (
          <div className="flex min-h-0 flex-1">
            <ActivityRail />
            <Workspace />
          </div>
        ) : root && loading ? (
          <OpeningProject />
        ) : (
          <Home />
        )}
        {root && <StatusBar />}
      </div>
      <AppCommands />
      <WorkspaceTiers />
      <SaveGuard />
      <ConnectionBanner />
      <WhatsNew />
      <AppDialogs />
      {root && <TrustPrompt />}
      {root && <RecoveryDialog />}
      {root && <EngineMissingDialog />}
      {root && <ExtensionCatalogSync key={root} />}
      {/* A project's Studio extensions are its code: they load once it may run (lib/project/trust.ts). */}
      {root && !loading && codeRuns && <StudioExtensionsHost key={`studio:${root}`} />}
      {root && !loading && <Suspense fallback={null}><GlobalImport key={root} /></Suspense>}
      <LibraryHost />
      <UserFilesHost />
      <CommandPalette />
      <Cheatsheet />
      {root && <Tour />}
      <Toaster position="bottom-right" toastOptions={{className: "glass-strong !bg-popover !border-white/10"}} />
    </TooltipProvider>
  );
}
