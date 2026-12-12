import {useMemo, useState} from "react";
import {Braces, Plus} from "lucide-react";
import {useLocale, useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {findCalls, reservedStoryNames, useProjectStories} from "@/lib/extensions/stories";
import {allCommandSpecs} from "@/lib/story/catalog";
import {decodeValue, encodeValue} from "@/lib/story/args";
import {isMacroEndRow, macroStructure} from "@/lib/story/flat";
import {macroParamKind, macroWords} from "@/lib/story/macros";
import {definitionLines, fieldTypeOf, fieldUses, macroShapeAt, type MacroField, type MacroShape} from "@/lib/story/macro-rows";
import {checkStoryMacroArgument, storyMacroTypeExample, storyMacroTypeName} from "@/lib/story/sdk/story-macro-types.js";
import type {StoryLabels} from "@/lib/story/sdk/story-labels.js";
import {normalizeStoryName} from "@/lib/story/sdk/story-syntax.js";
import {Field, TextInput} from "@/components/studio/fields";
import {Section} from "@/components/studio/primitives";
import {doc} from "./controller";
import {Disclosure, FieldRow, LabelInputs} from "./CommandFields";
import {openFileIsShared, rewriteDefinition, writeDefinitionText} from "./macro-edit";
import {ParamControl, TextArea} from "./ParamFields";
import {MacroFieldsContext} from "./macro-fields";
import {BlockActions, Header} from "./Inspector";

// The inspector of a custom command's definition (its `[macro]` or
// `[endmacro]` row selected): its name, what it does, its name in each
// language, and its fields, shaped as in the 存成自訂指令 dialog. A rename
// takes every use along; 原始文字 edits the definition as written.

const commandName = /^[\p{ID_Start}][\p{ID_Continue}-]*$/u;
const fieldName = /^[\p{L}_][\p{L}\p{N}_]*$/u;

export function MacroInspector({head, where}: {head: number; where: string}) {
  const t = useT(story);
  const locale = useLocale((state) => state.locale);
  const stories = useProjectStories();
  const [openField, setOpenField] = useState<string | null>(null);
  const [namesOpen, setNamesOpen] = useState(false);
  const [rawOpen, setRawOpen] = useState(false);
  const [issue, setIssue] = useState<{field: string | null; text: string} | null>(null);
  const blocks = doc?.model.blocks ?? [];
  const shape = macroShapeAt(blocks, head);
  const end = macroStructure(blocks).end.get(head) ?? head;
  const closed = isMacroEndRow(blocks[end]) && end > head;
  const body = blocks.slice(head + 1, closed ? end : end + 1).flatMap((block) => block.lines);
  const shared = openFileIsShared();
  const uses = useMemo(() => {
    if (!shape || !doc) return 0;
    const scope = shared ? stories : stories.filter((item) => item.path.toLowerCase() === doc!.path.toLowerCase());
    return findCalls(scope, shape.name).filter((call) => !call.text.startsWith("[macro")).length;
  }, [stories, shape?.name, shared]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!shape) return null;
  const referenced = fieldUses(body, shape.fields.map((field) => field.name));
  const raw = definitionLines(blocks, head);
  const words = macroWords({name: shape.name, description: shape.description, labels: shape.labels as StoryLabels}, locale);

  const write = (next: MacroShape, renames?: Map<string, string>) => {
    setIssue(null);
    rewriteDefinition(head, next, renames, stories);
  };
  const setField = (at: number, change: Partial<MacroField>) => write({...shape, fields: shape.fields.map((field, index) => (index === at ? {...field, ...change} : field))});

  const rename = (raw: string) => {
    const name = normalizeStoryName(raw.trim());
    if (name === "" || name === shape.name) return;
    if (!commandName.test(name)) return setIssue({field: null, text: t("macro.nameBad")});
    if (reservedStoryNames.has(name) || allCommandSpecs().some((spec) => spec.name === name)) return setIssue({field: null, text: t("macro.nameTaken")});
    write({...shape, name});
  };
  const renameField = (at: number, raw: string) => {
    const field = shape.fields[at]!;
    const name = normalizeStoryName(raw.trim());
    if (name === "" || name === field.name) return;
    if (!fieldName.test(name)) return setIssue({field: field.name, text: t("macro.field.name")});
    if (shape.fields.some((other) => other.name === name)) return setIssue({field: field.name, text: t("macro.field.duplicate")});
    write({...shape, fields: shape.fields.map((item, index) => (index === at ? {...item, name} : item))}, new Map([[field.name, name]]));
    if (openField === field.name) setOpenField(name);
  };
  const setRequired = (at: number, required: boolean) => {
    const field = shape.fields[at]!;
    if (required) {
      const {defaultRaw: _default, ...rest} = field;
      write({...shape, fields: shape.fields.map((item, index) => (index === at ? rest : item))});
      return;
    }
    const example = field.type ? storyMacroTypeExample(field.type) : "";
    setField(at, {defaultRaw: encodeValue(example === "…" ? "" : example)});
  };
  const addField = () => {
    const base = t("macro.newField");
    let name = base;
    for (let number = 2; shape.fields.some((field) => field.name === name); number += 1) name = `${base}${number}`;
    write({...shape, fields: [...shape.fields, {name, type: {kind: "text"}, defaultRaw: "\"\"", labels: {}}]});
    setOpenField(null);
  };
  const removeField = (at: number) => write({...shape, fields: shape.fields.filter((_, index) => index !== at)});

  const problemOf = (field: MacroField): string | null => {
    if (issue && issue.field === field.name) return issue.text;
    if (field.defaultRaw !== undefined && field.type && checkStoryMacroArgument(field.type, decodeValue(field.defaultRaw)) !== undefined) return t("macro.defaultMismatch");
    if ((referenced.get(field.name) ?? 0) === 0) return t("macro.fieldUnused", {name: field.name});
    return null;
  };

  return (
    <>
      <Header icon={Braces} tone="bg-cat-system/15 text-cat-system" title={words.label ?? shape.name} subtitle={`${t("macro.kind")} · ${where}`}>
        <BlockActions />
      </Header>
      <div className="space-y-2.5 px-3 py-3">
        <Field label={t("macro.name")} hint={issue && issue.field === null ? <span className="text-warning">{issue.text}</span> : t("macro.usesHere", {count: uses})}>
          <TextInput value={shape.name} onCommit={rename} />
        </Field>
        <Field label={t("macro.description")} stacked>
          <TextArea value={shape.description} rows={2} placeholder={t("macro.descriptionPlaceholder")} onChange={(value) => write({...shape, description: value ?? ""})} />
        </Field>
        <Disclosure label={t("macro.otherNames")} open={namesOpen} onToggle={() => setNamesOpen((value) => !value)}>
          <LabelInputs labels={shape.labels} placeholder={shape.name} onChange={(labels) => write({...shape, labels})} />
        </Disclosure>
      </div>
      <Section title={t("macro.fields")}>
        <div className="space-y-1">
          {shape.fields.length === 0 && <p className="text-sm text-muted-foreground">{t("macro.noFields")}</p>}
          {shape.fields.map((field, at) => {
            const kind = field.type ? storyMacroTypeName(field.type) : "text";
            return (
              <FieldRow
                key={field.name}
                name={field.name}
                onName={(value) => renameField(at, value)}
                type={kind}
                onType={(written) => {
                  const type = fieldTypeOf(written);
                  if (type) setField(at, {type});
                }}
                required={field.defaultRaw === undefined}
                onRequired={(value) => setRequired(at, value)}
                below={field.defaultRaw === undefined ? undefined : (
                  <div className="flex items-start gap-2">
                    <span className="shrink-0 pt-1.5 text-sm text-muted-foreground">{t("macro.default")}</span>
                    <div className="min-w-0 flex-1">
                      {/* A default is a value of its own, never another field: the pickers offer no %fields here. */}
                      <MacroFieldsContext.Provider value={null}>
                        <ParamControl
                          spec={{name: field.name, kind: macroParamKind(field.type)}}
                          value={decodeValue(field.defaultRaw)}
                          read={() => undefined}
                          onChange={(value) => setField(at, {defaultRaw: encodeValue(value ?? "")})}
                        />
                      </MacroFieldsContext.Provider>
                    </div>
                  </div>
                )}
                problem={problemOf(field)}
                open={openField === field.name}
                onToggle={() => setOpenField((current) => (current === field.name ? null : field.name))}
                onRemove={() => removeField(at)}
                removeDisabled={(referenced.get(field.name) ?? 0) > 0}
                removeLabel={(referenced.get(field.name) ?? 0) > 0 ? t("macro.removeFieldUsed") : t("macro.removeField")}
                details={(
                  <>
                    <TextInput value={field.description ?? ""} placeholder={t("macro.fieldDescriptionPlaceholder")} aria-label={t("macro.describeField")} onCommit={(value) => setField(at, {description: value.trim() || undefined})} />
                    <LabelInputs labels={field.labels} placeholder={field.description || field.name} onChange={(labels) => setField(at, {labels})} />
                  </>
                )}
              />
            );
          })}
          <button type="button" onClick={addField} className="flex h-7 items-center gap-1.5 rounded-md px-1.5 text-sm text-muted-foreground transition-colors hover:bg-white/[0.05] hover:text-foreground">
            <Plus className="size-3.5" strokeWidth={2} />{t("macro.addField")}
          </button>
        </div>
      </Section>
      <Section title={t("inspector.raw")} open={rawOpen} onOpenChange={setRawOpen}>
        <TextArea mono value={raw.join("\n")} rows={Math.min(16, Math.max(4, raw.length + 1))} onChange={(value) => writeDefinitionText(head, value ?? "")} />
        <p className="text-sm text-faint-foreground">{t("macro.rawHint")}</p>
      </Section>
    </>
  );
}

