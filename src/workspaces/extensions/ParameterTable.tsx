import * as React from "react";
import {ChevronRight, GripVertical, Plus, Trash2} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {extensions as messages} from "@/lib/i18n/messages/extensions";
import {
  defaultMatchesType, editorHints, hintFits, parameterTypes, type DeclarationKind, type ExtensionParameter, type ManifestIssue,
  type OptionsFrom, type ParameterType,
} from "@/lib/extensions/manifest";
import {useStudioHost} from "@/lib/extensions/studio/host";
import {Segmented} from "@/components/studio/primitives";
import {NumberInput, Picker, TextInput} from "@/components/studio/fields";
import {Switch} from "@/components/ui/switch";
import {CellInput, Chips, IssueLine, MiniButton, TextButton} from "@/components/studio/form-bits";
import {issueText} from "./issues";

// The parameters of one command or Action: a compact table (name, type,
// required, default) with an expandable detail row for choices, range,
// resource filter, options source, editor hint and documentation.

const textTypes: ParameterType[] = ["string", "token", "resource", "uuid"];

/** Reads what the author typed in a default/choice field as the parameter's JSON type. */
export function parseTyped(type: ParameterType, text: string): unknown {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  if (textTypes.includes(type)) return text;
  if (type === "integer" || type === "number") {
    const value = Number(trimmed);
    return Number.isFinite(value) ? (type === "integer" ? Math.trunc(value) : value) : text;
  }
  if (type === "boolean") return trimmed === "true" ? true : trimmed === "false" ? false : text;
  try {
    return JSON.parse(trimmed);
  } catch {
    return text;
  }
}

export function formatTyped(value: unknown): string {
  if (value === undefined) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

export function ParameterTable({kind, parameters, issues, at, onChange}: {
  kind: DeclarationKind;
  parameters: ExtensionParameter[];
  issues: ManifestIssue[];
  /** Location prefix of the declaration (`commands[0]`). */
  at: string;
  onChange(parameters: ExtensionParameter[]): void;
}) {
  const t = useT(messages);
  const [open, setOpen] = React.useState<number | null>(null);
  const [dragging, setDragging] = React.useState<number | null>(null);

  const update = (index: number, change: Partial<ExtensionParameter>) => {
    onChange(parameters.map((parameter, other) => {
      if (other !== index) return parameter;
      const next: ExtensionParameter = {...parameter, ...change};
      for (const key of Object.keys(next) as (keyof ExtensionParameter)[]) if (next[key] === undefined) delete next[key];
      return next;
    }));
  };
  const add = () => {
    let index = parameters.length + 1;
    while (parameters.some((parameter) => parameter.name === `param${index}`)) index += 1;
    onChange([...parameters, {name: `param${index}`, type: "string"}]);
    setOpen(parameters.length);
  };
  const remove = (index: number) => {
    onChange(parameters.filter((_, other) => other !== index));
    setOpen(null);
  };
  const move = (from: number, target: number) => {
    if (from === target) return;
    const next = [...parameters];
    const [item] = next.splice(from, 1);
    next.splice(target, 0, item!);
    onChange(next);
  };
  // Pointer events, not HTML5 drag-and-drop: the desktop window takes over
  // native drag-and-drop for file drops, so `draggable` never starts there.
  const startDrag = (event: React.PointerEvent<HTMLSpanElement>, from: number) => {
    if (event.button !== 0) return;
    event.preventDefault();
    setDragging(from);
    let target = from;
    const over = (moveEvent: PointerEvent) => {
      const row = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)?.closest<HTMLElement>("[data-param-row]");
      if (row) target = Number(row.dataset.paramRow);
    };
    const end = (endEvent: PointerEvent) => {
      window.removeEventListener("pointermove", over);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("keydown", cancel, true);
      setDragging(null);
      if (endEvent.type === "pointerup") move(from, target);
    };
    const cancel = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== "Escape") return;
      keyEvent.stopPropagation();
      target = from;
      end(new PointerEvent("pointercancel"));
    };
    window.addEventListener("pointermove", over);
    window.addEventListener("pointerup", end);
    window.addEventListener("keydown", cancel, true);
  };

  return (
    <div className="space-y-1">
      {parameters.length > 0 && (
        <div className="grid grid-cols-[1rem_minmax(0,1.2fr)_7.5rem_4rem_minmax(0,1fr)_3.5rem] items-center gap-1.5 px-1 text-xs text-faint-foreground">
          <span />
          <span className="px-1.5">{t("param.name")}</span>
          <span>{t("param.type")}</span>
          <span>{t("param.required")}</span>
          <span className="px-1.5">{t("param.default")}</span>
          <span />
        </div>
      )}
      {parameters.map((parameter, index) => {
        const where = `${at}.parameters[${index}]`;
        const own = issues.filter((issue) => issue.at === where || issue.at.startsWith(`${where}.`));
        const expanded = open === index;
        const numeric = parameter.type === "integer" || parameter.type === "number";
        return (
          <div
            key={index}
            data-param-row={index}
            className={cn("rounded-md border transition-colors", expanded ? "border-white/[0.08] bg-white/[0.03]" : "border-transparent", dragging === index && "opacity-40")}
          >
            <div className="group/param grid grid-cols-[1rem_minmax(0,1.2fr)_7.5rem_4rem_minmax(0,1fr)_3.5rem] items-center gap-1.5 px-1 py-0.5">
              <span
                onPointerDown={(event) => startDrag(event, index)}
                className="flex cursor-grab touch-none justify-center text-faint-foreground opacity-0 group-hover/param:opacity-100"
                aria-hidden
              >
                <GripVertical className="size-3" />
              </span>
              <CellInput mono value={parameter.name} invalid={own.some((issue) => issue.at === `${where}.name`)} onCommit={(name) => update(index, {name: name.trim()})} />
              <Picker
                value={parameter.type}
                options={parameterTypes.map((type) => ({value: type, label: type, detail: t(`type.${type}`)}))}
                onCommit={(type) => type && update(index, {type: type as ParameterType})}
                className="font-mono"
              />
              <span className="flex justify-center">
                <Switch checked={parameter.required === true} onCheckedChange={(required) => update(index, {required: required || undefined})} className="scale-90" />
              </span>
              {parameter.type === "boolean" ? (
                <Picker
                  value={parameter.default === undefined ? undefined : String(parameter.default)}
                  emptyLabel={t("param.noDefault")}
                  placeholder={t("param.noDefault")}
                  options={[{value: "true", label: "true"}, {value: "false", label: "false"}]}
                  onCommit={(value) => update(index, {default: value === undefined ? undefined : value === "true"})}
                  className="font-mono"
                />
              ) : Array.isArray(parameter.enum) && parameter.enum.length > 0 ? (
                <Picker
                  value={parameter.default === undefined ? undefined : formatTyped(parameter.default)}
                  emptyLabel={t("param.noDefault")}
                  placeholder={t("param.noDefault")}
                  options={parameter.enum.map((choice) => ({value: formatTyped(choice), label: formatTyped(choice)}))}
                  onCommit={(value) => update(index, {default: value === undefined ? undefined : parameter.enum!.find((choice) => formatTyped(choice) === value)})}
                  className="font-mono"
                />
              ) : (
                <CellInput
                  mono
                  value={formatTyped(parameter.default)}
                  placeholder={t("param.noDefault")}
                  invalid={parameter.default !== undefined && !defaultMatchesType(parameter.type, parameter.default)}
                  onCommit={(text) => update(index, {default: parseTyped(parameter.type, text)})}
                />
              )}
              <span className="flex items-center justify-end">
                <MiniButton icon={Trash2} tone="danger" label={t("param.remove")} onClick={() => remove(index)} />
                <button
                  type="button"
                  aria-label={t("param.details")}
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : index)}
                  className="inline-flex size-6 items-center justify-center rounded text-faint-foreground hover:bg-white/[0.08] hover:text-foreground"
                >
                  <ChevronRight className={cn("size-3 transition-transform duration-150", expanded && "rotate-90")} />
                </button>
              </span>
            </div>
            {!expanded && own.length > 0 && (
              <div className="px-7 pb-1">{own.slice(0, 2).map((issue, at) => <IssueLine key={at} level={issue.level}>{issueText(t, issue)}</IssueLine>)}</div>
            )}
            {expanded && (
              <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 px-7 pt-1 pb-3">
                <Detail label={t("param.displayName")}>
                  <TextInput value={parameter.displayName} placeholder={parameter.name} onCommit={(value) => update(index, {displayName: value || undefined})} />
                </Detail>
                <Detail label={t("param.editorHint")} hint={kind === "action" && !hintFits(parameter.editorHint, parameter.type, (parameter.enum ?? []).length > 0) ? t("param.hintMismatch") : undefined}>
                  <Picker
                    value={parameter.editorHint}
                    emptyLabel={t("param.hint.auto")}
                    placeholder={t("param.hint.auto")}
                    options={editorHints.map((hint) => ({value: hint, label: hint, detail: t(`hint.${hint}`)}))}
                    onCommit={(value) => update(index, {editorHint: value as ExtensionParameter["editorHint"]})}
                    className="font-mono"
                  />
                </Detail>
                <Detail label={t("param.description")} wide>
                  <TextInput value={parameter.description} placeholder={t("param.description.placeholder")} onCommit={(value) => update(index, {description: value || undefined})} />
                </Detail>
                <Detail label={t("param.enum")} hint={kind === "action" ? t("param.enum.actionHint") : t("param.enum.hint")} wide>
                  <Chips
                    items={(parameter.enum ?? []).map(formatTyped)}
                    placeholder={t("param.enum.placeholder")}
                    onChange={(items) => update(index, {enum: items.length === 0 ? undefined : items.map((item) => parseTyped(parameter.type, item) ?? item)})}
                  />
                </Detail>
                {numeric && (
                  <Detail label={t("param.range")} wide>
                    <div className="grid grid-cols-3 gap-1.5">
                      <NumberInput value={parameter.range?.minimum} unit="min" step={parameter.type === "integer" ? 1 : 0.1} onCommit={(minimum) => update(index, {range: cleanRange({...parameter.range, minimum})})} />
                      <NumberInput value={parameter.range?.maximum} unit="max" step={parameter.type === "integer" ? 1 : 0.1} onCommit={(maximum) => update(index, {range: cleanRange({...parameter.range, maximum})})} />
                      <NumberInput value={parameter.range?.step} unit="step" step={0.1} min={0} onCommit={(step) => update(index, {range: cleanRange({...parameter.range, step})})} />
                    </div>
                  </Detail>
                )}
                {parameter.type === "resource" && (
                  <Detail label={t("param.resourceFilter")} hint={t("param.resourceFilter.hint")} wide>
                    <TextInput mono value={parameter.resourceFilter} placeholder="image/*, *.model3.json" onCommit={(value) => update(index, {resourceFilter: value || undefined})} />
                  </Detail>
                )}
                {(parameter.type === "string" || parameter.type === "token" || parameter.optionsFrom !== undefined) && (
                  <Detail label={t("param.optionsFrom")} hint={t("param.optionsFrom.hint")} wide>
                    <OptionsFromEditor parameter={parameter} parameters={parameters} onChange={(optionsFrom) => update(index, {optionsFrom})} />
                  </Detail>
                )}
                {own.length > 0 && (
                  <div className="col-span-2 space-y-0.5">{own.map((issue, at) => <IssueLine key={at} level={issue.level}>{issueText(t, issue)}</IssueLine>)}</div>
                )}
              </div>
            )}
          </div>
        );
      })}
      <TextButton icon={Plus} onClick={add}>{t("param.add")}</TextButton>
    </div>
  );
}

type OptionsMode = "none" | "resource" | "provider";

/** `optionsFrom`: none, a JSON pointer into a sibling resource, or a Studio side's provider. */
function OptionsFromEditor({parameter, parameters, onChange}: {
  parameter: ExtensionParameter;
  parameters: ExtensionParameter[];
  onChange(optionsFrom: OptionsFrom | undefined): void;
}) {
  const t = useT(messages);
  const source = parameter.optionsFrom;
  const mode: OptionsMode = !source ? "none" : "provider" in source ? "provider" : "resource";
  const resources = parameters.filter((item) => item.type === "resource" && item.name !== parameter.name);
  const sides = useStudioHost((state) => state.sides);
  const providers = Object.values(sides).flatMap((side) => (side.contributes.parameterOptions ?? [])
    .filter((item) => typeof item?.id === "string")
    .map((item) => ({value: `${side.id}:${item.id}`, label: `${side.id}:${item.id}`, detail: item.displayName})));
  const pick = (next: OptionsMode) => {
    if (next === mode) return;
    if (next === "none") onChange(undefined);
    else if (next === "resource") onChange({parameter: resources[0]?.name ?? "", pointer: ""});
    else onChange({provider: providers[0]?.value ?? ""});
  };
  return (
    <div className="space-y-2">
      <Segmented<OptionsMode>
        size="xs"
        value={mode}
        onChange={pick}
        options={[
          {value: "none", label: t("param.optionsFrom.none")},
          {value: "resource", label: t("param.optionsFrom.resource")},
          {value: "provider", label: t("param.optionsFrom.provider")},
        ]}
      />
      {source && "pointer" in source && (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] items-end gap-1.5">
          <label className="min-w-0 space-y-1">
            <span className="block text-xs text-faint-foreground">{t("param.optionsFrom.parameter")}</span>
            <Picker
              value={source.parameter || undefined}
              allowCustom
              placeholder={resources.length === 0 ? t("param.optionsFrom.noResource") : undefined}
              options={resources.map((item) => ({value: item.name, label: item.name, detail: item.resourceFilter}))}
              onCommit={(value) => onChange({...source, parameter: value ?? ""})}
              className="font-mono"
            />
          </label>
          <label className="min-w-0 space-y-1">
            <span className="block text-xs text-faint-foreground">{t("param.optionsFrom.pointer")}</span>
            <TextInput mono value={source.pointer} placeholder="/FileReferences/Motions" onCommit={(value) => onChange({...source, pointer: value.trim()})} />
          </label>
          <Segmented<"keys" | "values">
            size="xs"
            value={source.take ?? "keys"}
            onChange={(take) => {
              const {take: _previous, ...rest} = source;
              onChange(take === "keys" ? rest : {...rest, take});
            }}
            options={[{value: "keys", label: t("param.optionsFrom.keys")}, {value: "values", label: t("param.optionsFrom.values")}]}
          />
        </div>
      )}
      {source && "provider" in source && (
        <Picker
          value={source.provider || undefined}
          allowCustom
          placeholder="owner/extension:options"
          options={providers}
          onCommit={(value) => onChange({provider: value?.trim() ?? ""})}
          className="font-mono"
        />
      )}
    </div>
  );
}

function cleanRange(range: {minimum?: number; maximum?: number; step?: number}): ExtensionParameter["range"] {
  const next = {...range};
  for (const key of Object.keys(next) as (keyof typeof next)[]) if (next[key] === undefined) delete next[key];
  return Object.keys(next).length === 0 ? undefined : next;
}

function Detail({label, hint, children, wide}: {label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; wide?: boolean}) {
  return (
    <div className={cn("min-w-0 space-y-1", wide && "col-span-2")}>
      <span className="block text-xs text-faint-foreground">{label}</span>
      {children}
      {hint && <p className="text-xs leading-snug text-faint-foreground">{hint}</p>}
    </div>
  );
}

export {textTypes};
