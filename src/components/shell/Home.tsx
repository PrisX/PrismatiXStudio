import {useEffect, useRef, useState} from "react";
import {ArrowRight, ChevronRight, Clock, FolderOpen, Languages, Loader2, Plus, Settings2} from "lucide-react";
import {toast} from "sonner";
import {cn, isImeKey} from "@/lib/utils";
import {useLocale, useT, type Translate} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {project as projectMessages} from "@/lib/i18n/messages/project";
import {app, fs, project} from "@/lib/host/bridge";
import {isTauri, pickFolder} from "@/lib/host/native";
import {useProject, join} from "@/lib/project/store";
import {readPreferences, writePreferences} from "@/lib/project-settings/preferences";
import {SettingsUnreadableError} from "@/lib/settings";
import {useTasks, type Task} from "@/lib/ship/tasks";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, inputClass, Picker, SwitchInput, TextInput} from "@/components/studio/fields";
import {Card, CardHeader, Pill, Segmented} from "@/components/studio/primitives";
import {PrismMark} from "./TitleBar";
import {library} from "@/lib/i18n/messages/library";
import {styleIds, styleInfo, type StyleId} from "@/lib/library/styles";

interface Recent {
  root: string;
  name: string;
  opened: number;
}

function slug(value: string) {
  return value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 64) || "my-game";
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

/** Moves the folder a cancelled or failed create run made to the trash; false when that cannot be done (older bridge, folder there before). */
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
    ...task.lines.filter((line) => line.stream !== "studio").map((line) => line.record?.message ?? line.text),
  ].slice(-60).join("\n").trim();
  const noCli = /no-cli|No PrismatiX CLI/u.test(task.error ?? "");
  return {message: t(noCli ? "create.noCli" : "create.failed"), details: output || undefined};
}

function FailureNote({failure}: {failure: CreateFailure}) {
  const t = useT(common);
  return (
    <div role="alert" className="rounded-md bg-danger/10 px-3 py-2 text-xs text-danger">
      <p>{failure.message}</p>
      {failure.note && <p className="mt-0.5 text-2xs text-danger/80">{failure.note}</p>}
      {failure.details && (
        <details className="group mt-1">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-2xs text-danger/75 hover:text-danger">
            <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
            {t("create.details")}
          </summary>
          <pre className="selectable mt-1.5 max-h-40 overflow-auto font-mono text-2xs whitespace-pre-wrap">{failure.details}</pre>
        </details>
      )}
    </div>
  );
}

function CreateDialog({open, onOpenChange, defaultLocation}: {open: boolean; onOpenChange(open: boolean): void; defaultLocation: string}) {
  const t = useT(common);
  const openProject = useProject((state) => state.open);
  const [name, setName] = useState("");
  const [id, setId] = useState("");
  const [idTouched, setIdTouched] = useState(false);
  const [location, setLocation] = useState(defaultLocation);
  const [template, setTemplate] = useState<"minimal" | "adv">("adv");
  // New projects start empty; the sample story with its character and art is opt-in.
  const [sample, setSample] = useState(false);
  const [resolution, setResolution] = useState("1920x1080");
  const [locale, setLocale] = useState("zh-TW");
  // A complete screen set from the preset library, applied once the project opens.
  const [look, setLook] = useState<StyleId | "builtin">("builtin");
  const tl = useT(library);
  const english = useLocale((state) => state.locale) === "en";
  // A first project needs a name and nothing else: the rest has defaults.
  const [more, setMore] = useState(false);
  const [step, setStep] = useState<CreateStep | null>(null);
  const [failure, setFailure] = useState<CreateFailure | null>(null);
  const progress = useTasks((state) => state.tasks[createTask]?.progress ?? null);
  const busy = step !== null;
  // Cancel pressed before `prismatix create` started.
  const stopped = useRef(false);

  useEffect(() => setLocation(defaultLocation), [defaultLocation]);
  const effectiveId = idTouched ? id : slug(name);
  const folder = join(location, effectiveId);

  const create = async () => {
    setStep("files");
    setFailure(null);
    stopped.current = false;
    try {
      const exists = await fs.stat(folder);
      if (exists.exists) {
        setFailure({message: t("create.folderExists")});
        return;
      }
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
          // A library look brings its own HUD and menus, so the stock copies are not made.
          ["create", effectiveId, "--name", name || effectiveId, "--id", effectiveId, "--locale", locale, "--width", width!, "--height", height!,
            "--template", look === "builtin" ? template : "minimal", ...(sample ? [] : ["--empty"])],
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
      // An empty project still opens on a background with two characters (the sample brings its own).
      if (!sample) {
        setStep("starter");
        const {addStarterContent} = await import("@/components/library/starter");
        await addStarterContent(folder, {titleBackdrop: look === "builtin"})
          .catch((failure: unknown) => toast.error(t("create.starterFailed", {message: (failure as Error).message})));
      }
      setStep("opening");
      onOpenChange(false);
      await openProject(folder);
      // The library's catalog is large and only needed here: loaded on demand.
      const set = look === "builtin" ? undefined : (await import("@/lib/library/catalog")).findItem(`set-${look}`);
      if (set) {
        const {addLibraryItem} = await import("@/components/library/apply");
        await addLibraryItem(set);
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

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="glass-strong max-w-lg border-white/10 bg-popover">
        <DialogHeader>
          <DialogTitle>{t("create.title")}</DialogTitle>
          <DialogDescription>{t("home.newHint")}</DialogDescription>
        </DialogHeader>
        <form
          id="create-project"
          className="space-y-3 py-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && effectiveId) void create();
          }}
          // The fields blur on Enter, which swallows the form's own submit.
          onKeyDown={(event) => {
            if (event.key === "Enter" && !isImeKey(event) && (event.target as HTMLElement).tagName === "INPUT") event.currentTarget.requestSubmit();
          }}
        >
          <Field label={t("create.name")} hint={<span className="font-mono break-all">{folder}</span>}>
            <TextInput value={name} live autoFocus placeholder={t("create.namePlaceholder")} onCommit={setName} />
          </Field>
          <button
            type="button"
            onClick={() => setMore((value) => !value)}
            aria-expanded={more}
            className="flex items-center gap-1 rounded px-1 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronRight className={cn("size-3.5 transition-transform duration-150", more && "rotate-90")} strokeWidth={1.75} />
            {t("create.more")}
          </button>
          {more && (
            <div className="space-y-3 border-l border-edge pl-3">
            <Field label={t("create.id")} hint={t("create.idHint")}>
              <TextInput value={effectiveId} live mono onCommit={(value) => {
                setIdTouched(true);
                setId(slug(value));
              }} />
            </Field>
            <Field label={t("create.location")} hint={<span className="font-mono">{folder}</span>}>
              <div className="flex gap-1.5">
                <TextInput value={location} mono onCommit={setLocation} />
                {isTauri() && (
                  <Button variant="secondary" size="sm" className="h-7" onClick={async () => {
                    const picked = await pickFolder(t("create.location"));
                    if (picked) setLocation(picked);
                  }}>
                    {t("create.choose")}
                  </Button>
                )}
              </div>
            </Field>
            <Field label={tl("home.look")} hint={tl("home.look.hint")} stacked>
              <Segmented<StyleId | "builtin">
                value={look}
                onChange={setLook}
                options={[
                  {value: "builtin", label: tl("home.look.default")},
                  ...styleIds.map((id) => ({value: id, label: (
                    <><span className="size-2 rounded-full border border-white/25" style={{background: styleInfo[id].swatch}} />{english ? styleInfo[id].name.en : styleInfo[id].name.zh}</>
                  )})),
                ]}
              />
            </Field>
            <Field label={t("create.template")} stacked className={cn(look !== "builtin" && "pointer-events-none opacity-40")}>
              <div className="grid grid-cols-2 gap-2">
                {(["minimal", "adv"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setTemplate(value)}
                    className={cn(
                      "rounded-lg border px-3 py-2.5 text-left transition-colors",
                      template === value ? "border-blue bg-blue/10 shadow-[0_0_0_1px_var(--blue)]" : "border-edge-strong bg-surface hover:border-edge-hover hover:bg-surface-3",
                    )}
                  >
                    <span className="block text-xs font-medium text-foreground">{t(`create.template.${value}`)}</span>
                    <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">{t(`create.template.${value}.hint`)}</span>
                  </button>
                ))}
              </div>
            </Field>
            <Field label={t("create.sample")} hint={t("create.sampleHint")}>
              <SwitchInput value={sample} onCommit={setSample} />
            </Field>
            <Field label={t("create.resolution")}>
              <Segmented
                value={resolution}
                onChange={setResolution}
                options={[{value: "1280x720", label: "1280×720"}, {value: "1920x1080", label: "1920×1080"}, {value: "2560x1440", label: "2560×1440"}]}
              />
            </Field>
            <Field label={t("create.locale")}>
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
            </div>
          )}
          {failure && !busy && <FailureNote failure={failure} />}
        </form>
        <DialogFooter className="items-center">
          {busy && (
            <p role="status" className="mr-auto flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 shrink-0 animate-spin" />
              <span className="truncate">{t(`create.step.${step}`)}</span>
              {step === "files" && progress?.total ? (
                <span className="font-mono text-2xs tabular-nums text-faint-foreground">{Math.min(100, Math.round(((progress.current ?? 0) / progress.total) * 100))}%</span>
              ) : null}
            </p>
          )}
          <Button variant="ghost" onClick={cancel} disabled={busy && step !== "files"}>{t("action.cancel")}</Button>
          <Button type="submit" form="create-project" disabled={busy || !effectiveId}>
            <Plus /> {t("action.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Home() {
  const t = useT(common);
  const openProject = useProject((state) => state.open);
  // null until the settings are read, so the layout does not jump.
  const [recent, setRecent] = useState<Recent[] | null>(null);
  const [engineRoot, setEngineRoot] = useState<string | null | undefined>(undefined);
  const [home, setHome] = useState("");
  const [creating, setCreating] = useState(false);
  const [path, setPath] = useState("");
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [engineOpen, setEngineOpen] = useState(false);
  const {locale, setLocale} = useLocale();

  const readInfo = () => app.info().then((info) => {
    setEngineRoot(info.engineRoot);
    setHome(info.home);
  }).catch(() => setEngineRoot(null));

  useEffect(() => {
    void app.readSettings().then((settings) => setRecent((settings.recentProjects as Recent[] | undefined) ?? [])).catch(() => setRecent([]));
    void readInfo();
  }, []);

  const open = async (target: string) => {
    setOpening(target);
    setError(null);
    try {
      await openProject(target);
    } catch (failure) {
      const message = (failure as Error).message;
      setError(message === "not-a-project" ? t("home.notProject") : message);
      toast.error(message === "not-a-project" ? t("home.notProject") : message);
    } finally {
      setOpening(null);
    }
  };

  const browse = async () => {
    if (isTauri()) {
      const picked = await pickFolder(t("home.open"));
      if (picked) await open(picked);
    } else document.getElementById("home-path")?.focus();
  };

  return (
    <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center overflow-auto px-8 pb-10">
      {/* Nothing opened yet: no empty list, just the two ways in. */}
      <div className={cn("grid w-full gap-12", recent?.length === 0 ? "max-w-[420px]" : "max-w-[880px] grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
        <div className="flex flex-col justify-center">
          <PrismMark className="mb-6 size-10" />
          <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.02em] text-foreground">{t("home.title")}</h1>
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
                <span className="block text-xs text-black/60">{t("home.newHint")}</span>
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
                <span className="block text-xs text-muted-foreground">{t("home.openHint")}</span>
              </span>
            </button>
            {!isTauri() && (
              <form
                className="flex gap-1.5 pt-1"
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
            {error && <p className="text-xs text-danger">{error}</p>}
          </div>
          <div className="mt-8 flex min-w-0 items-center gap-1 text-2xs">
            <button
              type="button"
              onClick={() => setEngineOpen(true)}
              title={t("home.engineSettings")}
              className={cn(
                "flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 -ml-1.5 transition-colors hover:bg-white/[0.05]",
                engineRoot === null ? "text-warning hover:text-warning" : "text-faint-foreground hover:text-muted-foreground",
              )}
            >
              <Settings2 className="size-3 shrink-0" strokeWidth={1.75} />
              <span className="truncate font-mono">
                {engineRoot === undefined ? t("home.engineSettings") : engineRoot ? t("home.engine", {path: engineRoot}) : t("home.engineMissing")}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setLocale(locale === "en" ? "zh-TW" : "en")}
              title={t("action.switchLanguage")}
              className="ml-auto flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-faint-foreground transition-colors hover:bg-white/[0.05] hover:text-muted-foreground"
            >
              <Languages className="size-3" strokeWidth={1.75} />
              {locale === "en" ? "繁體中文" : "English"}
            </button>
          </div>
        </div>

        {recent?.length !== 0 && <Card className="min-h-[420px] rounded-xl">
          <CardHeader icon={Clock} title={t("home.recent")} meta={recent ? <Pill>{recent.length}</Pill> : undefined} />
          <div className="flex-1 divide-y divide-edge overflow-y-auto">
            {(recent ?? []).map((item) => (
              <button
                key={item.root}
                type="button"
                onClick={() => void open(item.root)}
                className="group flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-white/[0.04]"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-edge-strong bg-surface-3 text-xs font-semibold text-foreground">
                  {item.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-foreground">{item.name}</span>
                  <span className="block truncate font-mono text-2xs text-faint-foreground">{item.root}</span>
                </span>
                {opening === item.root ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : (
                  <span className="text-2xs text-faint-foreground">{relativeTime(item.opened, locale)}</span>
                )}
              </button>
            ))}
          </div>
        </Card>}
      </div>
      <CreateDialog open={creating} onOpenChange={setCreating} defaultLocation={home ? `${home}/Documents/PrismatiX` : ""} />
      <EngineDialog open={engineOpen} onOpenChange={setEngineOpen} found={engineRoot ?? null} onSaved={() => void readInfo()} />
    </div>
  );
}

/** Where the engine is, settable before any project is open (Preferences holds the same setting). */
function EngineDialog({open, onOpenChange, found, onSaved}: {open: boolean; onOpenChange(open: boolean): void; found: string | null; onSaved(): void}) {
  const t = useT(common);
  const tp = useT(projectMessages);
  const [value, setValue] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (open) void readPreferences().then((prefs) => setValue(prefs.engineRoot ?? ""));
  }, [open]);

  const save = async (engineRoot: string) => {
    setValue(engineRoot);
    try {
      await writePreferences({engineRoot: engineRoot || null});
      toast.success(tp("prefs.saved"));
      onSaved();
    } catch (error) {
      toast.error(error instanceof SettingsUnreadableError ? t("settings.unreadable") : tp("prefs.saveFailed", {message: (error as Error).message}));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-lg border-white/10 bg-popover">
        <DialogHeader>
          <DialogTitle>{t("home.engineSettings")}</DialogTitle>
          <DialogDescription>{tp("prefs.engineRoot.hint")}</DialogDescription>
        </DialogHeader>
        <Field
          label={tp("prefs.engineRoot")}
          stacked
          hint={<span className="font-mono break-all">{found ? t("home.engine", {path: found}) : t("home.engineMissing")}</span>}
        >
          <div className="flex gap-1.5">
            <TextInput value={value} mono placeholder={tp("prefs.engineRoot.auto")} onCommit={(next) => void save(next.trim())} />
            {isTauri() && (
              <Button variant="secondary" size="sm" className="h-7" onClick={async () => {
                const picked = await pickFolder(tp("prefs.engineRoot"));
                if (picked) await save(picked);
              }}>
                {tp("prefs.choose")}
              </Button>
            )}
          </div>
        </Field>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>{t("action.done")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
