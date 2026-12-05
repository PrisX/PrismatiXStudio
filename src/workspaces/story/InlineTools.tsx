import {useMemo, useState} from "react";
import {ArrowRightToLine, Braces, FastForward, MousePointerClick} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story, valueLabel, type StoryKey} from "@/lib/i18n/messages/story";
import {
  conditionFits, conditionOps, conditionText, insertClickWait, insertMark, linkActions, linkTarget, valueMark,
  type CalcOp, type ConditionOp, type LinkKind,
} from "@/lib/story/inline-tools";
import {canWaitAt, lineFlow, setExtend, setNoWait} from "@/lib/story/markup";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Section, Segmented} from "@/components/studio/primitives";
import {InfoTip} from "@/components/studio/info-tip";
import {commitText, refocusEditor, useEditor, withNewVariable} from "./controller";
import {CreateVariableButton, type NewVariableSpec} from "./CreateInPicker";
import {activeLineHandle, useActiveLine} from "./active-line";
import {reachDetail} from "./ParamPicker";
import {rowOf, variablesAt, type ReachVariable} from "./reach";
import {useProjectScan} from "./scan";

// The line editor's tools that build markup from picks: a link's target, a
// condition for part of a line, a `{…}` value, and the click waits. Each
// writes a whole piece through lib/story/inline-tools.ts, so nothing here is
// typed as syntax and nothing is left open.

const field = "field h-7 w-full min-w-0 rounded-md px-2 text-sm text-foreground outline-none placeholder:text-faint-foreground";
const primary = "h-7 rounded-md bg-primary px-2.5 text-sm font-medium text-primary-foreground disabled:opacity-40";

function useReach(row: number): ReachVariable[] {
  const scan = useProjectScan(true);
  return useMemo(() => variablesAt(scan, row), [scan, row]);
}

/** A short list of variables to pick one from. */
function VariableList({variables, value, onPick, empty}: {variables: ReachVariable[]; value?: string; onPick(variable: ReachVariable): void; empty: string}) {
  const t = useT(story);
  if (variables.length === 0) return <p className="px-1 py-1 text-sm text-faint-foreground">{empty}</p>;
  return (
    <div className="max-h-44 space-y-px overflow-y-auto">
      {variables.map((variable) => (
        <button
          key={`${variable.kind}:${variable.name}`}
          type="button"
          onClick={() => onPick(variable)}
          className={cn("flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-white/[0.08]", variable.name === value ? "bg-blue/15 text-blue" : "text-foreground")}
        >
          <span className="truncate">{variable.name}</span>
          <span className="ml-auto shrink-0 text-xs text-faint-foreground">{reachDetail(t, variable)}</span>
        </button>
      ))}
    </div>
  );
}

// Links ---------------------------------------------------------------------------------------

export function LinkForm({onApply}: {onApply(target: string): void}) {
  const t = useT(story);
  const [kind, setKind] = useState<LinkKind>("tips");
  const [value, setValue] = useState("");
  const result = linkTarget(kind, value);
  const problem = "problem" in result && value.trim() !== "" ? result.problem : null;
  return (
    <form
      className="w-72 space-y-2 p-1"
      onSubmit={(event) => {
        event.preventDefault();
        if ("target" in result) onApply(result.target);
      }}
    >
      <Segmented<LinkKind>
        size="xs"
        value={kind}
        onChange={(next) => {
          setKind(next);
          setValue("");
        }}
        className="w-full [&>*]:flex-1"
        options={(["tips", "action", "web", "name"] as const).map((item) => ({value: item, label: t(`markup.linkKind.${item}` as StoryKey)}))}
      />
      {kind === "action" ? (
        <div className="grid grid-cols-2 gap-1">
          {linkActions.map((action) => (
            <button
              key={action}
              type="button"
              onClick={() => onApply(`action:${action}`)}
              className="h-7 truncate rounded-md border border-edge-strong px-2 text-left text-sm text-muted-foreground hover:border-edge-hover hover:text-foreground"
            >
              {t(`markup.action.${action}` as StoryKey)}
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="flex items-center gap-1.5">
            <input
              autoFocus
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={kind === "web" ? "https://" : kind === "tips" ? t("markup.linkTips") : t("markup.linkName")}
              className={field}
            />
            <button type="submit" disabled={!("target" in result)} className={primary}>{t("markup.apply")}</button>
          </div>
          {problem ? <p className="text-sm text-warning">{t(`markup.linkProblem.${problem}` as StoryKey)}</p>
            : kind === "web" ? <p className="text-sm text-faint-foreground">{t("markup.linkWebNote")}</p> : null}
        </>
      )}
    </form>
  );
}

// Conditional text ----------------------------------------------------------------------------

/** The variable "新增變數" made in a picker, as the picker lists it until its declaration is written. */
function reachOf(variable: NewVariableSpec): ReachVariable {
  const type = variable.type === "list" || variable.type === "table" || variable.type === "boolean" || variable.type === "integer" ||
    variable.type === "number" ? variable.type : "string";
  return {name: variable.name, type, kind: variable.local ? "local" : "game"} as ReachVariable;
}

/**
 * A condition for part of a line. "新增變數" picks a variable that does not
 * exist yet: its declaration is written with the condition, as one undo step
 * (`created` goes to onApply).
 */
export function ConditionForm({row, onApply}: {row: number; onApply(condition: string, otherwise: string, created?: NewVariableSpec): void}) {
  const t = useT(story);
  const [created, setCreated] = useState<NewVariableSpec | null>(null);
  const reach = useReach(row);
  const variables = useMemo(() => (created && !reach.some((item) => item.name === created.name) ? [...reach, reachOf(created)] : reach), [reach, created]);
  const [chosen, setChosen] = useState<ReachVariable | null>(null);
  const ops = conditionOps(chosen?.type);
  const [op, setOp] = useState<ConditionOp | null>(null);
  const [value, setValue] = useState("");
  const [otherwise, setOtherwise] = useState("");
  const current = op && ops.includes(op) ? op : ops[0]!;
  const needsValue = current !== "true" && current !== "false";
  const known = new Set(variables.map((variable) => variable.name));
  const written = chosen !== null && (!needsValue || value.trim() !== "") ? conditionText(chosen.name, current, value, known) : null;
  // A [ or ] in the value would end the line's [if …] early.
  const fits = written === null || conditionFits(written);
  const ready = written !== null && fits;
  const opLabel = (item: ConditionOp) => (["true", "false", "has", "lacks"].includes(item) ? t(`markup.op.${item}` as StoryKey)
    : ({"==": "=", "!=": "≠", ">=": "≥", "<=": "≤"} as Record<string, string>)[item] ?? item);
  return (
    <form
      className="w-72 space-y-2 p-1"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onApply(written, otherwise, created && chosen?.name === created.name ? created : undefined);
      }}
    >
      <p className="px-1 text-sm text-muted-foreground">{t("markup.condWhen")}</p>
      <VariableList variables={variables} value={chosen?.name} onPick={setChosen} empty={t("markup.condNoVariables")} />
      <CreateVariableButton label allowed={["integer", "number", "boolean", "string", "list"]} onCreate={(variable) => {
        setCreated(variable);
        setChosen(reachOf(variable));
      }} />
      {chosen && (
        <div className="flex flex-wrap items-center gap-1">
          {ops.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setOp(item)}
              className={cn("h-7 min-w-8 rounded-md border px-2 text-sm", item === current ? "border-blue/50 bg-blue/15 text-blue" : "border-edge-strong text-muted-foreground hover:text-foreground")}
            >
              {opLabel(item)}
            </button>
          ))}
          {needsValue && (
            <input
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={chosen.type === "integer" || chosen.type === "number" ? "0" : t("markup.condValue")}
              className={cn(field, "min-w-24 flex-1")}
            />
          )}
        </div>
      )}
      {!fits && <p className="px-1 text-sm text-warning">{t("markup.condBracket")}</p>}
      <input value={otherwise} onChange={(event) => setOtherwise(event.target.value)} placeholder={`${t("markup.condElse")}（${t("markup.condElseEmpty")}）`} className={field} />
      <div className="flex justify-end">
        <button type="submit" disabled={!ready} className={primary}>{t("markup.apply")}</button>
      </div>
    </form>
  );
}

// Values in text ------------------------------------------------------------------------------

type ValueMode = "variable" | "count" | "calc";

/** A `{…}` value for the line. "新增變數" inserts a new variable's value; its declaration goes with it (`created`), one undo step. */
export function ValueForm({row, onInsert}: {row: number; onInsert(mark: string, created?: NewVariableSpec): void}) {
  const t = useT(story);
  const variables = useReach(row);
  const [mode, setMode] = useState<ValueMode>("variable");
  const [left, setLeft] = useState("");
  const [op, setOp] = useState<CalcOp>("+");
  const [right, setRight] = useState("");
  const known = new Set(variables.map((variable) => variable.name));
  const plain = variables.filter((variable) => variable.type !== "list" && variable.type !== "table");
  const lists = variables.filter((variable) => variable.type === "list" || variable.type === "table");
  const numbers = variables.filter((variable) => variable.type === "integer" || variable.type === "number" || variable.type === "unknown");
  const ready = left.trim() !== "" && right.trim() !== "";
  return (
    <div className="w-72 space-y-2 p-1">
      <Segmented<ValueMode>
        size="xs"
        value={mode}
        onChange={setMode}
        className="w-full [&>*]:flex-1"
        options={(["variable", "count", "calc"] as const).map((item) => ({value: item, label: t(`markup.value.${item}` as StoryKey)}))}
      />
      {mode === "variable" && (
        <>
          <VariableList variables={plain.concat(lists)} onPick={(variable) => onInsert(valueMark({kind: "variable", name: variable.name}, known))} empty={t("inspector.noVariables")} />
          <CreateVariableButton label onCreate={(variable) => onInsert(valueMark({kind: "variable", name: variable.name}, new Set([...known, variable.name])), variable)} />
        </>
      )}
      {mode === "count" && (
        lists.length === 0 ? <p className="px-1 py-1 text-sm text-faint-foreground">{t("markup.value.noLists")}</p> : (
          <div className="space-y-px">
            {lists.map((variable) => (
              <button
                key={variable.name}
                type="button"
                onClick={() => onInsert(valueMark({kind: "count", name: variable.name}, known))}
                className="flex h-7 w-full items-center rounded-md px-2 text-left text-sm hover:bg-white/[0.08]"
              >
                {t("markup.value.countOf", {name: variable.name})}
                <span className="ml-auto text-xs text-faint-foreground">{valueLabel(t, variable.type)}</span>
              </button>
            ))}
          </div>
        )
      )}
      {mode === "calc" && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready) onInsert(valueMark({kind: "calc", left, op, right}, known));
          }}
        >
          <ValueInput value={left} onChange={setLeft} placeholder={t("markup.value.first")} options={numbers} />
          <div className="flex gap-1">
            {(["+", "-", "*", "/"] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setOp(item)}
                className={cn("h-7 flex-1 rounded-md border text-sm", item === op ? "border-blue/50 bg-blue/15 text-blue" : "border-edge-strong text-muted-foreground hover:text-foreground")}
              >
                {({"+": "+", "-": "−", "*": "×", "/": "÷"} as const)[item]}
              </button>
            ))}
          </div>
          <ValueInput value={right} onChange={setRight} placeholder={t("markup.value.second")} options={numbers} />
          <div className="flex justify-end">
            <button type="submit" disabled={!ready} className={primary}>{t("markup.value.insert")}</button>
          </div>
        </form>
      )}
    </div>
  );
}

/** A number or a variable: typed, or one click on a variable below. */
function ValueInput({value, onChange, placeholder, options}: {value: string; onChange(value: string): void; placeholder: string; options: ReachVariable[]}) {
  return (
    <div className="space-y-1">
      <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className={field} />
      {options.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {options.slice(0, 8).map((variable) => (
            <button
              key={variable.name}
              type="button"
              onClick={() => onChange(variable.name)}
              className={cn("h-6 rounded-md border px-1.5 text-sm", variable.name === value ? "border-blue/50 bg-blue/15 text-blue" : "border-edge-strong text-muted-foreground hover:text-foreground")}
            >
              {variable.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// The Details panel's "In the line" section ----------------------------------------------------

/**
 * A prose line's click waits and flow: wait for a click at the caret, a
 * value at the caret, and whether the line goes on without a click or
 * continues the message on screen. Works on the line being edited (through
 * its editor, keeping the caret) or, when none is, on the line's text.
 */
export function InlineSection({index, sub, text}: {index: number; sub?: number; text: string}) {
  const t = useT(story);
  const active = useActiveLine((state) => (state.line && state.line.index === index && (state.line.sub ?? 0) === (sub ?? 0) ? state.line : null));
  const editing = useEditor((state) => state.editing !== null && state.editing.index === index && state.editing.target.kind === "text" && (state.editing.target.sub ?? 0) === (sub ?? 0));
  const source = editing && active ? active.text : text;
  const flow = lineFlow(source);
  const caretOk = editing && active ? canWaitAt(active.text, active.end) : false;
  const [valueOpen, setValueOpen] = useState(false);

  const rewrite = (change: (state: {text: string; start: number; end: number}) => {text: string; start: number; end: number}) => {
    const handle = editing ? activeLineHandle(index, sub) : null;
    if (handle) {
      handle.apply(change, `inline:${index}:${sub ?? 0}:${Date.now()}`);
      refocusEditor();
    } else {
      const next = change({text, start: text.length, end: text.length}).text;
      if (next !== text) commitText(index, sub, next, true, `inline:${index}:${sub ?? 0}:${Date.now()}`);
    }
  };
  const toggle = (label: string, icon: typeof FastForward, on: boolean, flip: (text: string, on: boolean) => string) => {
    const Icon = icon;
    return (
      <button
        type="button"
        aria-pressed={on}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => rewrite((state) => {
          const next = flip(state.text, !on);
          const shift = next.length - state.text.length;
          // The caret stays on the same character: [extend] moves the text, [nw] does not.
          const moved = flip === setExtend ? shift : 0;
          return {text: next, start: Math.max(0, Math.min(next.length, state.start + moved)), end: Math.max(0, Math.min(next.length, state.end + moved))};
        })}
        className={cn(
          "flex h-7 w-full items-center gap-2 rounded-md border px-2 text-left text-sm transition-colors",
          on ? "border-blue/50 bg-blue/15 text-blue" : "border-edge-strong bg-surface text-muted-foreground hover:border-edge-hover hover:text-foreground",
        )}
      >
        <Icon className="size-3.5 shrink-0" strokeWidth={1.75} />
        <span className="truncate">{label}</span>
      </button>
    );
  };

  return (
    <Section title={t("inline.title")} actions={<InfoTip>{t("inline.info")}</InfoTip>} defaultOpen>
      <div data-story-keep="" className="space-y-1.5" onMouseDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
      }}>
        <div className="flex gap-1">
          <button
            type="button"
            disabled={!caretOk}
            title={caretOk ? t("markup.clickWaitHere") : t("markup.clickWaitStart")}
            onClick={() => rewrite((state) => {
              const done = insertClickWait(state.text, state.end);
              return done ? {text: done.text, start: done.caret, end: done.caret} : state;
            })}
            className="flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border border-edge-strong bg-surface text-sm text-muted-foreground hover:border-edge-hover hover:text-foreground disabled:opacity-40"
          >
            <MousePointerClick className="size-3.5" strokeWidth={1.75} />
            <span className="truncate">{t("markup.clickWait")}</span>
            <kbd className="font-mono text-xs text-faint-foreground">Alt+W</kbd>
          </button>
          <Popover open={valueOpen} onOpenChange={setValueOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                disabled={!editing}
                className="flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border border-edge-strong bg-surface text-sm text-muted-foreground hover:border-edge-hover hover:text-foreground disabled:opacity-40"
              >
                <Braces className="size-3.5" strokeWidth={1.75} />
                <span className="truncate">{t("markup.value")}</span>
                <kbd className="font-mono text-xs text-faint-foreground">Alt+I</kbd>
              </button>
            </PopoverTrigger>
            <PopoverContent data-story-keep="" align="end" className="glass-strong w-auto border-white/10 p-1.5" onCloseAutoFocus={(event) => event.preventDefault()}>
              <ValueForm
                row={rowOf()}
                onInsert={(mark, created) => {
                  setValueOpen(false);
                  const insert = () => rewrite((state) => {
                    const done = insertMark(state.text, state.end, mark);
                    return {text: done.text, start: done.caret, end: done.caret};
                  });
                  // A new variable: the line and its declaration, one undo step.
                  if (created) withNewVariable(index, created, insert);
                  else insert();
                }}
              />
            </PopoverContent>
          </Popover>
        </div>
        {toggle(t("markup.noWait"), FastForward, flow.noWait, setNoWait)}
        {toggle(t("markup.extend"), ArrowRightToLine, flow.extend, setExtend)}
      </div>
    </Section>
  );
}
