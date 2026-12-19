import * as React from "react";
import {AppWindow, Check, Cpu, Gauge, ListChecks, Loader2, MousePointerClick, Shapes, Sparkles, Terminal, Type} from "lucide-react";
import {cn} from "@/lib/utils";
import {toast} from "sonner";
import {useT} from "@/lib/i18n";
import {extensions as messages} from "@/lib/i18n/messages/extensions";
import {cli, fs} from "@/lib/host/bridge";
import {currentText, historyStep, recordDiskChange} from "@/lib/project/history";
import {join, useProject} from "@/lib/project/store";
import {namespaceFor, scriptTemplate, type ExtensionManifest} from "@/lib/extensions/manifest";
import {choiceProblem, createArgs, extensionTemplates, manifestFor, namesOf, openAfterCreate, plannedFiles, withAssetType, type ExtensionTemplate, type NewExtensionChoice} from "@/lib/extensions/new-extension";
import {useNav} from "@/lib/nav";
import {reservedStoryNames, type MacroDefinition, type ProjectStory} from "@/lib/extensions/stories";
import {isSafeAuthorPath, patchManifest} from "@/lib/project-settings/manifest";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, Picker, TextInput} from "@/components/studio/fields";
import {Disclosure, IssueLine, Snippet} from "@/components/studio/form-bits";
import {Segmented} from "@/components/studio/primitives";
import {extensionsHistory} from "./history";
import {appendToStory} from "./MacroEditor";

// A stable empty list: a selector returning a fresh `[]` re-renders forever.
const noMacroFiles: string[] = [];

const identifier = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

type ExtensionLanguage = "typescript" | "javascript";

/** What `prismatix extension create --json` prints. */
interface CreatedExtension {
  created?: string[];
  extension?: {ui?: {routes?: Record<string, unknown>}; slots?: {slot?: unknown}[]};
  updated?: string[];
  manifest?: string;
}

/**
 * Creates an extension with the project's CLI (`prismatix extension create`),
 * so Studio and the terminal scaffold the same files, from what the author
 * says it adds (lib/extensions/new-extension.ts): Story commands and screen
 * actions (the game side: `main.ts` with tsconfig.json and the typed
 * prismatix-extension.d.ts, or `main.js`) and asset types (the Studio side,
 * `studio.ts` built to dist/studio.js, its type listed in the manifest).
 * Without a CLI, a JavaScript game side is written from the same shapes here.
 */
/** "Extension ID" needs more than the default label column in English and Japanese. */
const labelColumn = "grid-cols-[7.5rem_minmax(0,1fr)]";

export function NewExtensionDialog({open, onOpenChange, engineVersion, onCreated}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  engineVersion: string;
  onCreated(path: string): void;
}) {
  const t = useT(messages);
  const root = useProject((state) => state.root) ?? "";
  const [id, setId] = React.useState("my-extension");
  const [folderEdit, setFolderEdit] = React.useState<string | null>(null);
  const [language, setLanguage] = React.useState<ExtensionLanguage>("typescript");
  const [purpose, setPurpose] = React.useState<ExtensionTemplate | "custom">("command");
  const [adds, setAdds] = React.useState({commands: true, actions: false, assets: false});
  const [commandText, setCommandText] = React.useState("notify");
  const [actionText, setActionText] = React.useState("open");
  const [assetName, setAssetName] = React.useState("Model");
  const [assetGlob, setAssetGlob] = React.useState("*.model3.json");
  const [hasCli, setHasCli] = React.useState<boolean | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!open) return;
    setError(null);
    setBusy(false);
    setFolderEdit(null);
    let cancelled = false;
    void cli.locate(root || undefined).then((located) => {
      if (!cancelled) setHasCli(located.cli !== null);
    }).catch(() => {
      if (!cancelled) setHasCli(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, root]);
  // TypeScript is bundled by the CLI when the game builds; without one only JavaScript works.
  const effectiveLanguage: ExtensionLanguage = hasCli === false ? "javascript" : language;
  const folder = folderEdit ?? `Content/Extensions/${id}`;
  const validId = identifier.test(id);
  const validFolder = isSafeAuthorPath(folder);
  const template = purpose === "custom" ? undefined : purpose;
  const choice: NewExtensionChoice = {
    id, folder, language: template ? "typescript" : effectiveLanguage, ...(template ? {template} : {}),
    commands: adds.commands ? namesOf(commandText) : null,
    actions: adds.actions ? namesOf(actionText) : null,
    asset: adds.assets ? {name: assetName, pattern: assetGlob} : null,
  };
  const problem = choiceProblem(choice, hasCli !== false);
  const manifestRel = `${folder}/${id}.pxextension`;
  const files = plannedFiles(choice);
  const ns = namespaceFor(id);

  const createWithCli = async () => {
    const store = useProject.getState();
    await store.saveAll();
    const manifestBefore = store.manifestPath ? await currentText(store.manifestPath) : null;
    const packagePath = join(root, "package.json");
    const packageBefore = await currentText(packagePath);
    const result = await cli.exec(createArgs(choice, root), {projectRoot: root, timeoutMs: 120_000});
    const record = result.records.find((item) => Array.isArray((item as CreatedExtension).created)) as CreatedExtension | undefined;
    if (result.code !== 0 || !record) {
      const failure = result.records.find((item) => item.severity === "error");
      throw new Error(failure?.details ?? failure?.message ?? (result.stderr.trim() || `extension create exited with ${result.code}`));
    }
    await store.reload();
    // Inside the undo step: what the CLI made can be taken back in one go.
    for (const created of record.created ?? []) await recordDiskChange(join(root, created), null);
    if ((record.updated ?? []).includes("package.json")) await recordDiskChange(packagePath, packageBefore);
    if (store.manifestPath) await recordDiskChange(store.manifestPath, manifestBefore);
    const manifestPath = join(root, record.manifest ?? manifestRel);
    // A purpose opens what it made: its screen or its effect.
    const next = openAfterCreate(choice.template, record.created ?? [], record.extension);
    if (next) opened.current = {workspace: next.workspace, ...(next.rel ? {path: join(root, next.rel)} : {}), ...(next.item ? {item: next.item} : {})};
    // The asset type the author named: the Studio side classifies those files by name alone.
    if (choice.asset) {
      const created = JSON.parse(await useProject.getState().loadText(manifestPath)) as ExtensionManifest;
      await useProject.getState().writeJson(manifestPath, withAssetType(created, choice.asset));
      await useProject.getState().saveAll();
    }
    return manifestPath;
  };

  const createHere = async () => {
    const entryName = "main.js";
    const preview = manifestFor(choice, entryName, engineVersion);
    const manifestPath = join(root, manifestRel);
    const scriptPath = join(root, folder, entryName);
    for (const path of [manifestPath, scriptPath])
      if ((await fs.stat(path)).exists) throw new Error(t("new.exists", {path: path.slice(root.length + 1)}));
    await fs.mkdir(join(root, folder));
    await useProject.getState().writeJson(manifestPath, preview);
    useProject.getState().setText(scriptPath, scriptTemplate(preview, `${id}.pxextension`), {immediate: true});
    await useProject.getState().saveAll();
    const registered = useProject.getState().manifest?.extensions ?? [];
    await patchManifest(["extensions"], [...registered.filter((item) => item !== manifestRel), manifestRel]);
    return manifestPath;
  };

  const opened = React.useRef<{workspace: "screens" | "motion"; path?: string; item?: string} | null>(null);
  const create = async () => {
    setBusy(true);
    setError(null);
    opened.current = null;
    try {
      const manifestPath = await historyStep(extensionsHistory, t("new.created", {id}),
        () => (hasCli ? createWithCli() : createHere()));
      toast.success(t("new.created", {id}));
      onOpenChange(false);
      onCreated(manifestPath);
      if (opened.current) useNav.getState().show(opened.current);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (key: keyof typeof adds) => setAdds((current) => ({...current, [key]: !current[key]}));
  const problemText = problem === "none" ? t("new.adds.none") : problem === "names" ? t("new.names.invalid")
    : problem === "pattern" ? t("new.assetPattern.invalid") : problem === "assetsNeedCli" ? t("new.assets.noCli")
    : problem === "templateNeedsCli" ? t("new.purpose.noCli") : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-xl border-white/10">
        <DialogHeader>
          <DialogTitle className="text-base">{t("new.title")}</DialogTitle>
          <DialogDescription className="text-sm">{t("new.description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label={t("new.id")} hint={t("new.id.hint", {ns})} className={labelColumn}>
            <TextInput mono value={id} live onCommit={setId} autoFocus />
          </Field>
          {!validId && <IssueLine level="error">{t("new.id.invalid")}</IssueLine>}
          <div className="space-y-1.5">
            <span className="block text-sm font-medium text-foreground">{t("new.purpose")}</span>
            <div role="radiogroup" aria-label={t("new.purpose")} className="grid grid-cols-2 gap-1.5">
              {[...extensionTemplates, "custom" as const].map((item) => (
                <PurposeChoice key={item} icon={purposeIcons[item]} on={purpose === item} onPick={() => setPurpose(item)} wide={item === "custom"}
                  title={t(`new.purpose.${item}`)} hint={t(`new.purpose.${item}.hint`)} />
              ))}
            </div>
            {purpose === "native" && <IssueLine level="warning">{t("new.purpose.native.note")}</IssueLine>}
            {template && problemText && <IssueLine level="error">{problemText}</IssueLine>}
          </div>
          {!template && <div className="space-y-1.5">
            <span className="block text-sm font-medium text-foreground">{t("new.adds")}</span>
            <AddChoice icon={Terminal} on={adds.commands} onToggle={() => toggle("commands")} title={t("new.adds.commands")} hint={t("new.adds.commands.hint", {ns})}>
              <TextInput mono value={commandText} live onCommit={setCommandText} placeholder={t("new.names")} aria-label={t("new.names")} />
            </AddChoice>
            <AddChoice icon={MousePointerClick} on={adds.actions} onToggle={() => toggle("actions")} title={t("new.adds.actions")} hint={t("new.adds.actions.hint")}>
              <TextInput mono value={actionText} live onCommit={setActionText} placeholder={t("new.names")} aria-label={t("new.names")} />
            </AddChoice>
            <AddChoice icon={Shapes} on={adds.assets} onToggle={() => toggle("assets")} title={t("new.adds.assets")} hint={t("new.adds.assets.hint")}>
              <div className="grid grid-cols-2 gap-2">
                <TextInput value={assetName} live onCommit={setAssetName} placeholder={t("new.assetName")} aria-label={t("new.assetName")} />
                <TextInput mono value={assetGlob} live onCommit={setAssetGlob} placeholder={t("new.assetPattern")} aria-label={t("new.assetPattern")} />
              </div>
            </AddChoice>
            {problemText && <IssueLine level={problem === "none" ? "warning" : "error"}>{problemText}</IssueLine>}
          </div>}
          <Disclosure label={t("new.more")}>
            <div className="space-y-3">
              {!template && <Field className={labelColumn} label={t("new.language")} hint={effectiveLanguage === "typescript" ? t("new.language.ts.hint") : t("new.language.js.hint")}>
                <Segmented<ExtensionLanguage>
                  value={effectiveLanguage}
                  onChange={setLanguage}
                  options={[
                    {value: "typescript", label: "TypeScript", title: t("new.language.ts.hint")},
                    {value: "javascript", label: "JavaScript", title: t("new.language.js.hint")},
                  ]}
                />
              </Field>}
              {!template && hasCli === false && <IssueLine level="warning">{t("new.language.noCli")}</IssueLine>}
              <Field label={t("new.folder")} className={labelColumn}>
                <TextInput mono value={folder} live onCommit={(value) => setFolderEdit(value.replace(/\/+$/u, ""))} />
              </Field>
              {!validFolder && <IssueLine level="error">{t("new.folder.invalid")}</IssueLine>}
              <div className="space-y-1">
                <span className="text-sm text-faint-foreground">{t("new.files")}</span>
                {/* Inside the folder above: names short enough not to break mid-word in any language's dialog width. */}
                <Snippet>{files.map((file) => (file.startsWith(`${folder}/`) ? file.slice(folder.length + 1) : file)).join("\n")}</Snippet>
              </div>
            </div>
          </Disclosure>
          {error && <IssueLine level="error">{error}</IssueLine>}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>{t("dialog.cancel")}</Button>
          <Button size="sm" disabled={!validId || !validFolder || busy || hasCli === null || problem !== null} onClick={() => void create()}>
            {busy && <Loader2 className="animate-spin" />} {t("new.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const purposeIcons: Record<ExtensionTemplate | "custom", typeof Terminal> = {
  command: Terminal, screen: AppWindow, hud: Gauge, effect: Sparkles, "text-tag": Type, native: Cpu, custom: ListChecks,
};

/** One purpose a new extension can start from: the engine's template for it, or the author's own list. */
function PurposeChoice({icon: Icon, on, onPick, title, hint, wide}: {icon: typeof Terminal; on: boolean; onPick(): void; title: string; hint: string; wide?: boolean}) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick} title={hint}
      className={cn("flex items-start gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors", wide && "col-span-2",
        on ? "border-edge-hover bg-surface-3" : "border-edge bg-surface hover:border-edge-strong")}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", on ? "text-foreground" : "text-muted-foreground")} strokeWidth={1.75} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground">{title}</span>
        <span className="line-clamp-2 block text-xs text-faint-foreground">{hint}</span>
      </span>
    </button>
  );
}

/** One thing a new extension can add: a toggle row, and its fields while it is on. */
function AddChoice({icon: Icon, on, onToggle, title, hint, children}: {
  icon: typeof Terminal;
  on: boolean;
  onToggle(): void;
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("rounded-lg border transition-colors", on ? "border-edge-hover bg-surface-3" : "border-edge bg-surface hover:border-edge-strong")}>
      <button type="button" aria-pressed={on} onClick={onToggle} className="flex w-full items-center gap-2.5 px-3 py-2 text-left">
        <span className={cn("flex size-4 shrink-0 items-center justify-center rounded-[4px] border", on ? "border-foreground bg-foreground text-primary-foreground" : "border-edge-hover")}>
          {on && <Check className="size-3" strokeWidth={3} />}
        </span>
        <Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-foreground">{title}</span>
          <span className="block truncate text-sm text-faint-foreground">{hint}</span>
        </span>
      </button>
      {on && <div className="px-3 pb-2.5 pl-[3.25rem]">{children}</div>}
    </div>
  );
}

const sharedHeader = (t: (key: "macroFile.header1" | "macroFile.header2") => string) => [
  `; ${t("macroFile.header1")}`,
  `; ${t("macroFile.header2")}`,
];

/** Creates a shared macro file and lists it in `storyMacros`. */
export function NewMacroFileDialog({open, onOpenChange, onCreated}: {open: boolean; onOpenChange(open: boolean): void; onCreated(path: string): void}) {
  const t = useT(messages);
  const root = useProject((state) => state.root) ?? "";
  const files = useProject((state) => state.files);
  const existing = useProject((state) => state.manifest?.storyMacros) ?? noMacroFiles;
  const suggestion = React.useMemo(() => {
    for (let index = 1; ; index += 1) {
      const candidate = index === 1 ? "Story/_macros.pxstory" : `Story/_macros${index}.pxstory`;
      if (!files.some((file) => file.path === join(root, candidate))) return candidate;
    }
  }, [files, root]);
  const [path, setPath] = React.useState(suggestion);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (open) setPath(suggestion);
  }, [open, suggestion]);
  const valid = isSafeAuthorPath(path) && path.endsWith(".pxstory") && !existing.includes(path) && existing.length < 64;

  const create = async () => {
    setBusy(true);
    try {
      const absolute = join(root, path);
      await historyStep(extensionsHistory, t("macroFile.created", {path}), async () => {
        const exists = (await fs.stat(absolute)).exists;
        if (!exists) {
          const lines = [...sharedHeader(t), "", "[macro pause_beat duration=500ms]", "[wait %duration]", "[endmacro]", ""];
          useProject.getState().setText(absolute, lines.join("\n"), {immediate: true});
          await useProject.getState().saveAll();
        }
        await patchManifest(["storyMacros"], [...existing, path]);
      });
      toast.success(t("macroFile.created", {path}));
      onOpenChange(false);
      onCreated(absolute);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-md border-white/10">
        <DialogHeader>
          <DialogTitle className="text-base">{t("macroFile.title")}</DialogTitle>
          <DialogDescription className="text-sm">{t("macroFile.description")}</DialogDescription>
        </DialogHeader>
        <Field label={t("macroFile.path")} stacked>
          <TextInput mono value={path} live onCommit={setPath} autoFocus />
        </Field>
        {!valid && <IssueLine level="error">{existing.includes(path) ? t("macroFile.listed") : t("macroFile.invalid")}</IssueLine>}
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>{t("dialog.cancel")}</Button>
          <Button size="sm" disabled={!valid || busy} onClick={() => void create()}>
            {busy && <Loader2 className="animate-spin" />} {t("macroFile.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Adds a new macro block to a shared file or a scene. */
export function NewMacroDialog({open, onOpenChange, stories, macros, extensionCommands, defaultTarget, onCreated}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  stories: ProjectStory[];
  macros: MacroDefinition[];
  extensionCommands: ReadonlySet<string>;
  defaultTarget: string | null;
  onCreated(path: string, name: string): void;
}) {
  const t = useT(messages);
  const targets = stories.filter((story) => story.text !== null);
  const [target, setTarget] = React.useState<string | null>(defaultTarget);
  const [name, setName] = React.useState("new_macro");
  const [params, setParams] = React.useState("who line volume=100%");
  React.useEffect(() => {
    if (!open) return;
    setTarget(defaultTarget ?? targets.find((story) => story.shared)?.path ?? targets[0]?.path ?? null);
    let index = 1;
    while (macros.some((macro) => macro.name === (index === 1 ? "new_macro" : `new_macro${index}`))) index += 1;
    setName(index === 1 ? "new_macro" : `new_macro${index}`);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const taken = macros.some((macro) => macro.name === name && (macro.shared || macro.path === target || targets.find((story) => story.path === target)?.shared));
  const valid = identifier.test(name) && !reservedStoryNames.has(name) && !extensionCommands.has(name) && !taken && target !== null;
  const header = `[macro ${[name, params.trim()].filter(Boolean).join(" ")}]`;

  const create = () => {
    if (!target) return;
    const firstParam = params.trim().split(/\s+/u)[0]?.split("=")[0];
    appendToStory(target, [header, firstParam ? `; %${firstParam}` : "; …", "[endmacro]"]);
    onOpenChange(false);
    onCreated(target, name);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-md border-white/10">
        <DialogHeader>
          <DialogTitle className="text-base">{t("newMacro.title")}</DialogTitle>
          <DialogDescription className="text-sm">{t("newMacro.description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label={t("newMacro.file")} stacked>
            <Picker
              value={target ?? undefined}
              options={targets.map((story) => ({value: story.path, label: story.rel, detail: story.shared ? t("macro.shared") : story.sceneId ?? ""}))}
              onCommit={(value) => setTarget(value ?? null)}
              className="font-mono"
            />
          </Field>
          <Field label={t("newMacro.name")} stacked>
            <TextInput mono value={name} live onCommit={setName} autoFocus />
          </Field>
          <Field label={t("newMacro.params")} hint={t("newMacro.params.hint")} stacked>
            <TextInput mono value={params} live onCommit={setParams} />
          </Field>
          <Snippet>{`${header}\n…\n[endmacro]`}</Snippet>
          {!valid && name && <IssueLine level="error">{taken ? t("newMacro.taken") : t("newMacro.invalid")}</IssueLine>}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>{t("dialog.cancel")}</Button>
          <Button size="sm" disabled={!valid} onClick={create}>{t("newMacro.create")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
