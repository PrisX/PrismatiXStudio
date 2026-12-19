import {useMemo, useState, type ReactNode} from "react";
import {GitBranch, Plus, X} from "lucide-react";
import {useT, type Translate} from "@/lib/i18n";
import {variables, type VariablesKey} from "@/lib/i18n/messages/variables";
import {useProject} from "@/lib/project/store";
import {Field, NumberInput, Picker, SwitchInput, TextInput, type PickerOption} from "@/components/studio/fields";
import {IconButton, Segmented} from "@/components/studio/primitives";
import {InfoTip} from "@/components/studio/info-tip";
import {cn} from "@/lib/utils";
import type {CommandBlock} from "@/lib/story/model";
import {assignment, readParam} from "@/lib/story/edit";
import {decodeValue, positionals} from "@/lib/story/args";
import {declarationMeta, defaultCatalogue, defaultNotice, pickText, type StoryValueType} from "@/lib/variables/meta";
import {literalValue, operationsFor, readSetOperation, writeListLine, writeSetOperation, writeValue, type ListOperation, type SetOperation} from "@/lib/variables/operations";
import {comparisonsFor, readCondition, writeCondition, type BuiltCondition, type Clause, type Comparison} from "@/lib/variables/conditions";
import {variableNameProblem} from "@/lib/variables/names";
import {saveCatalogue, saveNotice, useStoryData} from "@/lib/variables/store";
import {CatalogueButton} from "./CatalogueDialog";
import {CollectionDefault} from "./CollectionFields";
import {CreateVariableButton} from "./CreateInPicker";
import {ConditionField} from "./ParamFields";
import {commitLines} from "./controller";
import {rowOf, variablesAt, type ReachVariable} from "./reach";
import {useProjectScan} from "./scan";

// Story variables in words (lib/variables): the 設定變數 Inspector (pick the
// variable, how it changes, the value typed by the variable's type), the
// [var] Inspector (type in words, where it is kept, a number's range and its
// notice), and the condition builder for [if] and choice options.

type Op = SetOperation["kind"] | `list.${ListOperation}`;

export function typeWord(t: Translate<VariablesKey>, type: ReachVariable["type"]): string {
  return t(`type.${type}` as VariablesKey);
}

function useGameLocale(): string {
  return useProject((state) => state.manifest?.defaultLocale ?? state.locales[0] ?? "zh-TW");
}

/** A variable picker: the names in reach, each with its type in words, and 新增變數. */
export function VariablePicker({value, reach, onPick, only, onCreated}: {
  value: string | undefined;
  reach: readonly ReachVariable[];
  onPick(name: string): void;
  only?: readonly ReachVariable["type"][];
  onCreated?(name: string): void;
}) {
  const t = useT(variables);
  const options: PickerOption[] = reach
    .filter((variable) => !only || only.includes(variable.type))
    .map((variable) => ({value: variable.name, label: variable.name, detail: typeWord(t, variable.type)}));
  return (
    <div className="flex min-w-0 items-center gap-1">
      <span className="min-w-0 flex-1">
        <Picker value={value} options={options} onCommit={(next) => next && onPick(next)} placeholder={options.length ? t("pick.variable") : t("pick.none")} />
      </span>
      <CreateVariableButton onUse={(name) => (onCreated ?? onPick)(name)} allowed={only?.filter((type): type is Exclude<ReachVariable["type"], "unknown"> => type !== "unknown")} />
    </div>
  );
}

/** The item a list line adds or removes: the catalogue's items by name, or any text. */
function ItemPicker({value, catalogue, onPick}: {value: string | undefined; catalogue: string | undefined; onPick(item: string): void}) {
  const t = useT(variables);
  const items = useStoryData().catalogues[catalogue ?? ""] ?? [];
  const locale = useGameLocale();
  const options: PickerOption[] = items.map((item) => ({
    value: item.id, label: pickText(item.name, locale, item.id), detail: pickText(item.name, locale, item.id) !== item.id ? item.id : undefined, group: t("item.fromCatalogue"),
  }));
  return <Picker value={value} options={options} allowCustom onCommit={(next) => next !== undefined && onPick(next)} placeholder={t("pick.item")} />;
}

/** The value field for a type: a number, text without quotes, or 是 / 否. */
function ValueInput({type, value, onCommit}: {type: StoryValueType; value: string; onCommit(value: string): void}) {
  const t = useT(variables);
  if (type === "boolean") {
    return <Segmented size="xs" value={value === "true" ? "true" : "false"} onChange={onCommit} options={[{value: "true", label: t("value.true")}, {value: "false", label: t("value.false")}]} />;
  }
  if (type === "integer" || type === "number") {
    const parsed = Number(value);
    return <NumberInput value={Number.isFinite(parsed) && value !== "" ? parsed : undefined} step={type === "integer" ? 1 : 0.1} onCommit={(next) => next !== undefined && onCommit(String(next))} />;
  }
  return <TextInput value={value} placeholder={t("text.placeholder")} onCommit={onCommit} />;
}

function indentOf(block: CommandBlock): string {
  return /^[ \t　]*/u.exec(block.lines[0] ?? "")![0];
}

/** What a 設定變數 / list line says: the variable, the operation and its value. */
export function readChange(block: CommandBlock): {name: string; op: Op; value: string; expression?: string} | null {
  if (block.name === "set") {
    const pair = assignment(block);
    if (!pair) return null;
    const operation = readSetOperation(pair.name, pair.value);
    switch (operation.kind) {
      case "set": return {name: pair.name, op: "set", value: operation.value};
      case "add": case "subtract": case "multiply": return {name: pair.name, op: operation.kind, value: String(operation.amount)};
      case "toggle": return {name: pair.name, op: "toggle", value: ""};
      case "expression": return {name: pair.name, op: "expression", value: "", expression: operation.expression};
    }
  }
  if (block.name === "add") {
    const words = positionals(block.args).map((arg) => arg.raw);
    const name = readParam(block, "name") ?? words[0];
    const amount = Number(readParam(block, "amount") ?? words[1] ?? "1");
    return name ? {name, op: amount < 0 ? "subtract" : "add", value: String(Math.abs(amount))} : null;
  }
  if (block.name === "list.add" || block.name === "list.remove" || block.name === "list.clear") {
    const words = positionals(block.args).map((arg) => arg.raw);
    const item = words.slice(1).join(" ");
    return {name: words[0] ?? "", op: block.name as Op, value: item ? literalValue(item) ?? decodeValue(item) : ""};
  }
  return null;
}

/** The line for a change (null: not complete yet). */
function writeChange(name: string, type: StoryValueType, op: Op, value: string, expression?: string): string | null {
  if (!name) return null;
  if (op === "list.clear") return writeListLine("clear", name);
  if (op === "list.add" || op === "list.remove") return value === "" ? null : writeListLine(op === "list.add" ? "add" : "remove", name, value);
  let operation: SetOperation;
  if (op === "set") operation = {kind: "set", value};
  else if (op === "toggle") operation = {kind: "toggle"};
  else if (op === "expression") {
    if (!expression?.trim()) return null;
    operation = {kind: "expression", expression};
  } else operation = {kind: op, amount: Number(value) || 0};
  return `[set ${name}=${writeSetOperation(name, type, operation)}]`;
}

/** The 設定變數 Inspector, for [set], [add] and the list lines. */
export function ChangeFields({block, index}: {block: CommandBlock; index: number}) {
  const t = useT(variables);
  const scan = useProjectScan(true);
  const {meta, catalogues} = useStoryData();
  const gameLocale = useGameLocale();
  const row = rowOf(block.id);
  const reach = useMemo(() => variablesAt(scan, row).filter((variable) => variable.type !== "table"), [scan, row]);
  const current = readChange(block);
  // A variable or operation picked before the line can be written (a list item still to choose).
  const [pending, setPending] = useState<{name: string; op: Op; value: string} | null>(null);
  const shown = pending ?? current ?? {name: "", op: "set" as Op, value: ""};
  const variable = reach.find((item) => item.name === shown.name);
  const type: StoryValueType = variable && variable.type !== "unknown" ? variable.type : "integer";
  const ops = operationsFor(type) as Op[];
  const allOps: Op[] = type === "list" ? ops : [...ops, "expression"];
  const variableMeta = meta[shown.name] ?? {};
  const write = (next: {name: string; op: Op; value: string; expression?: string}) => {
    const nextVariable = reach.find((item) => item.name === next.name);
    const nextType: StoryValueType = nextVariable && nextVariable.type !== "unknown" ? nextVariable.type : "integer";
    const line = writeChange(next.name, nextType, next.op, next.value, next.expression ?? current?.expression);
    if (line === null) {
      setPending(next);
      return;
    }
    setPending(null);
    commitLines(index, [`${indentOf(block)}${line}`]);
  };
  const pickVariable = (name: string, created?: ReachVariable["type"]) => {
    const picked = reach.find((item) => item.name === name);
    const pickedType = created ?? (picked?.type === "unknown" || !picked ? "integer" : picked.type);
    const available = operationsFor(pickedType as StoryValueType) as Op[];
    const op: Op = available.includes(shown.op) ? shown.op : available[0] ?? "set";
    const value = op === "add" || op === "subtract" || op === "multiply" ? shown.value || "1" : pickedType === "boolean" && op === "set" ? "true" : op.startsWith("list.") ? "" : shown.value;
    write({name, op, value});
  };
  const range = variableMeta.clamp && variableMeta.min !== undefined && variableMeta.max !== undefined && (type === "integer" || type === "number")
    ? t("range.kept", {min: variableMeta.min, max: variableMeta.max}) : undefined;
  return (
    <div data-variable-fields="" className="space-y-2.5 px-3 py-3">
      <Field label={t("field.variable")}>
        <VariablePicker value={shown.name || undefined} reach={reach} onPick={(name) => pickVariable(name)} />
      </Field>
      {shown.name && (
        <Field label={t("field.operation")}>
          <Segmented size="xs" value={shown.op} onChange={(op) => write({...shown, op, value: op === "add" || op === "subtract" || op === "multiply" ? (shown.op === "set" ? "1" : shown.value || "1") : op === "set" && type === "boolean" ? "true" : op.startsWith("list.") ? "" : shown.value, expression: current?.expression ?? (current ? undefined : "")})}
            options={allOps.map((op) => ({value: op, label: t(`op.${op}` as VariablesKey)}))} />
        </Field>
      )}
      {shown.name && shown.op !== "toggle" && shown.op !== "list.clear" && shown.op !== "expression" && (
        <Field label={t(shown.op.startsWith("list.") ? "field.item" : shown.op === "set" ? "field.value" : "field.amount")} hint={range}>
          {shown.op.startsWith("list.")
            ? <ItemPicker value={shown.value || undefined} catalogue={variableMeta.catalog} onPick={(item) => {
              // A new item joins the list's catalogue, so an inventory screen can give it a picture and a description.
              const catalogue = variableMeta.catalog;
              if (catalogue && shown.op === "list.add" && item.trim() && !(catalogues[catalogue] ?? []).some((entry) => entry.id === item.trim()))
                void saveCatalogue((all) => (all.some((entry) => entry.id === item.trim()) ? all : [...all, {id: item.trim(), name: {[gameLocale]: item.trim()}}]), catalogue);
              write({...shown, value: item});
            }} />
            : <ValueInput type={shown.op === "set" ? type : type === "integer" && shown.op !== "multiply" ? "integer" : "number"} value={shown.value} onCommit={(value) => write({...shown, value})} />}
        </Field>
      )}
      {shown.op === "expression" && (
        <Field label={t("field.expression")} stacked hint={t("expression.hint")}>
          <TextInput mono value={current?.expression ?? ""} onCommit={(expression) => write({...shown, expression})} />
        </Field>
      )}
    </div>
  );
}

/** The [var] Inspector: name, type in words, starting value, where it is kept, a number's range and notice, a list's catalogue. */
export function DeclarationFields({block, index}: {block: CommandBlock; index: number}) {
  const t = useT(variables);
  const scan = useProjectScan(true);
  const {meta, catalogues} = useStoryData();
  const pair = assignment(block);
  const declared = block.args.find((arg) => arg.name === "type")?.raw;
  const scope = block.args.find((arg) => arg.name === "scope")?.raw;
  const raw = pair?.value ?? "0";
  const type = typeOfDeclaration(raw, declared);
  const name = pair?.name ?? "";
  // The range, clamp and catalogue are the line's own (engine acaab5c8); the notice is prismatix.json's.
  const own = declarationMeta(block.args);
  const notify = meta[name]?.notify;
  const [typedName, setTypedName] = useState<string | null>(null);
  const taken = useMemo(() => new Set(scan.variables.map((item) => item.name).filter((item) => item !== name)), [scan, name]);
  const problem = typedName !== null ? variableNameProblem(typedName, taken) : null;
  const write = (next: {name?: string; raw?: string; type?: StoryValueType; scope?: string; min?: number | null; max?: number | null; clamp?: boolean; catalog?: string | null}) => {
    const nextType = next.type ?? type;
    const nextRaw = next.raw ?? raw;
    const numericType = nextType === "integer" || nextType === "number";
    const collection = nextType === "list" || nextType === "table";
    const min = !numericType ? undefined : next.min === null ? undefined : next.min ?? own.min;
    const max = !numericType ? undefined : next.max === null ? undefined : next.max ?? own.max;
    const ranged = min !== undefined && max !== undefined;
    // clamp only with both ends, and only when the start is inside them (else the build refuses it, PXSTORY1250).
    const start = Number(literalValue(nextRaw) ?? nextRaw);
    const clamp = ranged && (next.clamp ?? own.clamp ?? true) && min <= max && start >= min && start <= max;
    const catalog = !collection ? undefined : next.catalog === null ? undefined : next.catalog ?? own.catalog;
    // `type=` only where the value alone would read as another type (a decimal written 2, a text that looks like a number).
    const needsType = typeOfDeclaration(nextRaw) !== nextType;
    const args = [`${next.name ?? name}=${nextRaw}`, ...(needsType ? [`type=${nextType}`] : []), ...((next.scope ?? scope) === "profile" ? ["scope=profile"] : []),
      ...(min !== undefined ? [`min=${min}`] : []), ...(max !== undefined ? [`max=${max}`] : []), ...(clamp ? ["clamp"] : []),
      ...(catalog ? [`catalog=${catalog}`] : [])];
    commitLines(index, [`${indentOf(block)}[var ${args.join(" ")}]`]);
  };
  const changeType = (next: StoryValueType) => {
    const value = next === "list" ? "[]" : next === "table" ? "{}" : next === "boolean" ? "false" : next === "string" ? "\"\"" : next === "number" ? "0.0" : "0";
    write({type: next, raw: value});
  };
  const numeric = type === "integer" || type === "number";
  const notifyDefault = defaultNotice(name, numeric);
  const catalogueNames = Object.keys(catalogues);
  return (
    <div data-variable-fields="" className="space-y-2.5 px-3 py-3">
      <Field label={t("declare.name")} hint={problem && typedName?.trim() ? <span className="text-danger">{t(`problem.${problem}` as VariablesKey)}</span> : undefined}>
        <TextInput value={typedName ?? name} live onCommit={(value) => setTypedName(value)}
          onBlur={() => {
            const next = typedName?.trim().normalize("NFKC");
            setTypedName(null);
            if (!next || next === name || variableNameProblem(next, taken)) return;
            write({name: next});
            if (notify !== undefined) void saveNotice(next, notify, name);
          }} />
      </Field>
      <Field label={t("declare.type")}>
        <TypeChooser value={type} onChange={changeType} />
      </Field>
      {type === "list" || type === "table" ? (
        <>
          <CollectionDefault raw={raw} onChange={(next) => write({raw: next})} />
          <Field label={t("declare.catalogue")} hint={t("declare.catalogueHint")}>
            <div className="flex min-w-0 items-center gap-1">
              <span className="min-w-0 flex-1">
                <Picker value={own.catalog} emptyLabel={t("declare.noCatalogue")} placeholder={t("declare.noCatalogue")}
                  options={[...new Set([...catalogueNames, defaultCatalogue, ...(own.catalog ? [own.catalog] : [])])].map((item) => ({value: item, label: catalogueLabel(t, item)}))}
                  onCommit={(next) => write({catalog: next || null})} />
              </span>
              <CatalogueButton catalogue={own.catalog ?? defaultCatalogue} />
            </div>
          </Field>
        </>
      ) : (
        <Field label={t("declare.start")}>
          <ValueInput type={type} value={literalValue(raw) ?? raw} onCommit={(value) => write({raw: writeValue(type, value)})} />
        </Field>
      )}
      <Field label={<span className="inline-flex items-center gap-1">{t("declare.keep")}<InfoTip label={t("declare.keep")}>{t("keep.hint")}</InfoTip></span>}>
        <Segmented size="xs" value={scope === "profile" ? "profile" : "session"} onChange={(next) => write({scope: next})}
          options={[{value: "session", label: t("keep.session")}, {value: "profile", label: t("keep.profile")}]} />
      </Field>
      {numeric && (
        <Field label={t("declare.range")} hint={t("declare.rangeHint")}>
          <div className="grid grid-cols-2 gap-1.5">
            <NumberInput value={own.min} placeholder={t("declare.min")} onCommit={(min) => write({min: min ?? null})} />
            <NumberInput value={own.max} placeholder={t("declare.max")} onCommit={(max) => write({max: max ?? null})} />
          </div>
        </Field>
      )}
      {numeric && own.min !== undefined && own.max !== undefined && (
        <Field label={t("declare.clamp")} hint={t("declare.clampHint")}>
          <SwitchInput value={own.clamp === true} onCommit={(on) => write({clamp: on})} />
        </Field>
      )}
      {type !== "list" && type !== "table" && (
        <Field label={t("declare.notify")} hint={notify !== undefined ? t("declare.notifyWhere") : undefined}>
          <SwitchInput value={notify !== undefined} onCommit={(on) => void saveNotice(name, on ? notifyDefault : undefined)} />
        </Field>
      )}
      {notify !== undefined && (
        <Field label={t("declare.notifyFormat")} hint={t("declare.notifyHint")}>
          <TextInput value={notify} onCommit={(next) => void saveNotice(name, next.trim() || notifyDefault)} />
        </Field>
      )}
    </div>
  );
}

/** A catalogue's name as the author reads it: the default one in words, any other as named. */
export function catalogueLabel(t: Translate<VariablesKey>, name: string): string {
  return name === defaultCatalogue ? t("catalogue.items") : name;
}

export function typeOfDeclaration(raw: string, declared?: string): StoryValueType {
  if (declared === "boolean" || declared === "integer" || declared === "number" || declared === "string") return declared;
  const value = raw.trim();
  if (value.startsWith("[")) return "list";
  if (value.startsWith("{")) return "table";
  if (value === "true" || value === "false") return "boolean";
  if (/^-?\d+$/u.test(value)) return "integer";
  if (/^-?\d*\.\d+$/u.test(value)) return "number";
  return "string";
}

/** 數字 / 文字 / 是否 / 清單, and behind 更多類型 小數 and 表格. */
export function TypeChooser({value, onChange, allowed}: {value: StoryValueType; onChange(type: StoryValueType): void; allowed?: readonly StoryValueType[]}) {
  const t = useT(variables);
  const main: StoryValueType[] = (["integer", "string", "boolean", "list"] as StoryValueType[]).filter((type) => !allowed || allowed.includes(type));
  const more: StoryValueType[] = (["number", "table"] as StoryValueType[]).filter((type) => !allowed || allowed.includes(type));
  const [open, setOpen] = useState(!main.includes(value));
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Segmented size="xs" value={value} onChange={onChange} options={[...main, ...(open ? more : [])].map((type) => ({value: type, label: t(`type.${type}` as VariablesKey)}))} />
      {!open && more.length > 0 && (
        <button type="button" onClick={() => setOpen(true)} className="h-6 rounded-md px-1.5 text-sm text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">{t("type.more")}…</button>
      )}
    </div>
  );
}

/** One clause: variable, comparison in words, value. */
function ClauseRow({clause, reach, onChange, onRemove}: {clause: Clause; reach: readonly ReachVariable[]; onChange(clause: Clause): void; onRemove(): void}) {
  const t = useT(variables);
  const {meta} = useStoryData();
  const variable = reach.find((item) => item.name === clause.variable);
  const type: StoryValueType = variable && variable.type !== "unknown" ? variable.type : "integer";
  const comparisons = comparisonsFor(type);
  const pickVariable = (name: string) => {
    const picked = reach.find((item) => item.name === name);
    const nextType: StoryValueType = picked && picked.type !== "unknown" ? picked.type : "integer";
    const options = comparisonsFor(nextType);
    onChange({variable: name, comparison: options.includes(clause.comparison) ? clause.comparison : options[0]!, value: nextType === type ? clause.value : ""});
  };
  const needsValue = clause.comparison !== "isTrue" && clause.comparison !== "isFalse";
  return (
    <div className="group/clause space-y-1 rounded-md border border-edge p-1.5">
      <div className="flex items-center gap-1">
        <span className="min-w-0 flex-1"><VariablePicker value={clause.variable || undefined} reach={reach} onPick={pickVariable} /></span>
        <IconButton icon={X} label={t("cond.remove")} onClick={onRemove} />
      </div>
      {clause.variable && (
        <div className="flex flex-wrap items-center gap-1">
          <Picker value={clause.comparison} onCommit={(next) => next && onChange({...clause, comparison: next as Comparison})}
            options={comparisons.map((comparison) => ({value: comparison, label: t(`cmp.${comparison}` as VariablesKey)}))} className="w-auto min-w-24" />
          {needsValue && (
            <span className="min-w-0 flex-1">
              {type === "list" || type === "table"
                ? <ItemPicker value={clause.value || undefined} catalogue={meta[clause.variable]?.catalog} onPick={(value) => onChange({...clause, value})} />
                : <ValueInput type={type} value={clause.value} onCommit={(value) => onChange({...clause, value})} />}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * A condition built from clauses (variable, comparison, value) joined by 而且
 * or 或者, written as the Story's condition; the formula itself stays one
 * click away, and a formula the menus cannot show stays a formula.
 */
export function ConditionBuilder({value, onChange, row, extra}: {value: string | undefined; onChange(value: string | undefined): void; row?: number; extra?: ReactNode}) {
  const t = useT(variables);
  const scan = useProjectScan(true);
  const reach = useMemo(() => variablesAt(scan, row ?? rowOf()), [scan, row]);
  const built = readCondition(value);
  const [expert, setExpert] = useState(false);
  // A clause being filled in before it can be written: a new one, or one of the written ones being changed.
  const [draft, setDraft] = useState<Clause | null>(null);
  const [changing, setChanging] = useState<{at: number; clause: Clause} | null>(null);
  const typeOf = (name: string) => {
    const found = reach.find((item) => item.name === name);
    return found && found.type !== "unknown" ? found.type : undefined;
  };
  const write = (condition: BuiltCondition) => {
    const text = writeCondition(condition, typeOf);
    onChange(text === "" ? undefined : text);
  };
  if (expert || !built) {
    return (
      <div className="space-y-1">
        <ConditionField value={value} onChange={onChange} />
        {!built && value && <p className="text-sm text-muted-foreground">{t("cond.cannotBuild")}</p>}
        {built && (
          <button type="button" onClick={() => setExpert(false)} className="flex h-7 items-center gap-1.5 rounded-md px-1.5 text-sm text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
            <GitBranch className="size-3.5" strokeWidth={1.75} />{t("cond.toBuilder")}
          </button>
        )}
        {extra}
      </div>
    );
  }
  const clauses = built.clauses;
  const complete = (clause: Clause) => !!clause.variable && (clause.comparison === "isTrue" || clause.comparison === "isFalse" || clause.value !== "");
  return (
    <div className="space-y-1.5">
      {clauses.length === 0 && !draft && <p className="text-sm text-faint-foreground">{t("cond.none")}</p>}
      {clauses.map((clause, at) => (
        <div key={at} className="space-y-1">
          {at > 0 && (
            <Segmented size="xs" value={built.join} onChange={(join) => write({...built, join})}
              options={[{value: "and", label: t("join.and")}, {value: "or", label: t("join.or")}]} />
          )}
          <ClauseRow clause={changing?.at === at ? changing.clause : clause} reach={reach}
            onChange={(next) => {
              if (complete(next)) {
                setChanging(null);
                write({...built, clauses: clauses.map((item, index) => (index === at ? next : item))});
              } else setChanging({at, clause: next});
            }}
            onRemove={() => {
              setChanging(null);
              write({...built, clauses: clauses.filter((_, index) => index !== at)});
            }} />
        </div>
      ))}
      {draft && (
        <ClauseRow clause={draft} reach={reach}
          onChange={(next) => {
            if (complete(next)) {
              setDraft(null);
              write({...built, clauses: [...clauses, next]});
            } else setDraft(next);
          }}
          onRemove={() => setDraft(null)} />
      )}
      <div className="flex flex-wrap items-center gap-1">
        {!draft && (
          <button type="button" onClick={() => setDraft({variable: "", comparison: "is", value: ""})}
            className="flex h-7 items-center gap-1 rounded-md border border-dashed border-white/12 px-2 text-sm text-muted-foreground hover:border-white/25 hover:text-foreground">
            <Plus className="size-3.5" strokeWidth={2} />{t("cond.add")}
          </button>
        )}
        <button type="button" onClick={() => setExpert(true)} className={cn("ml-auto h-7 rounded-md px-1.5 text-sm text-muted-foreground hover:bg-white/[0.06] hover:text-foreground")}>
          {t("cond.toExpression")}
        </button>
      </div>
      {extra}
    </div>
  );
}

/** A choice option's condition, and what the option does while it is not met: hidden, or greyed out with a note. */
export function OptionConditionFields({option, row, onChange}: {
  option: {condition: string | null; disabled?: boolean; reason?: string | null};
  row: number;
  onChange(change: {condition?: string | null; disabled?: boolean; reason?: string | null}): void;
}) {
  const t = useT(variables);
  return (
    <Field label={t("field.condition")} stacked>
      <ConditionBuilder value={option.condition ?? undefined} row={row}
        onChange={(condition) => onChange(condition ? {condition} : {condition: null, disabled: false, reason: null})}
        extra={option.condition ? (
          <div className="space-y-1 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm text-muted-foreground">{t("cond.disabledReason")}</span>
              <Segmented size="xs" value={option.disabled ? "disable" : "hide"} onChange={(next) => onChange({disabled: next === "disable", reason: next === "disable" ? option.reason ?? null : null})}
                options={[{value: "hide", label: t("cond.hide")}, {value: "disable", label: t("cond.disable")}]} />
            </div>
            {option.disabled && <TextInput value={option.reason ?? ""} placeholder={t("cond.reason")} onCommit={(reason) => onChange({reason: reason.trim() || null})} />}
          </div>
        ) : undefined} />
    </Field>
  );
}

/** The words a 設定變數 or list row shows (C3): 學力 加 1, 背包 加入 麵包屑. */
export function changeSummary(t: Translate<VariablesKey>, block: CommandBlock, itemName: (id: string) => string): string | null {
  const change = readChange(block);
  if (!change || !change.name) return null;
  switch (change.op) {
    case "set": return t("summary.set", {name: change.name, value: change.value === "" ? "「」" : change.value === "true" ? t("value.true") : change.value === "false" ? t("value.false") : change.value});
    case "add": case "subtract": case "multiply": return t(`summary.${change.op}`, {name: change.name, amount: change.value});
    case "toggle": return t("summary.toggle", {name: change.name});
    case "expression": return null;
    case "list.add": case "list.remove": return t(`summary.${change.op}`, {name: change.name, item: itemName(change.value)});
    case "list.clear": return t("summary.list.clear", {name: change.name});
  }
}


/** A 設定變數 / list row: 學力 加 1 · 背包 加入 麵包屑 (an item by its catalogue name). A calculation shows as written. */
export function ChangeSummary({block}: {block: CommandBlock}) {
  const t = useT(variables);
  const {meta, catalogues} = useStoryData();
  const locale = useGameLocale();
  const change = readChange(block);
  if (!change || !change.name) return null;
  const items = catalogues[meta[change.name]?.catalog ?? ""] ?? [];
  const itemName = (id: string) => pickText(items.find((item) => item.id === id)?.name, locale, id);
  const name = <span className="font-mono text-xs text-cat-system">{change.name}</span>;
  const word = (key: VariablesKey) => <span className="text-sm text-muted-foreground">{t(key)}</span>;
  const value = (text: string) => <span className="min-w-0 truncate text-sm text-foreground/90">{text}</span>;
  switch (change.op) {
    case "set": return <>{name}{word("op.set")}{value(change.value === "true" ? t("value.true") : change.value === "false" ? t("value.false") : change.value === "" ? "「」" : change.value)}</>;
    case "add": case "subtract": case "multiply": return <>{name}{word(`op.${change.op}`)}{value(change.value)}</>;
    case "toggle": return <>{name}{word("op.toggle")}</>;
    case "expression": return <>{name}<span className="font-mono text-xs text-faint-foreground">=</span><span className="min-w-0 truncate font-mono text-xs text-foreground/90">{change.expression}</span></>;
    case "list.add": case "list.remove": return <>{name}{word(`op.${change.op}`)}{value(itemName(change.value))}</>;
    case "list.clear": return <>{word("op.list.clear")}{name}</>;
  }
}

/** A [var] row: 學力 = 0 · 數字 0–100 · 所有存檔共用. */
export function DeclarationSummary({block}: {block: CommandBlock}) {
  const t = useT(variables);
  const {meta} = useStoryData();
  const pair = assignment(block);
  if (!pair) return null;
  const type = typeOfDeclaration(pair.value, block.args.find((arg) => arg.name === "type")?.raw);
  const variableMeta = {...declarationMeta(block.args), notify: meta[pair.name]?.notify};
  const shown = type === "boolean" ? t(pair.value === "true" ? "value.true" : "value.false") : literalValue(pair.value) ?? pair.value;
  return (
    <>
      <span className="font-mono text-xs text-cat-system">{pair.name}</span>
      <span className="font-mono text-xs text-faint-foreground">=</span>
      <span className="min-w-0 truncate text-sm text-foreground/90">{type === "string" ? `「${shown}」` : shown}</span>
      <span className="rounded-full border border-edge-strong bg-surface-3 px-1.5 text-xs text-muted-foreground">
        {t(`type.${type}` as VariablesKey)}{variableMeta.min !== undefined || variableMeta.max !== undefined ? ` ${variableMeta.min ?? "…"}–${variableMeta.max ?? "…"}` : ""}
      </span>
      {block.args.some((arg) => arg.name === "scope" && arg.raw === "profile") && <span className="rounded-full border border-edge-strong bg-surface-3 px-1.5 text-xs text-muted-foreground">{t("keep.profile")}</span>}
      {variableMeta.notify && <span className="rounded-full border border-edge-strong bg-surface-3 px-1.5 text-xs text-muted-foreground">{t("declare.notify")}</span>}
    </>
  );
}

/** A condition in words for a row: 背包 包含 筆記本 而且 學力 至少 3. */
export function ConditionWords({value}: {value: string}) {
  const t = useT(variables);
  const built = readCondition(value);
  if (!built) return null;
  return (
    <span className="inline-flex min-w-0 items-baseline gap-1 truncate text-sm">
      {built.clauses.map((clause, index) => (
        <span key={index} className="inline-flex items-baseline gap-1">
          {index > 0 && <span className="text-cat-flow">{t(built.join === "and" ? "join.and" : "join.or")}</span>}
          <span className="font-mono text-xs text-cat-system">{clause.variable}</span>
          <span className="text-muted-foreground">{t(`cmp.${clause.comparison}` as VariablesKey)}</span>
          {clause.comparison !== "isTrue" && clause.comparison !== "isFalse" && <span className="text-foreground/90">{clause.value}</span>}
        </span>
      ))}
    </span>
  );
}
