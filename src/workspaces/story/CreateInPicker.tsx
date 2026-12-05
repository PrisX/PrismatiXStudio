import {useMemo, useState} from "react";
import {Plus, X} from "lucide-react";
import {useT} from "@/lib/i18n";
import {story, valueLabel} from "@/lib/i18n/messages/story";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Button} from "@/components/ui/button";
import {Segmented} from "@/components/studio/primitives";
import {cn} from "@/lib/utils";
import {newNameProblem, typeForValue, type NewVariableType} from "@/lib/story/create-in-picker";
import {subroutineAt} from "@/lib/story/scope";
import {asOneStep, createSubroutine, createVariable, doc, flushEdits} from "./controller";
import {useProjectScan} from "./scan";
import {rowOf, variablesAt} from "./reach";

// "新增變數" beside a variable picker and "新增副程式" beside the call
// picker: a small form (name, then type and first value, or parameters), and
// on 建立 the field takes the new name and its declaration is written, as one
// undo step (controller.ts asOneStep). Names in any language; a name already
// in reach is refused.

const types: NewVariableType[] = ["integer", "number", "string", "boolean", "list", "table"];
const inputClass = "h-7 w-full min-w-0 rounded-md border border-edge-strong bg-transparent px-2 text-sm text-foreground outline-none focus-visible:border-blue";

function NameInput({value, onChange, problem, label, autoFocus}: {value: string; onChange(value: string): void; problem: string | null; label: string; autoFocus?: boolean}) {
  return (
    <span className="block min-w-0 flex-1">
      <input aria-label={label} placeholder={label} value={value} autoFocus={autoFocus} spellCheck={false}
        onChange={(event) => onChange(event.target.value)} className={cn(inputClass, problem && "border-danger/60")} />
      {problem && <span className="mt-1 block text-xs text-danger">{problem}</span>}
    </span>
  );
}

function useProblemText() {
  const t = useT(story);
  return (problem: ReturnType<typeof newNameProblem>, typed: string) => (problem && typed.trim() !== "" ? t(`create.problem.${problem}`) : null);
}

/** A variable to declare: what "新增變數" collected. */
export interface NewVariableSpec {
  name: string;
  type: NewVariableType;
  value: string;
  local: boolean;
}

/**
 * "新增變數": the field `onUse` sets takes the new variable's name (one undo
 * step with the declaration). With `onCreate` the caller writes both itself
 * (the line editor's value and condition pickers: the text change and the
 * declaration as one undo step, lib/story controller withNewVariable).
 * `label`: a full-width button with its words, for a picker's list.
 */
export function CreateVariableButton({onUse, onCreate, allowed, label}: {
  onUse?(name: string): void;
  onCreate?(variable: NewVariableSpec): void;
  allowed?: readonly NewVariableType[];
  label?: boolean;
}) {
  const t = useT(story);
  const scan = useProjectScan(true);
  const problemText = useProblemText();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<NewVariableType>(allowed?.[0] ?? "integer");
  const [value, setValue] = useState("");
  const [local, setLocal] = useState(false);
  const row = rowOf();
  const inSubroutine = !!doc && !!subroutineAt(doc.model.blocks, row);
  const taken = useMemo(() => new Set(variablesAt(scan, row).map((variable) => variable.name)), [scan, row, open]);
  const problem = newNameProblem(name, taken);
  const create = () => {
    if (problem) return;
    const chosen = name.trim();
    if (onCreate) onCreate({name: chosen, type, value, local: inSubroutine && local});
    else {
      // Typing still waiting to be written is its own step, not part of this one.
      flushEdits();
      asOneStep(() => {
        onUse?.(chosen);
        createVariable(rowOf(), {name: chosen, type, value, local: inSubroutine && local});
      });
    }
    setOpen(false);
    setName("");
    setValue("");
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {label ? (
          <button type="button" className="flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left text-sm text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">
            <Plus className="size-3.5 shrink-0" />{t("create.variable")}
          </button>
        ) : (
          <button type="button" aria-label={t("create.variable")} title={t("create.variable")}
            className="flex size-7 shrink-0 items-center justify-center rounded-md border border-edge-strong text-muted-foreground hover:text-foreground">
            <Plus className="size-3.5" />
          </button>
        )}
      </PopoverTrigger>
      {/* Inside the line editor's pickers: a click here keeps the line being edited and its picker open. */}
      <PopoverContent data-story-keep="" data-floating-child="" className="w-80 space-y-2 p-3" onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && (event.preventDefault(), create())}>
        <p className="text-sm font-medium text-foreground">{t("create.variable")}</p>
        <NameInput value={name} onChange={setName} problem={problemText(problem, name)} label={t("create.name")} autoFocus />
        <Segmented size="xs" value={type} onChange={(next) => setType(next as NewVariableType)} className="w-full"
          options={(allowed ?? types).map((item) => ({value: item, label: valueLabel(t, item)}))} />
        {(type === "integer" || type === "number" || type === "string" || type === "boolean") && (
          type === "boolean"
            ? <Segmented size="xs" value={value === "true" ? "true" : "false"} onChange={setValue} className="w-full" options={[{value: "false", label: valueLabel(t, "false")}, {value: "true", label: valueLabel(t, "true")}]} />
            : <input aria-label={t("create.default")} placeholder={type === "number" ? "0.0" : type === "integer" ? "0" : t("create.default")} value={value}
              onChange={(event) => {
                // A decimal point makes it a decimal (小數): the engine reads 1.0 as a number, 1 as an integer.
                setValue(event.target.value);
                setType((current) => typeForValue(current, event.target.value));
              }} className={inputClass} />
        )}
        {inSubroutine && (
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input type="checkbox" checked={local} onChange={(event) => setLocal(event.target.checked)} />
            {t("create.local")}
          </label>
        )}
        <Button size="sm" className="w-full" disabled={!!problem} onClick={create}>{t("create.create")}</Button>
      </PopoverContent>
    </Popover>
  );
}

/** "新增副程式": the [call] being edited takes the new subroutine's name. */
export function CreateSubroutineButton({onUse}: {onUse(name: string): void}) {
  const t = useT(story);
  const scan = useProjectScan(true);
  const problemText = useProblemText();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [params, setParams] = useState<{name: string; type: NewVariableType; value: string}[]>([]);
  const taken = useMemo(() => new Set([...scan.labels.values()].flat()), [scan, open]);
  const problem = newNameProblem(name, taken);
  const paramProblems = params.map((param, index) => newNameProblem(param.name, new Set(params.slice(0, index).map((other) => other.name.trim()))));
  const blocked = !!problem || paramProblems.some(Boolean);
  const create = () => {
    if (blocked) return;
    const chosen = name.trim();
    asOneStep(() => {
      onUse(chosen);
      createSubroutine({name: chosen, params: params.map((param) => ({name: param.name.trim(), type: param.type, value: param.value}))});
    });
    setOpen(false);
    setName("");
    setParams([]);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={t("create.subroutine")} title={t("create.subroutine")}
          className="flex size-7 shrink-0 items-center justify-center rounded-md border border-edge-strong text-muted-foreground hover:text-foreground">
          <Plus className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 space-y-2 p-3">
        <p className="text-sm font-medium text-foreground">{t("create.subroutine")}</p>
        <NameInput value={name} onChange={setName} problem={problemText(problem, name)} label={t("create.name")} autoFocus />
        {params.map((param, index) => (
          <div key={index} className="flex items-start gap-1.5">
            <NameInput value={param.name} onChange={(next) => setParams(params.map((item, at) => (at === index ? {...item, name: next} : item)))}
              problem={problemText(paramProblems[index] ?? null, param.name)} label={t("create.param")} />
            <select aria-label={t("create.type")} value={param.type} onChange={(event) => setParams(params.map((item, at) => (at === index ? {...item, type: event.target.value as NewVariableType} : item)))}
              className="h-7 rounded-md border border-edge-strong bg-transparent px-1 text-sm text-foreground">
              {types.filter((item) => item !== "list" && item !== "table").map((item) => <option key={item} value={item}>{valueLabel(t, item)}</option>)}
            </select>
            <button type="button" aria-label={t("create.removeParam")} title={t("create.removeParam")} onClick={() => setParams(params.filter((_, at) => at !== index))}
              className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>
          </div>
        ))}
        <Button size="sm" variant="ghost" className="w-full" onClick={() => setParams([...params, {name: "", type: "integer", value: ""}])}>
          <Plus className="size-3.5" />{t("create.addParam")}
        </Button>
        <Button size="sm" className="w-full" disabled={blocked} onClick={create}>{t("create.create")}</Button>
      </PopoverContent>
    </Popover>
  );
}
