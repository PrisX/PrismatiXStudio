import {useRef, useState} from "react";
import {Plus} from "lucide-react";
import {useT} from "@/lib/i18n";
import {variables, type VariablesKey} from "@/lib/i18n/messages/variables";
import {Field, NumberInput, Picker} from "@/components/studio/fields";
import {Section} from "@/components/studio/primitives";
import {useScreenEditor} from "@/lib/screens/editor";
import {record, walk, type JsonValue, type StudioNode} from "@/lib/screens/model";
import {setEditorFlags, setProps} from "@/lib/screens/ops";
import {meterProps} from "@/lib/screens/variable-pieces";
import {numberFormatChoices, placeholderFor, type NumberFormatChoice} from "@/lib/variables/format";
import {variablePath} from "@/lib/variables/paths";
import {saveDeclaration, useStoryData} from "@/lib/variables/store";
import {ColorField} from "./fields";
import {TemplateField, type TemplateFieldHandle} from "./TemplateField";
import {useScannedVariables} from "./variable-data";
import {CatalogueButton} from "@/workspaces/story/CatalogueDialog";

// The 變數 section of a ready-made variable piece (lib/screens/variable-pieces.ts):
// which variable a meter shows and its range (the variable's own, on its
// [var] line), the words of a text with variables in it (variables and their
// number format put in by pickers, never typed), and which list an
// inventory lists. Each change writes the piece's binding in one undo step.

const typeKey = (type: string) => `type.${type}` as VariablesKey;

/** A text with variables: the label's own template (engine e682a3a6), or one written by Studios before. */
export function templateOf(node: StudioNode): string | undefined {
  return typeof node.props.template === "string" ? node.props.template : node.editor?.template;
}

export function VariableSection({node}: {node: StudioNode}) {
  const t = useT(variables);
  const update = useScreenEditor((state) => state.update);
  const scanned = useScannedVariables();
  const {meta, items} = useStoryData();
  const editor = node.editor ?? {};
  const ids = [node.id];
  const shownTemplate = templateOf(node);
  // The node's own words (an undo shows at once), not a copy kept here.
  const template = shownTemplate ?? "";
  const [format, setFormat] = useState<NumberFormatChoice>("plain");
  const field = useRef<TemplateFieldHandle>(null);
  if (editor.meter === undefined && shownTemplate === undefined && editor.list === undefined) return null;
  const write = (props: (current: Record<string, JsonValue | undefined>) => Record<string, JsonValue | undefined>, flags: Partial<NonNullable<StudioNode["editor"]>>) =>
    update((doc) => setEditorFlags(setProps(doc, ids, (current) => props(current)), ids, flags));
  const options = (types: string[]) => scanned.filter((variable) => types.includes(variable.type)).map((variable) => ({value: variable.name, label: variable.name, detail: t(typeKey(variable.type))}));
  const ranged = (name: string) => meta[name]?.min !== undefined && meta[name]?.max !== undefined;

  if (editor.meter !== undefined) {
    const name = editor.meter;
    const range = meta[name] ?? {};
    const style = record(node.props.style) ?? {};
    // The meter follows the variable's share of its range; a number without one gets 0 to 100 (no clamp: its values stay as the Story sets them).
    const rebind = (variable: string) => {
      write((props) => {
        const bind = {...(record(props.bind) ?? {})};
        delete bind.minimum;
        delete bind.maximum;
        // A bar that spanned 0 to 1 (a meter on the share of the range, written before) takes its ends from the variable now.
        const runtime = {...(record(props.runtimeProperties) ?? {})};
        delete runtime.minimum;
        delete runtime.maximum;
        const meter = meterProps(variable);
        return {...props, bind: {...bind, ...(record(meter.bind) ?? {})}, runtimeProperties: Object.keys(runtime).length > 0 ? runtime : undefined};
      }, {meter: variable});
      if (!ranged(variable)) void saveDeclaration(variable, (current) => ({...current, min: current.min ?? 0, max: current.max ?? 100}));
    };
    // The range is the variable's own, on its [var] line.
    const setRange = (change: {min?: number; max?: number}) => void saveDeclaration(name, (current) => ({...current, ...change, clamp: current.clamp ?? true}));
    return (
      <Section title={t("screen.variables")}>
        <div className="space-y-2 px-3 pb-3">
          <Field label={t("field.variable")}>
            <Picker value={name || undefined} options={options(["integer", "number"])} placeholder={t("pick.variable")}
              onCommit={(next) => next && rebind(next)} />
          </Field>
          {name && (
            <Field label={t("declare.range")} hint={t("declare.rangeHint")}>
              <div className="grid grid-cols-2 gap-1.5">
                <NumberInput value={range.min} placeholder={`${t("screen.min")} 0`} onCommit={(min) => setRange({min})} />
                <NumberInput value={range.max} placeholder={`${t("screen.max")} 100`} onCommit={(max) => setRange({max})} />
              </div>
            </Field>
          )}
          <Field label={t("screen.barColor")}>
            <ColorField value={style.focusColor} onCommit={(color) => update((doc) => setProps(doc, ids, (props) => ({...props, style: {...(record(props.style) ?? {}), focusColor: color ?? "#F5C24BFF"}})))} />
          </Field>
          <Field label={t("screen.trackColor")}>
            <ColorField value={style.backgroundColor} onCommit={(color) => update((doc) => setProps(doc, ids, (props) => ({...props, style: {...(record(props.style) ?? {}), backgroundColor: color ?? "#00000080"}})))} />
          </Field>
        </div>
      </Section>
    );
  }

  if (shownTemplate !== undefined) {
    const commit = (next: string) => {
      write((props) => {
        const bind = {...(record(props.bind) ?? {})};
        delete bind.text;
        return {...props, text: undefined, template: next || undefined, bind: Object.keys(bind).length > 0 ? bind : undefined};
      }, {template: undefined});
    };
    const numeric = (name: string) => scanned.some((variable) => variable.name === name && (variable.type === "integer" || variable.type === "number"));
    // A number with the chosen format; a share of its range when it has one (lib/variables/format.ts).
    const placeholder = (name: string) => placeholderFor(name, numeric(name) ? format : "plain", ranged(name));
    const hasNumbers = scanned.some((variable) => (variable.type === "integer" || variable.type === "number") && ranged(variable.name));
    return (
      <Section title={t("screen.variables")}>
        <div className="space-y-2 px-3 pb-3">
          <Field label={t("screen.template")} stacked hint={t("screen.templateHint")}>
            <TemplateField ref={field} value={template} onCommit={commit} ranged={ranged} numeric={numeric} formats={numberFormatChoices} />
          </Field>
          {hasNumbers && (
            <Field label={t("format.label")} hint={t("format.hint")}>
              <Picker value={format} options={numberFormatChoices.map((choice) => ({value: choice, label: t(`format.${choice}` as VariablesKey)}))}
                onCommit={(next) => next && setFormat(next as NumberFormatChoice)} />
            </Field>
          )}
          <Field label={t("screen.insertVariable")}>
            <Picker value={undefined} options={options(["integer", "number", "string", "boolean", "list"])} placeholder={t("pick.variable")}
              renderValue={() => <span className="flex items-center gap-1 text-muted-foreground"><Plus className="size-3.5" strokeWidth={1.75} />{t("screen.insertVariable.pick")}</span>}
              onCommit={(next) => {
                if (!next) return;
                if (field.current) field.current.insert(placeholder(next));
                else commit(`${template}${placeholder(next)}`);
              }} />
          </Field>
        </div>
      </Section>
    );
  }

  const list = editor.list;
  const catalogue = list ? meta[list]?.catalog : undefined;
  return (
    <Section title={t("screen.variables")}>
      <div className="space-y-2 px-3 pb-3">
        <Field label={t("screen.list")}>
          <Picker value={list || undefined} options={options(["list"])} placeholder={options(["list"]).length ? t("screen.pickList") : t("screen.noLists")}
            onCommit={(next) => next && update((doc) => {
              // The list's own items, and the line shown while it is empty, follow the new list.
              const before = list ? variablePath(list, "empty") : null;
              const empties: string[] = [];
              walk(doc.nodes, (item) => void (before && item.props.visibleWhen === before && empties.push(item.id)));
              const listed = setEditorFlags(setProps(doc, ids, (props) => ({...props, items: {...(record(props.items) ?? {}), path: variablePath(next, "items"), key: "key"}})), ids, {list: next});
              return empties.length ? setProps(listed, empties, (props) => ({...props, visibleWhen: variablePath(next, "empty")})) : listed;
            })} />
        </Field>
        {list && !catalogue && (
          // Pictures, names and descriptions come from a catalogue the list is declared with.
          <button type="button" className="h-7 w-full rounded-md border border-dashed border-edge-strong px-2 text-left text-sm text-muted-foreground hover:bg-white/[0.05] hover:text-foreground"
            onClick={() => void saveDeclaration(list, (current) => ({...current, catalog: "items"}))}>
            {t("screen.useCatalogue")}
          </button>
        )}
        {list && catalogue && <CatalogueButton className="w-full" catalogue={catalogue} />}
        {list && catalogue && items.length === 0 && catalogue === "items" && <p className="text-sm text-faint-foreground">{t("catalogue.empty")}</p>}
      </div>
    </Section>
  );
}
