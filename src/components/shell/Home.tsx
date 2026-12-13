import {useEffect, useRef, useState} from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {ArrowRight, ChevronRight, Clock, FileInput, FolderOpen, FolderX, Languages, Loader2, MoreHorizontal, Pin, PinOff, Plus, RotateCw, Settings2, X} from "lucide-react";
import {toast} from "sonner";
import {cn, isImeKey} from "@/lib/utils";
import {pick, useLocale, useT, type Locale, type Translate} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {app, fs, project, shell} from "@/lib/host/bridge";
import {changeRecent, orderRecent, recentList, withoutRecent, withPinned, type RecentProject} from "@/lib/project/recent";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger} from "@/components/ui/dropdown-menu";
import {LanguageItems, useLanguageName} from "./LanguageMenu";
import {isTauri, onFileDrop, pickFolder, platform} from "@/lib/host/native";
import {openPaths} from "@/lib/project/open-path";
import {useHomeRequests} from "@/lib/home-requests";
import {defaultProjectLocation, type ProjectLocation, type SyncProvider} from "@/lib/project/location";
import {pickerStart, rememberedLocation} from "@/lib/project/location-rule";
import {InfoTip} from "@/components/studio/info-tip";
import {getPref, setPref, usePref} from "@/lib/prefs";
import {appBasics} from "@/lib/i18n/messages/app";
import {join, useProject} from "@/lib/project/store";
import {openProject} from "@/lib/project/leave";
import {continueCreated, createArgs, createPhaseOf, createSteps, finishCreated, folderNameFor, newProjectPlan, projectIdFor, randomSuffix, sampleDefault, submitAfterCommit, type CreatePhase} from "@/lib/project/create-flow";

type CreatedSteps = Parameters<typeof continueCreated>[0];
import {useNow} from "@/lib/use-now";
import {middleTruncate} from "@/lib/project/recent";
import {useTasks, type Task} from "@/lib/ship/tasks";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, inputClass, Picker, SwitchInput, TextInput} from "@/components/studio/fields";
import {Card, CardHeader, Pill, Segmented} from "@/components/studio/primitives";
import {PrismMark} from "./TitleBar";
import {EngineDialog} from "./EngineSetup";
import {ImportDialog} from "./ImportDialog";
import {styleIds, styleInfo, styles, type StyleId} from "@/lib/library/styles";
import {libraryAssetUrl} from "@/components/library/assets";
import {storyTemplates, templateById, templateColumn, type TemplateId} from "@/lib/library/templates";

/** One recent project: opens on click; its menu pins it, shows its folder or takes it off the list. */
function RecentRow({item, missing, opening, locale, onOpen, onChange}: {
  item: RecentProject;
  missing: boolean;
  opening: boolean;
  locale: string;
  onOpen(): void;
  onChange(next: RecentProject[]): void;
}) {
  const ta = useT(appBasics);
  const change = (update: (list: RecentProject[]) => RecentProject[]) => void changeRecent(update).then(onChange, (error: unknown) => showError(null, error));
  const remove = () => {
    change((list) => withoutRecent(list, item.root));
    toast(ta("recent.removed"), {description: item.name});
  };
  return (
    <div className={cn("group relative flex items-center transition-colors hover:bg-white/[0.04]", missing && "opacity-70")}>
      <button
        type="button"
        onClick={missing ? undefined : onOpen}
        disabled={missing}
        className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left disabled:cursor-default"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-edge-strong bg-surface-3 text-sm font-semibold text-foreground">
          {missing ? <FolderX className="size-4 text-muted-foreground" strokeWidth={1.75} /> : item.name.slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm text-foreground">{item.name}</span>
            {item.pinned && <Pin className="size-3 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-label={ta("recent.pinned")} />}
          </span>
          {/* Two projects of the same name differ by their folder: its name first, the path cut in the middle (full on hover). */}
          <span className="flex min-w-0 items-baseline gap-1.5 text-sm text-muted-foreground" title={item.root}>
            <span className="shrink-0">{folderOf(item.root)}</span>
            <span className="min-w-0 truncate text-faint-foreground">{middleTruncate(parentOf(item.root), 32)}</span>
          </span>
        </span>
        {opening ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : missing ? (
          <span className="shrink-0 text-sm text-warning">{ta("recent.missing")}</span>
        ) : (
          <span className="shrink-0 text-sm text-muted-foreground group-hover:hidden group-focus-within:hidden">{relativeTime(item.opened, locale)}</span>
        )}
      </button>
      {missing && <Button size="xs" variant="ghost" className="mr-1" onClick={remove}>{ta("recent.remove")}</Button>}
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={ta("recent.menu")}
          className={cn("mr-2 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.08] hover:text-foreground data-[state=open]:flex",
            missing ? "flex" : "hidden group-hover:flex group-focus-within:flex")}
        >
          <MoreHorizontal className="size-4" strokeWidth={1.75} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem onSelect={() => change((list) => withPinned(list, item.root, !item.pinned))}>
            {item.pinned ? <PinOff /> : <Pin />} {ta(item.pinned ? "recent.unpin" : "recent.pin")}
          </DropdownMenuItem>
          {!missing && (
            <DropdownMenuItem onSelect={() => void shell.reveal(item.root)}>
              <FolderOpen /> {ta(platform === "macos" ? "recent.reveal.mac" : "recent.reveal")}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={remove}>
            <X /> {ta("recent.remove")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}


function folderOf(root: string): string {
  return root.replace(/[/]+$/u, "").split("/").pop() ?? root;
}

function parentOf(root: string): string {
  const parts = root.replace(/[/]+$/u, "").split("/");
  return parts.slice(0, -1).join("/");
}

/** The game language New project suggests for an interface language (one of the Picker's values below). */
function gameLocaleFor(locale: Locale): string {
  return locale === "ja" ? "ja-JP" : locale === "zh-CN" ? "zh-CN" : "zh-TW";
}

function relativeTime(at: number, locale: string) {
  const minutes = Math.round((Date.now() - at) / 60000);
  const format = new Intl.RelativeTimeFormat(locale, {numeric: "auto"});
  if (minutes < 60) return format.format(-minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 48) return format.format(-hours, "hour");
  return format.format(-Math.round(hours / 24), "day");
}

type CreateStep = "files" | "starter" | "opening";

/** The task key `prismatix create` runs under (lib/ship/tasks.ts). */
const createTask = "home.create";

interface CreateFailure {
  message: string;
  /** What happened to the unfinished folder. */
  note?: string;
  /** The raw output, shown on request. */
  details?: string;
}

/** Moves the folder a cancelled or failed create run made to the trash; false when that cannot be done (the folder was there before, or it could not be moved). */
async function discardCreated(processId: string | null): Promise<boolean> {
  if (!processId) return false;
  try {
    return (await project.discardCreated(processId)).removed;
  } catch {
    return false;
  }
}

function describeFailure(task: Task, t: Translate<keyof typeof common.zh>): CreateFailure {
  const output = [
    ...(task.error ? [task.error] : []),
    // A record (create runs with --json) by its words, a failure's details with it.
    ...task.lines.filter((line) => line.stream !== "studio").map((line) => (line.record
      ? [line.record.message, typeof line.record.details === "string" ? line.record.details : ""].filter(Boolean).join(": ") || line.text
      : line.text)),
  ].slice(-60).join("\n").trim();
  const noCli = /no-cli|No PrismatiX CLI/u.test(task.error ?? "");
  return {message: t(noCli ? "create.noCli" : "create.failed"), details: output || undefined};
}

function FailureNote({failure}: {failure: CreateFailure}) {
  const t = useT(common);
  return (
    <div role="alert" className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
      <p>{failure.message}</p>
      {failure.note && <p className="mt-0.5 text-sm text-danger/80">{failure.note}</p>}
      {failure.details && (
        <details className="group mt-1">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-sm text-danger/75 hover:text-danger">
            <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
            {t("create.details")}
          </summary>
          <pre className="selectable mt-1.5 max-h-40 overflow-auto font-mono text-xs whitespace-pre-wrap">{failure.details}</pre>
        </details>
      )}
    </div>
  );
}

/** A look as a small picture: its backdrop with its text box, or the engine's own plain box. */
function LookThumbnail({look}: {look: StyleId | "builtin"}) {
  if (look === "builtin") {
    return (
      <span aria-hidden className="relative block aspect-video w-full overflow-hidden rounded-[5px] bg-[linear-gradient(168deg,#1d2230_0%,#3a3550_55%,#151820_100%)]">
        <span className="absolute inset-x-[8%] bottom-[8%] h-[30%] rounded-[3px] border border-white/20 bg-black/55" />
        <span className="absolute bottom-[26%] left-[13%] h-[6%] w-[40%] rounded-full bg-white/70" />
        <span className="absolute bottom-[16%] left-[13%] h-[6%] w-[55%] rounded-full bg-white/40" />
      </span>
    );
  }
  const style = styles[look];
  const backdrop = libraryAssetUrl(`skins/${style.skin}/${style.art.backdrop.file}`);
  const box = libraryAssetUrl(`skins/${style.skin}/${style.art.window.file}`);
  return (
    <span aria-hidden className="relative block aspect-video w-full overflow-hidden rounded-[5px]" style={{background: styleInfo[look].swatch}}>
      {backdrop && <img src={backdrop} alt="" className="absolute inset-0 size-full object-cover" />}
      {box && <img src={box} alt="" className="absolute inset-x-[6%] bottom-[6%] h-[34%] w-[88%] object-fill" />}
      <span className="absolute bottom-[26%] left-[13%] h-[6%] w-[40%] rounded-full" style={{background: style.ink, opacity: 0.75}} />
      <span className="absolute bottom-[16%] left-[13%] h-[6%] w-[55%] rounded-full" style={{background: style.muted, opacity: 0.6}} />
    </span>
  );
}

/**
 * A starting point as a small picture, drawn from the starter's own CC0 art
 * (the street, Shirone and Koharu) with what sets it apart: a caption over
 * the scene, two choices, a choice still locked, a page of text.
 */
function TemplateThumbnail({id}: {id: TemplateId | "starter"}) {
  const street = libraryAssetUrl("backgrounds/street.jpg");
  const shirone = libraryAssetUrl("characters/shirone.png");
  const koharu = libraryAssetUrl("characters/koharu.png");
  const figure = (src: string | undefined, left: string, height = "92%") =>
    src && <img src={src} alt="" className="absolute bottom-0 object-contain" style={{left, height}} />;
  const line = (bottom: string, width: string, opacity = 0.7) =>
    <span className="absolute left-[12%] h-[5%] rounded-full bg-white" style={{bottom, width, opacity}} />;
  return (
    <span aria-hidden className="relative block aspect-video w-full overflow-hidden rounded-[5px] bg-[#1a1f2a]">
      {street && <img src={street} alt="" className={cn("absolute inset-0 size-full object-cover", id === "kinetic" && "scale-[1.35] origin-[72%_50%]", id === "mystery" && "brightness-[0.55] saturate-[0.6]")} />}
      {id === "starter" && <>{figure(shirone, "14%")}{figure(koharu, "54%")}<span className="absolute inset-x-[6%] bottom-[6%] h-[26%] rounded-[3px] border border-white/20 bg-black/55" />{line("20%", "42%")}</>}
      {id === "kinetic" && <>{figure(shirone, "36%", "98%")}<span className="absolute inset-x-0 bottom-0 h-[34%] bg-gradient-to-t from-black/80 to-transparent" />{line("12%", "60%", 0.85)}</>}
      {id === "romance" && <>{figure(shirone, "6%")}{figure(koharu, "60%")}
        <span className="absolute top-[24%] left-1/2 h-[14%] w-[52%] -translate-x-1/2 rounded-[3px] border border-white/40 bg-black/45" />
        <span className="absolute top-[44%] left-1/2 h-[14%] w-[52%] -translate-x-1/2 rounded-[3px] border border-[#ff8fb5]/80 bg-[#ff8fb5]/30" /></>}
      {id === "mystery" && <>{figure(koharu, "58%")}
        <span className="absolute top-[22%] left-[10%] h-[14%] w-[50%] rounded-[3px] border border-white/40 bg-black/50" />
        <span className="absolute top-[42%] left-[10%] h-[14%] w-[50%] rounded-[3px] border border-white/15 bg-black/40" />
        <span className="absolute top-[47%] left-[14%] h-[4%] w-[30%] rounded-full bg-white/20" /></>}
      {id === "stats" && <>{figure(koharu, "60%")}
        <span className="absolute top-[8%] left-[6%] h-[6%] w-[30%] rounded-full bg-white/70" />
        <span className="absolute top-[20%] left-[6%] h-[5%] w-[40%] rounded-full bg-black/50"><span className="block h-full w-[60%] rounded-full bg-[#f5c24b]" /></span>
        <span className="absolute top-[30%] left-[6%] h-[5%] w-[40%] rounded-full bg-black/50"><span className="block h-full w-[35%] rounded-full bg-[#f5c24b]" /></span></>}
      {id === "nvl" && <><span className="absolute inset-[7%] rounded-[3px] bg-black/70" />
        {["78%", "70%", "62%", "48%", "40%"].map((bottom, index) => <span key={bottom} className="absolute left-[14%] h-[4%] rounded-full bg-white/70" style={{bottom, width: ["68%", "60%", "64%", "56%", "40%"][index]}} />)}</>}
    </span>
  );
}

/** One line under the location when a cloud drive syncs it (or synced Documents moved it), with why behind the mark. */
function SyncNotice({notice}: {notice: {moved: boolean; provider: SyncProvider} | null}) {
  const t = useT(common);
  if (!notice) return null;
  const provider = t(`create.provider.${notice.provider}`);
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
      <span className="min-w-0 truncate">{notice.moved ? t("create.movedLocal", {provider}) : t("create.syncedFolder", {provider})}</span>
      <InfoTip label={t("create.location")} className="shrink-0">{t("create.syncedWhy")}</InfoTip>
    </p>
  );
}

/** "2/4": the step running among those this project takes. */
function stepNumber(step: CreateStep | null, phase: CreatePhase, withStarter: boolean): string {
  const steps = createSteps(withStarter);
  const current = step === "files" ? phase : step === "starter" ? "starter" : "opening";
  return `${steps.indexOf(current) + 1}/${steps.length}`;
}

function CreateDialog({open, onOpenChange, defaultLocation, firstProject}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  defaultLocation: ProjectLocation;
  /** No project yet: the sample story starts on (lib/project/create-flow.ts). */
  firstProject: boolean;
}) {
  const t = useT(common);
  const [name, setName] = useState("");
  const [location, setLocationState] = useState(defaultLocation.folder);
  // A cloud drive syncs the folder shown (the author chose it), or synced Documents moved the default here.
  const [notice, setNotice] = useState<{moved: boolean; provider: SyncProvider} | null>(null);
  const setLocation = (folder: string) => {
    setLocationState(folder);
    setNotice(null);
    void fs.cloudSync(folder).then((synced) => setNotice(synced ? {moved: false, provider: synced.provider} : null));
  };
  // The picker opens at the folder the dialog shows (or the nearest one above it that exists yet).
  const pickLocation = async () => {
    const start = await pickerStart(location, async (folder) => (await fs.stat(folder).catch(() => ({exists: false}))).exists);
    const picked = await pickFolder(t("create.location"), start);
    if (picked) setLocation(picked);
  };
  const rememberedSample = usePref("createWithSample");
  const [sample, setSample] = useState(() => sampleDefault(firstProject ? 0 : 1, rememberedSample));
  const [cast, setCast] = useState<"sample" | "placeholder">("sample");
  useEffect(() => {
    if (open) setSample(sampleDefault(firstProject ? 0 : 1, getPref("createWithSample")));
  }, [open, firstProject]);
  const [resolution, setResolution] = useState("1920x1080");
  // The game's language starts as the author's: a Japanese or Simplified Chinese interface
  // suggests a Japanese or Simplified Chinese game; otherwise Traditional Chinese, as before.
  const [locale, setLocale] = useState(() => gameLocaleFor(useLocale.getState().locale));
  // A complete screen set from the preset library, applied once the project opens.
  const [look, setLook] = useState<StyleId | "builtin">("builtin");
  // A playable starting point (lib/library/templates.ts), or the Starter.
  const [start, setStart] = useState<TemplateId | "starter">("starter");
  const template = start === "starter" ? null : start;
  const uiLocale = useLocale((state) => state.locale);
  // A first project needs a name and nothing else: the rest has defaults.
  const [more, setMore] = useState(false);
  const [step, setStep] = useState<CreateStep | null>(null);
  const [failure, setFailure] = useState<CreateFailure | null>(null);
  // A project made, whose starter step failed: what Retry and Open as it is continue with.
  const [pending, setPending] = useState<{steps: CreatedSteps; finish: () => Promise<void>} | null>(null);
  useEffect(() => {
    if (!open) setPending(null);
  }, [open]);
  const progress = useTasks((state) => state.tasks[createTask]?.progress ?? null);
  // The step `prismatix create` is on, as the bridge reports it, and since when (the install takes a while).
  // Kept once the run is over and its task cleared, until the dialog moves on to the next step.
  const reported = useTasks((state) => (state.tasks[createTask] ? createPhaseOf(state.tasks[createTask]) : null));
  const [phase, setPhase] = useState<CreatePhase>("template");
  useEffect(() => {
    if (reported) setPhase(reported);
  }, [reported]);
  const phaseAt = useTasks((state) => state.tasks[createTask]?.phase?.at ?? null);
  const now = useNow(phase === "install");
  const busy = step !== null;
  // Cancel pressed before `prismatix create` started.
  const stopped = useRef(false);

  useEffect(() => {
    setLocationState(defaultLocation.folder);
    setNotice(defaultLocation.movedFrom ? {moved: true, provider: defaultLocation.movedFrom}
      : defaultLocation.synced ? {moved: false, provider: defaultLocation.synced} : null);
  }, [defaultLocation]);
  // The project ID (saves, releases) follows the name, or is random when the name has no ASCII letters;
  // Project → General changes it later. The folder is named as the author typed it.
  const [suffix] = useState(() => randomSuffix());
  const effectiveId = projectIdFor(name, suffix);
  const folderName = folderNameFor(name, effectiveId);
  const folder = join(location, folderName);
  const lookName = (value: StyleId | "builtin") => (value === "builtin" ? t("create.look.builtin") : pick(styleInfo[value].name, uiLocale));

  const create = async () => {
    setPhase("template");
    setStep("files");
    setFailure(null);
    setPending(null);
    stopped.current = false;
    void setPref("createWithSample", sample);
    try {
      // A folder of that name already there: the next free name ("雨停之後-2") instead of failing.
      let target = folderName;
      for (let n = 2; (await fs.stat(join(location, target))).exists; n += 1) {
        if (n > 99) {
          setFailure({message: t("create.folderExists")});
          return;
        }
        target = `${folderName}-${n}`;
      }
      const id = effectiveId;
      const folder = join(location, target);
      await fs.mkdir(location);
      if (stopped.current) return;
      const [width, height] = resolution.split("x");
      // The run's process id, kept while it runs (the finished task no longer carries it).
      let processId: string | null = null;
      const unwatch = useTasks.subscribe((state) => {
        processId = state.tasks[createTask]?.processId ?? processId;
      });
      let task: Task;
      try {
        // Run as a task (not cli.exec) so Cancel can stop the process.
        task = await useTasks.getState().run(createTask,
          createArgs({id, folder: target, name, locale, width: width!, height: height!, sample: template ? false : sample, cast: template ? "sample" : cast}),
          {cwd: location},
        );
      } finally {
        unwatch();
      }
      useTasks.getState().clear(createTask);
      if (task.status !== "success") {
        // What the run made goes to the trash; when the bridge cannot do that, say the folder is still there.
        const removed = await discardCreated(processId);
        const left = !removed && (await fs.stat(folder).catch(() => ({exists: false}))).exists;
        const leftover = removed ? t("create.folderTrashed") : left ? t("create.folderLeft") : undefined;
        if (task.status === "cancelled") setFailure(leftover ? {message: t("create.cancelled"), note: leftover} : null);
        else setFailure({...describeFailure(task, t), note: leftover});
        return;
      }
      // Trusted at once (a folder this run made), then the starter content, then it opens (lib/project/create-flow.ts).
      const plan = newProjectPlan({sample, cast, look, template});
      const starter = plan.starter;
      const chosen = templateById(plan.template);
      const steps: CreatedSteps = {
        starter: starter && (async () => {
          const {addStarterContent, applyStoryTemplate} = await import("@/components/library/starter");
          await addStarterContent(folder, starter);
          // The template's story replaces the starter's opening (its art stays).
          if (chosen) await applyStoryTemplate(folder, chosen, locale);
        }),
        // The project stays closed: the dialog says what failed, with Retry and Open as it is.
        onStarterFailed: (failure) => setFailure({message: t(chosen ? "create.templateFailed" : "create.starterFailed"), details: errorText(failure)}),
        step: (next) => {
          setStep(next);
          if (next === "opening") {
            onOpenChange(false);
            // The next project starts in the same folder: remembered when it is not the default one (lib/project/location-rule.ts).
            void setPref("lastProjectLocation", defaultLocation.standard ? rememberedLocation(location, defaultLocation.standard) : location);
          }
        },
        open: () => openProject(folder),
      };
      const finish = async () => {
        // The library's catalog is large and only needed here: loaded on demand.
        const set = plan.look ? (await import("@/lib/library/catalog")).findItem(`set-${plan.look}`) : undefined;
        if (set) {
          const {addLibraryItem} = await import("@/components/library/apply");
          await addLibraryItem(set, {starter: true});
          // The stats template puts its date, meters and menu buttons on the look's HUD (lib/library/stats-template.ts).
          if (chosen?.id === "stats") {
            await useProject.getState().saveAll();
            const {applyStatsLook} = await import("@/components/library/starter");
            await applyStatsLook(folder, locale);
          }
        }
        // Asked for from the Help menu: the Story tutorial starts in the new project.
        if (useHomeRequests.getState().tutorialAfterCreate) {
          useHomeRequests.setState({tutorialAfterCreate: false});
          const {useTutorial} = await import("@/lib/story/tutorial/store");
          useTutorial.getState().show();
        }
      };
      const outcome = await finishCreated({processId, folder, ...steps});
      if (outcome === "starterFailed") {
        setPending({steps, finish});
        return;
      }
      await finish();
    } catch (error) {
      setFailure({message: t("create.failed"), details: (error as Error).message});
    } finally {
      setStep(null);
    }
  };

  // After a starter that failed: run it again, or open the project as it is.
  const resume = async (withStarter: boolean) => {
    if (!pending) return;
    setFailure(null);
    setStep("starter");
    try {
      const outcome = await continueCreated({...pending.steps, starter: withStarter ? pending.steps.starter : null});
      if (outcome === "opened") {
        setPending(null);
        await pending.finish();
      }
    } catch (error) {
      setFailure({message: t("create.failed"), details: (error as Error).message});
    } finally {
      setStep(null);
    }
  };

  const cancel = () => {
    if (step === "files") {
      stopped.current = true;
      void useTasks.getState().cancel(createTask);
    }
    else if (!busy) onOpenChange(false);
  };

  const looks: (StyleId | "builtin")[] = ["builtin", ...styleIds];
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      {/* On a small window the fields scroll and the buttons stay in view. */}
      <DialogContent className="glass-strong flex max-w-2xl flex-col sm:max-w-2xl gap-3 overflow-hidden border-white/10 bg-popover p-5">
        <DialogHeader>
          <DialogTitle>{t("create.title")}</DialogTitle>
          <DialogDescription className="sr-only">{t("home.newHint")}</DialogDescription>
        </DialogHeader>
        <form
          id="create-project"
          className="-mx-1 min-h-0 flex-1 space-y-3 overflow-y-auto px-1 py-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && effectiveId) void create();
          }}
          // The fields blur on Enter, which swallows the form's own submit; the field commits first,
          // then the form submits with that value (never the one it had before).
          onKeyDown={(event) => {
            if (event.key !== "Enter" || isImeKey(event) || (event.target as HTMLElement).tagName !== "INPUT") return;
            event.preventDefault();
            submitAfterCommit(event.target as HTMLInputElement, event.currentTarget);
          }}
        >
          <Field label={t("create.name")} className="grid-cols-[7.5rem_minmax(0,1fr)]">
            <TextInput value={name} live autoFocus placeholder={t("create.namePlaceholder")} onCommit={setName} />
          </Field>
          <Field label={t("create.start")} hint={t("create.start.hint")} className="grid-cols-[7.5rem_minmax(0,1fr)] items-start">
            <div className="space-y-1.5">
              <div role="radiogroup" aria-label={t("create.start")} className="grid grid-cols-5 gap-1.5">
                {(["starter", ...storyTemplates.map((entry) => entry.id)] as const).map((value) => {
                  const entry = templateById(value);
                  const label = entry ? entry.name[templateColumn(uiLocale)] : t("create.start.starter");
                  const about = entry ? entry.about[templateColumn(uiLocale)] : t("create.start.starterAbout");
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={start === value}
                      title={about}
                      onClick={() => setStart(value)}
                      className={cn(
                        "min-w-0 rounded-lg border p-1 text-left transition-colors",
                        start === value ? "border-blue bg-blue/10 shadow-[0_0_0_1px_var(--blue)]" : "border-edge-strong bg-surface hover:border-edge-hover hover:bg-surface-3",
                      )}
                    >
                      <TemplateThumbnail id={value} />
                      {/* Words are not split where a language puts no space (キネティック|ノベル breaks only where the name allows). */}
                      <span className={cn("mt-1 line-clamp-2 block px-0.5 text-center text-sm leading-tight [overflow-wrap:anywhere] [word-break:keep-all]", start === value ? "text-foreground" : "text-muted-foreground")}>{label}</span>
                    </button>
                  );
                })}
              </div>
              {/* What the chosen one is, in one line. */}
              <p className="text-sm text-muted-foreground">{template ? templateById(template)!.about[templateColumn(uiLocale)] : t("create.start.starterAbout")}</p>
            </div>
          </Field>
          <Field label={t("create.look")} hint={t("create.look.hint")} className="grid-cols-[7.5rem_minmax(0,1fr)] items-start">
            <div role="radiogroup" aria-label={t("create.look")} className="grid grid-cols-4 gap-2">
              {looks.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={look === value}
                  onClick={() => setLook(value)}
                  className={cn(
                    "rounded-lg border p-1 text-left transition-colors",
                    look === value ? "border-blue bg-blue/10 shadow-[0_0_0_1px_var(--blue)]" : "border-edge-strong bg-surface hover:border-edge-hover hover:bg-surface-3",
                  )}
                >
                  <LookThumbnail look={value} />
                  <span className={cn("mt-1 block truncate px-0.5 text-center text-sm", look === value ? "text-foreground" : "text-muted-foreground")}>{lookName(value)}</span>
                </button>
              ))}
            </div>
          </Field>
          {!template && <Field label={t("create.sample")} hint={t("create.sampleHint")} className="grid-cols-[minmax(0,1fr)_auto]">
            <SwitchInput value={sample} onCommit={setSample} />
          </Field>}
          {!template && <Field label={t("create.cast")} hint={t("create.castHint")} className="grid-cols-[minmax(0,1fr)_auto]">
            <Segmented
              size="xs"
              value={cast}
              onChange={(value) => setCast(value === "placeholder" ? "placeholder" : "sample")}
              options={[{value: "sample", label: t("create.cast.sample")}, {value: "placeholder", label: t("create.cast.placeholder")}]}
            />
          </Field>}
          {/* Where it goes: one short line, the full path on hover, and a way to change it. */}
          <p className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
            <span className="min-w-0 truncate" title={folder}>{t("create.savedAt", {folder: middleTruncate(folder, 44)})}</span>
            <button
              type="button"
              className="shrink-0 text-blue hover:underline"
              onClick={async () => {
                if (isTauri()) await pickLocation();
                else setMore(true);
              }}
            >
              {t("create.change")}
            </button>
          </p>
          <SyncNotice notice={notice} />
          <button
            type="button"
            onClick={() => setMore((value) => !value)}
            aria-expanded={more}
            className="-ml-1.5 flex h-7 items-center gap-1 rounded-md px-1.5 text-sm text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
          >
            <ChevronRight className={cn("size-3.5 transition-transform duration-150", more && "rotate-90")} strokeWidth={1.75} />
            {t("create.more")}
          </button>
          {more && (
            <div className="space-y-3 border-l border-edge pl-3">
              <Field label={t("create.resolution")} className="grid-cols-[7rem_minmax(0,1fr)]">
                <Segmented
                  value={resolution}
                  onChange={setResolution}
                  options={[{value: "1280x720", label: "1280×720"}, {value: "1920x1080", label: "1920×1080"}, {value: "2560x1440", label: "2560×1440"}]}
                />
              </Field>
              <Field label={t("create.locale")} className="grid-cols-[7rem_minmax(0,1fr)]">
                <Picker
                  value={locale}
                  onCommit={(value) => value && setLocale(value)}
                  options={[
                    {value: "zh-TW", label: "繁體中文", detail: "zh-TW"},
                    {value: "ja-JP", label: "日本語", detail: "ja-JP"},
                    {value: "en-US", label: "English", detail: "en-US"},
                    {value: "zh-CN", label: "简体中文", detail: "zh-CN"},
                    {value: "ko-KR", label: "한국어", detail: "ko-KR"},
                  ]}
                />
              </Field>
              <Field label={t("create.location")} className="grid-cols-[7rem_minmax(0,1fr)] items-start">
                <div className="space-y-1">
                  <div className="flex gap-1.5">
                    <TextInput value={location} mono live onCommit={setLocation} />
                    {isTauri() && (
                      <Button variant="secondary" size="sm" className="h-7" onClick={() => void pickLocation()}>
                        {t("create.choose")}
                      </Button>
                    )}
                  </div>
                </div>
              </Field>
            </div>
          )}
          {failure && !busy && <FailureNote failure={failure} />}
        </form>
        <DialogFooter className="items-center">
          {busy && (
            <p role="status" className="mr-auto flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-3.5 shrink-0 animate-spin" />
              {/* Which step of the few it takes, and what it is doing now (copying the starter, installing the engine packages…). */}
              <span className="shrink-0 tabular-nums text-faint-foreground">
                {stepNumber(step, phase, newProjectPlan({sample, cast, look, template}).starter !== null)}
              </span>
              <span className="truncate">{t(step === "files" ? `create.step.${phase}` : `create.step.${step}`)}</span>
              {/* The install is the long part (half a minute or more on a hard disk): how long it has run. */}
              {step === "files" && phase === "install" && phaseAt !== null && now - phaseAt >= 2000 ? (
                <span className="shrink-0 tabular-nums text-faint-foreground">{t("create.elapsed", {seconds: Math.floor((now - phaseAt) / 1000)})}</span>
              ) : null}
              {step === "files" && progress?.total ? (
                <span className="font-mono text-xs tabular-nums text-faint-foreground">{Math.min(100, Math.round(((progress.current ?? 0) / progress.total) * 100))}%</span>
              ) : null}
            </p>
          )}
          <Button variant="ghost" onClick={cancel} disabled={busy && step !== "files"}>{t("action.cancel")}</Button>
          {pending && !busy ? (
            <>
              <Button variant="secondary" onClick={() => void resume(false)}>{t("create.openAsIs")}</Button>
              <Button onClick={() => void resume(true)}><RotateCw /> {t("create.retry")}</Button>
            </>
          ) : (
            <Button type="submit" form="create-project" disabled={busy || !effectiveId}>
              <Plus /> {t("action.create")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Home() {
  const t = useT(common);
  const ta = useT(appBasics);
  // null until the settings are read, so the layout does not jump.
  const [recent, setRecent] = useState<RecentProject[] | null>(null);
  // Recent projects whose folder is gone (moved, renamed or deleted).
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!recent) return;
    let alive = true;
    void Promise.all(recent.map(async (item) => ((await fs.stat(item.root).catch(() => ({exists: true}))).exists ? null : item.root)))
      .then((gone) => alive && setMissing(new Set(gone.filter((root): root is string => root !== null))));
    return () => {
      alive = false;
    };
  }, [recent]);
  const [engineRoot, setEngineRoot] = useState<string | null | undefined>(undefined);
  // Where new projects go: the folder chosen last while it is still usable, else the default projects folder (lib/project/location.ts).
  const [location, setLocation] = useState<ProjectLocation>({folder: "", synced: null, movedFrom: null, standard: ""});
  // The Help menu can ask for a new project (to start the tutorial in it).
  const creating = useHomeRequests((state) => state.creating);
  const setCreating = (open: boolean) => useHomeRequests.setState(open ? {creating: true} : {creating: false, tutorialAfterCreate: false});
  const [path, setPath] = useState("");
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [engineOpen, setEngineOpen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [importing, setImporting] = useState(false);
  const locale = useLocale((state) => state.locale);
  const languageName = useLanguageName();

  const home = useRef<string | null>(null);
  const readLocation = () => {
    if (home.current !== null) void defaultProjectLocation(home.current, {cloudSync: fs.cloudSync, usable: fs.usableFolder}).then(setLocation);
  };
  const readInfo = () => app.info().then((info) => {
    setEngineRoot(info.engineRoot);
    home.current = info.home;
    readLocation();
  }).catch(() => setEngineRoot(null));

  useEffect(() => {
    void app.readSettings().then((settings) => setRecent(orderRecent(recentList(settings)))).catch(() => setRecent([]));
    void readInfo();
  }, []);
  // Asked again as New project or Import opens: the remembered folder may have gone since.
  useEffect(() => {
    if (creating || importing) readLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creating, importing]);

  // A project folder (or anything in one) dropped on Home opens it.
  const [dropping, setDropping] = useState(false);
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let alive = true;
    void onFileDrop((paths) => {
      if (paths.length > 0) void openPaths(paths);
    }, setDropping).then((unlisten) => {
      if (alive) dispose = unlisten;
      else unlisten();
    });
    return () => {
      alive = false;
      dispose?.();
    };
  }, []);

  const open = async (target: string) => {
    setOpening(target);
    setError(null);
    try {
      await openProject(target);
    } catch (failure) {
      const notProject = (failure as Error).message === "not-a-project";
      // The author's language first; the system's own text is behind "Details".
      setError(notProject ? t("home.notProject") : errorText(failure));
      if (notProject) toast.error(t("home.notProject"));
      else showError(null, failure);
    } finally {
      setOpening(null);
    }
  };

  const browse = async () => {
    if (isTauri()) {
      const picked = await pickFolder(t("home.open"));
      if (picked) await open(picked);
    } else {
      setAdvanced(true);
      requestAnimationFrame(() => document.getElementById("home-path")?.focus());
    }
  };

  return (
    <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center overflow-auto px-8 pb-10">
      {/* Nothing opened yet: no empty list, just the two ways in. */}
      <div className={cn("grid w-full gap-12", recent?.length === 0 ? "max-w-[26.25rem]" : "max-w-[55rem] grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
        <div className="flex flex-col justify-center">
          <PrismMark className="mb-6 size-10" />
          <h1 className="text-3xl leading-tight font-semibold tracking-[-0.02em] text-foreground">{t("home.title")}</h1>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">{t("home.subtitle")}</p>
          <div className="mt-8 space-y-2">
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="group flex w-full items-center gap-3 rounded-lg bg-primary px-4 py-3 text-left text-primary-foreground transition-colors hover:bg-[#d6d6d6]"
            >
              <Plus className="size-4.5 shrink-0" strokeWidth={2} />
              <span className="flex-1">
                <span className="block text-sm font-semibold tracking-[-0.01em]">{t("home.new")}</span>
                <span className="block text-sm text-black/60">{t("home.newHint")}</span>
              </span>
              <ArrowRight className="size-4 opacity-50 transition-transform group-hover:translate-x-0.5" />
            </button>
            <button
              type="button"
              onClick={() => void browse()}
              className="card group flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left transition-colors hover:border-edge-hover hover:bg-surface-3"
            >
              <FolderOpen className="size-4.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              <span className="flex-1">
                <span className="block text-sm font-semibold tracking-[-0.01em] text-foreground">{t("home.open")}</span>
                <span className="block text-sm text-muted-foreground">{t("home.openHint")}</span>
              </span>
            </button>
            {error && <p className="text-sm text-danger">{error}</p>}
          </div>
          {/* The expert ways in (a typed path, where the engine is) wait behind Advanced; a missing engine shows at once. */}
          <div className="mt-8 flex min-w-0 items-center gap-1 text-sm">
            {engineRoot === null ? (
              <button
                type="button"
                onClick={() => setEngineOpen(true)}
                className="-ml-1.5 flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-warning transition-colors hover:bg-white/[0.05]"
              >
                <Settings2 className="size-3.5 shrink-0" strokeWidth={1.75} />
                <span className="truncate">{t("home.engineMissing")}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAdvanced((value) => !value)}
                aria-expanded={advanced}
                className="-ml-1.5 flex items-center gap-1 rounded-md px-1.5 py-1 text-muted-foreground transition-colors hover:bg-white/[0.05] hover:text-foreground"
              >
                <ChevronRight className={cn("size-3.5 transition-transform duration-150", advanced && "rotate-90")} strokeWidth={1.75} />
                {t("home.advanced")}
              </button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={`${t("action.language")}: ${languageName}`}
                className="ml-auto flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-muted-foreground transition-colors hover:bg-white/[0.05] hover:text-foreground"
              >
                <Languages className="size-3.5" strokeWidth={1.75} />
                {languageName}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-36">
                <LanguageItems />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {advanced && (
            <div className="mt-2 space-y-2 border-l border-edge pl-3">
              {!isTauri() && (
              <form
                className="flex gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (path.trim()) void open(path.trim().replaceAll("\\", "/"));
                }}
              >
                <input
                  id="home-path"
                  value={path}
                  onChange={(event) => setPath(event.target.value)}
                  placeholder={t("home.pathPlaceholder")}
                  aria-label={t("home.pathLabel")}
                  className={cn(inputClass, "h-8 font-mono")}
                />
                <Button type="submit" variant="secondary" size="sm" className="h-8">{t("action.open")}</Button>
              </form>
              )}
              <button
                type="button"
                onClick={() => setImporting(true)}
                className="-ml-1.5 flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-sm text-muted-foreground transition-colors hover:bg-white/[0.05] hover:text-foreground"
              >
                <FileInput className="size-3.5 shrink-0" strokeWidth={1.75} />
                <span className="truncate">{t("home.import")}</span>
              </button>
              <button
                type="button"
                onClick={() => setEngineOpen(true)}
                title={engineRoot ? t("home.engine", {path: engineRoot}) : undefined}
                className="-ml-1.5 flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-sm text-muted-foreground transition-colors hover:bg-white/[0.05] hover:text-foreground"
              >
                <Settings2 className="size-3.5 shrink-0" strokeWidth={1.75} />
                <span className="truncate">{t("home.engineSettings")}</span>
              </button>
            </div>
          )}
        </div>

        {recent?.length !== 0 && <Card className="min-h-[26.25rem] rounded-xl">
          <CardHeader icon={Clock} title={t("home.recent")} meta={recent ? <Pill>{recent.length}</Pill> : undefined} />
          <div className="flex-1 divide-y divide-edge overflow-y-auto">
            {(recent ?? []).map((item) => (
              <RecentRow
                key={item.root}
                item={item}
                missing={missing.has(item.root)}
                opening={opening === item.root}
                locale={locale}
                onOpen={() => void open(item.root)}
                onChange={(next) => setRecent(next)}
              />
            ))}
          </div>
        </Card>}
      </div>
      {dropping && (
        <div className="pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-xl border-2 border-dashed border-blue/60 bg-blue/[0.06]">
          <span className="glass-strong flex items-center gap-2 rounded-md border border-white/10 px-3 py-2 text-sm text-foreground">
            <FolderOpen className="size-4" strokeWidth={1.75} /> {ta("open.dropHere")}
          </span>
        </div>
      )}
      <CreateDialog open={creating} onOpenChange={setCreating} defaultLocation={location} firstProject={recent !== null && recent.length === 0} />
      <ImportDialog open={importing} onOpenChange={setImporting} defaultLocation={location.folder} standard={location.standard} />
      <EngineDialog open={engineOpen} onOpenChange={setEngineOpen} found={engineRoot ?? null} onSaved={() => void readInfo()} />
    </div>
  );
}

