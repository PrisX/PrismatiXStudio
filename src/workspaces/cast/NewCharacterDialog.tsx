import * as React from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {FilePlus2, FolderOpen, Loader2, UserRoundPlus} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import {fs} from "@/lib/host/bridge";
import {isTauri, pickFiles, pickFolder} from "@/lib/host/native";
import {dirname, join, stem, useProject} from "@/lib/project/store";
import {fileKind} from "@/lib/project/assets";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, Picker, inputClass} from "@/components/studio/fields";
import {Segmented} from "@/components/studio/primitives";
import {newAliasPattern, slugify, stripCommonPrefix} from "@/lib/cast/character";
import {alignDefault, changeCharacter, createCharacter, expressionsFromFiles} from "@/lib/cast/edit";
import {bringIntoProject, imageExtensions, incomingName, type IncomingFile} from "@/lib/cast/host";
import {DropHint, useFileDrop, useFileInput} from "./shared";

// A new character: a display name, the alias Story writes, and optionally
// its sprites (image files, or a folder of them via `prismatix add character
// --from`).

type Source = "empty" | "files" | "folder";

export function NewCharacterDialog({open, onOpenChange, initialFiles, onCreated}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  initialFiles: IncomingFile[];
  onCreated(path: string): void;
}) {
  const t = useT(cast);
  const root = useProject((state) => state.root) ?? "";
  const characters = useProject((state) => state.characters);
  const files = useProject((state) => state.files);
  const [name, setName] = React.useState("");
  const [alias, setAlias] = React.useState("");
  const [aliasEdited, setAliasEdited] = React.useState(false);
  const [source, setSource] = React.useState<Source>("empty");
  const [items, setItems] = React.useState<IncomingFile[]>([]);
  const [folder, setFolder] = React.useState<string | undefined>();
  const [busy, setBusy] = React.useState(false);

  const initialRef = React.useRef(initialFiles);
  initialRef.current = initialFiles;
  React.useEffect(() => {
    if (!open) return;
    const initial = initialRef.current;
    setName("");
    setAlias("");
    setAliasEdited(false);
    setItems(initial);
    setSource(initial.length > 0 ? "files" : "empty");
    setFolder(undefined);
  }, [open]);

  const taken = React.useMemo(() => new Set(characters.flatMap((character) => [...(character.doc?.aliases ?? [character.alias]), character.displayName])), [characters]);
  const effectiveAlias = aliasEdited ? alias : slugify(name)?.replace(/^[^A-Za-z]+/u, "").replace(/\./gu, "-").slice(0, 64) ?? "";
  const aliasError = !effectiveAlias ? t("new.aliasRequired") : !newAliasPattern.test(effectiveAlias) ? t("new.aliasPattern")
    : taken.has(effectiveAlias) ? t("issue.aliasTaken", {alias: effectiveAlias, owner: characters.find((character) => character.alias === effectiveAlias)?.displayName ?? "—"}) : null;
  const nameError = name.trim() && taken.has(name.trim()) ? t("new.nameTaken") : null;

  const folders = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const file of files) {
      if (file.kind !== "file" || !/\.(?:png|webp|jpe?g|pxportrait)$/iu.test(file.path)) continue;
      const rel = dirname(file.path).slice(root.length + 1);
      if (!rel || rel.startsWith(".prismatix") || rel.startsWith("node_modules")) continue;
      counts.set(rel, (counts.get(rel) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [files, root]);

  const addItems = (next: IncomingFile[]) => {
    setItems((current) => [...current, ...next]);
    setSource("files");
  };
  const drop = useFileDrop(addItems, {enabled: open});
  const input = useFileInput(addItems);
  const chooseFiles = async () => {
    if (isTauri()) {
      const paths = await pickFiles({title: t("bulk.choose"), extensions: imageExtensions, name: t("picker.images")});
      if (paths.length > 0) addItems(paths.map((path) => ({kind: "path", path})));
    } else input.open();
  };
  const chooseFolder = async () => {
    const picked = await pickFolder(t("new.folderTitle"));
    if (picked) setFolder(picked.startsWith(`${root}/`) ? picked.slice(root.length + 1) : picked);
  };

  const canCreate = !!name.trim() && !aliasError && !nameError && !busy &&
    (source === "empty" || (source === "files" && items.length > 0) || (source === "folder" && !!folder));

  const create = async () => {
    if (!canCreate) return;
    setBusy(true);
    try {
      const displayName = name.trim();
      let from: string | undefined;
      if (source === "folder" && folder) {
        if (/^(?:[A-Za-z]:|\/)/u.test(folder)) {
          // A folder outside the project is copied in first.
          const imported = await fs.import([folder], join(root, "Assets/Characters"));
          from = imported[0]!.path.slice(root.length + 1);
        } else from = folder;
      }
      const path = await createCharacter({alias: effectiveAlias, displayName, from});
      if (source === "files" && items.length > 0) {
        const brought = await bringIntoProject(items, join(root, `Assets/Characters/${effectiveAlias}`));
        const rels = brought.map((result) => result.path.slice(root.length + 1));
        const names = stripCommonPrefix(rels.map((rel) => stem(rel)), effectiveAlias);
        const renamed = new Map(rels.map((rel, index) => [rel, names[index]!]));
        await changeCharacter(path, (doc) => alignDefault({
          ...doc,
          expressions: [...doc.expressions, ...expressionsFromFiles(rels).map((expression) => {
            const short = renamed.get(expression.assetPath!) ?? expression.name;
            return {...expression, name: short, aliases: short.toLowerCase() === "default" ? expression.aliases.filter((item) => item !== "default") : expression.aliases};
          })],
        }), {immediate: true});
        await useProject.getState().refreshFiles();
      }
      toast(t("toast.characterCreated", {name: displayName}));
      onOpenChange(false);
      onCreated(path);
    } catch (error) {
      showError(t("error.create", {message: errorText(error)}), error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="glass-strong max-w-lg border-white/10 bg-popover p-5">
        <DialogHeader>
          <DialogTitle className="text-sm">{t("new.title")}</DialogTitle>
          <DialogDescription className="text-xs">{t("new.description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label={t("field.displayName")} hint={nameError ?? undefined}>
            <input autoFocus value={name} placeholder={t("new.namePlaceholder")} onChange={(event) => setName(event.target.value)} className={cn(inputClass, "h-8 text-sm")} />
          </Field>
          <Field label={t("field.alias")} hint={aliasError && (aliasEdited || name) ? <span className="text-danger">{aliasError}</span> : t("new.aliasHint", {alias: effectiveAlias || "hikari"})}>
            <input
              value={effectiveAlias}
              placeholder="hikari"
              spellCheck={false}
              onChange={(event) => {
                setAlias(event.target.value.trim());
                setAliasEdited(true);
              }}
              className={cn(inputClass, "h-8 font-mono")}
            />
          </Field>
          <Field label={t("new.sprites")}>
            <Segmented<Source> value={source} onChange={setSource} options={[
              {value: "empty", label: t("new.source.empty")},
              {value: "files", label: t("new.source.files")},
              {value: "folder", label: t("new.source.folder")},
            ]} />
          </Field>
          {source === "empty" && <p className="pl-[96px] text-2xs text-faint-foreground">{t("new.emptyHint")}</p>}
          {source === "files" && (
            <div ref={drop.ref} {...drop.props} className="relative ml-[96px]">
              <button
                type="button"
                onClick={() => void chooseFiles()}
                className="flex min-h-20 w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-white/15 px-3 py-3 text-xs text-muted-foreground hover:border-white/30 hover:text-foreground"
              >
                <FilePlus2 className="size-4" strokeWidth={1.5} />
                {items.length > 0 ? t("new.filesChosen", {count: items.length}) : t("bulk.dropOrChoose")}
                {items.length > 0 && (
                  <span className="line-clamp-2 text-2xs text-faint-foreground">{items.slice(0, 8).map(incomingName).join(" · ")}{items.length > 8 ? " …" : ""}</span>
                )}
              </button>
              <DropHint active={drop.active} label={t("drop.newCharacter")} />
              {input.element}
            </div>
          )}
          {source === "folder" && (
            <div className="ml-[96px] flex items-center gap-1.5">
              <Picker
                className="min-w-0 flex-1"
                value={folder}
                placeholder={t("new.folderPick")}
                options={folders.map(([path, count]) => ({value: path, label: path, detail: t("new.imageCount", {count})}))}
                onCommit={setFolder}
              />
              {isTauri() && (
                <Button variant="secondary" size="sm" className="h-7" onClick={() => void chooseFolder()}><FolderOpen strokeWidth={1.75} />{t("new.browse")}</Button>
              )}
            </div>
          )}
          {source === "folder" && folder && (
            <p className="ml-[96px] text-2xs text-faint-foreground">
              {t("new.folderHint", {count: files.filter((file) => file.kind === "file" && dirname(file.path) === join(root, folder) && (fileKind(file.path) === "image" || fileKind(file.path) === "portrait")).length})}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>{t("action.cancel")}</Button>
          <Button size="sm" onClick={() => void create()} disabled={!canCreate}>
            {busy ? <Loader2 className="animate-spin" strokeWidth={1.75} /> : <UserRoundPlus strokeWidth={1.75} />}
            {t("action.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
