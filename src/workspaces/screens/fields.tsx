import {useMemo, useState, type ReactNode} from "react";
import {ChevronDown, ImageIcon, Link2, Type, Unlink2, X} from "lucide-react";
import {cn} from "@/lib/utils";
import {translate, useLocale, useT, type Locale} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {fileUrl} from "@/lib/host/bridge";
import {fileKind} from "@/lib/project/assets";
import {useProject} from "@/lib/project/store";
import {useScreenContract} from "@/lib/screens/client";
import {actionArgument, type ArgumentType} from "@/lib/screens/actions";
import type {JsonValue} from "@/lib/screens/model";
import {ColorInput, NumberInput, Picker, TextInput, inputClass, type PickerOption} from "@/components/studio/fields";
import {IconButton, Segmented} from "@/components/studio/primitives";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";

// Inspector controls specific to screens: project file pickers (images with
// thumbnails, fonts, sounds), Player data paths with completion, and the
// action picker driven by the Player's typed action table.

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
  const revision = useProject((state) => state.revision);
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
              {preview ? <img src={fileUrl(`${root}/${preview}`, revision)} alt="" className="size-full object-contain" /> : <ImageIcon className="size-3 text-faint-foreground" strokeWidth={1.75} />}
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
          className="mb-2 h-7 w-full rounded-md bg-white/[0.05] px-2 text-xs outline-none placeholder:text-faint-foreground"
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
                <img src={fileUrl(`${root}/${path}`, revision)} alt="" loading="lazy" className="size-full object-contain" />
                <span className="absolute inset-x-0 bottom-0 truncate bg-black/65 px-1 text-[9px] text-muted-foreground opacity-0 group-hover:opacity-100">{path.split("/").pop()}</span>
              </button>
            ))}
          </div>
        )}
        <p className="mt-2 text-2xs text-faint-foreground">{allowStem ? t("field.skinHint") : t("field.imageHint")}</p>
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
export function DataPathField({value, onCommit, itemFields, filter, placeholder, allowNegate = true}: {
  value: string | undefined;
  onCommit(value: string | undefined): void;
  /** Fields of the enclosing item template (`item.<field>`). */
  itemFields?: string[];
  filter?: (path: string) => boolean;
  placeholder?: string;
  allowNegate?: boolean;
}) {
  const t = useT(screens);
  const contract = useScreenContract((state) => state.contract);
  const negated = value?.startsWith("!") ?? false;
  const path = negated ? value!.slice(1) : value;
  const options = useMemo(() => {
    const paths = [...(itemFields ?? []).map((field) => `item.${field}`), ...contract.dataPaths].filter((item) => !filter || filter(item));
    return paths.map((item): PickerOption => ({value: item, label: item, group: item.split(".")[0], detail: item.startsWith("item.") ? t("field.itemField") : contract.authorDataPaths.includes(item) ? t("field.yourData") : undefined}));
  }, [contract, itemFields, filter, t]);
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
          <span className={cn("min-w-0 flex-1 truncate font-mono", !current && "font-sans text-faint-foreground")}>{current ?? placeholder ?? t("field.dataPath")}</span>
        )}
      />
    </div>
  );
}

const itemFieldsByPath: Record<string, string[]> = {
  "saveLoad.slots": ["key", "number", "argument", "image", "occupied", "title", "subtitle", "comment", "pending", "enabled"],
  "gallery.items": ["key", "title", "image", "enabled", "locked"],
  "backlog.entries": ["key", "speaker", "text", "voice", "choice"],
  "dialogue.choices": ["key", "text", "rect"],
};

export function itemFieldsFor(path: string | undefined, uiData: Record<string, JsonValue>): string[] {
  if (!path) return [];
  if (itemFieldsByPath[path]) return itemFieldsByPath[path]!;
  const sample = uiData[path];
  if (Array.isArray(sample)) {
    const fields = new Set<string>();
    for (const item of sample) if (item && typeof item === "object" && !Array.isArray(item)) for (const key of Object.keys(item)) fields.add(key);
    return [...fields];
  }
  return [];
}

export interface ActionValue {
  id: string;
  arguments?: Record<string, JsonValue>;
}

/** Picks a Player action (or any id) and edits its typed argument. */
export function ActionField({value, onCommit, routes, inTemplate}: {
  value: ActionValue | undefined;
  onCommit(value: ActionValue | undefined): void;
  routes: string[];
  inTemplate?: boolean;
}) {
  const t = useT(screens);
  const locale = useLocale((state) => state.locale);
  const contract = useScreenContract((state) => state.contract);
  const table = contract.playerActions;
  const options = useMemo(() => Object.entries(table).map(([id, spec]): PickerOption => ({
    value: id, label: actionLabel(locale, id), detail: id, group: spec.category, keywords: `${id} ${spec.category} ${actionLabel(locale, id)}`,
  })), [table, locale]);
  const argument = value ? actionArgument(table, value.id) : undefined;
  const current = value && argument ? value.arguments?.[argument.key] : undefined;
  const setArgument = (next: JsonValue | undefined) => {
    if (!value || !argument) return;
    onCommit({id: value.id, arguments: next === undefined ? {} : {[argument.key]: next}});
  };
  const options2 = contract.options;
  return (
    <div className="space-y-1.5">
      <Picker
        value={value?.id}
        options={options}
        allowCustom
        emptyLabel={t("action.none")}
        placeholder={t("action.choose")}
        onCommit={(id) => onCommit(id ? {id, arguments: {}} : undefined)}
        renderValue={(option) => (
          <span className={cn("min-w-0 flex-1 truncate", !value && "text-faint-foreground")}>
            {value ? <>{option?.label ?? value.id} <span className="font-mono text-2xs text-faint-foreground">{option ? value.id : ""}</span></> : t("action.choose")}
          </span>
        )}
      />
      {value && argument && (
        <ArgumentEditor
          id={value.id}
          type={argument.type}
          name={argument.key}
          value={current}
          onCommit={setArgument}
          routes={routes}
          options={Object.keys(options2)}
          inTemplate={inTemplate}
        />
      )}
      {value && !argument && Object.keys(value.arguments ?? {}).length > 0 && (
        <p className="font-mono text-2xs text-faint-foreground">{JSON.stringify(value.arguments)}</p>
      )}
    </div>
  );
}

function ArgumentEditor({id, type, name, value, onCommit, routes, options, inTemplate}: {
  id: string;
  type: ArgumentType;
  name: string;
  value: JsonValue | undefined;
  onCommit(value: JsonValue | undefined): void;
  routes: string[];
  options: string[];
  inTemplate?: boolean;
}) {
  const t = useT(screens);
  const label = <span className="mb-1 block text-2xs text-faint-foreground">{t("action.argument", {name})}</span>;
  if (id === "screen.open") {
    return <div>{label}<Picker value={typeof value === "string" ? value : undefined} options={routes.map((route) => ({value: route, label: route}))} allowCustom onCommit={(next) => onCommit(next)} placeholder={t("action.route")} /></div>;
  }
  if (id === "option.set") {
    const [key, number] = typeof value === "string" ? value.split("=") : ["", ""];
    return (
      <div className="grid grid-cols-[1fr_72px] gap-1">
        <Picker value={key || undefined} options={options.map((option) => ({value: option, label: option}))} allowCustom placeholder={t("action.option")} onCommit={(next) => onCommit(next ? `${next}=${number || 0}` : undefined)} />
        <NumberInput value={number === "" || number === undefined ? undefined : Number(number)} onCommit={(next) => key && onCommit(`${key}=${Math.round(next ?? 0)}`)} />
      </div>
    );
  }
  if (type === "boolean") {
    return <div>{label}<Segmented value={value === true ? "on" : value === false ? "off" : undefined} options={[{value: "on", label: t("value.on")}, {value: "off", label: t("value.off")}]} onChange={(next) => onCommit(next === "on")} /></div>;
  }
  if (type === "integer") {
    const placeholder = typeof value === "string" && value.startsWith("$");
    return (
      <div>
        {label}
        <div className="flex items-center gap-1">
          {placeholder ? (
            <TextInput value={value as string} mono onCommit={(next) => onCommit(next.startsWith("$") ? next : Number.isFinite(Number(next)) ? Math.round(Number(next)) : undefined)} />
          ) : (
            <NumberInput value={typeof value === "number" ? value : undefined} onCommit={(next) => onCommit(next === undefined ? undefined : Math.round(next))} />
          )}
          {inTemplate && (
            <Segmented size="xs" value={placeholder ? (value as string) : "fixed"} options={[{value: "fixed", label: "#"}, {value: "$key", label: "$key"}, {value: "$index", label: "$index"}]}
              onChange={(next) => onCommit(next === "fixed" ? 0 : next)} />
          )}
        </div>
      </div>
    );
  }
  return <div>{label}<TextInput value={typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value)} onCommit={(next) => onCommit(next === "" ? undefined : next)} /></div>;
}

/** The localized name of an action id, or the id itself. */
export function actionLabel(locale: Locale, id: string): string {
  const key = `act.${id}`;
  const text = translate(screens, locale, key as never);
  return text === key ? id : text;
}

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

export function Hint({children}: {children: ReactNode}) {
  return <p className="text-2xs leading-relaxed text-faint-foreground">{children}</p>;
}
