import * as React from "react";
import {Loader2} from "lucide-react";
import {toast} from "sonner";
import {useT} from "@/lib/i18n";
import {extensions as messages} from "@/lib/i18n/messages/extensions";
import {cli, fs} from "@/lib/host/bridge";
import {currentText, historyStep, recordDiskChange} from "@/lib/project/history";
import {join, useProject} from "@/lib/project/store";
import {manifestTemplate, namespaceFor, scriptTemplate} from "@/lib/extensions/manifest";
import {reservedStoryNames, type MacroDefinition, type ProjectStory} from "@/lib/extensions/stories";
import {isSafeAuthorPath, patchManifest} from "@/lib/project-settings/manifest";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, Picker, TextInput} from "@/components/studio/fields";
import {IssueLine, Snippet} from "@/components/studio/form-bits";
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
  updated?: string[];
  manifest?: string;
}

/**
 * Creates an extension with the project's CLI (`prismatix extension create`),
 * so Studio and the terminal scaffold the same files: `<folder>/<id>.pxextension`
 * and `main.ts` (with tsconfig.json and the typed prismatix-extension.d.ts) or
 * `main.js`, registered in prismatix.json. Without a CLI, a JavaScript
 * extension is written from the same template here.
 */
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
  const manifestRel = `${folder}/${id}.pxextension`;
  const entryName = effectiveLanguage === "typescript" ? "main.ts" : "main.js";
  const preview = manifestTemplate(id, entryName, engineVersion);
  const files = [manifestRel, `${folder}/${entryName}`,
    ...(effectiveLanguage === "typescript" ? [`${folder}/tsconfig.json`, `${folder}/prismatix-extension.d.ts`] : [])];

  const createWithCli = async () => {
    const store = useProject.getState();
    await store.saveAll();
    const manifestBefore = store.manifestPath ? await currentText(store.manifestPath) : null;
    const packagePath = join(root, "package.json");
    const packageBefore = await currentText(packagePath);
    const args = ["extension", "create", id, "--lang", effectiveLanguage === "typescript" ? "ts" : "js",
      "--dir", folder, "--project", root, "--json"];
    const result = await cli.exec(args, {projectRoot: root, timeoutMs: 60_000});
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
    return join(root, record.manifest ?? manifestRel);
  };

  const createHere = async () => {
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

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const manifestPath = await historyStep(extensionsHistory, t("new.created", {id}),
        () => (hasCli ? createWithCli() : createHere()));
      toast.success(t("new.created", {id}));
      onOpenChange(false);
      onCreated(manifestPath);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-lg border-white/10">
        <DialogHeader>
          <DialogTitle className="text-base">{t("new.title")}</DialogTitle>
          <DialogDescription className="text-xs">{t("new.description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label={t("new.id")} hint={t("new.id.hint", {ns: namespaceFor(id)})}>
            <TextInput mono value={id} live onCommit={setId} autoFocus />
          </Field>
          {!validId && <IssueLine level="error">{t("new.id.invalid")}</IssueLine>}
          <Field label={t("new.language")} hint={effectiveLanguage === "typescript" ? t("new.language.ts.hint") : t("new.language.js.hint")}>
            <Segmented<ExtensionLanguage>
              value={effectiveLanguage}
              onChange={setLanguage}
              options={[
                {value: "typescript", label: "TypeScript", title: t("new.language.ts.hint")},
                {value: "javascript", label: "JavaScript", title: t("new.language.js.hint")},
              ]}
            />
          </Field>
          {hasCli === false && <IssueLine level="warning">{t("new.language.noCli")}</IssueLine>}
          <Field label={t("new.folder")}>
            <TextInput mono value={folder} live onCommit={(value) => setFolderEdit(value.replace(/\/+$/u, ""))} />
          </Field>
          {!validFolder && <IssueLine level="error">{t("new.folder.invalid")}</IssueLine>}
          <div className="space-y-1">
            <span className="text-2xs text-faint-foreground">{t("new.files")}</span>
            <Snippet>{files.join("\n")}</Snippet>
            <p className="text-2xs leading-snug text-faint-foreground">{t("new.contents", {command: preview.commands![0]!.id, action: preview.actions![0]!.id})}</p>
          </div>
          {error && <IssueLine level="error">{error}</IssueLine>}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>{t("dialog.cancel")}</Button>
          <Button size="sm" disabled={!validId || !validFolder || busy || hasCli === null} onClick={() => void create()}>
            {busy && <Loader2 className="animate-spin" />} {t("new.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
          <DialogDescription className="text-xs">{t("macroFile.description")}</DialogDescription>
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
          <DialogDescription className="text-xs">{t("newMacro.description")}</DialogDescription>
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
