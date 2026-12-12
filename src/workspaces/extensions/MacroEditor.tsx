import * as React from "react";
import {ArrowDown, ArrowUp, ExternalLink, FileInput, PenLine, Plus, Trash2, Variable} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {extensions as messages} from "@/lib/i18n/messages/extensions";
import {historyStep, undoLatest} from "@/lib/project/history";
import {useProject, type SetTextOptions} from "@/lib/project/store";
import {useNav} from "@/lib/nav";
import {storyFacts} from "@/lib/story/analyze";
import {serializeStory, withChanges} from "@/lib/story/parse";
import type {BodyBlock} from "@/lib/story/model";
import {
  exampleMacroCall, findCalls, macroArgs, macroName, reservedStoryNames, undeclaredReferences, unusedParams,
  type MacroDefinition, type MacroParam, type ProjectStory,
} from "@/lib/extensions/stories";
import {Picker} from "@/components/studio/fields";
import {parseStoryMacroType, storyMacroParameterTypes, storyMacroTypeName, type StoryMacroParameterType} from "@/lib/story/sdk/story-macro-types.js";
import {Pill} from "@/components/studio/primitives";
import {openExternally} from "@/components/studio/open-external";
import {CodeEditor} from "@/components/studio/code-editor";
import {ConflictBanner} from "@/components/studio/document-conflict";
import {CellInput, IssueLine, MiniButton, Snippet, TextButton} from "@/components/studio/form-bits";
import {Block, UsageList} from "./DeclarationEditor";
import {extensionsHistory} from "./history";

// The names the SDK accepts (the Story editor's check): letters of any script, a command's may hold `-`.
const identifier = /^[\p{ID_Start}][\p{ID_Continue}-]*$/u;
const fieldIdentifier = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const forbiddenInBody = /^\s*(?:\*|\[(?:macro|endmacro|id|var)(?:\s|\]))/u;

/** Rewrites one macro block of a Story file; returns false when the macro is gone. */
export function rewriteMacro(path: string, name: string, change: (block: BodyBlock) => BodyBlock | null, options: SetTextOptions = {}): boolean {
  const state = useProject.getState();
  const text = state.documents[path]?.text;
  if (text === undefined) return false;
  const {model} = storyFacts(path, text);
  const index = model.blocks.findIndex((block) => block.kind === "macro" && macroName(block) === name);
  if (index < 0) return false;
  const next = change(model.blocks[index] as BodyBlock);
  const blocks = [...model.blocks];
  if (next === null) {
    blocks.splice(index, 1);
    // Drop one blank line the block leaves behind.
    if (blocks[index]?.kind === "blank" && (index === 0 || blocks[index - 1]?.kind === "blank")) blocks.splice(index, 1);
  } else blocks[index] = next;
  state.setText(path, serializeStory({...model, blocks}), options);
  return true;
}

/** Appends lines to a Story file with one blank line between blocks. */
export function appendToStory(path: string, lines: string[]) {
  const state = useProject.getState();
  const text = state.documents[path]?.text ?? "";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const trimmed = text.replace(/\s*$/u, "");
  state.setText(path, `${trimmed}${trimmed ? `${eol}${eol}` : ""}${lines.join(eol)}${eol}`);
}

export function MacroEditor({macro, macros, stories, extensionCommands, sharedFiles, onRenamed, onMoved}: {
  macro: MacroDefinition;
  macros: MacroDefinition[];
  stories: ProjectStory[];
  extensionCommands: ReadonlySet<string>;
  sharedFiles: ProjectStory[];
  onRenamed(name: string): void;
  onMoved(path: string): void;
}) {
  const t = useT(messages);
  const usages = React.useMemo(() => findCalls(stories, macro.name), [stories, macro.name]);
  const [bodyDraft, setBodyDraft] = React.useState<string | null>(null);
  const bodyText = macro.body.join("\n");
  React.useEffect(() => setBodyDraft(null), [macro.path, macro.name]);

  const nameProblems: string[] = [];
  if (!identifier.test(macro.name)) nameProblems.push(t("macro.issue.identifier"));
  if (reservedStoryNames.has(macro.name)) nameProblems.push(t("macro.issue.reserved"));
  if (extensionCommands.has(macro.name)) nameProblems.push(t("macro.issue.extension"));
  const clash = macros.find((other) => other !== macro && other.name === macro.name && (other.shared || other.path === macro.path || macro.shared));
  if (clash) nameProblems.push(t("macro.issue.duplicate", {path: clash.rel, line: clash.line}));
  const paramNames = new Set<string>();
  const paramProblems = new Map<number, string>();
  macro.params.forEach((param, index) => {
    if (!fieldIdentifier.test(param.name)) paramProblems.set(index, t("macro.issue.paramIdentifier"));
    else if (paramNames.has(param.name)) paramProblems.set(index, t("macro.issue.paramDuplicate"));
    paramNames.add(param.name);
  });
  const body = bodyDraft === null ? macro.body : bodyDraft.split("\n");
  const forbidden = body.filter((line) => forbiddenInBody.test(line));
  const undeclared = undeclaredReferences(body, macro.params);
  const unused = unusedParams(body, macro.params);

  const writeParams = (params: MacroParam[]) => {
    rewriteMacro(macro.path, macro.name, (block) => withChanges(block, {args: macroArgs(macro.name, params)}));
  };
  const rename = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === macro.name) return;
    if (rewriteMacro(macro.path, macro.name, (block) => withChanges(block, {args: macroArgs(trimmed, macro.params)}))) onRenamed(trimmed);
  };
  const changeBody = (text: string) => {
    const lines = text.split("\n");
    if (lines.some((line) => line.trim() === "[endmacro]")) {
      setBodyDraft(text);
      return;
    }
    setBodyDraft(null);
    // Typed in the code editor, which keeps its own undo.
    rewriteMacro(macro.path, macro.name, (block) => withChanges(block, {body: lines}), {history: false});
  };
  const remove = () => {
    const label = t("macro.deleted", {name: macro.name});
    if (!rewriteMacro(macro.path, macro.name, () => null)) return;
    toast(label, {action: {label: t("macro.undo"), onClick: () => undoLatest(extensionsHistory, label)}});
  };
  const moveTo = (target: string) => {
    const state = useProject.getState();
    const text = state.documents[macro.path]?.text;
    if (text === undefined) return;
    const block = storyFacts(macro.path, text).model.blocks.find((item) => item.kind === "macro" && macroName(item) === macro.name);
    if (!block) return;
    const lines = block.lines.map((line) => line.replace(/^[ \t]+(?=\[(?:end)?macro)/u, ""));
    void historyStep(extensionsHistory, t("macro.moved", {name: macro.name}), () => {
      appendToStory(target, lines);
      rewriteMacro(macro.path, macro.name, () => null);
    });
    onMoved(target);
    toast.success(t("macro.moved", {name: macro.name}));
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-6 py-5">
      <ConflictBanner path={macro.path} className="rounded-md border" />
      <div className="space-y-2">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <span className="text-xs text-faint-foreground">{t("macro.name")}</span>
            <CellInput mono value={macro.name} invalid={nameProblems.length > 0} onCommit={rename} className="field h-8 text-sm" />
          </div>
          <div className="flex items-center gap-1 pt-5">
            <Pill tone="neutral">{macro.shared ? t("macro.shared") : t("macro.local")}</Pill>
            <TextButton icon={PenLine} onClick={() => useNav.getState().show({workspace: "story", path: macro.path, line: macro.line})}>{t("macro.openInStory")}</TextButton>
            <MiniButton icon={ExternalLink} label={t("macro.openExternal")} onClick={() => void openExternally(macro.path, macro.line)} />
            <MiniButton icon={Trash2} tone="danger" label={t("macro.delete")} onClick={remove} />
          </div>
        </div>
        <p className="font-mono text-xs text-faint-foreground">{macro.rel}:{macro.line}</p>
        {nameProblems.map((problem) => <IssueLine key={problem} level="error">{problem}</IssueLine>)}
        {!macro.closed && <IssueLine level="error">{t("macro.issue.unclosed")}</IssueLine>}
      </div>

      <Block title={t("macro.params")} description={t("macro.params.hint")}>
        <div className="space-y-1">
          {macro.params.map((param, index) => (
            <div key={index} className="group/param grid grid-cols-[minmax(0,1fr)_7rem_6rem_minmax(0,1.2fr)_4.75rem] items-center gap-1.5">
              <CellInput mono value={param.name} invalid={paramProblems.has(index)} onCommit={(name) => writeParams(macro.params.map((item, at) => (at === index ? {...item, name: name.trim()} : item)))} />
              <ParamTypePicker type={param.type} onChange={(type) => writeParams(macro.params.map((item, at) => {
                if (at !== index) return item;
                const {type: _old, ...rest} = item;
                return type === undefined ? rest : {...rest, type};
              }))} />
              <button
                type="button"
                onClick={() => writeParams(macro.params.map((item, at) => {
                  if (at !== index) return item;
                  if (item.defaultRaw === undefined) return {...item, defaultRaw: "\"\""};
                  const {defaultRaw: _default, ...required} = item;
                  return required;
                }))}
                className={cn("h-6 rounded-full border px-2 text-sm transition-colors", param.defaultRaw === undefined ? "border-blue/40 bg-blue/12 text-blue" : "border-white/[0.08] text-muted-foreground hover:text-foreground")}
              >
                {param.defaultRaw === undefined ? t("macro.required") : t("macro.optional")}
              </button>
              {param.defaultRaw === undefined ? (
                <span className="px-1.5 text-xs text-faint-foreground">{t("macro.noDefault")}</span>
              ) : (
                <CellInput mono value={param.defaultRaw} placeholder={t("macro.default")} onCommit={(value) => writeParams(macro.params.map((item, at) => (at === index ? {...item, defaultRaw: value.trim() === "" ? "\"\"" : value.trim()} : item)))} />
              )}
              <span className="flex items-center justify-end opacity-0 transition-opacity group-hover/param:opacity-100 focus-within:opacity-100">
                <MiniButton icon={ArrowUp} label={t("macro.moveUp")} disabled={index === 0} onClick={() => {
                  const next = [...macro.params];
                  [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
                  writeParams(next);
                }} />
                <MiniButton icon={ArrowDown} label={t("macro.moveDown")} disabled={index === macro.params.length - 1} onClick={() => {
                  const next = [...macro.params];
                  [next[index], next[index + 1]] = [next[index + 1]!, next[index]!];
                  writeParams(next);
                }} />
                <MiniButton icon={Trash2} tone="danger" label={t("macro.removeParam")} onClick={() => writeParams(macro.params.filter((_, at) => at !== index))} />
              </span>
              {paramProblems.has(index) && <div className="col-span-5"><IssueLine level="error">{paramProblems.get(index)}</IssueLine></div>}
            </div>
          ))}
          <TextButton icon={Plus} onClick={() => {
            let index = macro.params.length + 1;
            while (macro.params.some((param) => param.name === `param${index}`)) index += 1;
            writeParams([...macro.params, {name: `param${index}`}]);
          }}>{t("macro.addParam")}</TextButton>
        </div>
      </Block>

      <Block title={t("macro.body")} description={t("macro.body.hint")}>
        <div className="well overflow-hidden rounded-md" style={{height: Math.min(420, Math.max(140, body.length * 20 + 24))}}>
          <CodeEditor value={bodyDraft ?? bodyText} onChange={changeBody} language="story" className="h-full" ariaLabel={macro.name} />
        </div>
        {bodyDraft !== null && <IssueLine level="error">{t("macro.issue.endInBody")}</IssueLine>}
        {forbidden.length > 0 && <IssueLine level="error">{t("macro.issue.forbidden", {lines: forbidden.map((line) => line.trim()).join("  ")})}</IssueLine>}
        {undeclared.length > 0 && <IssueLine level="warning">{t("macro.issue.undeclared", {names: undeclared.map((name) => `%${name}`).join(", ")})}</IssueLine>}
        {unused.length > 0 && <IssueLine level="warning">{t("macro.issue.unused", {names: unused.join(", ")})}</IssueLine>}
        <div className="flex flex-wrap gap-1">
          {macro.params.map((param) => (
            <span key={param.name} className="inline-flex items-center gap-1 rounded bg-white/[0.05] px-1.5 py-0.5 font-mono text-xs text-muted-foreground"><Variable className="size-3" />%{param.name}</span>
          ))}
          <span className="inline-flex items-center rounded bg-white/[0.05] px-1.5 py-0.5 font-mono text-xs text-muted-foreground">%% → %</span>
        </div>
      </Block>

      <Block title={t("macro.call")} description={t("macro.call.hint")}>
        <div className="space-y-1.5">
          <Snippet>{exampleMacroCall(macro)}</Snippet>
          {macro.params.some((param) => param.defaultRaw !== undefined) && <Snippet>{exampleMacroCall(macro, true)}</Snippet>}
        </div>
      </Block>

      <Block title={t("macro.usages")}>
        <UsageList usages={usages} />
      </Block>

      {!macro.shared && (
        <Block title={t("macro.share")} description={t("macro.share.hint")}>
          {sharedFiles.length === 0 ? (
            <p className="text-xs text-faint-foreground">{t("macro.share.noFile")}</p>
          ) : (
            <div className="flex items-center gap-2">
              <FileInput className="size-3.5 text-faint-foreground" strokeWidth={1.75} />
              <Picker
                value={undefined}
                placeholder={t("macro.share.pick")}
                options={sharedFiles.map((file) => ({value: file.path, label: file.rel}))}
                onCommit={(value) => value && moveTo(value)}
                className="max-w-sm font-mono"
              />
            </div>
          )}
        </Block>
      )}
    </div>
  );
}

/** What a parameter takes, from the SDK's types (none: any text); a choice list `a|b` keeps its values. */
function ParamTypePicker({type, onChange}: {type: StoryMacroParameterType | undefined; onChange(type: StoryMacroParameterType | undefined): void}) {
  const t = useT(messages);
  const written = type === undefined ? "text" : storyMacroTypeName(type);
  const names: readonly string[] = storyMacroParameterTypes;
  const options = names.map((name) => ({value: name, label: t(`macro.ptype.${name}` as "macro.ptype.text")}));
  if (type?.kind === "choice") options.push({value: written, label: t("macro.ptype.choice")});
  return (
    <Picker
      value={written}
      options={options}
      onCommit={(value) => {
        if (value === undefined || value === written) return;
        onChange(value === "text" ? undefined : parseStoryMacroType(value));
      }}
    />
  );
}
