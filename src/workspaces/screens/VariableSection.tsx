import {useState} from "react";
import {Plus} from "lucide-react";
import {useT} from "@/lib/i18n";
import {variables, type VariablesKey} from "@/lib/i18n/messages/variables";
import {Field, NumberInput, Picker, TextInput} from "@/components/studio/fields";
import {Section} from "@/components/studio/primitives";
import {useScreenEditor} from "@/lib/screens/editor";
import {record, walk, type JsonValue, type StudioNode} from "@/lib/screens/model";
import {setEditorFlags, setProps} from "@/lib/screens/ops";
import {templatePath, variablePath} from "@/lib/variables/paths";
import {saveVariableMeta, useStoryData} from "@/lib/variables/store";
import {ColorField} from "./fields";
import {useScannedVariables} from "./variable-data";
import {CatalogueButton} from "@/workspaces/story/CatalogueDialog";

// The 變數 section of a ready-made variable piece (lib/screens/variable-pieces.ts):
// which variable a meter shows and its range, the words of a text with
// variables in it (variables put in by a picker, never typed), and which list
// an inventory lists. Each change writes the piece's binding and what it
// shows in one undo step.

const typeKey = (type: string) => `type.${type}` as VariablesKey;

export function VariableSection({node}: {node: StudioNode}) {
  const t = useT(variables);
  const update = useScreenEditor((state) => state.update);
  const scanned = useScannedVariables();
  const {meta} = useStoryData();
  const editor = node.editor ?? {};
  const ids = [node.id];
  const [template, setTemplate] = useState(editor.template ?? "");
  if (editor.meter === undefined && editor.template === undefined && editor.list === undefined) return null;
  const write = (props: (current: Record<string, JsonValue | undefined>) => Record<string, JsonValue | undefined>, flags: Partial<NonNullable<StudioNode["editor"]>>) =>
    update((doc) => setEditorFlags(setProps(doc, ids, (current) => props(current)), ids, flags));
  const options = (types: string[]) => scanned.filter((variable) => types.includes(variable.type)).map((variable) => ({value: variable.name, label: variable.name, detail: t(typeKey(variable.type))}));

  if (editor.meter !== undefined) {
    const name = editor.meter;
    const range = meta[name] ?? {};
    const style = record(node.props.style) ?? {};
    return (
      <Section title={t("screen.variables")}>
        <div className="space-y-2 px-3 pb-3">
          <Field label={t("field.variable")}>
            <Picker value={name || undefined} options={options(["integer", "number"])} placeholder={t("pick.variable")}
              onCommit={(next) => next && write((props) => ({...props, bind: {...(record(props.bind) ?? {}), value: variablePath(next, "percent")}}), {meter: next})} />
          </Field>
          {name && (
            <Field label={t("declare.range")} hint={t("declare.rangeHint")}>
              <div className="grid grid-cols-2 gap-1.5">
                <NumberInput value={range.min} placeholder={`${t("screen.min")} 0`} onCommit={(min) => void saveVariableMeta(name, {...range, min})} />
                <NumberInput value={range.max} placeholder={`${t("screen.max")} 100`} onCommit={(max) => void saveVariableMeta(name, {...range, max})} />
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

  if (editor.template !== undefined) {
    const commit = (next: string) => {
      setTemplate(next);
      write((props) => ({...props, text: undefined, bind: {...(record(props.bind) ?? {}), text: templatePath(next)}}), {template: next});
    };
    return (
      <Section title={t("screen.variables")}>
        <div className="space-y-2 px-3 pb-3">
          <Field label={t("screen.template")} stacked hint={t("screen.templateHint")}>
            <TextInput value={template} onCommit={commit} />
          </Field>
          <Field label={t("screen.insertVariable")}>
            <Picker value={undefined} options={options(["integer", "number", "string", "boolean", "list"])} placeholder={t("pick.variable")}
              renderValue={() => <span className="flex items-center gap-1 text-muted-foreground"><Plus className="size-3.5" strokeWidth={1.75} />{t("screen.insertVariable")}</span>}
              onCommit={(next) => next && commit(`${template}{${next}}`)} />
          </Field>
        </div>
      </Section>
    );
  }

  return (
    <Section title={t("screen.variables")}>
      <div className="space-y-2 px-3 pb-3">
        <CatalogueButton className="w-full" />
        <Field label={t("screen.list")}>
          <Picker value={editor.list || undefined} options={options(["list"])} placeholder={options(["list"]).length ? t("screen.pickList") : t("screen.noLists")}
            onCommit={(next) => next && update((doc) => {
              // The list's own items, and the line shown while it is empty, follow the new list.
              const before = editor.list ? variablePath(editor.list, "empty") : null;
              const empties: string[] = [];
              walk(doc.nodes, (item) => void (before && item.props.visibleWhen === before && empties.push(item.id)));
              const listed = setEditorFlags(setProps(doc, ids, (props) => ({...props, items: {...(record(props.items) ?? {}), path: variablePath(next, "items"), key: "key"}})), ids, {list: next});
              return empties.length ? setProps(listed, empties, (props) => ({...props, visibleWhen: variablePath(next, "empty")})) : listed;
            })} />
        </Field>
      </div>
    </Section>
  );
}
