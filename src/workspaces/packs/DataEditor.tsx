import * as React from "react";
import {ChevronRight, Database, Plus, Trash2, X} from "lucide-react";
import {join, useProject} from "@/lib/project/store";
import {dataFieldOptions, type ExtensionDataOptionsFrom} from "@/lib/story/sdk/extension-data-options.js";
import {useLocale, useT} from "@/lib/i18n";
import {packMessages} from "@/lib/i18n/messages/packs";
import {useExtensions} from "@/lib/extensions/discover";
import type {ExtensionData} from "@/lib/extensions/manifest";
import {pickText, type Localized, type PackDeclaration} from "@/lib/packs/declarations";
import {blankValue, fieldKind, fieldTitle, itemName, resolveSchema, shownProperties, type JsonSchema} from "@/lib/packs/schema-form";
import {usePackDocument} from "@/lib/packs/use-pack-document";
import {cn} from "@/lib/utils";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, NumberInput, Picker, SwitchInput, TextInput} from "@/components/studio/fields";
import {Chips, TextButton} from "@/components/studio/form-bits";
import {Segmented} from "@/components/studio/primitives";
import {IncludeNote, LocalizedInput, PackDocumentGate, SourceButton} from "./fields";
import {usePackEditors} from "./state";

// An extension's data files edited as forms, from what its manifest declares
// (`data`: the file, the folder the game ships, a JSON Schema and the document
// written when the file is missing). The official packs with an editor of
// their own (TIPS, Phone messages) open that one instead.

/** The words a data file is called by in the interface language: its labels, its displayName, else its file name. */
export function dataTitle(data: ExtensionData, locale: string): string {
  return pickText(data.labels, locale) || data.displayName || (data.path.split("/").pop() ?? data.path);
}

/** The folder of a data file, which the game ships when the manifest names none. */
function folderOf(path: string): string {
  return path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : path;
}

/**
 * The records a field's choices come from (`optionsFrom`): this file's
 * document, and the extension's other data files, read when a field names them.
 */
interface OptionSources {
  document: unknown;
  files: ExtensionData[];
}
const OptionSourcesContext = React.createContext<OptionSources>({document: null, files: []});

/** The choices of a field whose schema has `optionsFrom`, from the file it names as it is now; null without one. */
function useFieldOptions(schema: JsonSchema): {value: string | number; label: string}[] | null {
  const sources = React.useContext(OptionSourcesContext);
  const locale = useLocale((state) => state.locale);
  const root = useProject((state) => state.root) ?? "";
  const from = schema.optionsFrom && typeof schema.optionsFrom === "object" && !Array.isArray(schema.optionsFrom) ? schema.optionsFrom as unknown as ExtensionDataOptionsFrom : null;
  const other = from?.data ? join(root, from.data) : null;
  const text = useProject((state) => (other ? state.documents[other]?.text : undefined));
  React.useEffect(() => {
    if (other) void useProject.getState().loadText(other).catch(() => undefined);
  }, [other]);
  return React.useMemo(() => {
    if (!from) return null;
    let document: unknown = sources.document;
    if (from.data) {
      const fallback = sources.files.find((file) => file.path === from.data)?.default ?? null;
      document = text === undefined ? fallback : (readJson(text) ?? fallback);
    }
    return dataFieldOptions(from, (document ?? null) as never).map((option) => ({
      value: option.value,
      label: typeof option.label === "string" ? option.label : pickText(option.label, locale) || String(option.value),
    }));
  }, [from, sources, text, locale]);
}

/** A field whose value is one of the records of a data file: picked by name. */
function OptionPicker({options, value, onChange}: {options: {value: string | number; label: string}[]; value: unknown; onChange(next: unknown): void}) {
  const t = useT(packMessages);
  const known = options.some((option) => option.value === value);
  const shown = known || value === undefined || value === "" ? options : [...options, {value: value as string | number, label: t("data.optionMissing", {value: String(value)})}];
  return (
    <Picker value={value === undefined ? undefined : String(value)} placeholder={options.length === 0 ? t("data.optionsNone") : t("data.optionPick")}
      options={shown.map((option) => ({value: String(option.value), label: option.label}))}
      onCommit={(next) => onChange(shown.find((option) => String(option.value) === next)?.value ?? next)} />
  );
}

const readJson = (text: string | undefined): unknown => {
  if (text === undefined) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

export function ExtensionDataDialog() {
  const t = useT(packMessages);
  const state = usePackEditors((store) => store.data);
  const close = () => usePackEditors.getState().close("data");
  const entry = useExtensions().find((item) => item.rel === state.manifest);
  const files = entry?.manifest?.data ?? [];
  return (
    <Dialog open={state.open} onOpenChange={(open) => !open && close()}>
      <DialogContent className="glass-strong flex max-h-[86vh] max-w-2xl flex-col gap-0 overflow-hidden border-white/10 p-0 sm:max-w-2xl" data-testid="extension-data">
        <DialogHeader className="sr-only">
          <DialogTitle>{t("data.edit")}</DialogTitle>
          <DialogDescription>{state.manifest}</DialogDescription>
        </DialogHeader>
        {state.open && files.length > 0 && <DataFiles files={files} onClose={close} />}
      </DialogContent>
    </Dialog>
  );
}

function DataFiles({files, onClose}: {files: ExtensionData[]; onClose(): void}) {
  const locale = useLocale((state) => state.locale);
  const [at, setAt] = React.useState(0);
  const data = files[Math.min(at, files.length - 1)]!;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {files.length > 1 && (
        <div className="hairline-b flex shrink-0 px-4 py-2 pr-12">
          <Segmented<string> value={String(at)} onChange={(value) => setAt(Number(value))} options={files.map((file, index) => ({value: String(index), label: dataTitle(file, locale)}))} />
        </div>
      )}
      <DataFile key={data.path} data={data} files={files} onClose={onClose} />
    </div>
  );
}

function DataFile({data, files, onClose}: {data: ExtensionData; files: ExtensionData[]; onClose(): void}) {
  const t = useT(packMessages);
  const locale = useLocale((state) => state.locale);
  const title = dataTitle(data, locale);
  const description = pickText(data.descriptions, locale) || data.description;
  const declaration: PackDeclaration = React.useMemo(() => ({id: "", file: data.path, include: data.include ?? folderOf(data.path), parameters: {}}), [data.path, data.include]);
  const document = usePackDocument(declaration, readJson);
  const schema = data.schema;
  return (
    <>
      <div className="hairline-b flex h-11 shrink-0 items-center gap-3 px-4 pr-12">
        <Database className="size-4 text-muted-foreground" strokeWidth={1.75} />
        <span className="truncate text-sm font-semibold tracking-[-0.01em]" title={data.path}>{title}</span>
        {document.state === "ready" && <span className="ml-auto"><SourceButton path={document.path} onOpen={onClose} /></span>}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <PackDocumentGate document={document} file={title} folder={title} initial={() => structuredClone(data.default)} icon={Database}>
          <div className="space-y-4 px-5 py-4">
            {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
            {schema === undefined
              ? <p className="text-sm text-muted-foreground">{t("data.noSchema")}</p>
              : (
                <OptionSourcesContext.Provider value={{document: document.value, files}}>
                  <SchemaValue schema={schema} root={schema} value={document.value} onChange={document.write} />
                </OptionSourcesContext.Provider>
              )}
            <IncludeNote document={document} folder={title} />
          </div>
        </PackDocumentGate>
      </div>
    </>
  );
}

/** One value of the document, edited as its schema says. */
function SchemaValue({schema, root, value, onChange, label}: {schema: unknown; root: unknown; value: unknown; onChange(next: unknown): void; label?: string}) {
  const t = useT(packMessages);
  const resolved = resolveSchema(schema, root);
  const kind = fieldKind(resolved, root);
  const options = useFieldOptions(resolved);
  if (options && (kind === "string" || kind === "number" || kind === "integer" || kind === "enum")) return <OptionPicker options={options} value={value} onChange={onChange} />;
  switch (kind) {
    case "const":
      return null;
    case "string":
      return <TextInput value={typeof value === "string" ? value : ""} onCommit={onChange} aria-label={label} />;
    case "number":
    case "integer":
      return (
        <NumberInput
          value={typeof value === "number" ? value : undefined}
          min={typeof resolved.minimum === "number" ? resolved.minimum : undefined}
          max={typeof resolved.maximum === "number" ? resolved.maximum : undefined}
          step={kind === "integer" ? 1 : 0.1}
          onCommit={(next) => onChange(next ?? blankValue(resolved, root))}
        />
      );
    case "boolean":
      // Its name is the field's label beside it.
      return <SwitchInput value={value === true} onCommit={onChange} />;
    case "enum": {
      const options = (resolved.enum as unknown[]).map((item) => ({value: String(item), label: String(item)}));
      return <Picker value={value === undefined ? undefined : String(value)} options={options} onCommit={(next) => onChange((resolved.enum as unknown[]).find((item) => String(item) === next))} />;
    }
    case "localized":
      return <LocalizedInput value={value as Localized | undefined} onCommit={onChange} label={label ?? ""} />;
    case "object":
      return <ObjectFields schema={resolved} root={root} value={value} onChange={onChange} />;
    case "array":
      return <ListField schema={resolved} root={root} value={value} onChange={onChange} />;
    default:
      return <p className="text-sm text-faint-foreground">{t("data.inSource")}</p>;
  }
}

function ObjectFields({schema, root, value, onChange}: {schema: JsonSchema; root: unknown; value: unknown; onChange(next: unknown): void}) {
  const object = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  return (
    <div className="space-y-2.5">
      {shownProperties(schema, root).map(([key, property]) => {
        const title = fieldTitle(key, property, root);
        const hint = typeof property.description === "string" ? property.description : undefined;
        const set = (next: unknown) => onChange({...object, [key]: next});
        const kind = fieldKind(property, root);
        // A list or a group of fields takes the width; a single value sits beside its name.
        if (kind === "array" || kind === "object") {
          return (
            <section key={key} className="space-y-1.5">
              <h4 className="text-sm font-medium text-foreground" title={hint}>{title}</h4>
              <SchemaValue schema={property} root={root} value={object[key]} onChange={set} label={title} />
            </section>
          );
        }
        return (
          <Field key={key} label={title} hint={hint} stacked={title.length > 14} onReset={!required.has(key) && key in object ? () => {
            const {[key]: _removed, ...rest} = object;
            onChange(rest);
          } : undefined}>
            <SchemaValue schema={property} root={root} value={object[key]} onChange={set} label={title} />
          </Field>
        );
      })}
    </div>
  );
}

function ListField({schema, root, value, onChange}: {schema: JsonSchema; root: unknown; value: unknown; onChange(next: unknown): void}) {
  const t = useT(packMessages);
  const locale = useLocale((state) => state.locale);
  const items = Array.isArray(value) ? value : [];
  const itemSchema = resolveSchema(schema.items, root);
  const itemKind = fieldKind(itemSchema, root);
  const [open, setOpen] = React.useState<number | null>(null);
  const options = useFieldOptions(itemSchema);
  // Several of a data file's records: chips by name, and a picker for the rest.
  if (options && (itemKind === "string" || itemKind === "number" || itemKind === "integer")) {
    const nameOf = (item: unknown) => options.find((option) => option.value === item)?.label ?? t("data.optionMissing", {value: String(item)});
    const rest = options.filter((option) => !items.includes(option.value));
    return (
      <div className="space-y-1.5">
        {items.length > 0 && (
          <ul className="flex flex-wrap gap-1">
            {items.map((item, index) => (
              <li key={`${String(item)}-${index}`} className="flex items-center gap-1 rounded-[5px] border border-edge bg-surface py-0.5 pl-2 pr-1 text-sm text-foreground">
                {nameOf(item)}
                <button type="button" title={t("data.removeItem")} onClick={() => onChange(items.filter((_, other) => other !== index))} className="rounded p-0.5 text-faint-foreground hover:text-danger">
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {rest.length > 0 && <Picker value={undefined} placeholder={t("data.optionAdd")} options={rest.map((option) => ({value: String(option.value), label: option.label}))}
          onCommit={(next) => onChange([...items, rest.find((option) => String(option.value) === next)?.value ?? next])} />}
        {options.length === 0 && <p className="text-sm text-faint-foreground">{t("data.optionsNone")}</p>}
      </div>
    );
  }
  // A list of words: chips.
  if (itemKind === "string") {
    return <Chips items={items.filter((item): item is string => typeof item === "string")} onChange={onChange} />;
  }
  return (
    <div className="space-y-1.5">
      {items.map((item, index) => (
        <div key={index} className="rounded-md border border-edge bg-surface">
          <div className="flex items-center gap-1.5 px-2 py-1">
            <button type="button" onClick={() => setOpen(open === index ? null : index)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm text-foreground">
              <ChevronRight className={cn("size-3.5 shrink-0 text-faint-foreground transition-transform", open === index && "rotate-90")} />
              <span className="truncate">{itemName(item, index, locale)}</span>
            </button>
            <button type="button" title={t("data.removeItem")} onClick={() => onChange(items.filter((_, other) => other !== index))} className="rounded p-1 text-faint-foreground hover:bg-white/[0.06] hover:text-danger">
              <Trash2 className="size-3.5" />
            </button>
          </div>
          {open === index && (
            <div className="hairline-t px-3 py-2.5">
              <SchemaValue schema={itemSchema} root={root} value={item} onChange={(next) => onChange(items.map((other, at) => (at === index ? next : other)))} />
            </div>
          )}
        </div>
      ))}
      <TextButton icon={Plus} onClick={() => {
        onChange([...items, blankValue(itemSchema, root)]);
        setOpen(items.length);
      }}>{t("data.addItem")}</TextButton>
    </div>
  );
}
