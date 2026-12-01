import {useEffect, useMemo, useRef, useState} from "react";
import {showError} from "@/components/studio/error-toast";
import {beginWork, endWork, progressWork} from "@/lib/activity";
import {useVirtualizer} from "@tanstack/react-virtual";
import {Check, CircleAlert, Copy, Download, FilePlus2, FolderPlus, Loader2, Sparkles} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {assets as messages} from "@/lib/i18n/messages/assets";
import {isTauri, pickFiles} from "@/lib/host/native";
import {addFileAction, historyStep} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {categoriesForKind, libraryCategories, type ClassificationReason, type LibraryCategory} from "@/lib/assets/classify";
import {formatBytes, formatSeconds} from "@/lib/assets/format";
import {scanSources} from "@/lib/assets/host";
import {
  classifyContext, defaultDestinations, filesFromDataTransfer, findDuplicates, harmonizeItems, makeItems, planImport, readFacts, reclassify, runImport,
  storyAssetsWith, type ImportItem, type ImportOptions, type ImportProgress, type ImportResult,
} from "@/lib/assets/importer";
import {useAssetScan} from "@/lib/assets/scan";
import {Picker} from "@/components/studio/fields";
import {Pill} from "@/components/studio/primitives";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Progress} from "@/components/ui/progress";
import {Switch} from "@/components/ui/switch";
import {CategoryGlyph} from "./bits";
import {assetsHistory, recordChosenCategories, trashedFiles, useAssetDialogs, type ImportRequest} from "./actions";
import {useAssetsModel} from "./data";
import {useAssetsUi} from "./state";
import {useUiScale} from "@/lib/ui-scale";

type Stage = "choose" | "scanning" | "review" | "importing" | "done";

function useReason() {
  const t = useT(messages);
  return (reason: ClassificationReason): string => {
    switch (reason.kind) {
      case "folder": return t("reason.folder", {folder: reason.folder});
      case "name": return t("reason.name", {prefix: reason.prefix});
      case "owner": return t("reason.owner", {alias: reason.alias});
      case "voicePrefix": return t("reason.voicePrefix", {prefix: reason.prefix});
      case "wide": return t("reason.wide", {size: `${reason.width}×${reason.height}`});
      case "tall": return t("reason.tall", {size: `${reason.width}×${reason.height}`});
      case "small": return t("reason.small", {size: `${reason.width}×${reason.height}`});
      case "grayscale": return t("reason.grayscale");
      case "long": return t("reason.long", {length: formatSeconds(reason.seconds)});
      case "short": return t("reason.short", {length: formatSeconds(reason.seconds)});
      case "ambient": return t("reason.ambient", {word: reason.word});
      case "numbered": return t("reason.numbered");
      case "sibling": return t("reason.sibling", {count: reason.count});
      case "type": return t("reason.type");
    }
  };
}

const ROW = 30;

export function ImportDialog({request}: {request: ImportRequest}) {
  const t = useT(messages);
  const describe = useReason();
  const model = useAssetsModel();
  const manifest = useProject((state) => state.manifest);
  const characters = useProject((state) => state.characters);
  const close = () => useAssetDialogs.getState().set({importRequest: null});
  const context = useMemo(() => classifyContext(manifest, characters.map((character) => character.alias)), [manifest, characters]);

  const [stage, setStage] = useState<Stage>(request.files.length > 0 || (request.paths?.length ?? 0) > 0 ? "scanning" : "choose");
  const [items, setItems] = useState<ImportItem[]>([]);
  const [factsDone, setFactsDone] = useState(false);
  const [options, setOptions] = useState<ImportOptions>(() => ({
    keepFolders: true,
    normalize: false,
    skipDuplicates: true,
    destinations: defaultDestinations(manifest, model.library),
    targetFolder: request.targetFolder,
  }));
  const [filter, setFilter] = useState<LibraryCategory | "all" | "duplicates">("all");
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [truncated, setTruncated] = useState(false);
  const signal = useRef({cancelled: false});
  /** Categories the author picked, by item id. */
  const chosen = useRef(new Map<number, LibraryCategory>());
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  const start = async (files: ImportRequest["files"], paths?: string[]) => {
    setStage("scanning");
    signal.current = {cancelled: false};
    chosen.current = new Map();
    let all = files;
    if (paths && paths.length > 0) {
      try {
        const scanned = await scanSources(paths);
        setTruncated(scanned.truncated);
        all = [...files, ...scanned.files.map((file) => ({rel: file.rel, size: file.size, source: {type: "path" as const, path: file.path}}))];
      } catch (error) {
        showError(null, error);
      }
    }
    if (all.length === 0) {
      setStage("choose");
      return;
    }
    const made = makeItems(all, context);
    setItems(made);
    setStage("review");
    setFactsDone(false);
    let current = made;
    // Categories picked while facts load win over what the facts suggest.
    const withChoices = (list: ImportItem[], previous: ImportItem[]) => {
      const byId = new Map(previous.map((item) => [item.id, item]));
      return list.map((item) => {
        const picked = chosen.current.get(item.id);
        return {...item, category: picked ?? item.category, include: byId.get(item.id)?.include ?? item.include};
      });
    };
    await readFacts(made, (updated) => {
      const byId = new Map(updated.map((item) => [item.id, item]));
      current = current.map((item) => {
        const next = byId.get(item.id);
        return next ? reclassify(next, context) : item;
      });
      const snapshot = current;
      setItems((previous) => withChoices(snapshot, previous));
    }, signal.current);
    current = harmonizeItems(current);
    current = await findDuplicates(current, model.library);
    // A workspace waiting for the files (a drop on Screens) gets the project's
    // own copies when everything dropped is already there: nothing to import.
    if (request.onImported && current.every((item) => item.duplicate?.exact)) {
      close();
      request.onImported(current.map((item) => `${model.root}/${item.duplicate!.rel}`));
      return;
    }
    const final = current;
    setItems((previous) => withChoices(final, previous));
    setFactsDone(true);
  };

  useEffect(() => {
    if (stage === "scanning" && items.length === 0) void start(request.files, request.paths);
    return () => {
      signal.current.cancelled = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const plan = useMemo(() => planImport(items, options, model.library, manifest), [items, options, model.library, manifest]);
  const plannedById = useMemo(() => new Map(plan.items.map((entry) => [entry.item.id, entry])), [plan]);
  const counts = useMemo(() => {
    const map = new Map<LibraryCategory, {count: number; bytes: number}>();
    for (const item of items) {
      if (!item.include) continue;
      const value = map.get(item.category) ?? {count: 0, bytes: 0};
      value.count += 1;
      value.bytes += item.size;
      map.set(item.category, value);
    }
    return libraryCategories.filter((category) => map.has(category)).map((category) => ({category, ...map.get(category)!}));
  }, [items]);
  const duplicates = items.filter((item) => item.duplicate).length;
  const shown = useMemo(() => items.filter((item) => filter === "all" || (filter === "duplicates" ? item.duplicate : item.category === filter)), [items, filter]);
  const folders = useMemo(() => [...model.library.folders.keys()].filter(Boolean).sort().map((value) => ({value, label: value})), [model.library]);
  const registrations = new Map(plan.registrations.map((entry) => [entry.category, entry.folder]));

  const setCategory = (ids: number[], category: LibraryCategory) => {
    const set = new Set(ids);
    setItems((list) => list.map((item) => {
      if (!set.has(item.id) || !categoriesForKind(item.kind).includes(category)) return item;
      chosen.current.set(item.id, category);
      return {...item, category};
    }));
  };

  const runIt = async () => {
    const root = model.root;
    setStage("importing");
    signal.current = {cancelled: false};
    // A long import shows on the taskbar and says when it is done while the window is in the background (lib/activity.ts).
    const work = beginWork("import");
    const onProgress = (next: ImportProgress) => {
      setProgress(next);
      progressWork(work, next.total > 0 ? next.done / next.total : null);
    };
    // One undo step: the imported files go to the project trash, the search folders come off.
    let outcome: Awaited<ReturnType<typeof runImport>>;
    try {
      outcome = await historyStep(assetsHistory, t("history.imported", {count: plan.items.length}), async () => {
        const imported = await runImport(plan, root, onProgress, signal.current);
        if (imported.imported.length > 0) addFileAction(trashedFiles(imported.imported, root));
        if (plan.registrations.length > 0 && imported.imported.length > 0) {
          await useProject.getState().updateManifest((current) => storyAssetsWith(current, plan.registrations));
        }
        // The category chosen here is the one the library shows, wherever the file landed.
        if (imported.placed.length > 0) {
          await recordChosenCategories(imported.placed.map(({path, item}) => ({rel: path.slice(root.length + 1), kind: item.kind, category: item.category})), useProject.getState().manifest);
        }
        return imported;
      });
    } catch (error) {
      endWork(work, "failed");
      throw error;
    }
    endWork(work, signal.current.cancelled ? "cancelled" : outcome.failed.length > 0 && outcome.imported.length === 0 ? "failed" : "success");
    await useProject.getState().refreshFiles();
    void useAssetScan.getState().scan();
    setResult(outcome);
    setStage("done");
    if (request.onImported && outcome.failed.length === 0) {
      // Skipped duplicates count as their existing copies.
      const existing = items.filter((item) => item.include && options.skipDuplicates && item.duplicate).map((item) => `${root}/${item.duplicate!.rel}`);
      close();
      request.onImported([...outcome.imported, ...existing]);
    }
  };

  const showImported = () => {
    if (!result) return;
    const ui = useAssetsUi.getState();
    const categories = new Set(plan.items.map((entry) => entry.item.category));
    if (options.targetFolder !== undefined) ui.setCollection({type: "folder", rel: options.targetFolder});
    else if (categories.size === 1) ui.setCollection({type: "category", category: [...categories][0]!});
    else ui.setCollection({type: "all"});
    ui.select(result.imported, {scroll: true});
    close();
  };

  const choose = async (directory: boolean) => {
    if (isTauri()) {
      const paths = await pickFiles({directory, title: t("import.title")});
      if (paths.length > 0) void start([], paths);
    } else (directory ? folderInput : fileInput).current?.click();
  };

  const fromInput = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const files = Array.from(list).map((file) => ({rel: (file as File & {webkitRelativePath?: string}).webkitRelativePath || file.name, size: file.size, source: {type: "file" as const, file}}));
    void start(files);
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  // Rows are ROW px at 100 %, in rem on screen.
  const scale = useUiScale((state) => state.scale);
  const virtualizer = useVirtualizer({count: shown.length, getScrollElement: () => scrollRef.current, estimateSize: () => ROW * scale, overscan: 10});
  useEffect(() => virtualizer.measure(), [scale, virtualizer]);

  return (
    <Dialog open onOpenChange={(open) => !open && stage !== "importing" && close()}>
      <DialogContent
        className="glass-strong flex h-[min(47.5rem,88vh)] max-w-5xl flex-col gap-0 border-white/10 bg-popover p-0 sm:max-w-5xl"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          if (stage !== "choose" || isTauri()) return;
          void filesFromDataTransfer(event.dataTransfer).then((files) => start(files.map((file) => ({rel: file.rel, size: file.file.size, source: {type: "file", file: file.file}}))));
        }}
      >
        <DialogHeader className="hairline-b space-y-1 px-5 pt-4 pb-3">
          <DialogTitle className="flex items-center gap-2 text-base">
            {t("import.title")}
            {options.targetFolder !== undefined && <Pill>{t("import.into", {folder: options.targetFolder || "/"})}</Pill>}
          </DialogTitle>
          <DialogDescription className="text-sm">
            {stage === "choose" ? t("import.chooseBody") : stage === "review" ? t("import.reviewBody") : stage === "done" ? t("import.doneBody") : t("import.workingBody")}
          </DialogDescription>
        </DialogHeader>

        {stage === "choose" && (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 p-8">
            <div className="flex w-full max-w-lg flex-col items-center gap-3 rounded-xl border border-dashed border-white/15 bg-white/[0.02] px-6 py-10 text-center">
              <Download className="size-6 text-muted-foreground" strokeWidth={1.5} />
              <p className="text-sm text-foreground">{t("import.dropHere")}</p>
              <p className="max-w-sm text-xs leading-relaxed text-faint-foreground">{t("import.dropHint")}</p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" onClick={() => void choose(false)}><FilePlus2 /> {t("import.chooseFiles")}</Button>
                <Button size="sm" variant="secondary" onClick={() => void choose(true)}><FolderPlus /> {t("import.chooseFolder")}</Button>
              </div>
            </div>
            <input ref={fileInput} type="file" multiple hidden onChange={(event) => fromInput(event.target.files)} />
            <input ref={folderInput} type="file" multiple hidden {...{webkitdirectory: "", directory: ""}} onChange={(event) => fromInput(event.target.files)} />
          </div>
        )}

        {stage === "scanning" && (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-5 animate-spin text-faint-foreground" />
            {t("import.scanning")}
          </div>
        )}

        {stage === "review" && (
          <div className="flex min-h-0 flex-1">
            <aside className="hairline-b flex w-72 shrink-0 flex-col gap-3 overflow-y-auto border-r border-white/[0.06] p-4">
              <div className="space-y-1">
                <p className="text-sm font-medium text-muted-foreground">{t("import.sorted")}</p>
                <button type="button" onClick={() => setFilter("all")} className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm", filter === "all" ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05]")}>
                  <span className="flex-1">{t("import.allFiles")}</span>
                  <span className="font-mono text-xs text-faint-foreground">{items.length}</span>
                </button>
                {counts.map(({category, count}) => (
                  <div key={category} className={cn("rounded-md", filter === category && "bg-surface-3 ring-1 ring-inset ring-edge-strong")}>
                    <button type="button" onClick={() => setFilter(category)} className={cn("flex w-full items-center gap-2 rounded-md px-2 pt-1.5 text-left text-sm", filter === category ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
                      <CategoryGlyph category={category} />
                      <span className="flex-1">{t(`category.${category}`)}</span>
                      <span className="font-mono text-xs text-faint-foreground">{count}</span>
                    </button>
                    {options.targetFolder === undefined && (
                      <div className="px-2 pt-1 pb-1.5 pl-7">
                        <Picker
                          value={options.destinations[category]}
                          options={folders}
                          allowCustom
                          onCommit={(value) => value && setOptions({...options, destinations: {...options.destinations, [category]: value.replace(/\/+$/u, "")}})}
                          className="h-6 font-mono text-xs"
                        />
                        {registrations.has(category) && <p className="mt-1 text-sm leading-snug text-muted-foreground">{t("import.willRegister", {category})}</p>}
                      </div>
                    )}
                  </div>
                ))}
                {duplicates > 0 && (
                  <button type="button" onClick={() => setFilter("duplicates")} className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm", filter === "duplicates" ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05]")}>
                    <Copy className="size-3.5 text-warning" strokeWidth={1.75} />
                    <span className="flex-1">{t("import.duplicates")}</span>
                    <span className="font-mono text-xs text-faint-foreground">{duplicates}</span>
                  </button>
                )}
              </div>
              <div className="hairline-t space-y-2.5 pt-3">
                <label className="flex items-start gap-2 text-sm text-muted-foreground">
                  <Switch checked={options.keepFolders} onCheckedChange={(value) => setOptions({...options, keepFolders: value})} className="mt-0.5" />
                  <span><span className="text-foreground">{t("import.keepFolders")}</span><span className="block text-xs text-faint-foreground">{t("import.keepFoldersHint")}</span></span>
                </label>
                <label className="flex items-start gap-2 text-sm text-muted-foreground">
                  <Switch checked={options.normalize} onCheckedChange={(value) => setOptions({...options, normalize: value})} className="mt-0.5" />
                  <span><span className="text-foreground">{t("import.normalize")}</span><span className="block text-xs text-faint-foreground">{t("import.normalizeHint")}</span></span>
                </label>
                <label className="flex items-start gap-2 text-sm text-muted-foreground">
                  <Switch checked={options.skipDuplicates} onCheckedChange={(value) => setOptions({...options, skipDuplicates: value})} className="mt-0.5" />
                  <span><span className="text-foreground">{t("import.skipDuplicates")}</span><span className="block text-xs text-faint-foreground">{t("import.skipDuplicatesHint")}</span></span>
                </label>
              </div>
              {!factsDone && <p className="flex items-center gap-1.5 text-xs text-faint-foreground"><Loader2 className="size-3 animate-spin" /> {t("import.reading")}</p>}
              {truncated && <p className="text-sm text-warning">{t("import.truncated")}</p>}
            </aside>
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="hairline-b grid h-8 shrink-0 grid-cols-[1.5rem_minmax(0,1.4fr)_9.375rem_minmax(0,1fr)] items-center gap-3 px-3 text-xs text-faint-foreground">
                <Checkbox
                  checked={shown.length > 0 && shown.every((item) => item.include) ? true : shown.some((item) => item.include) ? "indeterminate" : false}
                  onCheckedChange={(value) => {
                    const ids = new Set(shown.map((item) => item.id));
                    setItems((list) => list.map((item) => (ids.has(item.id) ? {...item, include: value === true} : item)));
                  }}
                  aria-label={t("import.includeAll")}
                />
                <span>{t("import.file")}</span>
                <span>{t("import.category")}</span>
                <span>{t("import.destination")}</span>
              </div>
              <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
                <div style={{height: virtualizer.getTotalSize(), position: "relative"}}>
                  {virtualizer.getVirtualItems().map((row) => {
                    const item = shown[row.index]!;
                    const planned = plannedById.get(item.id);
                    const skipped = !item.include || (options.skipDuplicates && item.duplicate);
                    return (
                      <div
                        key={item.id}
                        className={cn("absolute left-0 grid w-full grid-cols-[1.5rem_minmax(0,1.4fr)_9.375rem_minmax(0,1fr)] items-center gap-3 px-3 text-sm", skipped && "opacity-45")}
                        style={{top: row.start, height: `${ROW / 16}rem`}}
                      >
                        <Checkbox checked={item.include} onCheckedChange={(value) => setItems((list) => list.map((entry) => (entry.id === item.id ? {...entry, include: value === true} : entry)))} />
                        <span className="flex min-w-0 items-center gap-1.5" title={item.rel}>
                          <span className="truncate text-foreground">{item.name}</span>
                          {item.folders.length > 0 && <span className="truncate text-xs text-faint-foreground">{item.folders.join("/")}</span>}
                          {item.duplicate && <span title={t("import.duplicateOf", {path: item.duplicate.rel})}><Pill tone="warning">{item.duplicate.exact ? t("import.same") : t("import.dup")}</Pill></span>}
                        </span>
                        <span className="flex min-w-0 items-center gap-1" title={describe(item.auto.reason)}>
                          <CategoryGlyph category={item.category} />
                          <Picker
                            value={item.category}
                            onCommit={(value) => value && setCategory([item.id], value as LibraryCategory)}
                            options={categoriesForKind(item.kind).map((category) => ({value: category, label: t(`category.${category}`)}))}
                            className="h-6 min-w-0 flex-1 text-sm"
                          />
                          {item.category === item.auto.category && item.auto.reason.kind !== "type" && <Sparkles className="size-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />}
                        </span>
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-mono text-xs text-muted-foreground" title={planned?.destination}>{planned?.destination ?? "—"}</span>
                          {planned?.renamed && <Pill tone="neutral">{t("import.renamed")}</Pill>}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
              {filter !== "all" && filter !== "duplicates" && shown.length > 1 && (
                <div className="hairline-t flex items-center gap-2 px-3 py-1.5 text-sm text-muted-foreground">
                  <span>{t("import.moveShown", {count: shown.length})}</span>
                  <Picker
                    value={undefined}
                    placeholder={t("import.chooseCategory")}
                    onCommit={(value) => value && setCategory(shown.map((item) => item.id), value as LibraryCategory)}
                    options={libraryCategories.map((category) => ({value: category, label: t(`category.${category}`)}))}
                    className="h-6 w-40 text-sm"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {stage === "importing" && progress && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-16">
            <Progress value={progress.total > 0 ? (progress.done / progress.total) * 100 : 0} className="h-1.5 w-full max-w-md" />
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              {t("import.progress", {done: progress.done, total: progress.total, bytes: formatBytes(progress.bytes), totalBytes: formatBytes(progress.totalBytes)})}
            </p>
          </div>
        )}

        {stage === "done" && result && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-10 text-center">
            <div className="flex size-10 items-center justify-center rounded-full bg-success/15"><Check className="size-5 text-success" /></div>
            <p className="text-sm text-foreground">{t("import.doneCount", {count: result.imported.length})}</p>
            {result.renamed > 0 && <p className="text-sm text-muted-foreground">{t("import.doneRenamed", {count: result.renamed})}</p>}
            {plan.registrations.length > 0 && <p className="text-sm text-muted-foreground">{t("import.doneRegistered", {folders: plan.registrations.map((entry) => entry.folder).join(", ")})}</p>}
            {result.failed.length > 0 && (
              <div className="well max-h-32 w-full max-w-lg overflow-y-auto rounded-md p-2 text-left">
                <p className="mb-1 flex items-center gap-1.5 text-sm text-danger"><CircleAlert className="size-3" /> {t("import.failed", {count: result.failed.length})}</p>
                {result.failed.slice(0, 50).map((failure) => <p key={failure.name} className="truncate font-mono text-xs text-muted-foreground">{failure.name}: {failure.error}</p>)}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="hairline-t items-center px-5 py-3">
          {stage === "review" && (
            <p className="mr-auto font-mono text-xs text-faint-foreground tabular-nums">{t("import.summary", {count: plan.items.length, bytes: formatBytes(plan.bytes)})}</p>
          )}
          {stage === "importing" ? (
            <Button variant="ghost" onClick={() => (signal.current.cancelled = true)}>{t("action.cancel")}</Button>
          ) : stage === "done" ? (
            <>
              <Button variant="ghost" onClick={close}>{t("action.close")}</Button>
              {result && result.imported.length > 0 && <Button onClick={showImported}>{t("import.show")}</Button>}
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={close}>{t("action.cancel")}</Button>
              {stage === "review" && (
                <Button onClick={() => void runIt()} disabled={plan.items.length === 0}>
                  <Download /> {t("import.apply", {count: plan.items.length})}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
