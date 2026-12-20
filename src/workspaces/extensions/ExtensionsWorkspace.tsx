import {useStoryAssetNames} from "@/lib/project/assets";
import * as React from "react";
import {
  Blocks, BookOpen, CircleAlert, FileDown, FileKey, FilePlus2, FileText, PackageOpen, Plus, Puzzle, Repeat2, Server, Sparkles, Unlink, Zap,
} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {extensions as messages} from "@/lib/i18n/messages/extensions";
import {extensionPackages as packageMessages} from "@/lib/i18n/messages/extension-packages";
import {studioExtensions as studioMessages} from "@/lib/i18n/messages/studio-extensions";
import {nativeFiles as nativeFileMessages} from "@/lib/i18n/messages/native-files";
import {studioVersion, useStudioHost} from "@/lib/extensions/studio/host";
import {fs} from "@/lib/host/bridge";
import {isTauri, onFileDrop} from "@/lib/host/native";
import {useInstalledPackages} from "@/lib/extensions/packages";
import {useRegisterCommands} from "@/lib/commands";
import {useNav} from "@/lib/nav";
import {useEditHistory} from "@/lib/project/history";
import {HistoryButtons} from "@/lib/project/history-buttons";
import {useProject} from "@/lib/project/store";
import {app} from "@/lib/host/bridge";
import {useExtensions, useEngineVersion} from "@/lib/extensions/discover";
import {validateManifest} from "@/lib/extensions/manifest";
import {findCalls, macrosIn, useProjectStories, type MacroDefinition} from "@/lib/extensions/stories";
import {contractKey, normalizeContract} from "@/lib/extensions/host-actions";
import {settingOf} from "@/lib/project-settings/manifest";
import {EmptyState, NewButton, Panel, PanelBody, PanelHeader, Pill, SearchInput} from "@/components/studio/primitives";
import {Button} from "@/components/ui/button";
import {Callout, Disclosure, Snippet, TextButton} from "@/components/studio/form-bits";
import {InfoTip} from "@/components/studio/info-tip";
import {common} from "@/lib/i18n/messages/common";
import {ExtensionEditor, type DeclarationRef, type ExtensionTab, type ScriptReveal} from "./ExtensionEditor";
import {MacroEditor} from "./MacroEditor";
import {HostActionsEditor} from "./HostActionsEditor";
import {NewExtensionDialog, NewMacroDialog, NewMacroFileDialog} from "./Dialogs";
import {extensionsHistory} from "./history";
import {InstallDialog, useInstallFlow} from "./PackageDialogs";
import {PackagesView} from "./PackagesView";
import {StudioSidesView} from "./StudioSidesView";
import {useMissingHere} from "./UserFiles";

// Extensions: what the game can do beyond the built-in Story commands.
// Runtime extensions (JavaScript commands and UI Actions), Story macros
// (shared and per scene) and the host Action contract, each edited as
// structure over the files that hold them.

type Selection =
  | {kind: "extension"; path: string}
  | {kind: "macro"; path: string; name: string}
  | {kind: "macros"}
  | {kind: "host"}
  | {kind: "packages"}
  | {kind: "studio"};

let handledReveal = 0;

export default function ExtensionsWorkspace() {
  const t = useT(messages);
  const tp = useT(packageMessages);
  const ts = useT(studioMessages);
  const tn = useT(nativeFileMessages);
  // Files this computer needs that the author still has to supply, by manifest.
  const missingHere = useMissingHere();
  const studioSides = useStudioHost((state) => state.sides);
  const studioCount = Object.keys(studioSides).length;
  const studioProblems = Object.values(studioSides).some((side) => side.status === "error" || side.status === "asking");
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const reveal = useNav((state) => state.reveal);
  const entries = useExtensions();
  const installed = useInstalledPackages();
  const installedByRel = React.useMemo(() => new Map(installed.items.map((item) => [item.manifest, item])), [installed.items]);
  const flow = useInstallFlow(installed.refresh);
  const [dropping, setDropping] = React.useState(false);
  const stories = useProjectStories();
  const engineVersion = useEngineVersion();
  const [selection, setSelection] = React.useState<Selection | null>(null);
  const [tab, setTab] = React.useState<ExtensionTab>("declarations");
  const [declaration, setDeclaration] = React.useState<DeclarationRef | null>(null);
  const [scriptReveal, setScriptReveal] = React.useState<ScriptReveal | null>(null);
  const [query, setQuery] = React.useState("");
  const [dialog, setDialog] = React.useState<"extension" | "macroFile" | "macro" | null>(null);
  const [packageFocus, setPackageFocus] = React.useState<{id: string; nonce: number} | undefined>(undefined);

  const macros = React.useMemo(() => stories.flatMap(macrosIn), [stories]);
  const macroNames = React.useMemo(() => new Set(macros.map((macro) => macro.name)), [macros]);
  const extensionCommands = React.useMemo(() => new Set(entries.flatMap((entry) => (entry.manifest?.commands ?? []).map((command) => command.id))), [entries]);
  const extensionActions = React.useMemo(() => new Set(entries.filter((entry) => entry.registered).flatMap((entry) => (entry.manifest?.actions ?? []).map((action) => action.id))), [entries]);
  const issuesByPath = React.useMemo(() => new Map(entries.map((entry) => [
    entry.path,
    // An installed package's own choices (a native command the Preview skips) are not the author's to fix: editing it breaks its check.
    entry.manifest ? validateManifest(entry.manifest, {engineVersion, macroNames, studioVersion})
      .filter((issue) => !(issue.code === "previewSkipped" && installedByRel.has(entry.rel))) : [],
  ])), [entries, engineVersion, macroNames, installedByRel]);
  const sharedFiles = stories.filter((story) => story.shared);
  const hostCount = normalizeContract(settingOf(manifest, contractKey)).actions.length;

  // Pick something to show the first time.
  React.useEffect(() => {
    if (selection) return;
    if (entries[0]) setSelection({kind: "extension", path: entries[0].path});
    else if (macros[0]) setSelection({kind: "macro", path: macros[0].path, name: macros[0].name});
    else if (entries.length === 0 && stories.length > 0) setSelection({kind: "macros"});
  }, [selection, entries, macros, stories.length]);

  // Reveal from elsewhere: a manifest, a script, a macro file (at a line), or a page.
  React.useEffect(() => {
    if (!reveal || reveal.workspace !== "extensions" || reveal.nonce === handledReveal) return;
    handledReveal = reveal.nonce;
    if (reveal.item === "macros") setSelection({kind: "macros"});
    else if (reveal.item === "host") setSelection({kind: "host"});
    else if (reveal.item === "packages") setSelection({kind: "packages"});
    else if (reveal.item?.startsWith("package:")) {
      // A registry extension to show (a prismatix:// link).
      setSelection({kind: "packages"});
      setPackageFocus({id: reveal.item.slice("package:".length), nonce: reveal.nonce});
    }
    else if (reveal.item === "studio") setSelection({kind: "studio"});
    if (!reveal.path) return;
    const path = reveal.path;
    const extension = entries.find((entry) => entry.path === path || entry.entryPath === path || entry.modulePaths.includes(path));
    if (extension) {
      setSelection({kind: "extension", path: extension.path});
      setTab(path.endsWith(".pxextension") ? "declarations" : "script");
      if (!path.endsWith(".pxextension")) setScriptReveal({path, line: reveal.line, nonce: reveal.nonce});
      if (reveal.item) {
        const commandIndex = (extension.manifest?.commands ?? []).findIndex((command) => command.id === reveal.item);
        const actionIndex = (extension.manifest?.actions ?? []).findIndex((action) => action.id === reveal.item);
        if (commandIndex >= 0) setDeclaration({kind: "command", index: commandIndex});
        else if (actionIndex >= 0) setDeclaration({kind: "action", index: actionIndex});
      }
      return;
    }
    if (path.endsWith(".pxstory")) {
      const inFile = macros.filter((macro) => macro.path === path);
      const byName = reveal.item ? inFile.find((macro) => macro.name === reveal.item) : undefined;
      const atLine = reveal.line ? [...inFile].reverse().find((macro) => macro.line <= reveal.line!) : undefined;
      const target = byName ?? atLine ?? inFile[0];
      if (target) setSelection({kind: "macro", path: target.path, name: target.name});
      else setSelection({kind: "macros"});
    }
  }, [reveal, entries, macros]);

  const selectExtension = (path: string) => {
    setSelection({kind: "extension", path});
    setDeclaration(null);
  };
  const selectedEntry = selection?.kind === "extension" ? entries.find((entry) => entry.path === selection.path) : undefined;
  const selectedMacro = selection?.kind === "macro" ? macros.find((macro) => macro.path === selection.path && macro.name === selection.name) : undefined;

  const openDocs = () => {
    void app.info().catch(() => null).then((info) => {
      if (info?.engineRoot) useNav.getState().show({workspace: "project", item: "docs", path: `${info.engineRoot}/runtime-sdk/README.md`});
      else useNav.getState().show({workspace: "project", item: "docs"});
    });
  };

  const history = useEditHistory(extensionsHistory, {group: t("cmd.group")});

  // A .pxext dropped anywhere on the workspace opens the install prompt.
  const requestInstall = flow.request;
  const installDropped = React.useCallback((paths: string[]) => {
    const pxext = paths.filter((path) => path.toLowerCase().endsWith(".pxext"));
    if (pxext.length === 0) {
      if (paths.length > 0) toast.error(tp("notPxext"));
      return;
    }
    setSelection({kind: "packages"});
    void requestInstall(pxext[0]!, pxext[0]!.split("/").pop() ?? pxext[0]!);
  }, [requestInstall, tp]);
  React.useEffect(() => {
    if (!isTauri()) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void onFileDrop((paths) => installDropped(paths), setDropping).then((unlisten) => {
      if (cancelled) unlisten();
      else stop = unlisten;
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [installDropped]);
  // In a browser session the page gets the file's bytes, not its path: the
  // bridge stages them in the system's temporary folder for the CLI.
  const browserDrop = !isTauri() ? {
    onDragOver: (event: React.DragEvent) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setDropping(true);
    },
    onDragLeave: (event: React.DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
    },
    onDrop: (event: React.DragEvent) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setDropping(false);
      const file = [...event.dataTransfer.files].find((item) => item.name.toLowerCase().endsWith(".pxext"));
      if (!file) {
        toast.error(tp("notPxext"));
        return;
      }
      setSelection({kind: "packages"});
      void (async () => {
        const path = await fs.tempFile(file.name);
        await fs.writeBytes(path, file);
        await requestInstall(path, file.name);
      })().catch((error: Error) => toast.error(tp("failed", {message: error.message})));
    },
  } : {};

  useRegisterCommands(() => [
    {id: "extensions.new", title: t("cmd.newExtension"), icon: Puzzle, group: t("cmd.group"), shortcut: "alt+n", run: () => setDialog("extension")},
    {id: "extensions.newMacroFile", title: t("cmd.newMacroFile"), icon: FilePlus2, group: t("cmd.group"), run: () => setDialog("macroFile")},
    {id: "extensions.newMacro", title: t("cmd.newMacro"), icon: Repeat2, group: t("cmd.group"), shortcut: "alt+m", run: () => setDialog("macro")},
    {id: "extensions.hostActions", title: t("cmd.hostActions"), icon: Server, group: t("cmd.group"), run: () => setSelection({kind: "host"})},
    {id: "extensions.packages", title: tp("list.open"), icon: PackageOpen, group: t("cmd.group"), run: () => setSelection({kind: "packages"})},
    {id: "extensions.script", title: t("cmd.openScript"), icon: Zap, group: t("cmd.group"), shortcut: "alt+e",
      enabled: () => selectedEntry !== undefined, run: () => setTab("script")},
    {id: "extensions.docs", title: t("cmd.docs"), icon: BookOpen, group: t("cmd.group"), run: () => openDocs()},
  ], [t, tp, selectedEntry]);

  if (!root) return null;
  const lowered = query.trim().toLowerCase();
  const matches = (text: string) => !lowered || text.toLowerCase().includes(lowered);
  const macroGroups = groupMacros(macros.filter((macro) => matches(macro.name)));

  return (
    <>
      <Panel className="w-[13rem] xl:w-[17.5rem] shrink-0" {...browserDrop}>
        <PanelHeader title={t("ws.title")}>
          <HistoryButtons history={history} />
          <NewButton tooltip={t("cmd.newExtension")} shortcut="alt+n" onClick={() => setDialog("extension")}>{t("list.new")}</NewButton>
        </PanelHeader>
        <div className="px-2 pt-2">
          <SearchInput value={query} onChange={setQuery} placeholder={t("list.search")} />
        </div>
        <PanelBody className="px-1.5 pb-3">
          <ListGroup title={t("list.extensions")} hint={t("list.extensions.hint")} onAdd={() => setDialog("extension")} addLabel={t("cmd.newExtension")}>
            {entries.filter((entry) => matches(`${entry.manifest?.id ?? ""} ${entry.rel}`)).map((entry) => {
              const issues = issuesByPath.get(entry.path) ?? [];
              const errors = issues.filter((issue) => issue.level === "error").length + (entry.parseError ? 1 : 0);
              const active = selection?.kind === "extension" && selection.path === entry.path;
              return (
                <button
                  key={entry.path}
                  type="button"
                  onClick={() => selectExtension(entry.path)}
                  className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors", active ? "bg-surface-3 ring-1 ring-inset ring-edge-strong" : "hover:bg-white/[0.05]")}
                >
                  <Zap className={cn("size-3.5 shrink-0", active ? "text-cat-system" : "text-faint-foreground")} strokeWidth={1.75} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-xs text-foreground">{entry.manifest?.id ?? entry.rel}</span>
                    <span className="block truncate text-xs text-faint-foreground">
                      {!entry.manifest ? entry.rel
                        : typeof entry.manifest.entry !== "string" && entry.manifest.studio ? ts("side.studioOnly")
                        : t("list.extension.summary", {commands: (entry.manifest.commands ?? []).length, actions: (entry.manifest.actions ?? []).length})}
                    </span>
                  </span>
                  {entry.manifest?.studio && (
                    <span title={ts("list.group")}><Blocks className="size-3 shrink-0 text-faint-foreground" strokeWidth={1.75} /></span>
                  )}
                  {installedByRel.has(entry.rel) && (
                    <span title={tp("list.installedBadge")}>
                      <PackageOpen className={cn("size-3 shrink-0", installedByRel.get(entry.rel)!.lock === "ok" ? "text-faint-foreground" : "text-danger")} strokeWidth={1.75} />
                    </span>
                  )}
                  {missingHere.has(entry.rel) && (
                    <span title={tn("list.missing", {count: missingHere.get(entry.rel)!})}>
                      <FileKey className="size-3 shrink-0 text-warning" strokeWidth={1.75} />
                    </span>
                  )}
                  {!entry.registered && <Unlink className="size-3 shrink-0 text-warning" strokeWidth={1.75} />}
                  {errors > 0 && <CircleAlert className="size-3 shrink-0 text-danger" strokeWidth={1.75} />}
                </button>
              );
            })}
            {entries.length === 0 && <p className="px-2 py-1 text-xs leading-snug text-faint-foreground">{t("list.extensions.empty")}</p>}
          </ListGroup>

          <ListGroup title={t("list.macros")} hint={t("list.macros.hint")} onAdd={() => setDialog("macro")} addLabel={t("cmd.newMacro")}>
            <button
              type="button"
              onClick={() => setSelection({kind: "macros"})}
              className={cn("flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors", selection?.kind === "macros" ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground")}
            >
              <Sparkles className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
              <span className="flex-1 truncate">{t("list.macros.overview")}</span>
              <Pill>{macros.length}</Pill>
            </button>
            {macroGroups.map((group) => (
              <div key={group.path} className="pt-1">
                <p className="flex items-center gap-1 truncate px-2 py-0.5 font-mono text-xs text-faint-foreground" title={group.rel}>
                  <FileText className="size-3 shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{group.rel}</span>
                  {group.shared && <Pill className="ml-auto">{t("macro.shared")}</Pill>}
                </p>
                {group.macros.map((macro) => {
                  const active = selection?.kind === "macro" && selection.path === macro.path && selection.name === macro.name;
                  return (
                    <button
                      key={`${macro.path}-${macro.name}-${macro.line}`}
                      type="button"
                      onClick={() => setSelection({kind: "macro", path: macro.path, name: macro.name})}
                      className={cn("flex h-7 w-full items-center gap-2 rounded-md pr-2 pl-5 text-left transition-colors", active ? "bg-surface-3 ring-1 ring-inset ring-edge-strong" : "hover:bg-white/[0.05]")}
                    >
                      <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">{macro.name}</span>
                      <span className="text-xs text-faint-foreground tabular-nums">{macro.params.length}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </ListGroup>

          <ListGroup title={tp("list.group")} hint={tp("list.group.hint")}>
            <button
              type="button"
              onClick={() => setSelection({kind: "packages"})}
              className={cn("flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors", selection?.kind === "packages" ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground")}
            >
              <PackageOpen className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
              <span className="flex-1 truncate">{tp("list.open")}</span>
              {/* Not trusted: the list is not read, so there is no count to show. */}
              {!installed.paused && <Pill>{installed.items.length}</Pill>}
            </button>
          </ListGroup>

          <ListGroup title={ts("list.group")} hint={ts("list.group.hint")}>
            <button
              type="button"
              onClick={() => setSelection({kind: "studio"})}
              className={cn("flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors", selection?.kind === "studio" ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground")}
            >
              <Blocks className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
              <span className="flex-1 truncate">{ts("list.open")}</span>
              {studioProblems && <CircleAlert className="size-3 shrink-0 text-warning" strokeWidth={1.75} />}
              <Pill>{studioCount}</Pill>
            </button>
          </ListGroup>

          <ListGroup title={t("list.host")} hint={t("list.host.hint")}>
            <button
              type="button"
              onClick={() => setSelection({kind: "host"})}
              className={cn("flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors", selection?.kind === "host" ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground")}
            >
              <Server className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
              <span className="flex-1 truncate">{t("list.host.contract")}</span>
              <Pill>{hostCount}</Pill>
            </button>
          </ListGroup>
        </PanelBody>
      </Panel>

      <Panel className="relative min-w-0 flex-1" {...browserDrop}>
        {dropping && (
          <div className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-blue/50 bg-blue/[0.06] backdrop-blur-[2px]">
            <FileDown className="size-6 text-blue" strokeWidth={1.5} />
            <p className="text-sm font-medium text-foreground">{tp("drop")}</p>
          </div>
        )}
        {selection?.kind === "studio" ? (
          <StudioSidesView
            onOpenExtension={(rel) => {
              const entry = entries.find((item) => item.rel === rel);
              if (entry) {
                selectExtension(entry.path);
                setTab("manifest");
              }
            }}
          />
        ) : selection?.kind === "packages" ? (
          <PackagesView
            installed={installed.items}
            loading={installed.loading}
            paused={installed.paused}
            refresh={installed.refresh}
            flow={flow}
            onOpenExtension={(rel) => {
              const entry = entries.find((item) => item.rel === rel);
              if (entry) selectExtension(entry.path);
            }}
            focus={packageFocus}
          />
        ) : selection?.kind === "extension" && selectedEntry ? (
          <ExtensionEditor
            key={selectedEntry.path}
            entry={selectedEntry}
            issues={issuesByPath.get(selectedEntry.path) ?? []}
            stories={stories}
            engineVersion={engineVersion}
            tab={tab}
            onTab={setTab}
            declaration={declaration}
            onDeclaration={setDeclaration}
            scriptReveal={scriptReveal}
            installedPackage={installedByRel.get(selectedEntry.rel)}
          />
        ) : selection?.kind === "macro" && selectedMacro ? (
          <PanelBody>
            <MacroEditor
              key={`${selectedMacro.path}-${selectedMacro.name}`}
              macro={selectedMacro}
              macros={macros}
              stories={stories}
              extensionCommands={extensionCommands}
              sharedFiles={sharedFiles}
              onRenamed={(name) => setSelection({kind: "macro", path: selectedMacro.path, name})}
              onMoved={(path) => setSelection({kind: "macro", path, name: selectedMacro.name})}
            />
          </PanelBody>
        ) : selection?.kind === "macros" ? (
          <PanelBody>
            <MacrosOverview
              macros={macros}
              sharedCount={sharedFiles.length}
              stories={stories}
              onNewFile={() => setDialog("macroFile")}
              onNewMacro={() => setDialog("macro")}
              onOpen={(macro) => setSelection({kind: "macro", path: macro.path, name: macro.name})}
            />
          </PanelBody>
        ) : selection?.kind === "host" ? (
          <PanelBody>
            <HostActionsEditor extensionActionIds={extensionActions} />
          </PanelBody>
        ) : (
          <EmptyState icon={Puzzle} title={t("empty.title")} description={t("empty.description")}>
            <Button size="sm" onClick={() => setDialog("extension")}><Plus /> {t("cmd.newExtension")}</Button>
            <Button size="sm" variant="secondary" onClick={() => setDialog("macroFile")}><FilePlus2 /> {t("cmd.newMacroFile")}</Button>
          </EmptyState>
        )}
      </Panel>

      <InstallDialog flow={flow} />
      <NewExtensionDialog
        open={dialog === "extension"}
        onOpenChange={(open) => setDialog(open ? "extension" : null)}
        engineVersion={engineVersion}
        onCreated={(path) => {
          setSelection({kind: "extension", path});
          setTab("declarations");
          setDeclaration(null);
        }}
      />
      <NewMacroFileDialog
        open={dialog === "macroFile"}
        onOpenChange={(open) => setDialog(open ? "macroFile" : null)}
        onCreated={(path) => setSelection({kind: "macro", path, name: "pause_beat"})}
      />
      <NewMacroDialog
        open={dialog === "macro"}
        onOpenChange={(open) => setDialog(open ? "macro" : null)}
        stories={stories}
        macros={macros}
        extensionCommands={extensionCommands}
        defaultTarget={selection?.kind === "macro" ? selection.path : sharedFiles[0]?.path ?? null}
        onCreated={(path, name) => setSelection({kind: "macro", path, name})}
      />
    </>
  );
}

function groupMacros(macros: MacroDefinition[]): {path: string; rel: string; shared: boolean; macros: MacroDefinition[]}[] {
  const groups = new Map<string, {path: string; rel: string; shared: boolean; macros: MacroDefinition[]}>();
  for (const macro of macros) {
    const group = groups.get(macro.path) ?? {path: macro.path, rel: macro.rel, shared: macro.shared, macros: []};
    group.macros.push(macro);
    groups.set(macro.path, group);
  }
  return [...groups.values()].sort((a, b) => Number(b.shared) - Number(a.shared) || a.rel.localeCompare(b.rel));
}

function ListGroup({title, hint, onAdd, addLabel, children}: {title: string; hint: string; onAdd?(): void; addLabel?: string; children: React.ReactNode}) {
  return (
    <div className="pt-3">
      <div className="flex items-center gap-1 px-2 pb-1" title={hint}>
        <span className="flex-1 text-sm font-medium text-muted-foreground">{title}</span>
        {onAdd && (
          <button type="button" aria-label={addLabel} title={addLabel} onClick={onAdd} className="inline-flex size-5 items-center justify-center rounded text-faint-foreground hover:bg-white/[0.08] hover:text-foreground">
            <Plus className="size-3" />
          </button>
        )}
      </div>
      <div className="space-y-px">{children}</div>
    </div>
  );
}

function MacrosOverview({macros, sharedCount, stories, onNewFile, onNewMacro, onOpen}: {
  macros: MacroDefinition[];
  sharedCount: number;
  stories: ReturnType<typeof useProjectStories>;
  onNewFile(): void;
  onNewMacro(): void;
  onOpen(macro: MacroDefinition): void;
}) {
  const t = useT(messages);
  const tc = useT(common);
  // The example calls the macro with this project's own backgrounds (not character sprites).
  const backgrounds = useStoryAssetNames("bg");
  const characters = useProject((state) => state.characters);
  const sampleBackgrounds = React.useMemo(() => {
    const sprites = new Set(characters.flatMap((character) => (character.doc?.expressions ?? []).map((item) => item.assetPath)));
    const names = backgrounds.filter((item) => !sprites.has(item.rel)).map((item) => item.name);
    return {first: names[0] ?? "room-day", second: names[1] ?? names[0] ?? "room-night"};
  }, [backgrounds, characters]);
  const counts = React.useMemo(() => new Map(macros.map((macro) => [`${macro.path}#${macro.name}`, findCalls(stories, macro.name).length])), [macros, stories]);
  const strays = stories.filter((story) => story.shared && story.text !== null).flatMap((story) => {
    // A shared file may hold only macros, comments and blank lines (PXSTORY1196).
    const lines = story.text!.split(/\r?\n/u);
    let inside = false;
    const bad: number[] = [];
    lines.forEach((line, index) => {
      const trimmed = line.trim();
      if (/^\[macro(\s|\])/u.test(trimmed)) inside = true;
      else if (trimmed === "[endmacro]") inside = false;
      else if (!inside && trimmed && !trimmed.startsWith(";")) bad.push(index + 1);
    });
    return bad.length > 0 ? [{rel: story.rel, lines: bad}] : [];
  });
  return (
    <div className="mx-auto max-w-3xl space-y-5 px-6 py-6">
      <div className="flex items-center gap-1">
        <h2 className="text-base font-medium text-foreground">{t("macros.title")}</h2>
        <InfoTip label={t("macros.title")}>{t("macros.description")}</InfoTip>
      </div>
      {sharedCount === 0 && (
        <p className="flex items-center gap-1 text-sm text-muted-foreground">
          {t("macros.noShared.short")}
          <InfoTip label={t("macros.noShared.short")}>{t("macros.noShared")}</InfoTip>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <TextButton icon={FilePlus2} tone={sharedCount === 0 ? "primary" : "default"} onClick={onNewFile}>{t("cmd.newMacroFile")}</TextButton>
        <TextButton icon={Plus} tone={sharedCount === 0 ? "default" : "primary"} onClick={onNewMacro}>{t("cmd.newMacro")}</TextButton>
      </div>
      <Disclosure label={tc("ui.example")}>
        <Snippet>{t("macros.sample", sampleBackgrounds)}</Snippet>
      </Disclosure>
      {strays.map((stray) => (
        <Callout key={stray.rel} tone="danger">{t("macros.stray", {path: stray.rel, lines: stray.lines.slice(0, 8).join(", ")})}</Callout>
      ))}
      {macros.length > 0 && (
        <div className="well divide-y divide-white/[0.04] rounded-lg">
          {macros.map((macro) => (
            <button
              key={`${macro.path}-${macro.name}-${macro.line}`}
              type="button"
              onClick={() => onOpen(macro)}
              className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_5rem] items-center gap-3 px-3 py-2 text-left hover:bg-white/[0.03]"
            >
              <span className="min-w-0">
                <span className="block truncate font-mono text-xs text-foreground">{macro.name}</span>
                <span className="block truncate font-mono text-xs text-faint-foreground">{macro.params.map((param) => (param.defaultRaw === undefined ? param.name : `${param.name}=${param.defaultRaw}`)).join(" ") || "—"}</span>
              </span>
              <span className="truncate font-mono text-xs text-faint-foreground">{macro.rel}:{macro.line}</span>
              <span className="text-right text-sm text-muted-foreground">{t("macros.calls", {count: counts.get(`${macro.path}#${macro.name}`) ?? 0})}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
