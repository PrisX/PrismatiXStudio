import {useMemo, useState, type ReactNode} from "react";
import {ChevronDown, ImageIcon, Link2, Type, Unlink2, X} from "lucide-react";
import {cn} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {playerDataGroupOrder, playerDataName} from "@/lib/screens/player-data-names";
import {screens} from "@/lib/i18n/messages/screens";
import {fileUrl} from "@/lib/host/bridge";
import {fileKind} from "@/lib/project/assets";
import {useFileVersions} from "@/lib/project/file-versions";
import {useProject} from "@/lib/project/store";
import {useScreenContract} from "@/lib/screens/client";
import type {JsonValue} from "@/lib/screens/model";
import {ColorInput, NumberInput, Picker, inputClass, type PickerOption} from "@/components/studio/fields";
import {IconButton} from "@/components/studio/primitives";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {InfoTip} from "@/components/studio/info-tip";
import {common} from "@/lib/i18n/messages/common";
import {playerItemFields} from "@/lib/story/sdk/player-item-fields.js";
import {variables as variableWords, type VariablesKey} from "@/lib/i18n/messages/variables";
import {comparableFields, conditionFields, fieldsFor, itemFields as storyItemFields, numberField, parseVariablePath, variablePath} from "@/lib/variables/paths";
import {compareOps, parseCondition, writeCondition, type CompareOp, type ParsedCondition} from "@/lib/screens/conditions";
import {defaultMock} from "@/lib/screens/mock";
import {Segmented} from "@/components/studio/primitives";
import {useScannedVariables} from "./variable-data";
import {useExtensionNames, useExtensions} from "@/lib/extensions/discover";

// Inspector controls specific to screens: project file pickers (images with
// thumbnails, fonts, sounds) and Player data paths with completion. The
// action picker is ActionField.tsx.

const relative = (root: string, path: string) => (path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path);

export function useProjectFiles(kind: "image" | "font" | "audio" | "motion") {
  const root = useProject((state) => state.root) ?? "";
  const files = useProject((state) => state.files);
  return useMemo(() => files
    .filter((file) => file.kind === "file" && !file.path.includes("/.prismatix") && (kind === "motion" ? file.path.endsWith(".pxmotion") : fileKind(file.path) === kind))
    .map((file) => relative(root, file.path))
    .sort((a, b) => a.localeCompare(b)), [files, root, kind]);
}

/** An image path with a thumbnail grid to choose from. */
export function ImagePathField({value, onCommit, placeholder, allowStem}: {
  value: string | undefined;
  onCommit(value: string | undefined): void;
  placeholder?: string;
  /** Show and accept `<stem>` for skins (the -normal.png file is shown). */
  allowStem?: boolean;
}) {
  const t = useT(screens);
  const root = useProject((state) => state.root) ?? "";
  const version = useFileVersions();
  const images = useProjectFiles("image");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const preview = value ? (allowStem && !/\.[a-z0-9]+$/iu.test(value) ? `${value}-normal.png` : value) : undefined;
  const lowered = query.trim().toLowerCase();
  const shown = images.filter((path) => !lowered || path.toLowerCase().includes(lowered)).slice(0, 240);
  const pick = (path: string) => {
    const stem = allowStem ? /^(.*)-normal\.png$/u.exec(path)?.[1] : undefined;
    onCommit(stem ?? path);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="flex items-center gap-1">
        <PopoverTrigger asChild>
          <button type="button" className={cn(inputClass, "flex items-center gap-2 text-left")}>
            <span className="checker flex size-5 shrink-0 items-center justify-center overflow-hidden rounded-[4px] ring-1 ring-white/10">
              {preview ? <img src={fileUrl(`${root}/${preview}`, version(`${root}/${preview}`))} alt="" className="size-full object-contain" /> : <ImageIcon className="size-3 text-faint-foreground" strokeWidth={1.75} />}
            </span>
            <span className={cn("min-w-0 flex-1 truncate", !value && "text-faint-foreground")} title={value}>{value ? value.split("/").pop() : placeholder ?? t("field.chooseImage")}</span>
            <ChevronDown className="size-3 shrink-0 text-faint-foreground" />
          </button>
        </PopoverTrigger>
        {value && (
          <button type="button" aria-label={t("field.clear")} onClick={() => onCommit(undefined)} className="flex size-6 shrink-0 items-center justify-center rounded text-faint-foreground hover:text-foreground">
            <X className="size-3" />
          </button>
        )}
      </div>
      <PopoverContent className="w-80 p-2" align="start">
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && query.trim()) {
              onCommit(query.trim());
              setOpen(false);
            }
          }}
          placeholder={t("field.searchImages")}
          className="mb-2 h-7 w-full rounded-md bg-white/[0.05] px-2 text-sm outline-none placeholder:text-faint-foreground"
        />
        {shown.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-faint-foreground">{images.length === 0 ? t("field.noImages") : t("field.noMatch")}</p>
        ) : (
          <div className="grid max-h-72 grid-cols-4 gap-1 overflow-y-auto">
            {shown.map((path) => (
              <button
                key={path}
                type="button"
                title={path}
                onClick={() => pick(path)}
                className={cn("checker group relative aspect-square overflow-hidden rounded-md ring-1 ring-white/[0.06] hover:ring-white/30", (path === value || path === preview) && "ring-2 ring-blue")}
              >
                <img src={fileUrl(`${root}/${path}`, version(`${root}/${path}`))} alt="" loading="lazy" className="size-full object-contain" />
                <span className="absolute inset-x-0 bottom-0 truncate bg-black/65 px-1 text-sm text-muted-foreground opacity-0 group-hover:opacity-100">{path.split("/").pop()}</span>
              </button>
            ))}
          </div>
        )}
        <p className="mt-2 text-xs text-faint-foreground">{allowStem ? t("field.skinHint") : t("field.imageHint")}</p>
      </PopoverContent>
    </Popover>
  );
}

export function FileField({kind, value, onCommit, emptyLabel}: {kind: "font" | "audio" | "motion"; value: string | undefined; onCommit(value: string | undefined): void; emptyLabel?: string}) {
  const files = useProjectFiles(kind);
  const options: PickerOption[] = files.map((path) => ({value: path, label: path.split("/").pop() ?? path, detail: path.split("/").slice(0, -1).join("/"), keywords: path}));
  return <Picker value={value} options={options} onCommit={onCommit} allowCustom emptyLabel={emptyLabel} placeholder={emptyLabel} />;
}

/** A Player data path with completion; `!` in front means "not". */
export function DataPathField({value, onCommit, itemFields, filter, placeholder, allowNegate = true, condition = false}: {
  value: string | undefined;
  onCommit(value: string | undefined): void;
  /** Fields of the enclosing item template (`item.<field>`). */
  itemFields?: string[];
  filter?: (path: string) => boolean;
  placeholder?: string;
  allowNegate?: boolean;
  /**
   * A condition (visibleWhen, enabledWhen): of the Story's variables their
   * true-or-false fields (a yes/no's value, a list's or text's 是空的) and
   * the numbers a condition compares (a number's value, a list's count);
   * ConditionField adds the comparison. Not a number's range fields.
   */
  condition?: boolean;
}) {
  const t = useT(screens);
  const tv = useT(variableWords);
  const locale = useLocale((state) => state.locale);
  const contract = useScreenContract((state) => state.contract);
  const scanned = useScannedVariables();
  // An extension's data goes under the extension's name, not its id.
  const extensions = useExtensions();
  const extensionNames = useExtensionNames(extensions);
  const extensionById = useMemo(() => new Map(extensions.flatMap((entry) => (entry.manifest ? [[entry.manifest.id, extensionNames.get(entry.path) ?? entry.manifest.id] as const] : []))), [extensions, extensionNames]);
  const negated = value?.startsWith("!") ?? false;
  const path = negated ? value!.slice(1) : value;
  const options = useMemo(() => {
    // The Story's variables first, by their names (lib/variables/paths.ts), then the Player's own data; a number's range fields only when it has a range.
    const story = scanned.flatMap((variable) => (condition ? [...conditionFields(variable.type), ...comparableFields(variable.type)] : fieldsFor(variable.type, variable.meta?.min !== undefined && variable.meta?.max !== undefined)).map((field): PickerOption => ({
      value: variablePath(variable.name, field), label: `${variable.name} · ${tv(`screen.field.${field}` as VariablesKey)}`,
      group: tv("screen.variables"), keywords: variable.name, detail: tv(`type.${variable.type}` as VariablesKey),
    }))).filter((item) => !filter || filter(item.value));
    // The engine lists the variables' own paths too (vars.<name>): they are offered above, by name.
    const extension = contract.extensionData ?? {};
    const paths = [...(itemFields ?? []).map((field) => `item.${field}`), ...contract.dataPaths.filter((item) => !item.startsWith("vars.") && !extension[item])].filter((item) => !filter || filter(item));
    // What an extension publishes (manifest uiData): by its description, under the extension's name.
    const published = Object.entries(extension).filter(([item]) => !filter || filter(item)).map(([item, data]): PickerOption => ({
      value: item, label: data.descriptions?.[locale] ?? data.description ?? item, group: t("field.extensionData", {name: extensionById.get(data.extension) ?? data.extension}), keywords: `${item} ${data.extension}`,
      ...(typeTerms.has(data.type) ? {detail: tv(`type.${data.type}` as VariablesKey)} : {}),
    }));
    // The Player's own data by its name, grouped by what it is for (lib/screens/player-data-names.ts); the path stays searchable.
    const player = (item: string): PickerOption => {
      const name = contract.authorDataPaths.includes(item) ? null : playerDataName(item, locale);
      return {value: item, label: itemFieldLabel(t, item) ?? name?.label ?? item, keywords: name ? `${item} ${name.label} ${name.groupLabel}` : item,
        group: name?.groupLabel ?? item.split(".")[0],
        detail: item.startsWith("item.") ? t("field.itemField") : contract.authorDataPaths.includes(item) ? t("field.yourData") : undefined};
    };
    // In the groups' order (dialogue first, the stock words last); the rest keep theirs after them.
    const rank = (item: string) => {
      if (item.startsWith("item.")) return -1;
      const group = contract.authorDataPaths.includes(item) ? undefined : playerDataName(item, locale)?.group;
      return group ? playerDataGroupOrder.indexOf(group) : playerDataGroupOrder.length;
    };
    return [...story, ...published, ...paths.map((item, index) => ({item, index, rank: rank(item)})).sort((a, b) => a.rank - b.rank || a.index - b.index).map(({item}) => player(item))];
  }, [contract, itemFields, filter, t, tv, scanned, condition, locale, extensionById]);
  const shown = (current: string | undefined) => {
    const variable = parseVariablePath(current);
    if (variable) return `${variable.name} · ${tv(`screen.field.${variable.field}` as VariablesKey)}`;
    const item = itemFieldLabel(t, current);
    if (item) return `${t("field.itemField")} · ${item}`;
    const name = current && !contract.authorDataPaths.includes(current) ? playerDataName(current, locale) : null;
    if (name) return `${name.groupLabel} · ${name.label}`;
    const published = current ? contract.extensionData?.[current] : undefined;
    return published?.descriptions?.[locale] ?? published?.description ?? current;
  };
  return (
    <div className="flex items-center gap-1">
      {allowNegate && (
        <button
          type="button"
          title={t("field.negate")}
          aria-pressed={negated}
          onClick={() => path && onCommit(negated ? path : `!${path}`)}
          className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-md font-mono text-xs transition-colors", negated ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-faint-foreground hover:bg-white/[0.06] hover:text-foreground")}
        >
          !
        </button>
      )}
      <Picker
        value={path}
        options={options}
        allowCustom
        emptyLabel={t("field.none")}
        placeholder={placeholder ?? t("field.dataPath")}
        onCommit={(next) => onCommit(next ? `${negated ? "!" : ""}${next}` : undefined)}
        renderValue={(_, current) => (
          <span title={current} className={cn("min-w-0 flex-1 truncate", parseVariablePath(current) || (current && (contract.extensionData?.[current]?.descriptions?.[locale] ?? contract.extensionData?.[current]?.description)) || (current && playerDataName(current, locale)) ? "font-sans" : "font-mono", !current && "font-sans text-faint-foreground")}>{shown(current) ?? placeholder ?? t("field.dataPath")}</span>
        )}
      />
    </div>
  );
}

/**
 * The fields of the Player's lists a screen may bind: those the engine's
 * build accepts (sync:sdk tries each, lib/story/sdk/player-item-fields.js);
 * saveLoad.slots' isQuick, isAuto and groupLabel join once it accepts them.
 */
const itemFieldsByPath: Record<string, string[]> = Object.fromEntries(Object.entries(playerItemFields).map(([path, fields]) => [path, [...fields]]));

/** The Player's item fields that are true or false; only these can show, hide or disable a control. */
const booleanItemFields = new Set(["occupied", "pending", "enabled", "locked", "voice", "choice", "disabled", "isQuick", "isAuto"]);

/**
 * The item fields a condition (visibleWhen, enabledWhen) may use: of the
 * Player's own lists only the true-or-false ones (the Player leaves a
 * condition over text out with a warning, PXUISTUDIO2146: `!item.group`;
 * `item.isQuick` and `item.isAuto` say the same); an author's list as it is.
 */
export function conditionItemFields(fields: string[]): string[] {
  const playerList = Object.values(itemFieldsByPath).some((known) => known === fields);
  return playerList ? fields.filter((field) => booleanItemFields.has(field)) : fields;
}

/** The value types a variable has, worded in the variables' terms (數字／文字／是否／清單). */
const typeTerms = new Set(["boolean", "integer", "number", "string", "list", "table"]);

/** A Story item field by its name (`item.name` → 名字; a catalogue's own field `item.fields.price` → price); null for any other path. */
const storyItemFieldSet = new Set<string>(storyItemFields);
export function itemFieldLabel(t: (key: "field.item.name") => string, path: string | undefined): string | null {
  if (!path?.startsWith("item.")) return null;
  const field = path.slice(5);
  if (storyItemFieldSet.has(field)) return t(`field.item.${field}` as "field.item.name");
  return field.startsWith("fields.") ? field.slice(7) : null;
}

export function itemFieldsFor(path: string | undefined, uiData: Record<string, JsonValue>, extensionData: Record<string, {fields?: string[]}> = {},
  catalogueFields: (variable: string) => string[] = () => []): string[] {
  if (!path) return [];
  if (itemFieldsByPath[path]) return itemFieldsByPath[path]!;
  // A Story list's or table's items (vars.<name>.items): the fields the engine gives each, and its catalogue's own fields (fields.<name>).
  const variable = parseVariablePath(path);
  if (variable?.field === "items") return [...storyItemFields, ...catalogueFields(variable.name).map((field) => `fields.${field}`)];
  // An extension's list: the fields its manifest declares.
  if (extensionData[path]?.fields) return extensionData[path]!.fields!;
  const sample = uiData[path];
  if (Array.isArray(sample)) {
    const fields = new Set<string>();
    for (const item of sample) if (item && typeof item === "object" && !Array.isArray(item)) for (const key of Object.keys(item)) fields.add(key);
    return [...fields];
  }
  return [];
}

export {actionCategoryLabel, actionLabel} from "./action-labels";

/** [x, y] or [w, h] as two number fields. */
export function PairField({value, onCommit, labels, step}: {value: [number, number] | undefined; onCommit(value: [number, number] | undefined): void; labels: [string, string]; step?: number}) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      <NumberInput value={value?.[0]} unit={labels[0]} step={step} onCommit={(next) => onCommit(next === undefined && value?.[1] === undefined ? undefined : [next ?? 0, value?.[1] ?? 0])} />
      <NumberInput value={value?.[1]} unit={labels[1]} step={step} onCommit={(next) => onCommit(next === undefined && value?.[0] === undefined ? undefined : [value?.[0] ?? 0, next ?? 0])} />
    </div>
  );
}

export function RectField({value, onCommit, labels = ["x", "y", "w", "h"]}: {value: number[] | undefined; onCommit(value: number[] | undefined): void; labels?: string[]}) {
  const set = (index: number, next: number | undefined) => {
    const base = value ? [...value] : [0, 0, 0, 0];
    base[index] = next ?? 0;
    onCommit(base);
  };
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {labels.map((label, index) => <NumberInput key={label} value={value?.[index]} unit={label} onCommit={(next) => set(index, next)} />)}
    </div>
  );
}

/**
 * Four sides [left, top, right, bottom], linked (one value for every side)
 * or set one by one. `onSide(index, value)` sets one side, `onAll(value)`
 * every side; undefined clears.
 */
export function SidesField({value, linkedLabel, separateLabel, sideLabels, max, onSide, onAll}: {
  value: readonly number[] | undefined;
  linkedLabel: string;
  separateLabel: string;
  /** Short labels for left, top, right, bottom. */
  sideLabels: readonly [string, string, string, string];
  max?: number;
  onSide(index: number, value: number | undefined): void;
  onAll(value: number | undefined): void;
}) {
  const uniform = !value || value.every((side) => side === value[0]);
  const [linkedState, setLinked] = useState(uniform);
  // Sides that differ (set elsewhere, undone, or one-click) always show one by one.
  const linked = linkedState && uniform;
  const link = () => {
    // Linking unequal sides gives every side the largest one.
    if (!uniform) onAll(Math.max(...value!));
    setLinked(true);
  };
  const toggle = <IconButton icon={linked ? Link2 : Unlink2} label={linked ? linkedLabel : separateLabel} active={linked} onClick={() => (linked ? setLinked(false) : link())} className={linked ? undefined : "row-span-2"} />;
  if (linked)
    return (
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1">
        <NumberInput value={value?.[0]} placeholder="0" unit="px" min={0} max={max} onCommit={onAll} />
        {toggle}
      </div>
    );
  // Top and bottom first: evening out a shadow is the usual reason.
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-1">
      {[1, 3, 0, 2].map((index, order) => (
        <div key={index} className="contents">
          <NumberInput value={value?.[index]} placeholder="0" unit={sideLabels[index]} min={0} max={max} onCommit={(next) => onSide(index, next)} />
          {order === 1 && toggle}
        </div>
      ))}
    </div>
  );
}

export function ColorField({value, onCommit, placeholder}: {value: JsonValue | undefined; onCommit(value: string | undefined): void; placeholder?: string}) {
  return <ColorInput value={typeof value === "string" ? value : undefined} alpha placeholder={placeholder} onCommit={(next) => onCommit(next)} />;
}

export function FontPreview({path}: {path: string | undefined}) {
  return path ? <span className="truncate">{path.split("/").pop()}</span> : <Type className="size-3" />;
}

/** An explanation in an inspector section: one "About this" mark that opens it, not a paragraph on screen. */
export function Hint({children}: {children: ReactNode}) {
  const tc = useT(common);
  return <InfoTip text={tc("info.more")} className="-ml-1.5 my-0">{children}</InfoTip>;
}

let playerSample: Record<string, JsonValue> | null = null;
/** Whether a path holds a number: a Story variable's number field, or a Player value whose sample is a number. */
export function isNumberPath(path: string | undefined, variables: readonly {name: string; type: string}[]): boolean {
  if (!path) return false;
  const variable = parseVariablePath(path);
  if (variable) {
    const type = variables.find((candidate) => candidate.name.normalize("NFKC") === variable.name.normalize("NFKC"))?.type;
    return type !== undefined && numberField(type as Parameters<typeof numberField>[0], variable.field);
  }
  playerSample ??= defaultMock("en").values;
  return typeof playerSample[path] === "number";
}

/**
 * A condition built from menus, never typed (lib/screens/conditions.ts):
 * what to test; for a number, how it compares ("coins · 值 – 大於 – 0") with
 * a number or another value. An item's field (inside a list's item design)
 * may be compared too, or tested as on/off.
 */
export function ConditionField({value, onCommit, itemFields}: {
  value: string | undefined;
  onCommit(value: string | undefined): void;
  itemFields?: string[];
}) {
  const t = useT(screens);
  const scanned = useScannedVariables();
  const parsed = parseCondition(value);
  const numeric = (path: string | undefined) => isNumberPath(path, scanned);
  const comparable = (path: string | undefined) => !!path && (numeric(path) || path.startsWith("item."));
  const commit = (next: ParsedCondition | null) => onCommit(next ? writeCondition(next) : undefined);
  const left = parsed?.path;
  const pickLeft = (text: string | undefined) => {
    const picked = parseCondition(text);
    if (!picked) return commit(null);
    // A number is always compared (alone the Player leaves it out); the comparison stays when the side changes.
    if (comparable(picked.path) && parsed?.compare) return commit({path: picked.path, negate: false, compare: parsed.compare});
    if (numeric(picked.path)) return commit({path: picked.path, negate: false, compare: {op: ">", value: 0}});
    commit(picked);
  };
  const compare = parsed?.compare;
  const opOptions: PickerOption[] = [
    ...(left && !numeric(left) ? [{value: "on", label: t("cond.on")}] : []),
    ...compareOps.map((op) => ({value: op, label: t(`cond.op.${opKey[op]}` as "cond.op.gt"), detail: op})),
  ];
  const setOp = (op: string | undefined) => {
    if (!left || !op) return;
    if (op === "on") return commit({path: left, negate: false});
    commit({path: left, negate: false, compare: compare ? {...compare, op: op as CompareOp} : {op: op as CompareOp, value: 0}});
  };
  // Comparing with another value: the menu opens first, the condition is written once one is picked.
  const [otherPicked, setOtherPicked] = useState(false);
  const byPath = (compare !== undefined && "path" in compare) || (compare !== undefined && otherPicked);
  return (
    <div className="space-y-1.5">
      <DataPathField condition value={value === undefined ? undefined : compare ? left : value} itemFields={itemFields} allowNegate={!compare && !numeric(left)}
        onCommit={pickLeft} />
      {left && comparable(left) && (
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">
            {/* A number tested alone (the Player leaves it out) asks for a comparison. */}
            <Picker value={compare?.op ?? (numeric(left) ? undefined : "on")} options={opOptions} placeholder={t("cond.pickOp")} onCommit={setOp} />
          </div>
          {compare && (
            <Segmented size="xs" value={byPath ? "path" : "value"} options={[{value: "value", label: t("cond.number")}, {value: "path", label: t("cond.other")}]}
              onChange={(kind) => {
                setOtherPicked(kind === "path");
                if (kind === "value" && "path" in compare) commit({path: left, negate: false, compare: {op: compare.op, value: 0}});
              }} />
          )}
        </div>
      )}
      {left && compare && (byPath ? (
        <DataPathField condition allowNegate={false} value={"path" in compare && compare.path ? compare.path : undefined} itemFields={itemFields}
          filter={(path) => path !== left && comparable(path)} placeholder={t("cond.pickOther")}
          onCommit={(next) => next && commit({path: left, negate: false, compare: {op: compare.op, path: next.replace(/^!/u, "")}})} />
      ) : (
        <NumberInput value={"value" in compare ? compare.value : 0} onCommit={(next) => commit({path: left, negate: false, compare: {op: compare.op, value: next ?? 0}})} />
      ))}
    </div>
  );
}

const opKey: Record<CompareOp, string> = {">": "gt", ">=": "ge", "==": "eq", "!=": "ne", "<": "lt", "<=": "le"};
