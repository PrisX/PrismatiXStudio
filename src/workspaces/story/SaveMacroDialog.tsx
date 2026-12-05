import {useMemo, useState} from "react";
import {toast} from "sonner";
import {Braces} from "lucide-react";
import {useT} from "@/lib/i18n";
import {commandLabel, paramLabel, story, valueLabel} from "@/lib/i18n/messages/story";
import {common} from "@/lib/i18n/messages/common";
import {fs} from "@/lib/host/bridge";
import {join, useProject} from "@/lib/project/store";
import {allCommandSpecs, commandSpec} from "@/lib/story/catalog";
import {locateParam} from "@/lib/story/edit";
import {planMacro, typeOfKind, uniqueName, type MacroCandidate} from "@/lib/story/macros";
import type {CommandBlock} from "@/lib/story/model";
import {decodeStoryArgValue, normalizeStoryName} from "@/lib/story/sdk/story-syntax.js";
import {reservedStoryNames} from "@/lib/extensions/stories";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Field, TextInput} from "@/components/studio/fields";
import {InfoTip} from "@/components/studio/info-tip";
import {doc, replaceRowsWithLine, selectionRange} from "./controller";
import {transitionLabel} from "./staging-ui";

// "存成自訂指令…": selected command rows become a command of the project's
// own. The author names it, says in a sentence what it does (its label),
// and ticks which values change from one use to the next; each ticked value
// becomes a typed field (its type is the kind of value it was) whose default
// is the value. The definition goes into the project's shared macro file
// (`storyMacros`, created as Story/_macros.pxstory when the project has
// none) and the rows are replaced by one call: one undo step in the scene.

const macroFile = "Story/_macros.pxstory";
const namePattern = /^[\p{ID_Start}][\p{ID_Continue}-]*$/u;

/** The same value used in several places is one field. */
interface Group {
  key: string;
  raw: string;
  paramName: string;
  candidates: MacroCandidate[];
}

/** The selected rows (blank ones at the edges left out), when every one is a command the catalog knows. */
export function selectedCommandRows(): {first: number; last: number; rows: CommandBlock[]} | null {
  const list = doc?.model.blocks ?? [];
  let [first, last] = selectionRange();
  while (first <= last && list[first]?.kind === "blank") first += 1;
  while (last >= first && list[last]?.kind === "blank") last -= 1;
  if (last < first) return null;
  const rows = list.slice(first, last + 1);
  if (!rows.every((row): row is CommandBlock => row.kind === "command" && commandSpec(row.name) !== undefined && !commandSpec(row.name)?.block)) return null;
  return {first, last, rows};
}

function candidatesOf(rows: readonly CommandBlock[]): Group[] {
  const groups = new Map<string, Group>();
  rows.forEach((row, at) => {
    const spec = commandSpec(row.name);
    if (!spec) return;
    for (const param of spec.params) {
      const index = locateParam(spec, param, row.args);
      if (index < 0) continue;
      const raw = row.args[index]!.raw;
      const type = typeOfKind(param.kind);
      const key = `${type ? JSON.stringify(type) : "text"}\u0000${raw}`;
      const candidate: MacroCandidate = {row: at, arg: index, raw, paramName: param.name, ...(type ? {type} : {})};
      const group = groups.get(key) ?? {key, raw, paramName: param.name, candidates: []};
      group.candidates.push(candidate);
      groups.set(key, group);
    }
  });
  return [...groups.values()];
}

export function SaveMacroDialog({open, onOpenChange}: {open: boolean; onOpenChange(open: boolean): void}) {
  const t = useT(story);
  const tc = useT(common);
  const selection = useMemo(() => (open ? selectedCommandRows() : null), [open]);
  const groups = useMemo(() => (selection ? candidatesOf(selection.rows) : []), [selection]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [ticked, setTicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const normalized = normalizeStoryName(name.trim());
  const taken = normalized !== "" && (reservedStoryNames.has(normalized) || allCommandSpecs().some((spec) => spec.name === normalized));
  const bad = normalized !== "" && !namePattern.test(normalized);
  /** What the value is, in the author's words: "背景" for a background's picture, else the field ("角色", "表情"). */
  const what = (group: Group) => {
    const row = selection!.rows[group.candidates[0]!.row]!;
    return group.paramName === "asset" || group.paramName === "style" ? commandLabel(t, row.name) : paramLabel(t, group.paramName);
  };
  const shown = (group: Group) => {
    const kind = commandSpec(selection!.rows[group.candidates[0]!.row]!.name)?.params.find((param) => param.name === group.paramName)?.kind;
    const value = decodeStoryArgValue(group.raw);
    if (kind?.type === "position") return valueLabel(t, value);
    if (kind?.type === "transition") return transitionLabel(t, value);
    if (kind?.type === "character") return useProject.getState().characters.find((item) => item.alias === value)?.displayName ?? value;
    return value;
  };

  const create = async () => {
    if (!selection || !normalized || taken || bad) return;
    const root = useProject.getState().root;
    const manifest = useProject.getState().manifest;
    if (!root || !manifest) return;
    setBusy(true);
    try {
      const fields = new Set<string>();
      const chosen = groups.filter((group) => ticked[group.key] !== undefined).flatMap((group) => {
        const param = uniqueName(ticked[group.key] || what(group), fields);
        fields.add(param);
        return group.candidates.map((candidate) => ({...candidate, param}));
      });
      const plan = planMacro({name: normalized, description: description.trim() || undefined, rows: selection.rows, chosen});
      const definition = plan.definition;
      // The shared macro file: the project's first, or a new one listed in prismatix.json.
      const rel = manifest.storyMacros?.[0] ?? macroFile;
      const path = join(root, rel);
      const exists = (await fs.stat(path)).exists;
      if (exists) {
        const text = await useProject.getState().loadText(path);
        const separator = text === "" || text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
        useProject.getState().setText(path, `${text}${separator}${definition.join("\n")}\n`, {immediate: true});
      } else {
        await fs.write(path, `${definition.join("\n")}\n`);
      }
      if (!manifest.storyMacros?.includes(rel)) {
        await useProject.getState().updateManifest((next) => ({...next, storyMacros: [...(next.storyMacros ?? []), rel]}));
      } else {
        await useProject.getState().refreshFiles();
      }
      if (replaceRowsWithLine(selection.first, selection.last, plan.call)) {
        toast.success(t("macro.created", {name: description.trim() || normalized, count: selection.rows.length}));
      }
      onOpenChange(false);
      setName("");
      setDescription("");
      setTicked({});
    } catch (error) {
      toast.error(t("macro.failed"), {description: error instanceof Error ? error.message : String(error)});
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[30rem]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Braces className="size-4" strokeWidth={1.75} />{t("macro.saveTitle")}</DialogTitle>
          <DialogDescription className="sr-only">{t("macro.valuesHint")}</DialogDescription>
        </DialogHeader>
        {!selection ? (
          <p className="text-sm text-muted-foreground">{t("macro.onlyCommands")}</p>
        ) : (
          <div className="space-y-3">
            <Field label={t("macro.description")}>
              <TextInput value={description} onCommit={setDescription} placeholder={t("macro.descriptionPlaceholder")} />
            </Field>
            <Field label={t("macro.name")} hint={taken ? <span className="text-warning">{t("macro.nameTaken")}</span> : bad ? <span className="text-warning">{t("macro.nameBad")}</span> : undefined}>
              <TextInput value={name} onCommit={setName} placeholder={t("macro.namePlaceholder")} />
            </Field>
            <div className="space-y-1.5">
              <p className="flex items-center gap-1 text-sm font-medium text-foreground">{t("macro.values")}<InfoTip>{t("macro.valuesHint")}</InfoTip></p>
              {groups.length === 0 && <p className="text-sm text-muted-foreground">{t("macro.noValues")}</p>}
              <div className="max-h-64 space-y-1 overflow-y-auto">
                {groups.map((group) => {
                  const on = ticked[group.key] !== undefined;
                  return (
                    <div key={group.key} className="flex items-center gap-2 rounded-md px-1 py-0.5 hover:bg-white/[0.04]">
                      <Checkbox
                        checked={on}
                        aria-label={`${what(group)}: ${shown(group)}`}
                        onCheckedChange={(value) => setTicked((current) => {
                          const next = {...current};
                          if (value === true) next[group.key] = what(group);
                          else delete next[group.key];
                          return next;
                        })}
                      />
                      <span className="w-20 shrink-0 truncate text-sm text-muted-foreground">{what(group)}</span>
                      <span className="min-w-0 flex-1 truncate text-sm text-foreground">{shown(group)}</span>
                      {group.candidates.length > 1 && <span className="shrink-0 text-sm text-faint-foreground">×{group.candidates.length}</span>}
                      {on && (
                        <span className="w-28 shrink-0">
                          <TextInput value={ticked[group.key]} onCommit={(value) => setTicked((current) => ({...current, [group.key]: value}))} placeholder={t("macro.field")} />
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{tc("action.cancel")}</Button>
          <Button disabled={!selection || !normalized || taken || bad || busy} onClick={() => void create()}>{t("macro.create")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
