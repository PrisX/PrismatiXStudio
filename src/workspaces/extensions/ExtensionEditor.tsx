import * as React from "react";
import {
  Braces, Check, CircleAlert, CodeXml, Database, FileCode2, FilePlus2, FileWarning, Link2, ListTree, Loader2, MoreHorizontal, PackageOpen,
  PackagePlus, Plus, ScanSearch, Settings2, Trash2, Unlink, WandSparkles, Zap,
} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {extensions as messages} from "@/lib/i18n/messages/extensions";
import {extensionPackages as packageMessages} from "@/lib/i18n/messages/extension-packages";
import type {InstalledPackage} from "@/lib/extensions/packages";
import {packMessages} from "@/lib/i18n/messages/packs";
import {openPackData} from "@/workspaces/packs/state";
import {cli, fs} from "@/lib/host/bridge";
import {addFileAction, historyStep, undoLatest} from "@/lib/project/history";
import {checkProject} from "@/lib/engine-missing";
import {basename, dirname, useProject, type Diagnostic} from "@/lib/project/store";
import {pausedFor} from "@/lib/project/trust";
import {
  extensionCapabilities, handlerStub, hasGameSide, isTypeScriptSource, scriptHandles, scriptTemplate, studioPermissions, usesTypeScript,
  withRuntimeImport, type DeclarationKind, type ExtensionAction,
  type ExtensionCommand, type ExtensionManifest, type ManifestIssue, type StudioSide,
} from "@/lib/extensions/manifest";
import {studioVersion} from "@/lib/extensions/studio/host";
import {studioExtensions as studioMessages} from "@/lib/i18n/messages/studio-extensions";
import type {ExtensionEntry} from "@/lib/extensions/discover";
import {findCalls, type ProjectStory} from "@/lib/extensions/stories";
import {patchManifest} from "@/lib/project-settings/manifest";
import {TextInput, Picker} from "@/components/studio/fields";
import {EmptyState, Pill, Segmented} from "@/components/studio/primitives";
import {OpenExternalButton, openExternally} from "@/components/studio/open-external";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {Button} from "@/components/ui/button";
import {CodeEditor, scriptLanguage, type EditorDiagnostic} from "@/components/studio/code-editor";
import {ConflictBanner} from "@/components/studio/document-conflict";
import {Callout, IssueLine, ListEditor, TextButton, useFileOptions} from "@/components/studio/form-bits";
import {Block, DeclarationEditor, SafetyEditor} from "./DeclarationEditor";
import {extensionsHistory} from "./history";
import {issueText} from "./issues";
import {ExportDialog} from "./PackageDialogs";
import {UserFilesSection} from "./UserFiles";
import {ContributionsEditor} from "./ContributionsEditor";
import {DiagnosticRow} from "../ship/parts";
import {useEngineManifestCheck, type EngineManifestCheck} from "@/lib/extensions/engine-check";
import {availableSnippets, runtimeCompletions, snippetDoc, type ScriptSnippet} from "@/lib/extensions/runtime-help";

export type ExtensionTab = "declarations" | "script" | "manifest" | "source";

export interface DeclarationRef {
  kind: DeclarationKind;
  index: number;
}

/** A script file (absolute path) and line another workspace asked to show. */
export interface ScriptReveal {
  path: string;
  line?: number;
  nonce: number;
}

export function ExtensionEditor({entry, issues, stories, engineVersion, tab, onTab, declaration, onDeclaration, scriptReveal, installedPackage}: {
  entry: ExtensionEntry;
  issues: ManifestIssue[];
  stories: ProjectStory[];
  engineVersion: string;
  tab: ExtensionTab;
  onTab(tab: ExtensionTab): void;
  declaration: DeclarationRef | null;
  onDeclaration(ref: DeclarationRef | null): void;
  scriptReveal?: ScriptReveal | null;
  /** Set when the extension was installed from a .pxext (Extensions/<owner>/<name>/). */
  installedPackage?: InstalledPackage | undefined;
}) {
  const t = useT(messages);
  const tp = useT(packageMessages);
  const tpk = useT(packMessages);
  const [exporting, setExporting] = React.useState(false);
  const root = useProject((state) => state.root) ?? "";
  const manifest = entry.manifest;
  const scriptDoc = useProject((state) => (entry.entryPath ? state.documents[entry.entryPath] : undefined));
  const scriptExists = useProject((state) => (entry.entryPath ? state.files.some((file) => file.path === entry.entryPath) : false));
  React.useEffect(() => {
    if (entry.entryPath && scriptExists) void useProject.getState().loadText(entry.entryPath).catch(() => undefined);
  }, [entry.entryPath, scriptExists]);
  const scriptText = scriptDoc?.text ?? null;

  // A TypeScript extension's prismatix-extension.d.ts types its handlers from
  // the manifest: refresh it (`prismatix extension types`) once edits settle.
  const typesTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  React.useEffect(() => () => clearTimeout(typesTimer.current), []);
  const write = (next: ExtensionManifest) => void useProject.getState().writeJson(entry.path, next).then(() => {
    if (!usesTypeScript(next) || !entry.registered) return;
    clearTimeout(typesTimer.current);
    typesTimer.current = setTimeout(() => {
      const root = useProject.getState().root;
      // Runs the project's engine: paused (silently) while the project is not trusted.
      if (!root || pausedFor(root)) return;
      void useProject.getState().saveAll()
        .then(() => cli.exec(["extension", "types", entry.rel, "--project", root, "--json"], {projectRoot: root, timeoutMs: 60_000}))
        .catch(() => undefined);
    }, 1500);
  });
  const openRaw = () => onTab("source");
  const check = useEngineManifestCheck(entry.path, entry.rel, entry.text);

  if (entry.parseError || !manifest) {
    // Broken JSON: its source, to fix it here (the other tabs need a manifest).
    if (entry.text !== null && entry.exists) {
      return (
        <div className="flex h-full min-h-0 flex-col">
          <div className="shrink-0 border-b border-danger/20 bg-danger/[0.06] px-4 py-2 text-sm text-danger">
            <FileWarning className="mr-1.5 inline size-3.5 align-[-2px]" strokeWidth={1.75} />{t("source.invalid", {message: entry.parseError ?? ""})}
          </div>
          <SourceView entry={entry} check={check} />
        </div>
      );
    }
    return (
      <EmptyState icon={FileWarning} title={t("ext.invalid.title")} description={entry.parseError ?? t("ext.invalid.missing")}>
        <OpenExternalButton path={entry.path} />
      </EmptyState>
    );
  }

  // The Studio's own checks and the engine's (the SDK's live check and the last validate).
  const errors = issues.filter((issue) => issue.level === "error").length + check.errors;
  const warnings = issues.length - issues.filter((issue) => issue.level === "error").length + (check.records.length - check.errors);

  const register = () => void patchManifest(["extensions"], [...(useProject.getState().manifest?.extensions ?? []), entry.rel]);
  const unregister = () => {
    const next = (useProject.getState().manifest?.extensions ?? []).filter((item) => item !== entry.rel);
    void patchManifest(["extensions"], next.length === 0 ? undefined : next);
  };
  const trash = async () => {
    const targets = [entry.path, ...(entry.entryPath && scriptExists ? [entry.entryPath] : [])];
    const label = t("ext.trashed", {name: manifest.id});
    // One undo step: the files come back from the project trash and the registration returns.
    await historyStep(extensionsHistory, label, async () => {
      if (entry.registered) {
        const next = (useProject.getState().manifest?.extensions ?? []).filter((item) => item !== entry.rel);
        await patchManifest(["extensions"], next.length === 0 ? undefined : next);
      }
      await useProject.getState().saveAll();
      let trashed: {trashed: string; original: string}[] = [];
      const trashAll = async () => {
        trashed = [];
        for (const target of targets) {
          const result = await fs.trash(target, root).catch(() => null);
          if (result) trashed.push({trashed: result.trashed, original: target});
          useProject.getState().forget(target);
        }
      };
      await trashAll();
      addFileAction({
        undo: async () => {
          for (const item of trashed) await fs.restore(item.trashed, item.original);
        },
        redo: trashAll,
      });
    });
    await useProject.getState().refreshFiles();
    toast(label, {action: {label: t("ext.undo"), onClick: () => undoLatest(extensionsHistory, label)}});
  };

  const addHandler = (kind: DeclarationKind, declaration: ExtensionCommand | ExtensionAction) => {
    if (!entry.entryPath) return;
    const typescript = isTypeScriptSource(entry.entryPath);
    const stub = handlerStub(kind, declaration, typescript).join("\n");
    let current = scriptText ?? "";
    if (typescript) current = withRuntimeImport(current, kind === "command" ? "defineCommand" : "defineAction");
    useProject.getState().setText(entry.entryPath, `${current.replace(/\s*$/u, "")}${current.trim() ? "\n\n" : ""}${stub}\n`);
    toast.success(t("ext.handlerAdded", {id: declaration.id}));
  };
  const createScript = async () => {
    if (!entry.entryPath) return;
    useProject.getState().setText(entry.entryPath, scriptTemplate(manifest, basename(entry.path)), {immediate: true});
    await useProject.getState().saveAll();
    await useProject.getState().refreshFiles();
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="hairline-b flex shrink-0 items-center gap-3 px-4 py-3">
        <Zap className="size-4.5 shrink-0 text-cat-system" strokeWidth={1.75} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="truncate font-mono text-sm font-medium text-foreground">{manifest.id}</h2>
            <span className="font-mono text-xs text-faint-foreground">v{manifest.version}</span>
            {entry.registered ? (
              <Pill tone="success"><Link2 className="size-3" />{t("ext.registered")}</Pill>
            ) : (
              <button type="button" onClick={register} className="inline-flex h-[1.125rem] items-center gap-1 rounded-full bg-warning/12 px-1.5 text-sm font-medium text-warning hover:bg-warning/20">
                <Unlink className="size-3" />{t("ext.notRegistered")}
              </button>
            )}
            {errors > 0 ? <Pill tone="danger">{t("ext.errors", {count: errors})}</Pill> : warnings > 0 ? <Pill tone="warning">{t("ext.warnings", {count: warnings})}</Pill> : <Pill tone="success"><Check className="size-3" />{t("ext.valid")}</Pill>}
            {installedPackage && <Pill tone="blue"><PackageOpen className="size-3" />{tp("ext.package", {id: installedPackage.id})}</Pill>}
          </div>
          <p className="truncate font-mono text-xs text-faint-foreground">{entry.rel}{entry.entryPath && ` · ${entry.entryPath.slice(root.length + 1)}`}</p>
        </div>
        <Segmented
          value={tab}
          onChange={(value) => onTab(value as ExtensionTab)}
          options={[
            {value: "declarations", label: t("ext.tab.declarations"), icon: ListTree},
            {value: "script", label: t("ext.tab.script"), icon: CodeXml},
            {value: "manifest", label: t("ext.tab.manifest"), icon: Settings2},
            {value: "source", label: t("ext.tab.source"), icon: FileCode2},
          ]}
        />
        {/* The files it reads (manifest data): edited as forms. */}
        {entry.registered && (manifest.data?.length ?? 0) > 0 && (
          <Button size="sm" variant="secondary" onClick={() => openPackData(entry.rel, installedPackage?.id)} title={tpk("data.edit")} aria-label={tpk("data.edit")}>
            <Database /> <span className="hidden xl:inline">{tpk("data.edit")}</span>
          </Button>
        )}
        {!installedPackage && entry.registered && (
          <Button size="sm" variant="secondary" onClick={() => setExporting(true)} title={tp("export.button")} aria-label={tp("export.button")}>
            <PackagePlus /> <span className="hidden xl:inline">{tp("export.button")}</span>
          </Button>
        )}
        <OpenExternalButton path={tab === "script" && entry.entryPath ? entry.entryPath : entry.path} />
        <DropdownMenu>
          <DropdownMenuTrigger className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.07] hover:text-foreground" aria-label={t("ext.more")}>
            <MoreHorizontal className="size-3.5" strokeWidth={1.75} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem onSelect={openRaw}><Braces /> {t("ext.openJson")}</DropdownMenuItem>
            {entry.entryPath && <DropdownMenuItem onSelect={() => void openExternally(entry.entryPath!)}><CodeXml /> {t("ext.openScriptExternal")}</DropdownMenuItem>}
            <DropdownMenuSeparator />
            {entry.registered
              ? <DropdownMenuItem onSelect={unregister}><Unlink /> {t("ext.unregister")}</DropdownMenuItem>
              : <DropdownMenuItem onSelect={register}><Link2 /> {t("ext.register")}</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => void trash()} className="text-danger focus:text-danger"><Trash2 /> {t("ext.trash")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      {!entry.registered && (
        <div className="shrink-0 border-b border-warning/15 bg-warning/[0.05] px-4 py-1.5 text-sm text-warning">{t("ext.notRegistered.hint")}</div>
      )}
      {installedPackage && (
        <div className="shrink-0 border-b border-blue/15 bg-blue/[0.05] px-4 py-1.5 text-sm text-blue">{tp("ext.package.hint")}</div>
      )}
      {entry.registered && <UserFilesSection manifestRel={entry.rel} />}
      <ExportDialog open={exporting} onOpenChange={setExporting} manifestPath={entry.path} manifestRel={entry.rel} extensionId={manifest.id} />

      {tab === "declarations" && (
        <Declarations
          manifest={manifest}
          issues={issues}
          stories={stories}
          scriptText={scriptText}
          selected={declaration}
          onSelect={onDeclaration}
          write={write}
          onAddHandler={addHandler}
          onOpenScript={() => onTab("script")}
        />
      )}
      {tab === "script" && (
        <ScriptView entry={entry} text={scriptText} exists={scriptExists} onCreate={() => void createScript()} manifest={manifest} reveal={scriptReveal ?? null} write={write} />
      )}
      {check.errors > 0 && tab !== "manifest" && tab !== "source" && (
        <button type="button" onClick={() => onTab("manifest")}
          className="flex shrink-0 items-center gap-1.5 border-b border-danger/15 bg-danger/[0.05] px-4 py-1.5 text-left text-sm text-danger hover:bg-danger/[0.08]">
          <CircleAlert className="size-3.5 shrink-0" strokeWidth={1.75} />{t("engine.problems", {count: check.records.length})}
          <span className="ml-auto text-muted-foreground">{t("engine.show")}</span>
        </button>
      )}
      {tab === "manifest" && (
        <ManifestForm entry={entry} manifest={manifest} issues={issues} engineVersion={engineVersion} write={write} check={check} />
      )}
      {tab === "source" && <SourceView entry={entry} check={check} />}
    </div>
  );
}

function Declarations({manifest, issues, stories, scriptText, selected, onSelect, write, onAddHandler, onOpenScript}: {
  manifest: ExtensionManifest;
  issues: ManifestIssue[];
  stories: ProjectStory[];
  scriptText: string | null;
  selected: DeclarationRef | null;
  onSelect(ref: DeclarationRef | null): void;
  write(next: ExtensionManifest): void;
  onAddHandler(kind: DeclarationKind, declaration: ExtensionCommand | ExtensionAction): void;
  onOpenScript(): void;
}) {
  const t = useT(messages);
  const commands = Array.isArray(manifest.commands) ? manifest.commands : [];
  const actions = Array.isArray(manifest.actions) ? manifest.actions : [];
  const current = selected
    ? (selected.kind === "command" ? commands[selected.index] : actions[selected.index])
    : commands[0] ?? actions[0];
  const ref: DeclarationRef | null = selected && current ? selected : commands[0] ? {kind: "command", index: 0} : actions[0] ? {kind: "action", index: 0} : null;
  const usages = React.useMemo(
    () => (ref?.kind === "command" && current ? findCalls(stories, current.id) : []),
    [ref?.kind, current, stories],
  );
  const counts = React.useMemo(() => new Map(commands.map((command) => [command.id, findCalls(stories, command.id).length])), [commands, stories]);

  const namespace = manifest.id.split(/[^A-Za-z0-9]+/u).filter(Boolean).map((part, index) => (index === 0 ? part.toLowerCase() : part[0]!.toUpperCase() + part.slice(1))).join("") || "ext";
  const addCommand = () => {
    let index = commands.length + 1;
    while (commands.some((command) => command.id === `${namespace}.command${index}`)) index += 1;
    const command: ExtensionCommand = {id: `${namespace}.command${index}`, rollback: "reversible", capabilities: ["runtime"], parameters: []};
    write({...manifest, commands: [...commands, command]});
    onSelect({kind: "command", index: commands.length});
  };
  const addAction = () => {
    let index = actions.length + 1;
    while (actions.some((action) => action.id === `${namespace}.action${index}`)) index += 1;
    const action: ExtensionAction = {id: `${namespace}.action${index}`, reentry: "ignoreWhileRunning", parameters: []};
    write({...manifest, actions: [...actions, action]});
    onSelect({kind: "action", index: actions.length});
  };
  const replace = (target: DeclarationRef, next: ExtensionCommand | ExtensionAction | null) => {
    if (target.kind === "command") {
      const list = next === null ? commands.filter((_, index) => index !== target.index) : commands.map((item, index) => (index === target.index ? next as ExtensionCommand : item));
      write({...manifest, commands: list});
    } else {
      const list = next === null ? actions.filter((_, index) => index !== target.index) : actions.map((item, index) => (index === target.index ? next as ExtensionAction : item));
      write({...manifest, actions: list});
    }
    if (next === null) onSelect(null);
  };
  const issueCount = (kind: DeclarationKind, index: number) => {
    const prefix = `${kind === "command" ? "commands" : "actions"}[${index}]`;
    return issues.filter((issue) => issue.level === "error" && (issue.at === prefix || issue.at.startsWith(`${prefix}.`))).length;
  };

  const row = (kind: DeclarationKind, item: ExtensionCommand | ExtensionAction, index: number) => {
    const active = ref?.kind === kind && ref.index === index;
    const problems = issueCount(kind, index);
    const handled = scriptText !== null && scriptHandles(scriptText, kind, item.id);
    return (
      <button
        key={`${kind}-${index}`}
        type="button"
        onClick={() => onSelect({kind, index})}
        className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors", active ? "bg-surface-3 ring-1 ring-inset ring-edge-strong" : "hover:bg-white/[0.05]")}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-mono text-xs text-foreground">{item.id}</span>
          <span className="block truncate text-xs text-faint-foreground">
            {item.displayName ?? t("decl.params", {count: (item.parameters ?? []).length})}
            {kind === "command" && ` · ${t("decl.calls", {count: counts.get(item.id) ?? 0})}`}
          </span>
        </span>
        {problems > 0 && <CircleAlert className="size-3 shrink-0 text-danger" />}
        {!handled && scriptText !== null && <span className="size-1.5 shrink-0 rounded-full bg-warning" title={t("decl.noHandler")} />}
      </button>
    );
  };

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-60 shrink-0 flex-col border-r border-white/[0.05]">
        <div className="min-h-0 flex-1 overflow-auto p-1.5">
          <ListHeading label={t("decl.commands")} hint={t("decl.commands.hint")} onAdd={addCommand} addLabel={t("decl.addCommand")} />
          {commands.map((command, index) => row("command", command, index))}
          {commands.length === 0 && <p className="px-2 pb-2 text-xs text-faint-foreground">{t("decl.noCommands")}</p>}
          <ListHeading label={t("decl.actions")} hint={t("decl.actions.hint")} onAdd={addAction} addLabel={t("decl.addAction")} />
          {actions.map((action, index) => row("action", action, index))}
          {actions.length === 0 && <p className="px-2 pb-2 text-xs text-faint-foreground">{t("decl.noActions")}</p>}
        </div>
      </div>
      <div className="min-w-0 flex-1 overflow-auto">
        {ref && current ? (
          <div className="mx-auto max-w-3xl px-6 py-5">
            <DeclarationEditor
              key={`${ref.kind}-${ref.index}`}
              kind={ref.kind}
              declaration={current}
              at={`${ref.kind === "command" ? "commands" : "actions"}[${ref.index}]`}
              manifest={manifest}
              issues={issues}
              usages={usages}
              handled={scriptText !== null && scriptHandles(scriptText, ref.kind, current.id)}
              onChange={(next) => replace(ref, next)}
              onRemove={() => replace(ref, null)}
              onAddHandler={() => onAddHandler(ref.kind, current)}
              onOpenScript={onOpenScript}
            />
          </div>
        ) : (
          <EmptyState icon={WandSparkles} title={t("decl.empty.title")} description={t("decl.empty.description")}>
            <Button size="sm" onClick={addCommand}><Plus /> {t("decl.addCommand")}</Button>
            <Button size="sm" variant="secondary" onClick={addAction}><Plus /> {t("decl.addAction")}</Button>
          </EmptyState>
        )}
      </div>
    </div>
  );
}

function ListHeading({label, hint, onAdd, addLabel}: {label: string; hint: string; onAdd(): void; addLabel: string}) {
  return (
    <div className="flex items-center gap-1 px-2 pt-2 pb-1" title={hint}>
      <span className="flex-1 text-sm font-medium text-muted-foreground">{label}</span>
      <button type="button" aria-label={addLabel} title={addLabel} onClick={onAdd} className="inline-flex size-5 items-center justify-center rounded text-faint-foreground hover:bg-white/[0.08] hover:text-foreground">
        <Plus className="size-3" />
      </button>
    </div>
  );
}

function ScriptView({entry, text, exists, onCreate, manifest, reveal: shown, write}: {entry: ExtensionEntry; text: string | null; exists: boolean; onCreate(): void; manifest: ExtensionManifest; reveal: ScriptReveal | null; write(next: ExtensionManifest): void}) {
  const t = useT(messages);
  const root = useProject((state) => state.root) ?? "";
  const files = [entry.entryPath, ...entry.modulePaths].filter((path): path is string => !!path);
  const [active, setActive] = React.useState(files[0] ?? null);
  React.useEffect(() => {
    if (active && !files.includes(active)) setActive(files[0] ?? null);
  }, [files.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const activeDoc = useProject((state) => (active ? state.documents[active] : undefined));
  React.useEffect(() => {
    if (active && active !== entry.entryPath) void useProject.getState().loadText(active).catch(() => undefined);
  }, [active, entry.entryPath]);
  const shownText = active === entry.entryPath ? text : activeDoc?.text ?? null;
  const missing = [...(manifest.commands ?? []).map((command) => ({kind: "command" as const, id: command.id})), ...(manifest.actions ?? []).map((action) => ({kind: "action" as const, id: action.id}))]
    .filter((item) => text !== null && !scriptHandles(text, item.kind, item.id));
  // What the last `prismatix validate` found in this extension's scripts:
  // bundle errors (PXCLIEXT1xxx) and TypeScript/sandbox warnings (PXCLIEXT2xxx).
  const diagnostics = useProject((state) => state.diagnostics);
  const checking = useProject((state) => state.validation.state === "running");
  const folder = dirname(entry.path);
  const scriptFindings = React.useMemo(() => diagnostics.filter((item) =>
    typeof item.code === "string" && item.code.startsWith("PXCLIEXT") && !!item.file &&
    item.file.startsWith(`${folder}/`) && !item.file.endsWith(".pxextension")), [diagnostics, folder]);
  const activeFindings = React.useMemo<EditorDiagnostic[]>(() => scriptFindings
    .filter((item) => item.file === active && item.line !== undefined)
    .map((item) => ({line: item.line!, ...(item.column === undefined ? {} : {column: item.column}),
      ...(item.span?.end ? {endLine: item.span.end.line, endColumn: item.span.end.column} : {}),
      severity: item.severity === "error" ? "error" as const : "warning" as const,
      message: `${item.code}: ${item.message}${item.details && item.details !== item.message ? `\n${item.details}` : ""}`})), [scriptFindings, active]);
  const [goto, setGoto] = React.useState<{line: number; column?: number; nonce: number} | null>(null);
  const [insert, setInsert] = React.useState<{text: string; nonce: number} | null>(null);
  React.useEffect(() => {
    if (!shown || !files.includes(shown.path)) return;
    setActive(shown.path);
    if (shown.line !== undefined) setGoto({line: shown.line, nonce: shown.nonce});
  }, [shown?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const reveal = (item: Diagnostic) => {
    if (!item.file) return;
    if (item.file !== active && files.includes(item.file)) setActive(item.file);
    else if (item.file !== active) {
      void openExternally(item.file);
      return;
    }
    if (item.line !== undefined) setGoto({line: item.line, ...(item.column === undefined ? {} : {column: item.column}), nonce: Date.now()});
  };

  if (!entry.entryPath) return <EmptyState icon={FileWarning} title={t("script.noEntry")} />;
  if (!exists) {
    return (
      <EmptyState icon={FilePlus2} title={t("script.missing.title")} description={t("script.missing.description", {path: entry.entryPath.slice(root.length + 1)})}>
        <Button size="sm" onClick={onCreate}><FilePlus2 /> {t("script.create")}</Button>
      </EmptyState>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="hairline-b flex shrink-0 items-center gap-1 px-2 py-1.5">
        {files.map((path) => (
          <button
            key={path}
            type="button"
            onClick={() => setActive(path)}
            className={cn("h-6 rounded px-2 font-mono text-xs", path === active ? "bg-white/[0.09] text-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            {path.slice(dirname(entry.path).length + 1)}
          </button>
        ))}
        <span className="ml-auto truncate text-xs text-faint-foreground">
          {isTypeScriptSource(entry.entryPath) ? t("script.sandbox.ts") : t("script.sandbox")}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-sm"
          disabled={checking}
          title={t("script.check.hint")}
          onClick={() => void checkProject()}
        >
          {checking ? <Loader2 className="animate-spin" /> : <ScanSearch />} {checking ? t("script.checking") : t("script.check")}
        </Button>
        {active && (
          <SnippetMenu typescript={isTypeScriptSource(active)} onInsert={(snippet, code) => {
            setInsert({text: code, nonce: Date.now()});
            // The call needs its capability in the manifest (PXCLIEXT otherwise): it is turned on with the snippet.
            const capabilities = manifest.capabilities ?? [];
            if (snippet.capability && !capabilities.includes(snippet.capability)) {
              write({...manifest, capabilities: [...capabilities, snippet.capability]});
              toast.message(t("snippet.capabilityAdded", {capability: snippet.capability}));
            }
          }} />
        )}
        {active && <OpenExternalButton path={active} />}
      </div>
      {missing.length > 0 && active === entry.entryPath && (
        <div className="shrink-0 border-b border-warning/15 bg-warning/[0.05] px-3 py-1.5 text-sm text-warning">
          {t("script.missingHandlers", {ids: missing.map((item) => item.id).join(", ")})}
        </div>
      )}
      {scriptFindings.length > 0 && (
        <ul className="hairline-b max-h-32 shrink-0 overflow-auto py-1" aria-label={t("script.findings", {count: scriptFindings.length})}>
          {scriptFindings.map((item, index) => (
            <li key={`${item.file}:${item.line}:${item.column}:${index}`}>
              <button
                type="button"
                onClick={() => reveal(item)}
                className="flex w-full items-baseline gap-2 px-3 py-0.5 text-left text-sm hover:bg-white/[0.04]"
              >
                <CircleAlert className={cn("size-3 shrink-0 self-center", item.severity === "error" ? "text-danger" : "text-warning")} strokeWidth={1.75} />
                <span className="shrink-0 font-mono text-faint-foreground">
                  {item.file!.slice(folder.length + 1)}{item.line !== undefined ? `:${item.line}` : ""}
                </span>
                <span className="min-w-0 truncate text-muted-foreground">{item.message}</span>
                <span className="ml-auto shrink-0 font-mono text-faint-foreground">{item.code}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <ConflictBanner path={active} />
      <div className="min-h-0 flex-1">
        {shownText === null ? (
          <div className="p-4 text-xs text-faint-foreground">{t("common.loading")}</div>
        ) : (
          <CodeEditor
            key={active ?? ""}
            value={shownText}
            language={scriptLanguage(active)}
            onChange={(next) => active && useProject.getState().setText(active, next, {history: false})}
            className="h-full"
            ariaLabel={active ?? "script"}
            diagnostics={activeFindings}
            goto={goto}
            completions={runtimeCompletions}
            insert={insert}
          />
        )}
      </div>
    </div>
  );
}

function ManifestForm({entry, manifest, issues, engineVersion, write, check}: {
  entry: ExtensionEntry;
  manifest: ExtensionManifest;
  issues: ManifestIssue[];
  engineVersion: string;
  write(next: ExtensionManifest): void;
  check: EngineManifestCheck;
}) {
  const t = useT(messages);
  const root = useProject((state) => state.root) ?? "";
  const folder = dirname(entry.path);
  const relativeToManifest = (path: string) => (path.startsWith(`${folder.slice(root.length + 1)}/`) ? path.slice(folder.length - root.length) : null);
  const scripts = useFileOptions((path) => path.endsWith(".js") || path.endsWith(".mjs") || isTypeScriptSource(path))
    .map((option) => relativeToManifest(option.value))
    .filter((path): path is string => path !== null)
    .map((path) => ({value: path, label: path}));
  const set = (change: Partial<ExtensionManifest>) => {
    const next = {...manifest, ...change} as Record<string, unknown>;
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    write(next as unknown as ExtensionManifest);
  };
  const fieldIssues = (key: string) => issues.filter((issue) => issue.at === key || issue.at.startsWith(`${key}[`) || issue.at.startsWith(`${key}.`));
  const capabilities = manifest.capabilities ?? [];
  const game = hasGameSide(manifest);

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto max-w-3xl space-y-6 px-6 py-5">
        <Block title={t("manifest.identity")}>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("manifest.id")} hint={t("manifest.id.hint")} issues={fieldIssues("id")}>
              <TextInput mono value={manifest.id} onCommit={(id) => set({id: id.trim()})} />
            </Field>
            <Field label={t("manifest.version")} hint={t("manifest.version.hint")} issues={fieldIssues("version")}>
              <TextInput mono value={manifest.version} onCommit={(version) => set({version: version.trim()})} />
            </Field>
            <Field label={t("manifest.engine")} hint={t("manifest.engine.hint", {engine: engineVersion})} issues={fieldIssues("requiredEngineVersion")} wide>
              <TextInput mono value={manifest.requiredEngineVersion} onCommit={(value) => set({requiredEngineVersion: value.trim()})} />
            </Field>
          </div>
        </Block>
        {!game && manifest.studio && <Callout>{t("manifest.studioOnly")}</Callout>}
        <Block title={t("manifest.code")} description={t("manifest.code.hint")}>
          <div className="space-y-3">
            <Field label={t("manifest.entry")} issues={fieldIssues("entry")}>
              <Picker value={manifest.entry} allowCustom options={scripts} onCommit={(value) => value && set({entry: value})} className="font-mono" />
            </Field>
            <Field label={t("manifest.modules")} hint={t("manifest.modules.hint")} issues={fieldIssues("modules")}>
              <ListEditor
                items={manifest.modules ?? []}
                addOptions={scripts.filter((option) => option.value !== manifest.entry)}
                addPlaceholder={t("manifest.modules.add")}
                onChange={(modules) => set({modules: modules.length === 0 ? undefined : modules})}
              />
            </Field>
          </div>
        </Block>
        {game && <Block title={t("manifest.capabilities")} description={t("manifest.capabilities.hint")}>
          <div className="grid grid-cols-2 gap-1.5">
            {extensionCapabilities.map((capability) => {
              const on = capabilities.includes(capability);
              return (
                <button
                  key={capability}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set({capabilities: on ? capabilities.filter((item) => item !== capability) : [...capabilities, capability]})}
                  className={cn("flex items-start gap-2 rounded-md border px-2.5 py-2 text-left transition-colors", on ? "border-blue/35 bg-blue/10" : "border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.05]")}
                >
                  <span className={cn("mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-[4px] border", on ? "border-blue bg-blue text-primary-foreground" : "border-white/20")}>
                    {on && <Check className="size-2.5" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-mono text-xs text-foreground">{capability}</span>
                    <span className="block text-xs leading-snug text-faint-foreground">{t(`capability.${capability}`)}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {fieldIssues("capabilities").map((issue, index) => <IssueLine key={index} level={issue.level}>{issueText(t, issue)}</IssueLine>)}
        </Block>}
        {game && <Block title={t("manifest.safety")} description={t("manifest.safety.hint")}>
          <SafetyEditor value={manifest.safety} inheritable={false} onChange={(safety) => set({safety})} />
          {manifest.safety && <TextButton onClick={() => set({safety: undefined})}>{t("manifest.safety.clear")}</TextButton>}
        </Block>}
        <StudioBlock manifest={manifest} scripts={scripts.filter((option) => option.value.endsWith(".js"))} fieldIssues={fieldIssues} set={set} />
        <Block title={t("engine.title")}>
          <EngineFindings check={check} />
        </Block>
        <Block title={t("manifest.problems")}>
          {issues.length === 0 ? (
            <p className="flex items-center gap-1.5 text-sm text-success"><Check className="size-3.5" /> {t("manifest.noProblems")}</p>
          ) : (
            <div className="space-y-1">
              {issues.map((issue, index) => (
                <IssueLine key={index} level={issue.level}><span className="font-mono text-faint-foreground">{issue.at || "/"}</span> {issueText(t, issue)}</IssueLine>
              ))}
            </div>
          )}
        </Block>
      </div>
    </div>
  );
}

/** `studio`: the entry Studio runs in its sandbox, the Studio versions it supports, its permissions and contributions. */
function StudioBlock({manifest, scripts, fieldIssues, set}: {
  manifest: ExtensionManifest;
  scripts: {value: string; label: string}[];
  fieldIssues(key: string): ManifestIssue[];
  set(change: Partial<ExtensionManifest>): void;
}) {
  const t = useT(messages);
  const ts = useT(studioMessages);
  const studio = manifest.studio;
  const setStudio = (change: Partial<StudioSide>) => {
    const next = {...studio, ...change} as Record<string, unknown>;
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    set({studio: next as unknown as StudioSide});
  };
  if (!studio || typeof studio !== "object") {
    return (
      <Block title={t("manifest.studio")} description={t("manifest.studio.hint")}>
        <div className="flex items-center gap-2">
          <TextButton icon={Plus} onClick={() => set({schemaRevision: 2, studio: {entry: "studio.js", requiredStudioVersion: `>=${studioVersion}`}})}>
            {t("manifest.studio.add")}
          </TextButton>
          <span className="text-xs text-faint-foreground">{t("manifest.studio.addHint")}</span>
        </div>
        {fieldIssues("studio").map((issue, index) => <IssueLine key={index} level={issue.level}>{issueText(t, issue)}</IssueLine>)}
      </Block>
    );
  }
  const permissions = Array.isArray(studio.permissions) ? studio.permissions : [];
  return (
    <Block title={t("manifest.studio")} description={t("manifest.studio.hint")}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("manifest.studio.entry")} issues={fieldIssues("studio.entry")}>
            <Picker value={studio.entry} allowCustom options={scripts} onCommit={(value) => value && setStudio({entry: value})} className="font-mono" />
          </Field>
          <Field label={t("manifest.studio.version")} hint={t("manifest.studio.version.hint", {version: studioVersion})} issues={fieldIssues("studio.requiredStudioVersion")}>
            <TextInput mono value={studio.requiredStudioVersion} onCommit={(value) => setStudio({requiredStudioVersion: value.trim()})} />
          </Field>
        </div>
        <Field label={t("manifest.studio.permissions")} issues={fieldIssues("studio.permissions")}>
          <div className="grid grid-cols-2 gap-1.5">
            {studioPermissions.map((permission) => {
              const on = permissions.includes(permission);
              return (
                <button
                  key={permission}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    const next = on ? permissions.filter((item) => item !== permission) : [...permissions, permission];
                    setStudio({permissions: next.length === 0 ? undefined : next});
                  }}
                  className={cn("flex items-start gap-2 rounded-md border px-2.5 py-2 text-left transition-colors", on ? "border-blue/35 bg-blue/10" : "border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.05]")}
                >
                  <span className={cn("mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-[4px] border", on ? "border-blue bg-blue text-primary-foreground" : "border-white/20")}>
                    {on && <Check className="size-2.5" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-mono text-xs text-foreground">{permission}</span>
                    <span className="block text-xs leading-snug text-faint-foreground">{ts(`perm.${permission}`)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Field>
        <Field label={t("manifest.studio.contributes")} hint={t("manifest.studio.contributes.hint")} issues={fieldIssues("studio.contributes").filter((issue) => issue.at === "studio.contributes")}>
          <ContributionsEditor value={studio.contributes} fieldIssues={fieldIssues} onChange={(contributes) => setStudio({contributes})} />
        </Field>
        {fieldIssues("studio").filter((issue) => issue.at === "studio").map((issue, index) => <IssueLine key={index} level={issue.level}>{issueText(t, issue)}</IssueLine>)}
        {hasGameSide(manifest) && <TextButton onClick={() => set({studio: undefined})}>{t("manifest.studio.remove")}</TextButton>}
      </div>
    </Block>
  );
}

function Field({label, hint, issues, children, wide}: {label: React.ReactNode; hint?: React.ReactNode; issues?: ManifestIssue[]; children: React.ReactNode; wide?: boolean}) {
  const t = useT(messages);
  return (
    <div className={cn("min-w-0 space-y-1", wide && "col-span-2")}>
      <span className="block text-xs text-faint-foreground">{label}</span>
      {children}
      {hint && <p className="text-xs leading-snug text-faint-foreground">{hint}</p>}
      {issues?.map((issue, index) => <IssueLine key={index} level={issue.level}>{issueText(t, issue)}</IssueLine>)}
    </div>
  );
}


/** What the engine says about this manifest: the SDK's live check and the last validate, worded as problems are everywhere. */
function EngineFindings({check}: {check: EngineManifestCheck}) {
  const t = useT(messages);
  if (check.available === null && check.checking) return <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> {t("engine.checking")}</p>;
  return (
    <div className="space-y-1.5">
      {check.available === false && <p className="text-sm text-faint-foreground">{t("engine.unavailable")}</p>}
      {check.records.length === 0
        ? check.available !== false && <p className="flex items-center gap-1.5 text-sm text-success"><Check className="size-3.5" /> {t("engine.clean")}</p>
        : <div className="space-y-0.5 rounded-md border border-edge bg-surface p-1">{check.records.map((record, index) => <DiagnosticRow key={index} record={record} />)}</div>}
    </div>
  );
}

/** The manifest's JSON, edited in place (the store saves it); the engine's findings beside it. */
function SourceView({entry, check}: {entry: ExtensionEntry; check: EngineManifestCheck}) {
  const t = useT(messages);
  const text = useProject((state) => state.documents[entry.path]?.text ?? entry.text ?? "");
  const lines = React.useMemo<EditorDiagnostic[]>(() => check.records
    .filter((record) => record.span?.start.line !== undefined)
    .map((record) => ({line: record.span!.start.line, severity: record.severity === "error" ? "error" as const : "warning" as const, message: `${record.code}: ${record.message}`})), [check.records]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="hairline-b flex shrink-0 items-center gap-2 px-3 py-1.5">
        <span className="font-mono text-xs text-muted-foreground">{entry.rel}</span>
        <span className="ml-auto truncate text-sm text-faint-foreground">{t("source.hint")}</span>
        {check.checking && <Loader2 className="size-3.5 animate-spin text-faint-foreground" />}
      </div>
      {check.records.length > 0 && (
        <div className="hairline-b max-h-40 shrink-0 overflow-auto p-1">{check.records.map((record, index) => <DiagnosticRow key={index} record={record} compact />)}</div>
      )}
      <div className="min-h-0 flex-1">
        <CodeEditor value={text} language="json" lint diagnostics={lines} ariaLabel={entry.rel}
          onChange={(next) => useProject.getState().setText(entry.path, next)} className="h-full" />
      </div>
    </div>
  );
}

/**
 * The script toolbar's snippets: the runtime API's saved and player-global
 * values, a HUD notice, a story overlay and what to do after a load or
 * rollback, each with its documentation from the engine behind ⓘ.
 */
function SnippetMenu({typescript, onInsert}: {typescript: boolean; onInsert(snippet: ScriptSnippet, code: string): void}) {
  const t = useT(messages);
  const snippets = availableSnippets();
  if (snippets.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-6 px-2 text-sm" title={t("snippet.hint")}><Braces /> {t("snippet.menu")}</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        {snippets.map((snippet) => {
          const help = snippetDoc(snippet);
          return (
            <DropdownMenuItem key={snippet.id} className="flex-col items-start gap-0.5"
              onSelect={() => onInsert(snippet, typescript ? snippet.code : snippet.code.replace(/(define(?:Global)?)<[^>]*>/gu, "$1"))}>
              <span className="flex w-full items-center gap-2 text-sm">
                {t(`snippet.${snippet.id}`)}
                <span className="ml-auto font-mono text-xs text-faint-foreground">{snippet.api.replace(/^ctx\./u, "")}</span>
              </span>
              {help.doc && <span className="line-clamp-2 text-sm text-muted-foreground" title={`${help.signature}\n\n${help.doc}`}>{help.doc}</span>}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
