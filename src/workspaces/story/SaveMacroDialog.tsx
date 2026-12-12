import {useEffect, useMemo, useState} from "react";
import {create} from "zustand";
import {toast} from "sonner";
import {Braces, CircleAlert, Loader2, Merge} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story, valueLabel, type StoryKey} from "@/lib/i18n/messages/story";
import {common} from "@/lib/i18n/messages/common";
import {fs, story as storyBridge, type StoryCommandExtraction} from "@/lib/host/bridge";
import {join, useProject} from "@/lib/project/store";
import {allCommandSpecs} from "@/lib/story/catalog";
import {fieldProblem, finishExtraction, proposedFieldName, sameCharacterFields, withCommandInFile, type ExtractedField} from "@/lib/story/macros";
import {storyMacroParameterTypes} from "@/lib/story/sdk/story-macro-types.js";
import {normalizeStoryName} from "@/lib/story/sdk/story-syntax.js";
import {reservedStoryNames} from "@/lib/extensions/stories";
import {diagnosticHeadline, diagnosticHint} from "@/components/studio/diagnostic-text";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Field, TextInput} from "@/components/studio/fields";
import {InfoTip} from "@/components/studio/info-tip";
import {doc, revealLine, selectionRange, useEditor, writeText} from "./controller";
import {sourceSelectionLines} from "./source-selection";
import {transitionLabel} from "./staging-ui";
import {FieldRow} from "./CommandFields";

// "存成自訂指令…": the selected lines (block or source view) become a command
// of the project's own. The engine's Authoring SDK proposes it
// (extractStoryCommand, through the bridge): the characters, positions and
// files the lines name become typed fields, and it refuses a selection that
// cuts a block or holds labels, saying what to select. The author names the
// command, says what it does, and for each field may rename it, retype it,
// keep it as a default or ask for it at every use, and describe it. The
// definition goes into this file (only it may call the command) or the
// project's shared commands file (`storyMacros`, created as
// Story/_macros.pxstory when there is none); the lines become one call, in
// one undo step of the scene.

const macroFile = "Story/_macros.pxstory";
const namePattern = /^[\p{ID_Start}][\p{ID_Continue}-]*$/u;
/** A name no project uses, for the first proposal (the parameters do not depend on the name). */
const probeName = "studio_proposed_command";

interface SaveCommandState {
  /** 1-based, inclusive lines of the open Story; null: closed. */
  range: {startLine: number; endLine: number} | null;
}

export const useSaveCommand = create<SaveCommandState>(() => ({range: null}));

/** The lines the author selected, in either view, blank lines at the edges left out; null when none. */
export function selectedLines(): {startLine: number; endLine: number} | null {
  if (!doc) return null;
  if (useEditor.getState().mode === "source") {
    const lines = sourceSelectionLines();
    if (!lines) return null;
    const text = doc.text.split(/\r?\n/u);
    let [start, end] = lines;
    while (start < end && (text[start - 1] ?? "").trim() === "") start += 1;
    while (end > start && (text[end - 1] ?? "").trim() === "") end -= 1;
    return {startLine: start, endLine: end};
  }
  const list = doc.model.blocks;
  let [first, last] = selectionRange();
  while (first <= last && list[first]?.kind === "blank") first += 1;
  while (last >= first && list[last]?.kind === "blank") last -= 1;
  if (last < first) return null;
  return {startLine: doc.starts[first]! + 1, endLine: doc.starts[last]! + list[last]!.lines.length};
}

/** Opens the dialog on the current selection. */
export function openSaveCommand(): boolean {
  const range = selectedLines();
  if (!range) return false;
  useSaveCommand.setState({range});
  return true;
}

/** The type names a field may take, in the order the picker shows them. */
const typeChoices = storyMacroParameterTypes;

function typeLabel(t: (key: StoryKey) => string, type: string): string {
  return (typeChoices as readonly string[]).includes(type) ? t(`macro.type.${type}` as StoryKey) : type;
}

export function SaveMacroDialog() {
  const t = useT(story);
  const tc = useT(common);
  const range = useSaveCommand((state) => state.range);
  const open = range !== null;
  const close = () => useSaveCommand.setState({range: null});
  const [proposal, setProposal] = useState<StoryCommandExtraction | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [fields, setFields] = useState<ExtractedField[]>([]);
  const [describing, setDescribing] = useState<string | null>(null);
  const [target, setTarget] = useState<"file" | "shared">("shared");
  const [refusal, setRefusal] = useState<StoryCommandExtraction["diagnostics"]>([]);
  const [busy, setBusy] = useState(false);
  const manifest = useProject((state) => state.manifest);
  const sharedFile = manifest?.storyMacros?.[0] ?? macroFile;
  // A shared commands file itself: its commands are already shared.
  const inShared = !!doc && !!manifest?.storyMacros?.some((rel) => doc!.path.endsWith(rel));

  // The SDK's proposal for these lines, once per opening.
  useEffect(() => {
    if (!range || !doc) return;
    let live = true;
    setProposal(null);
    setRefusal([]);
    setName("");
    setDescription("");
    setDescribing(null);
    setTarget(inShared ? "file" : "shared");
    const root = useProject.getState().root ?? "";
    void storyBridge.extractCommand({projectRoot: root, path: doc.path, text: doc.text, ...range, name: probeName, revision: useProject.getState().revision})
      .then((result) => {
        if (!live) return;
        setProposal(result);
        // Each field named in the interface language from its kind (角色, 背景, 位置 2 …), whatever the engine called it.
        const taken = new Set<string>();
        setFields((result.extraction?.parameters ?? []).map((parameter) => {
          const name = proposedFieldName(typeLabel(t, parameter.type), taken);
          taken.add(name);
          return {from: parameter.name, name, type: parameter.type, value: parameter.value, required: parameter.required};
        }));
      })
      .catch((error: unknown) => live && setProposal({status: "refused", diagnostics: [{severity: "error", code: "", message: error instanceof Error ? error.message : String(error), line: range.startLine, column: 1, endLine: range.startLine, endColumn: 1}]}));
    return () => {
      live = false;
    };
  }, [range]); // eslint-disable-line react-hooks/exhaustive-deps

  const normalized = normalizeStoryName(name.trim());
  const taken = normalized !== "" && (reservedStoryNames.has(normalized) || allCommandSpecs().some((spec) => spec.name === normalized));
  const bad = normalized !== "" && !namePattern.test(normalized);
  const problems = useMemo(() => fields.map((field) => fieldProblem(field, fields)), [fields]);
  const ready = proposal?.status === "ok" && normalized !== "" && !taken && !bad && problems.every((problem) => problem === null);

  /** A value as the author reads it: a character's name, a position's or transition's words. */
  const shown = (field: ExtractedField) => {
    // The engine proposes a character by its id (one field for every spelling); an older one by the spelling the lines used.
    if (field.type === "character") return useProject.getState().characters.find((item) => item.alias === field.value || item.doc?.id === field.value)?.displayName ?? field.value;
    if (field.type === "position") return valueLabel(t, field.value);
    if (field.type === "transition") return transitionLabel(t, field.value);
    return field.value;
  };
  const update = (at: number, change: Partial<ExtractedField>) => setFields((current) => current.map((field, index) => (index === at ? {...field, ...change} : field)));
  // The same character proposed twice (by its name and by its alias): one field can do. The engine
  // merges them itself since 24f85387 (when given the characters); a project's own older engine, or a
  // character file the engine could not read, can still propose two.
  const characterOf = (value: string) => useProject.getState().characters.find((item) =>
    item.alias === value || item.displayName === value || item.doc?.id === value || Object.values(item.doc?.displayNames ?? {}).includes(value))?.alias;
  const doubles = sameCharacterFields(fields, characterOf);
  const merge = (from: string, into: string) => setFields((current) => {
    const target = current.find((field) => field.from === into);
    return current.map((field) => (field.from === from ? {...field, into} : field.from === into && target ? {...field, required: field.required || current.find((item) => item.from === from)!.required} : field));
  });
  const unmerge = (from: string) => setFields((current) => current.map((field) => {
    if (field.from !== from) return field;
    const {into: _into, ...rest} = field;
    return rest;
  }));
  const nameOf = (from: string) => fields.find((field) => field.from === from)?.name ?? from;

  const create = async () => {
    const root = useProject.getState().root;
    const current = useProject.getState().manifest;
    if (!range || !doc || !root || !current || !ready) return;
    setBusy(true);
    try {
      // The SDK again with the real name and description: it checks the name against every command the project has.
      const final = await storyBridge.extractCommand({projectRoot: root, path: doc.path, text: doc.text, ...range, name: normalized,
        ...(description.trim() ? {description: description.trim()} : {}), revision: useProject.getState().revision});
      if (final.status !== "ok" || !final.extraction) {
        setRefusal(final.diagnostics);
        return;
      }
      const made = finishExtraction({name: final.extraction.name, description: description.trim() || undefined, definition: final.extraction.definition, fields});
      const lines = doc.text.split(/\r?\n/u);
      const count = range.endLine - range.startLine + 1;
      if (target === "file") {
        writeText(withCommandInFile(doc.text, range.startLine, range.endLine, made.call, made.definition), `macro:${range.startLine}`);
      } else {
        const rel = current.storyMacros?.[0] ?? macroFile;
        const path = join(root, rel);
        if ((await fs.stat(path)).exists) {
          const text = await useProject.getState().loadText(path);
          const separator = text === "" || text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
          useProject.getState().setText(path, `${text}${separator}${made.definition}`, {immediate: true});
        } else {
          await fs.write(path, made.definition);
        }
        if (!current.storyMacros?.includes(rel)) {
          await useProject.getState().updateManifest((next) => ({...next, storyMacros: [...(next.storyMacros ?? []), rel]}));
        } else {
          await useProject.getState().refreshFiles();
        }
        const newline = doc.text.includes("\r\n") ? "\r\n" : "\n";
        const indent = /^[ \t]*/u.exec(lines[range.startLine - 1] ?? "")?.[0] ?? "";
        writeText([...lines.slice(0, range.startLine - 1), `${indent}${made.call}`, ...lines.slice(range.endLine)].join(newline), `macro:${range.startLine}`);
      }
      // The call is selected where the lines were.
      revealLine(range.startLine);
      toast.success(t("macro.created", {name: description.trim() || normalized, count}));
      close();
    } catch (error) {
      toast.error(t("macro.failed"), {description: error instanceof Error ? error.message : String(error)});
    } finally {
      setBusy(false);
    }
  };

  const shownRefusal = refusal.length > 0 ? refusal : proposal?.status === "refused" ? proposal.diagnostics : [];
  const problemText = (problem: ReturnType<typeof fieldProblem>) => (problem ? t(`macro.field.${problem}` as StoryKey) : undefined);

  return (
    <Dialog open={open} onOpenChange={(value) => !value && close()}>
      <DialogContent className="max-w-[34rem]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Braces className="size-4" strokeWidth={1.75} />{t("macro.saveTitle")}</DialogTitle>
          <DialogDescription>{range ? t("macro.lines", {from: range.startLine, to: range.endLine}) : ""}</DialogDescription>
        </DialogHeader>
        {proposal === null ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{t("macro.reading")}</p>
        ) : proposal.status === "no-sdk" ? (
          <p className="text-sm text-muted-foreground">{t("macro.noSdk")}</p>
        ) : proposal.status === "refused" && refusal.length === 0 ? (
          <Refusal problems={shownRefusal} />
        ) : (
          <div className="space-y-3">
            <Field label={t("macro.description")}>
              <TextInput value={description} onCommit={setDescription} placeholder={t("macro.descriptionPlaceholder")} />
            </Field>
            <Field label={t("macro.name")} hint={taken ? <span className="text-warning">{t("macro.nameTaken")}</span> : bad ? <span className="text-warning">{t("macro.nameBad")}</span> : undefined}>
              <TextInput value={name} onCommit={setName} placeholder={t("macro.namePlaceholder")} />
            </Field>
            {refusal.length > 0 && <Refusal problems={refusal} />}
            <div className="space-y-1.5">
              <p className="flex items-center gap-1 text-sm font-medium text-foreground">{t("macro.fields")}<InfoTip>{t("macro.fieldsHint")}</InfoTip></p>
              {fields.length === 0 && <p className="text-sm text-muted-foreground">{t("macro.noValues")}</p>}
              <div className="max-h-64 space-y-1 overflow-y-auto">
                {fields.map((field, at) => field.into ? (
                  <p key={field.from} className="flex items-center gap-1.5 px-1 py-0.5 text-sm text-muted-foreground">
                    <Merge className="size-3.5 shrink-0 text-cat-system" strokeWidth={1.75} />
                    <span className="min-w-0 truncate">{t("macro.mergedInto", {name: field.name, into: nameOf(field.into)})}</span>
                    <button type="button" onClick={() => unmerge(field.from)} className="shrink-0 rounded px-1 text-sm text-blue hover:underline">{t("macro.unmerge")}</button>
                  </p>
                ) : (
                  <div key={field.from}>
                    <FieldRow
                      name={field.name}
                      onName={(value) => update(at, {name: value})}
                      type={field.type}
                      onType={(value) => update(at, {type: value})}
                      required={field.required}
                      onRequired={(value) => update(at, {required: value})}
                      value={<span title={field.value}>{shown(field)}</span>}
                      problem={problemText(problems[at] ?? null)}
                      open={describing === field.from}
                      onToggle={() => setDescribing((current) => (current === field.from ? null : field.from))}
                      details={<TextInput value={field.description ?? ""} onCommit={(value) => update(at, {description: value})} placeholder={t("macro.fieldDescriptionPlaceholder")} aria-label={t("macro.describeField")} />}
                    />
                    {doubles.filter(([later]) => later === field.from).map(([later, earlier]) => (
                      <p key={later} className="flex items-center gap-1.5 pb-1 pl-6.5 text-sm text-muted-foreground">
                        <span className="min-w-0 truncate">{t("macro.sameCharacter", {name: field.name, other: nameOf(earlier), who: shown(field)})}</span>
                        <button type="button" onClick={() => merge(later, earlier)} className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-white/[0.06] px-1.5 text-sm text-foreground hover:bg-white/[0.11]">
                          <Merge className="size-3.5" strokeWidth={1.75} />{t("macro.merge")}
                        </button>
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            </div>
            {!inShared && (
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-foreground">{t("macro.where")}</p>
                <div className="flex gap-2">
                  {(["shared", "file"] as const).map((where) => (
                    <button
                      key={where}
                      type="button"
                      aria-pressed={target === where}
                      title={where === "shared" ? t("macro.whereSharedHint", {file: sharedFile}) : t("macro.whereFileHint")}
                      onClick={() => setTarget(where)}
                      className={cn(
                        "flex h-8 flex-1 items-center justify-center rounded-md border text-sm transition-colors",
                        target === where ? "border-blue/50 bg-blue/[0.08] text-foreground" : "border-edge-strong text-muted-foreground hover:bg-white/[0.04]",
                      )}
                    >
                      {where === "shared" ? t("macro.whereShared") : t("macro.whereFile")}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={close}>{tc("action.cancel")}</Button>
          {proposal?.status !== "refused" || refusal.length > 0 ? (
            <Button disabled={!ready || busy} onClick={() => void create()}>{busy && <Loader2 className="size-3.5 animate-spin" />}{t("macro.create")}</Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Why the lines cannot become a command, and what to select instead. */
function Refusal({problems}: {problems: StoryCommandExtraction["diagnostics"]}) {
  return (
    <div className="space-y-2">
      {problems.map((problem, at) => {
        const record = {code: problem.code, message: problem.message, hint: problem.hint};
        const hint = diagnosticHint(record);
        return (
          <div key={at} className="flex gap-2 rounded-md border border-warning/30 bg-warning/[0.06] px-3 py-2">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.75} />
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm text-foreground">{diagnosticHeadline(record)}</p>
              {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
