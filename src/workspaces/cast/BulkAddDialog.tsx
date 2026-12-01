import * as React from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {FilePlus2, Loader2, Smile} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import {fs} from "@/lib/host/bridge";
import {isTauri, pickFiles} from "@/lib/host/native";
import {join, useProject} from "@/lib/project/store";
import type {CharacterDocument, CharacterExpression} from "@/lib/project/types";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {inputClass} from "@/components/studio/fields";
import {Pill, Segmented} from "@/components/studio/primitives";
import {
  faceTarget, findExpression, isDefaultStem, isIdentifier, lookupKeys, setDefault, slugify, stripCommonPrefix, uniqueKey,
} from "@/lib/cast/character";
import {changeCharacter, characterFolder, undoText} from "@/lib/cast/edit";
import {bringIntoProject, imageExtensions, incomingName, incomingPreview, type IncomingFile} from "@/lib/cast/host";
import {DropHint, useFileDrop, useFileInput} from "./shared";
import {useCastUi} from "./state";

// Many images at once become expressions: names come from the file names
// (a shared prefix such as `hikari-` is dropped), `face_<name>` files become
// message-window faces, and a review table shows every result first.

type Conflict = "replace" | "skip" | "both";

interface Row {
  id: number;
  item: IncomingFile;
  file: string;
  stem: string;
  include: boolean;
  name: string;
  alias: string;
  /** Name of the expression this file is the face of. */
  faceFor?: string;
}

function stemOf(name: string) {
  return name.replace(/\.[^.]+$/u, "");
}

function inferRows(items: readonly IncomingFile[], doc: CharacterDocument, alias: string, startId: number): Row[] {
  const files = items.map((item) => incomingName(item));
  const stems = files.map(stemOf);
  const faceTargets = stems.map((stem) => faceTarget(stem));
  const plain = stems.filter((_, index) => !faceTargets[index]);
  const stripped = stripCommonPrefix(plain, alias);
  const nameOfStem = new Map(plain.map((stem, index) => [stem, stripped[index]!]));
  const plainNames = new Set(stripped);
  return items.map((item, index) => {
    const stem = stems[index]!;
    const target = faceTargets[index];
    if (target) {
      const strippedTarget = stripCommonPrefix([target], alias)[0] ?? target;
      const match = [target, strippedTarget, nameOfStem.get(target)].find((candidate) =>
        candidate !== undefined && (plainNames.has(candidate) || findExpression(doc, candidate) >= 0));
      if (match) return {id: startId + index, item, file: files[index]!, stem, include: true, name: match, alias: "", faceFor: match};
    }
    const name = nameOfStem.get(stem) ?? stem;
    return {id: startId + index, item, file: files[index]!, stem, include: true, name, alias: isIdentifier(name) ? "" : slugify(stem) ?? ""};
  });
}

export function BulkAddDialog({open, onOpenChange, path, doc, alias, initial}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  path: string;
  doc: CharacterDocument;
  alias: string;
  initial: IncomingFile[];
}) {
  const t = useT(cast);
  const root = useProject((state) => state.root) ?? "";
  const [rows, setRows] = React.useState<Row[]>([]);
  const [folder, setFolder] = React.useState(() => characterFolder(doc, alias));
  const [conflict, setConflict] = React.useState<Conflict>("replace");
  const [busy, setBusy] = React.useState(false);
  const nextId = React.useRef(0);

  const addItems = React.useCallback((items: IncomingFile[]) => {
    setRows((current) => {
      const all = [...current.map((row) => row.item), ...items];
      const inferred = inferRows(all, doc, alias, nextId.current);
      nextId.current += all.length;
      // Keep what the author already edited.
      const edited = new Map(current.map((row) => [row.item, row]));
      return inferred.map((row) => {
        const before = edited.get(row.item);
        return before ? {...row, include: before.include, name: before.name, alias: before.alias, faceFor: before.faceFor} : row;
      });
    });
  }, [doc, alias]);

  React.useEffect(() => {
    if (!open) return;
    setRows([]);
    setFolder(characterFolder(doc, alias));
    if (initial.length > 0) addItems(initial);
    // Only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const previewCache = React.useRef(new Map<IncomingFile, string>());
  const preview = (item: IncomingFile) => {
    let url = previewCache.current.get(item);
    if (!url) {
      url = incomingPreview(item);
      previewCache.current.set(item, url);
    }
    return url;
  };
  React.useEffect(() => {
    if (open) return;
    for (const [item, url] of previewCache.current) if (item.kind === "file") URL.revokeObjectURL(url);
    previewCache.current.clear();
  }, [open]);

  const drop = useFileDrop(addItems, {enabled: open});
  const input = useFileInput(addItems);
  const choose = async () => {
    if (isTauri()) {
      const paths = await pickFiles({title: t("bulk.choose"), extensions: imageExtensions, name: t("picker.images")});
      if (paths.length > 0) addItems(paths.map((item) => ({kind: "path", path: item})));
    } else input.open();
  };

  const update = (id: number, changes: Partial<Row>) => setRows((current) => current.map((row) => (row.id === id ? {...row, ...changes} : row)));

  // What happens to each row.
  const included = rows.filter((row) => row.include);
  const nameCounts = new Map<string, number>();
  for (const row of included) if (!row.faceFor) nameCounts.set(row.name, (nameCounts.get(row.name) ?? 0) + 1);
  const status = (row: Row): {tone: "neutral" | "blue" | "warning" | "danger" | "success"; text: string} => {
    if (!row.include) return {tone: "neutral", text: t("bulk.status.skipped")};
    if (row.faceFor) return {tone: "neutral", text: t("bulk.status.face", {name: row.faceFor})};
    if (!row.name.trim()) return {tone: "danger", text: t("issue.nameMissing")};
    if (row.alias && !isIdentifier(row.alias)) return {tone: "danger", text: t("bulk.status.badAlias")};
    if ((nameCounts.get(row.name) ?? 0) > 1) return {tone: "danger", text: t("bulk.status.duplicate")};
    if (findExpression(doc, row.name) >= 0 || (row.alias && findExpression(doc, row.alias) >= 0))
      return conflict === "replace" ? {tone: "warning", text: t("bulk.status.replace")} : conflict === "skip"
        ? {tone: "neutral", text: t("bulk.status.exists")} : {tone: "success", text: t("bulk.status.renamed")};
    return {tone: "success", text: t("bulk.status.new")};
  };
  const blocking = included.some((row) => status(row).tone === "danger");
  const effective = included.filter((row) => status(row).text !== t("bulk.status.exists"));

  const apply = async () => {
    if (effective.length === 0 || blocking) return;
    setBusy(true);
    try {
      const destination = join(root, folder.replace(/^\/+|\/+$/gu, ""));
      const brought = await bringIntoProject(effective.map((row) => row.item), destination);
      const relOf = new Map(brought.map((result) => [result.item, result.path.slice(root.length + 1)]));
      const copied = brought.filter((result) => result.copied).map((result) => result.path);
      let firstNew = -1;
      await changeCharacter(path, (current) => {
        let next = structuredClone(current);
        const wasEmpty = next.expressions.length === 0;
        const taken = lookupKeys(next);
        const added: CharacterExpression[] = [];
        const ordered = [...effective.filter((row) => !row.faceFor)];
        if (wasEmpty) ordered.sort((a, b) => Number(isDefaultStem(b.stem)) - Number(isDefaultStem(a.stem)));
        for (const row of ordered) {
          const rel = relOf.get(row.item);
          if (!rel) continue;
          const existing = Math.max(findExpression(next, row.name), row.alias ? findExpression(next, row.alias) : -1);
          if (existing >= 0 && conflict === "replace") {
            next.expressions[existing] = {...next.expressions[existing]!, assetPath: rel};
            continue;
          }
          const name = uniqueKey(row.name.trim(), taken);
          taken.add(name);
          const aliases: string[] = [];
          if (row.alias && row.alias !== name) {
            const value = uniqueKey(row.alias, taken);
            taken.add(value);
            aliases.push(value);
          }
          added.push({name, aliases, assetPath: rel});
        }
        firstNew = added.length > 0 ? next.expressions.length : -1;
        next.expressions.push(...added);
        for (const row of effective.filter((item) => item.faceFor)) {
          const rel = relOf.get(row.item);
          const target = findExpression(next, row.faceFor!);
          if (rel && target >= 0) next.expressions[target] = {...next.expressions[target]!, facePath: rel};
        }
        if (wasEmpty && next.expressions.length > 0) {
          const first = next.expressions[0]!;
          if (isDefaultStem(ordered[0]?.stem ?? "") && !first.aliases.includes("default") && first.name.toLowerCase() !== "default")
            next = setDefault(next, 0);
        }
        return next;
      }, {immediate: true});
      await useProject.getState().refreshFiles();
      if (firstNew >= 0) useCastUi.getState().selectExpression(firstNew);
      onOpenChange(false);
      toast(t("toast.expressionsAdded", {count: effective.length}), {
        action: copied.length > 0 || effective.length > 0 ? {
          label: t("action.undo"),
          onClick: () => void (async () => {
            undoText(path);
            for (const file of copied) await fs.trash(file, root).catch(() => undefined);
            await useProject.getState().refreshFiles();
          })(),
        } : undefined,
      });
    } catch (error) {
      showError(t("error.import", {message: errorText(error)}), error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="glass-strong flex max-h-[86vh] max-w-3xl flex-col gap-3 border-white/10 bg-popover p-5 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="text-sm">{t("bulk.title", {name: doc.displayName})}</DialogTitle>
          <DialogDescription className="text-xs">{t("bulk.description")}</DialogDescription>
        </DialogHeader>
        <div ref={drop.ref} {...drop.props} className="relative flex min-h-0 flex-1 flex-col">
          {rows.length === 0 ? (
            <button
              type="button"
              onClick={() => void choose()}
              className="flex h-48 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 text-xs text-muted-foreground transition-colors hover:border-white/30 hover:text-foreground"
            >
              <FilePlus2 className="size-5" strokeWidth={1.5} />
              <span>{t("bulk.dropOrChoose")}</span>
              <span className="text-2xs text-faint-foreground">{t("bulk.namingHint")}</span>
            </button>
          ) : (
            <div className="well min-h-0 flex-1 overflow-y-auto rounded-md">
              <table className="w-full text-xs">
                <thead className="sticky top-0 z-10 bg-popover text-2xs text-faint-foreground">
                  <tr className="hairline-b">
                    <th className="w-8 py-1.5 pl-2 text-left font-normal">
                      <Checkbox
                        checked={rows.every((row) => row.include) ? true : rows.some((row) => row.include) ? "indeterminate" : false}
                        onCheckedChange={(checked) => setRows((current) => current.map((row) => ({...row, include: checked === true})))}
                      />
                    </th>
                    <th className="w-12 font-normal" />
                    <th className="px-2 text-left font-normal">{t("bulk.col.file")}</th>
                    <th className="px-2 text-left font-normal">{t("field.name")}</th>
                    <th className="px-2 text-left font-normal">{t("bulk.col.alias")}</th>
                    <th className="px-2 pr-3 text-right font-normal">{t("bulk.col.result")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const state = status(row);
                    return (
                      <tr key={row.id} className={cn("hairline-b", !row.include && "opacity-45")}>
                        <td className="py-1 pl-2"><Checkbox checked={row.include} onCheckedChange={(checked) => update(row.id, {include: checked === true})} /></td>
                        <td className="py-1">
                          <div className="checker size-10 overflow-hidden rounded">
                            <img src={preview(row.item)} alt="" loading="lazy" className="size-full object-contain" />
                          </div>
                        </td>
                        <td className="max-w-40 truncate px-2 font-mono text-2xs text-muted-foreground" title={row.file}>{row.file}</td>
                        <td className="px-2">
                          {row.faceFor ? (
                            <span className="inline-flex items-center gap-1 text-muted-foreground"><Smile className="size-3" strokeWidth={1.75} />{row.faceFor}
                              <button type="button" className="ml-1 text-2xs text-faint-foreground underline-offset-2 hover:underline" onClick={() => update(row.id, {faceFor: undefined, name: row.stem})}>
                                {t("bulk.notFace")}
                              </button>
                            </span>
                          ) : (
                            <input value={row.name} onChange={(event) => update(row.id, {name: event.target.value})} className={cn(inputClass, "h-6")} spellCheck={false} />
                          )}
                        </td>
                        <td className="px-2">
                          {!row.faceFor && (
                            <input value={row.alias} placeholder="—" onChange={(event) => update(row.id, {alias: event.target.value.trim()})} className={cn(inputClass, "h-6 font-mono")} spellCheck={false} />
                          )}
                        </td>
                        <td className="px-2 pr-3 text-right"><Pill tone={state.tone}>{state.text}</Pill></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <DropHint active={drop.active} label={t("drop.expressions")} />
        </div>
        {input.element}
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
          <span className="text-xs text-muted-foreground">{t("bulk.folder")}</span>
          <input value={folder} onChange={(event) => setFolder(event.target.value)} className={cn(inputClass, "font-mono")} spellCheck={false} />
          <span className="text-xs text-muted-foreground">{t("bulk.whenExists")}</span>
          <Segmented<Conflict> value={conflict} onChange={setConflict} className="w-fit" options={[
            {value: "replace", label: t("bulk.conflict.replace")},
            {value: "both", label: t("bulk.conflict.both")},
            {value: "skip", label: t("bulk.conflict.skip")},
          ]} />
        </div>
        <DialogFooter className="items-center">
          {rows.length > 0 && (
            <Button variant="ghost" size="sm" className="mr-auto" onClick={() => void choose()}><FilePlus2 strokeWidth={1.75} />{t("bulk.more")}</Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>{t("action.cancel")}</Button>
          <Button size="sm" onClick={() => void apply()} disabled={busy || blocking || effective.length === 0}>
            {busy && <Loader2 className="animate-spin" strokeWidth={1.75} />}
            {t("bulk.apply", {count: effective.length})}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
