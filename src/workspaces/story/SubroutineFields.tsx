import {useMemo, useState} from "react";
import {Plus, X} from "lucide-react";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {readCall, subroutines, writeCall, type LabelParam} from "@/lib/story/scope";
import {formulaValue, shownValue} from "@/lib/story/value";
import {withChanges} from "@/lib/story/parse";
import type {CommandBlock} from "@/lib/story/model";
import {Field, TextInput} from "@/components/studio/fields";
import {InfoTip} from "@/components/studio/info-tip";
import {commitBlock, doc} from "./controller";
import {ConditionField, LabelField, SceneField, VariableField} from "./ParamFields";
import {rowOf, variablesAt} from "./reach";
import {useProjectScan} from "./scan";

// Subroutines without typing syntax: a label's parameters as rows of a name
// and a default, and a [call] as a form: which subroutine, the value for each
// of its parameters, and where its result goes.

/** A default as written for what the author typed: numbers and yes/no as they are, anything else quoted. */
export function defaultRaw(typed: string): string {
  return formulaValue(typed, new Set());
}

/** A label's parameters: a name and a default each. */
export function LabelParamsEditor({params, onChange}: {params: LabelParam[]; onChange(params: LabelParam[]): void}) {
  const t = useT(story);
  const [adding, setAdding] = useState("");
  const taken = new Set(params.map((param) => param.name));
  const valid = (name: string) => /^[\p{ID_Start}_][\p{ID_Continue}]*$/u.test(name) && !taken.has(name);
  return (
    <div className="space-y-1.5">
      <p className="flex items-center gap-1 text-sm text-muted-foreground">{t("sub.params")}<InfoTip>{t("sub.paramsInfo")}</InfoTip></p>
      {params.map((param, at) => (
        <div key={`${param.name}:${at}`} className="flex items-center gap-1">
          <TextInput
            value={param.name}
            aria-label={t("sub.paramName")}
            onCommit={(name) => {
              const next = name.trim();
              if (next === param.name || !/^[\p{ID_Start}_][\p{ID_Continue}]*$/u.test(next) || taken.has(next)) return;
              onChange(params.map((item, index) => (index === at ? {...item, name: next} : item)));
            }}
          />
          <TextInput
            value={shownValue(param.raw)}
            placeholder={t("sub.paramDefault")}
            aria-label={t("sub.paramDefault")}
            onCommit={(value) => onChange(params.map((item, index) => (index === at ? {...item, raw: defaultRaw(value)} : item)))}
          />
          <button
            type="button"
            title={t("sub.removeParam")}
            aria-label={t("sub.removeParam")}
            onClick={() => onChange(params.filter((_, index) => index !== at))}
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"
          >
            <X className="size-3.5" strokeWidth={1.75} />
          </button>
        </div>
      ))}
      <form
        className="flex items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          const name = adding.trim();
          if (!valid(name)) return;
          onChange([...params, {name, raw: "\"\""}]);
          setAdding("");
        }}
      >
        <TextInput value={adding} live onCommit={setAdding} placeholder={t("sub.addParam")} aria-label={t("sub.addParam")} />
        <button
          type="submit"
          disabled={!valid(adding.trim())}
          title={t("sub.addParam")}
          aria-label={t("sub.addParam")}
          className="flex size-7 shrink-0 items-center justify-center rounded-md border border-edge-strong text-muted-foreground hover:text-foreground disabled:opacity-40"
        >
          <Plus className="size-3.5" strokeWidth={1.75} />
        </button>
      </form>
    </div>
  );
}

/** A [call] line as a form: the subroutine, its arguments, where the result goes. */
export function CallFields({block, index}: {block: CommandBlock; index: number}) {
  const t = useT(story);
  const scan = useProjectScan(true);
  const parts = readCall(block.args);
  const write = (next: typeof parts) => commitBlock(index, withChanges(block, {args: writeCall(next)}));
  // The parameters of the subroutine it calls, here or in its scene.
  const params = useMemo<LabelParam[] | null>(() => {
    if (!parts.target) return null;
    if (parts.scene) return scan.subroutines.get(parts.scene)?.find((sub) => sub.name === parts.target)?.params ?? null;
    return subroutines(doc?.model.blocks ?? []).find((sub) => sub.name === parts.target)?.params ?? null;
  }, [parts.target, parts.scene, scan]);
  const known = new Set(variablesAt(scan, rowOf(block.id)).map((variable) => variable.name));
  const sceneId = parts.scene && parts.scene !== "next" ? parts.scene : undefined;
  return (
    <div className="space-y-2.5 px-3 py-3">
      <Field label={t("sub.callTarget")} stacked>
        <div className="grid grid-cols-2 gap-1.5">
          <SceneField value={parts.scene} allowNone={t("inspector.currentScene")} onChange={(scene) => write({...parts, scene, args: []})} />
          <LabelField value={parts.target || undefined} sceneId={sceneId} onChange={(target) => write({...parts, target: target ?? "", args: []})} />
        </div>
      </Field>
      {params && params.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">{t("sub.args")}</p>
          {params.map((param) => {
            const given = parts.args.find((arg) => arg.name === param.name);
            return (
              <Field key={param.name} label={param.name} stacked onReset={given ? () => write({...parts, args: parts.args.filter((arg) => arg.name !== param.name)}) : undefined}>
                <ConditionField
                  value={shownValue(given?.raw)}
                  placeholder={t("sub.argDefault", {value: shownValue(param.raw) || "\"\""})}
                  onChange={(value) => {
                    const others = parts.args.filter((arg) => arg.name !== param.name);
                    const raw = value === undefined || value === "" ? undefined : formulaValue(value, known);
                    // Arguments keep the subroutine's order.
                    const args = params.flatMap((item) => (item.name === param.name ? (raw ? [{name: item.name, raw}] : []) : others.filter((arg) => arg.name === item.name)));
                    write({...parts, args: [...args, ...others.filter((arg) => !params.some((item) => item.name === arg.name))]});
                  }}
                />
              </Field>
            );
          })}
        </div>
      )}
      {params && params.length === 0 && <p className="text-sm text-faint-foreground">{t("sub.noParams")}</p>}
      <Field label={t("sub.result")} onReset={parts.result ? () => write({...parts, result: undefined}) : undefined}>
        <VariableField value={parts.result} onChange={(result) => write({...parts, result})} />
      </Field>
    </div>
  );
}
