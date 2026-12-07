import {useEffect, useMemo, useState} from "react";
import {ArrowRight, ChevronRight, FolderOpen, Loader2} from "lucide-react";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {errorText, showError} from "@/components/studio/error-toast";
import {fs} from "@/lib/host/bridge";
import {isTauri, pickFolder} from "@/lib/host/native";
import {join} from "@/lib/project/store";
import {openProject} from "@/lib/project/leave";
import {revealWhenOpened} from "@/lib/story/reveal-on-open";
import {useNav} from "@/lib/nav";
import {setPref} from "@/lib/prefs";
import {rememberedLocation} from "@/lib/project/location-rule";
import {createArgs, folderNameFor, projectIdFor} from "@/lib/project/create-flow";
import {findImported, importArgs, importFormatOf, readImportReport, reportReason, type ImportFormat, type ImportReport, type ReportGroup, type ReportItem} from "@/lib/project/import-flow";
import {useTasks} from "@/lib/ship/tasks";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, inputClass, TextInput} from "@/components/studio/fields";
import {cn} from "@/lib/utils";

// Home → Import a Ren'Py / KiriKiri project: pick the game's folder, the CLI
// importer converts it into a new project, the report lists what needs a look
// (grouped, each item leading to its line), then the project opens through the
// usual question about running its code, asked once when it opens.

type Step = "pick" | "running" | "report";

const groups: ReportGroup[] = ["untranslated", "approximated", "unsupported", "missingAssets"];

export function ImportDialog({open, onOpenChange, defaultLocation, standard}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** Where new projects go (Home, lib/project/location.ts): the folder chosen last while it is usable, else the default one. */
  defaultLocation: string;
  /** The default projects folder: choosing it remembers nothing. */
  standard: string;
}) {
  const t = useT(common);
  const [source, setSource] = useState("");
  const [format, setFormat] = useState<ImportFormat | null>(null);
  const [checked, setChecked] = useState(false);
  const [name, setName] = useState("");
  const [location, setLocation] = useState(defaultLocation);
  const [step, setStep] = useState<Step>("pick");
  const [folder, setFolder] = useState("");
  const [report, setReport] = useState<ImportReport | null>(null);
  const [stories, setStories] = useState<Map<string, string>>(new Map());
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep("pick");
    setReport(null);
    setFailure(null);
    setLocation(defaultLocation);
  }, [open, defaultLocation]);

  // Which importer the folder needs, read from its scripts.
  useEffect(() => {
    const folderPath = source.trim();
    setChecked(false);
    setFormat(null);
    if (!folderPath) return;
    let alive = true;
    void fs.list(folderPath, {recursive: true, depth: 3}).then((entries) => {
      if (!alive) return;
      setFormat(importFormatOf(entries));
      setChecked(true);
      // The game's own folder name is a good first name (game/ is Ren'Py's: its parent).
      const parts = folderPath.replace(/\/+$/u, "").split("/");
      const last = parts[parts.length - 1] ?? "";
      setName((current) => current || (/^(game|data)$/iu.test(last) ? parts[parts.length - 2] ?? last : last));
    }, () => {
      if (alive) setChecked(true);
    });
    return () => {
      alive = false;
    };
  }, [source]);

  const run = async () => {
    if (!format) return;
    setStep("running");
    setFailure(null);
    try {
      await fs.mkdir(location);
      let target = folderNameFor(name, "imported");
      for (let n = 2; (await fs.stat(join(location, target))).exists; n += 1) target = `${folderNameFor(name, "imported")}-${n}`;
      const made = join(location, target);
      const created = await useTasks.getState().run("import:create",
        createArgs({id: projectIdFor(name), folder: target, name, locale: format === "kag" ? "ja" : "en", width: 1280, height: 720, sample: false}), {cwd: location});
      useTasks.getState().clear("import:create");
      if (created.status !== "success") throw new Error(created.diagnostics[0]?.message ?? created.error ?? created.lines.at(-1)?.text ?? "create");
      const imported = await useTasks.getState().run("import:run", importArgs(format, source.trim(), made), {cwd: location});
      useTasks.getState().clear("import:run");
      if (imported.status !== "success") throw new Error(imported.diagnostics[0]?.message as string | undefined ?? imported.error ?? "import");
      void setPref("lastProjectLocation", standard ? rememberedLocation(location, standard) : location);
      const reportText = await fs.read(join(made, typeof imported.result?.report === "string" ? imported.result.report : "docs/conversion-report.json")).catch(() => "{}");
      setReport(readImportReport(JSON.parse(reportText) as unknown, imported.result ?? {}));
      const storyFiles = (await fs.list(join(made, "Story"), {recursive: true})).filter((entry) => entry.kind === "file" && entry.path.endsWith(".pxstory"));
      const texts = await fs.readMany(storyFiles.map((entry) => entry.path));
      setStories(new Map(Object.entries(texts).filter((entry): entry is [string, string] => typeof entry[1] === "string")));
      setFolder(made);
      setStep("report");
    } catch (error) {
      setFailure(errorText(error));
      setStep("pick");
    }
  };

  /** Opens the project (its code question asked once there), then the line when given. */
  const openAt = async (at?: {path: string; line: number}) => {
    try {
      onOpenChange(false);
      // Registered before the project opens: the scene lands on the line once it is shown, after the question about its code too.
      if (at) revealWhenOpened(at.path, at.line);
      if (!(await openProject(folder))) return;
      if (at) useNav.getState().show({workspace: "story", path: at.path, line: at.line});
    } catch (error) {
      showError(null, error);
    }
  };

  const grouped = useMemo(() => groups.map((group) => ({group, items: (report?.items ?? []).filter((item) => item.group === group)})).filter((entry) => entry.items.length > 0), [report]);

  return (
    <Dialog open={open} onOpenChange={(next) => step !== "running" && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-sm font-medium">{t("import.title")}</DialogTitle>
          <DialogDescription className="text-sm">{step === "report" ? t("import.done", {scenes: report?.totals.scenes ?? 0, lines: report?.totals.dialogue ?? 0}) : t("import.description")}</DialogDescription>
        </DialogHeader>
        {step !== "report" ? (
          <div className="space-y-3">
            <Field label={t("import.source")} stacked>
              <div className="flex gap-1.5">
                <TextInput value={source} onCommit={setSource} placeholder={t("import.sourcePlaceholder")} />
                {isTauri() && (
                  <Button variant="secondary" size="sm" className="h-7" onClick={() => void pickFolder(t("import.source")).then((picked) => picked && setSource(picked))}>
                    <FolderOpen />{t("import.pick")}
                  </Button>
                )}
              </div>
            </Field>
            {checked && source.trim() && (
              <p className={cn("text-sm", format ? "text-muted-foreground" : "text-warning")}>
                {format ? t(`import.found.${format}`) : t("import.notFound")}
              </p>
            )}
            <Field label={t("create.name")}>
              <TextInput value={name} live onCommit={setName} />
            </Field>
            <Field label={t("create.location")}>
              <input value={location} onChange={(event) => setLocation(event.target.value)} className={cn(inputClass, "font-mono")} aria-label={t("create.location")} />
            </Field>
            {failure && <p role="alert" className="text-sm text-danger">{failure}</p>}
          </div>
        ) : (
          <div className="max-h-[50vh] space-y-3 overflow-y-auto">
            {grouped.length === 0 && <p className="text-sm text-muted-foreground">{t("import.clean")}</p>}
            {grouped.map(({group, items}) => (
              <section key={group} className="space-y-1">
                <h3 className="text-sm font-medium text-foreground">{t(`import.group.${group}`)} <span className="text-faint-foreground">{items.length}</span></h3>
                {items.map((item, at) => <ReportRow key={at} item={item} where={item.source ? findImported(item.source, stories, item) : null} onOpen={(place) => void openAt(place)} />)}
              </section>
            ))}
          </div>
        )}
        <DialogFooter>
          {step === "report" ? (
            <Button onClick={() => void openAt()}>{t("import.open")}<ArrowRight /></Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={step === "running"}>{t("action.cancel")}</Button>
              <Button onClick={() => void run()} disabled={!format || !name.trim() || step === "running"}>
                {step === "running" && <Loader2 className="animate-spin" />}
                {step === "running" ? t("import.running") : t("import.start")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReportRow({item, where, onOpen}: {item: ReportItem; where: {path: string; line: number; sceneOnly?: true} | null; onOpen(place: {path: string; line: number}): void}) {
  const t = useT(common);
  // What happened, in one line (the importer's own key only on hover).
  const {reason, name} = reportReason(item);
  const why = t(`import.why.${reason}`, {name: name ?? ""});
  return (
    <div className="rounded-md hover:bg-white/[0.05]">
      <button
        type="button"
        disabled={!where}
        title={item.group === "untranslated" ? item.what : item.reason ?? item.what}
        onClick={() => where && onOpen(where)}
        className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm disabled:cursor-default"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-foreground">{item.preview ?? why}</span>
          {item.preview && <span className="block truncate text-sm text-muted-foreground">{why}</span>}
        </span>
        {item.source && <span className="shrink-0 text-xs text-faint-foreground">{item.source}</span>}
        <span className={cn("shrink-0 text-sm", where ? "text-blue" : "text-faint-foreground")}>{t(!where ? "import.noPlace" : where.sceneOnly ? "import.gotoScene" : "import.goto")}</span>
      </button>
      {/* The importer's own words (why it stays untranslated, what to do by hand), one click away. */}
      {item.group === "untranslated" && item.reason && (
        <details className="group px-2 pb-1.5 text-sm text-muted-foreground">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 select-none hover:text-foreground">
            <ChevronRight className="size-3 transition-transform group-open:rotate-90" strokeWidth={1.75} />
            {t("import.reason")}
          </summary>
          <p className="selectable mt-0.5 pl-4 text-sm leading-snug text-muted-foreground">{item.reason}</p>
        </details>
      )}
    </div>
  );
}
