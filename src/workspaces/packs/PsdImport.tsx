import * as React from "react";
import {AlertTriangle, FileImage, FolderInput, Loader2, Star} from "lucide-react";
import {toast} from "sonner";
import {useT} from "@/lib/i18n";
import {packMessages} from "@/lib/i18n/messages/packs";
import {call} from "@/lib/host/bridge";
import {isTauri, pickFiles} from "@/lib/host/native";
import {join, useProject} from "@/lib/project/store";
import {bringIntoProject, type IncomingFile} from "@/lib/cast/host";
import {cn} from "@/lib/utils";
import {errorText} from "@/components/studio/error-toast";
import {rawText} from "@/lib/error-wording";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, Picker, TextInput, inputClass} from "@/components/studio/fields";
import {IssueLine, TextButton} from "@/components/studio/form-bits";
import {useFileInput} from "@/workspaces/cast/shared";
import {usePackEditors} from "./state";

// Import from PSD (engine 524d914e): pick an artist's layered PSD, see its
// sets as expressions and outfits with a picture of each option, rename or
// leave out options, then the bridge writes the layered portraits and the
// character with the engine's own reader (bridge/methods-psd.ts, as
// `prismatix import psd` does).

interface PsdOption {index: number; original: string; name: string; excluded: boolean; picture: string | null}
interface PsdSet {name: string; role: "body" | "expression"; defaultOption: string; options: PsdOption[]}
interface Inspected {width: number; height: number; sets: PsdSet[]; portraits: string[]; defaultPortrait: string; picture: string | null; warnings: string[]}
type Choices = Record<string, {rename?: Record<number, string>; exclude?: number[]}>;

const aliasPattern = /^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u;

/** A Story name from a file name: `Yuki Sprite.psd` → `yuki_sprite`. */
function aliasFrom(file: string): string {
  const stem = file.split("/").pop()!.replace(/\.psd$/iu, "").trim().toLowerCase().replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^[._-]+/u, "");
  return stem || "character";
}

export function PsdImportDialog() {
  const t = useT(packMessages);
  const open = usePackEditors((state) => state.psd.open);
  const close = () => usePackEditors.getState().close("psd");
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="glass-strong flex max-h-[88vh] max-w-3xl flex-col gap-0 overflow-hidden border-white/10 p-0 sm:max-w-3xl" data-testid="psd-import">
        <DialogHeader className="hairline-b px-5 py-3">
          <DialogTitle className="text-base">{t("psd.title")}</DialogTitle>
          <DialogDescription className="text-sm">{t("psd.choose.hint")}</DialogDescription>
        </DialogHeader>
        {open && <PsdImport onClose={close} />}
      </DialogContent>
    </Dialog>
  );
}

function PsdImport({onClose}: {onClose(): void}) {
  const t = useT(packMessages);
  const root = useProject((state) => state.root) ?? "";
  const files = useProject((state) => state.files);
  const characters = useProject((state) => state.characters);
  const psds = React.useMemo(() => files.filter((file) => file.kind === "file" && /\.psd$/iu.test(file.path) && file.path.startsWith(`${root}/`) && !file.path.includes("/node_modules/"))
    .map((file) => file.path.slice(root.length + 1)).sort(), [files, root]);
  const [file, setFile] = React.useState<string | null>(null);
  const [choices, setChoices] = React.useState<Choices>({});
  const [inspected, setInspected] = React.useState<Inspected | null>(null);
  // The short line in the author's language, and the reader's own words (which layer, which mode) behind it.
  const [error, setError] = React.useState<{line: string; raw: string} | null>(null);
  const [busy, setBusy] = React.useState<"reading" | "importing" | null>(null);
  const [alias, setAlias] = React.useState("");
  const [name, setName] = React.useState("");

  // Reads (again) whenever the file or a choice changes: the pictures and the combinations follow.
  const choicesKey = JSON.stringify(choices);
  React.useEffect(() => {
    if (!file) return;
    let cancelled = false;
    setBusy("reading");
    setError(null);
    void call<Inspected>("psd.inspect", {projectRoot: root, file, choices: JSON.parse(choicesKey) as Choices}).then((result) => {
      if (!cancelled) setInspected(result);
    }, (failure: unknown) => {
      if (!cancelled) setError({line: errorText(failure), raw: rawText(failure)});
    }).finally(() => {
      if (!cancelled) setBusy(null);
    });
    return () => {
      cancelled = true;
    };
  }, [file, choicesKey, root]);

  const choose = (rel: string) => {
    setFile(rel);
    setChoices({});
    setInspected(null);
    setAlias(aliasFrom(rel));
    setName(rel.split("/").pop()!.replace(/\.psd$/iu, ""));
  };
  const bring = async (items: IncomingFile[]) => {
    const results = await bringIntoProject(items.slice(0, 1), join(root, "Art"));
    await useProject.getState().refreshFiles();
    if (results[0]) choose(results[0].path.slice(root.length + 1));
  };
  const input = useFileInput((items) => void bring(items), ".psd");
  const pick = async () => {
    if (isTauri()) {
      const paths = await pickFiles({title: t("psd.choose"), extensions: ["psd"], name: "PSD"});
      if (paths.length > 0) await bring([{kind: "path", path: paths[0]!}]);
    } else input.open();
  };

  const setOption = (set: string, index: number, change: {name?: string; excluded?: boolean}) => {
    setChoices((current) => {
      const choice = current[set] ?? {};
      const rename = {...choice.rename};
      if (change.name !== undefined) {
        if (change.name.trim()) rename[index] = change.name.trim();
        else delete rename[index];
      }
      const exclude = new Set(choice.exclude ?? []);
      if (change.excluded === true) exclude.add(index);
      if (change.excluded === false) exclude.delete(index);
      return {...current, [set]: {rename, exclude: [...exclude]}};
    });
  };
  const aliasTaken = characters.some((character) => character.alias === alias);
  const aliasValid = aliasPattern.test(alias);
  const run = async () => {
    if (!file || !inspected) return;
    setBusy("importing");
    try {
      await useProject.getState().saveAll();
      const result = await call<{portraits: string[]; characterFile: string}>("psd.import", {projectRoot: root, file, character: alias, name: name.trim() || alias, choices});
      await useProject.getState().reload();
      toast.success(t("psd.done", {name: name.trim() || alias, count: result.portraits.length}));
      onClose();
    } catch (failure) {
      setError({line: errorText(failure), raw: rawText(failure)});
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {input.element}
      <div className="min-h-0 flex-1 space-y-4 overflow-auto px-5 py-4">
        <div className="flex items-center gap-2">
          <Picker value={file ?? undefined} onCommit={(next) => next && choose(next)} placeholder={t("psd.choose")} className="flex-1"
            options={psds.map((path) => ({value: path, label: path.split("/").pop() ?? path, detail: path, icon: <FileImage className="size-3.5" />}))} />
          <Button size="sm" variant="secondary" onClick={() => void pick()}><FolderInput />{file ? t("psd.another") : t("psd.choose")}</Button>
        </div>
        {busy === "reading" && !inspected && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{t("psd.reading")}</p>}
        {error && <div title={error.raw}><IssueLine level="error">{t("psd.failed", {message: error.line})}</IssueLine></div>}
        {inspected && file && (
          <>
            <div className="flex gap-4">
              {inspected.picture && (
                <div className="checker flex h-56 w-40 shrink-0 items-end justify-center overflow-hidden rounded-lg border border-edge">
                  <img src={inspected.picture} alt="" className="max-h-full max-w-full object-contain" />
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-3">
                <Field label={t("psd.alias")} hint={t("psd.alias.hint")}>
                  <TextInput mono value={alias} onCommit={setAlias} />
                  {!aliasValid && <IssueLine level="error">{t("psd.aliasInvalid")}</IssueLine>}
                </Field>
                <Field label={t("psd.name")}>
                  <TextInput value={name} onCommit={setName} disabled={aliasTaken} />
                </Field>
                <p className="text-sm text-muted-foreground">
                  {t("psd.portraits", {count: inspected.portraits.length})} · <span className="font-mono text-xs">{inspected.defaultPortrait}</span>
                  {busy === "reading" && <Loader2 className="ml-2 inline size-3.5 animate-spin" />}
                </p>
                {inspected.warnings.length > 0 && (
                  <details className="text-sm text-warning">
                    <summary className="cursor-pointer"><AlertTriangle className="mr-1 inline size-3.5" />{t("psd.warnings", {count: inspected.warnings.length})}</summary>
                    <ul className="mt-1 space-y-0.5 text-muted-foreground">{inspected.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
                  </details>
                )}
              </div>
            </div>
            {[...inspected.sets].sort((a, b) => (a.role === b.role ? 0 : a.role === "expression" ? -1 : 1)).map((set) => {
              const kept = set.options.filter((option) => !option.excluded).length;
              return (
                <section key={set.name} className="space-y-2" data-testid={`psd-set-${set.name}`}>
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-semibold">{set.role === "expression" ? t("psd.faces") : t("psd.set", {name: set.name})}</span>
                    <span className="font-mono text-xs text-faint-foreground">*{set.name}</span>
                  </div>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
                    {set.options.map((option) => (
                      <div key={option.index} className={cn("card overflow-hidden rounded-lg", option.excluded && "opacity-50")} data-testid="psd-option">
                        <div className="checker relative flex h-36 items-end justify-center overflow-hidden border-b border-edge">
                          {option.picture ? <img src={option.picture} alt="" className={set.role === "expression" ? "size-full object-contain" : "max-h-full max-w-full object-contain"} /> : <FileImage className="mb-12 size-6 text-faint-foreground" />}
                          {option.name === set.defaultOption && !option.excluded && (
                            <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-black/80 px-1.5 text-xs text-foreground"><Star className="size-3" />{t("psd.default")}</span>
                          )}
                        </div>
                        <div className="space-y-1.5 p-2">
                          <input defaultValue={option.name} aria-label={option.original} className={cn(inputClass, "font-mono")}
                            onBlur={(event) => event.target.value.trim() !== option.name && setOption(set.name, option.index, {name: event.target.value === option.original ? "" : event.target.value})} />
                          <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <Checkbox checked={!option.excluded} disabled={!option.excluded && kept <= 1}
                              onCheckedChange={(checked) => setOption(set.name, option.index, {excluded: checked !== true})} />
                            {t("psd.include")}
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                  {kept <= 1 && <p className="text-sm text-faint-foreground">{t("psd.atLeastOne")}</p>}
                </section>
              );
            })}
          </>
        )}
      </div>
      <DialogFooter className="hairline-t px-5 py-3">
        <TextButton onClick={onClose}>{t("psd.cancel")}</TextButton>
        <Button size="sm" disabled={!inspected || !aliasValid || busy !== null} onClick={() => void run()}>
          {busy === "importing" ? <><Loader2 className="animate-spin" />{t("psd.importing")}</> : t("psd.import")}
        </Button>
      </DialogFooter>
    </>
  );
}
