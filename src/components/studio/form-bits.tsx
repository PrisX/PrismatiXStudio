import * as React from "react";
import {common as commonMessages} from "@/lib/i18n/messages/common";
import {t as translateNow} from "@/lib/i18n";
import {AlertTriangle, ArrowDown, ArrowUp, Braces, Check, ChevronRight, CircleAlert, Info, Plus, RotateCcw, X, type LucideIcon} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {useProject} from "@/lib/project/store";
import {fileKind, type FileKind} from "@/lib/project/assets";
import {Picker, type PickerOption} from "@/components/studio/fields";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {usePref} from "@/lib/prefs";
import {FieldA11yContext, fieldIds, InfoTip} from "./info-tip";
import {CodeEditor, jsonErrorLocation} from "./code-editor";

// Small building blocks shared by the Project and Extensions workspaces:
// settings rows with a one-line explanation, ordered lists, path pickers and
// a raw-JSON fallback for any value.

export function TextButton({icon: Icon, children, className, tone = "default", ...props}: React.ComponentProps<"button"> & {
  icon?: LucideIcon;
  tone?: "default" | "primary" | "danger";
}) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm whitespace-nowrap transition-colors duration-150 disabled:pointer-events-none disabled:opacity-40",
        tone === "primary" && "h-8 bg-primary px-3 font-medium text-primary-foreground hover:bg-primary/90",
        tone === "default" && "text-muted-foreground hover:bg-white/[0.07] hover:text-foreground",
        tone === "danger" && "text-muted-foreground hover:bg-danger/15 hover:text-danger",
        className,
      )}
      {...props}
    >
      {Icon && <Icon className="size-3.5" strokeWidth={1.75} />}
      {children}
    </button>
  );
}

/** A page heading inside a section: title, an info mark with what it is for, and actions. */
export function PageHeader({title, description, children, icon: Icon}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div className="flex items-start gap-3 px-6 pt-6 pb-5">
      {Icon && <Icon className="mt-1 size-4.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />}
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <h1 className="text-lg leading-6 font-semibold tracking-[-0.02em] text-foreground">{title}</h1>
        {description && <InfoTip label={typeof title === "string" ? title : undefined} side="bottom">{description}</InfoTip>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-1">{children}</div>}
    </div>
  );
}

/**
 * A titled group of settings rows, drawn as a Vercel settings card: a header
 * (title, an info mark with the description, actions), the rows, and an
 * optional footer bar. (Changes save by themselves; the status bar says so
 * once, so groups no longer repeat it.)
 */
export function Group({title, description, actions, children, className, footer}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  footer?: React.ReactNode | false;
}) {
  return (
    <section className={cn("px-6 pb-5", className)}>
      <div className="card overflow-hidden rounded-lg">
        {(title || actions) && (
          <div className="flex items-center gap-3 border-b border-edge px-4 py-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-1">
              {title && <h2 className="text-base font-semibold tracking-[-0.01em] text-foreground">{title}</h2>}
              {description && <InfoTip label={typeof title === "string" ? title : undefined}>{description}</InfoTip>}
            </div>
            {actions && <div className="-mr-1 flex items-center gap-1">{actions}</div>}
          </div>
        )}
        <div className="divide-y divide-edge">{children}</div>
        {footer !== false && footer !== undefined && footer !== null && (
          <div className="flex min-h-10 items-center gap-2 border-t border-edge bg-surface px-4 py-2 text-sm text-muted-foreground">
            {footer}
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * One setting, the Studio's field pattern: the label and an info mark on the
 * left, the control on the right. The explanation (`hint`) and the JSON key
 * live in the info mark (and reach screen readers through aria-describedby on
 * the control); the key shows beside the label only with Preferences → Show
 * setting keys. `warning` (a problem with the value) is always shown;
 * `caution` (what a change would break, e.g. players' saves) shows while the
 * value is being edited and is in the info mark the rest of the time.
 */
export function Row({label, settingKey, hint, children, warning, caution, className, wide}: {
  label: React.ReactNode;
  /** The JSON key this row writes. */
  settingKey?: string;
  hint?: React.ReactNode;
  warning?: React.ReactNode;
  caution?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** Control under the label instead of beside it. */
  wide?: boolean;
}) {
  const showKeys = usePref("showSettingKeys") === true;
  const [editing, setEditing] = React.useState(false);
  const base = React.useId();
  const tip = hint || caution || settingKey;
  const ids = fieldIds(base, {description: Boolean(hint || caution)});
  const labelText = typeof label === "string" ? label : undefined;
  return (
    <FieldA11yContext.Provider value={ids}>
      {/* A narrow panel (a small window, a large interface size) puts the label above its control: nothing is pushed out of sight. */}
      <div data-setting={settingKey} className="@container">
      <div className={cn(wide ? "space-y-2 px-4 py-3" : "grid grid-cols-1 items-start gap-1.5 px-4 py-3 @[30rem]:grid-cols-[minmax(9.5rem,14rem)_minmax(0,1fr)] @[30rem]:gap-4", className)}>
        <div className="min-w-0 pt-1">
          <div className="flex min-w-0 items-center gap-1">
            <span id={ids.labelId} className="text-sm font-medium text-foreground">{label}</span>
            {tip && (
              <InfoTip label={labelText} settingKey={settingKey} descriptionId={ids.descriptionId}>
                {hint || caution ? <>{hint}{hint && caution ? " " : null}{caution}</> : null}
              </InfoTip>
            )}
          </div>
          {showKeys && settingKey && <code className="selectable block truncate font-mono text-meta text-faint-foreground">{settingKey}</code>}
        </div>
        <div
          className="min-w-0"
          onFocus={() => setEditing(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setEditing(false);
          }}
        >
          {children}
          {warning && <FieldNote tone="warning">{warning}</FieldNote>}
          {!warning && caution && editing && <FieldNote tone="caution">{caution}</FieldNote>}
        </div>
      </div>
      </div>
    </FieldA11yContext.Provider>
  );
}

/** A line under a control: a problem with the value, or what changing it would break. */
export function FieldNote({tone, children}: {tone: "warning" | "caution"; children: React.ReactNode}) {
  return (
    <p role={tone === "warning" ? "alert" : "status"} className="mt-1.5 flex items-start gap-1.5 text-sm leading-snug text-warning">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} /> <span className="min-w-0">{children}</span>
    </p>
  );
}

/**
 * "More": content that stays out of the default view behind a visible,
 * keyboard-reachable toggle (an example, the long form of an explanation).
 */
export function Disclosure({label, children, className, defaultOpen = false}: {
  label: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  const id = React.useId();
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        className="-ml-1.5 inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-sm text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
      >
        <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} strokeWidth={1.75} />
        {label}
      </button>
      {open && <div id={id} className="mt-2">{children}</div>}
    </div>
  );
}

export function Callout({tone = "info", children, className, icon}: {
  tone?: "info" | "warning" | "danger" | "success";
  children: React.ReactNode;
  className?: string;
  icon?: LucideIcon;
}) {
  const Icon = icon ?? (tone === "info" ? Info : tone === "success" ? Check : tone === "warning" ? AlertTriangle : CircleAlert);
  return (
    <div className={cn(
      "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm leading-relaxed",
      tone === "info" && "border-edge-strong bg-surface-2 text-muted-foreground",
      tone === "warning" && "border-warning/20 bg-warning/[0.06] text-warning",
      tone === "danger" && "border-danger/25 bg-danger/[0.07] text-danger",
      tone === "success" && "border-success/20 bg-success/[0.06] text-success",
      className,
    )}>
      <Icon className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** A copyable mono snippet (example Story lines, JSON). */
export function Snippet({children, className}: {children: string; className?: string}) {
  const [copied, setCopied] = React.useState(false);
  return (
    <div className={cn("group/snippet well relative flex items-start rounded-md px-2.5 py-1.5", className)}>
      <code className="selectable min-w-0 flex-1 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-foreground/90">{children}</code>
      <button
        type="button"
        aria-label={translateNow(commonMessages, "a11y.copy")}
        onClick={() => {
          void navigator.clipboard.writeText(children);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        }}
        className="ml-2 shrink-0 text-faint-foreground opacity-0 transition-opacity group-hover/snippet:opacity-100 hover:text-foreground focus-visible:opacity-100"
      >
        {copied ? <Check className="size-3 text-success" /> : <Braces className="size-3" strokeWidth={1.75} />}
      </button>
    </div>
  );
}

/** Project files as picker options, as project-relative paths. */
export function useFileOptions(filter: (path: string, kind: FileKind) => boolean, directories = false): PickerOption[] {
  const root = useProject((state) => state.root);
  const files = useProject((state) => state.files);
  return React.useMemo(() => {
    if (!root) return [];
    return files
      .filter((file) => (directories ? file.kind === "directory" : file.kind === "file"))
      .map((file) => ({file, rel: file.path.slice(root.length + 1)}))
      .filter(({rel}) => !rel.startsWith(".") && !rel.includes("/.") && !rel.startsWith("dist/"))
      .filter(({file, rel}) => filter(rel, directories ? "other" : fileKind(file.path)))
      .map(({rel}) => ({value: rel, label: rel}))
      .sort((a, b) => a.value.localeCompare(b.value));
    // `filter` is expected to be stable per call site.
  }, [root, files, directories]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function PathPicker({value, onCommit, filter, directories, placeholder, emptyLabel, className}: {
  value: string | undefined;
  onCommit(value: string | undefined): void;
  filter: (path: string, kind: FileKind) => boolean;
  directories?: boolean;
  placeholder?: string;
  emptyLabel?: string;
  className?: string;
}) {
  const options = useFileOptions(filter, directories);
  return (
    <Picker
      value={value}
      options={options}
      onCommit={onCommit}
      allowCustom
      placeholder={placeholder}
      emptyLabel={emptyLabel}
      className={cn("font-mono", className)}
    />
  );
}

/** An ordered list of strings with reorder, remove and add. */
export function ListEditor({items, onChange, addOptions, addPlaceholder, validate, mono = true, empty, max, label}: {
  items: readonly string[];
  onChange(items: string[]): void;
  /** Suggestions for the add picker. */
  addOptions?: PickerOption[];
  addPlaceholder?: string;
  validate?: (item: string) => string | null;
  mono?: boolean;
  empty?: React.ReactNode;
  max?: number;
  /** How a row shows its item; the full value stays in the tooltip. */
  label?: (item: string) => React.ReactNode;
}) {
  const t = useT(messages);
  const moveItem = (from: number, to: number) => {
    const next = [...items];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    onChange(next);
  };
  const add = (value: string | undefined) => {
    const trimmed = value?.trim();
    if (!trimmed || items.includes(trimmed)) return;
    onChange([...items, trimmed]);
  };
  return (
    <div className="space-y-1">
      {items.length === 0 && empty && <p className="py-1 text-xs text-faint-foreground">{empty}</p>}
      {items.map((item, index) => {
        const problem = validate?.(item);
        return (
          <div key={`${item}-${index}`} className="group/item flex h-7 items-center gap-1 rounded-md border border-edge bg-surface pr-1 pl-2">
            <span className="w-4 shrink-0 text-right font-mono text-xs text-faint-foreground tabular-nums">{index + 1}</span>
            <span className={cn("min-w-0 flex-1 truncate text-xs", mono && "font-mono", problem && "text-danger")} title={problem ?? item}>{label ? label(item) : item}</span>
            {problem && <CircleAlert className="size-3 shrink-0 text-danger" strokeWidth={1.75} />}
            <div className="flex items-center opacity-0 transition-opacity group-hover/item:opacity-100 focus-within:opacity-100">
              <MiniButton icon={ArrowUp} label={t("ui.moveUp")} disabled={index === 0} onClick={() => moveItem(index, index - 1)} />
              <MiniButton icon={ArrowDown} label={t("ui.moveDown")} disabled={index === items.length - 1} onClick={() => moveItem(index, index + 1)} />
              <MiniButton icon={X} label={t("ui.remove")} onClick={() => onChange(items.filter((_, other) => other !== index))} />
            </div>
          </div>
        );
      })}
      {(max === undefined || items.length < max) && (
        <Picker
          value={undefined}
          options={(addOptions ?? []).filter((option) => !items.includes(option.value))}
          onCommit={add}
          allowCustom
          placeholder={addPlaceholder ?? t("ui.add")}
          renderValue={() => (
            <span className="flex items-center gap-1.5 text-faint-foreground">
              <Plus className="size-3" /> {addPlaceholder ?? t("ui.add")}
            </span>
          )}
        />
      )}
    </div>
  );
}

export function MiniButton({icon: Icon, label, onClick, disabled, tone}: {
  icon: LucideIcon;
  label: string;
  onClick(): void;
  disabled?: boolean;
  tone?: "danger";
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
          className={cn(
            "inline-flex size-7 items-center justify-center rounded-md text-faint-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground disabled:opacity-30",
            tone === "danger" && "hover:bg-danger/15 hover:text-danger",
          )}
        >
          <Icon className="size-3" strokeWidth={1.75} />
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Small removable tokens with an add field (locales, flags, keys). */
export function Chips({items, onChange, placeholder, validate, options, render}: {
  items: readonly string[];
  onChange(items: string[]): void;
  placeholder?: string;
  validate?: (item: string) => boolean;
  options?: PickerOption[];
  render?: (item: string) => React.ReactNode;
}) {
  const t = useT(messages);
  const [draft, setDraft] = React.useState("");
  const add = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed || items.includes(trimmed)) return;
    if (validate && !validate(trimmed)) return;
    onChange([...items, trimmed]);
    setDraft("");
  };
  const listId = React.useId();
  return (
    <div className="field flex min-h-7 flex-wrap items-center gap-1 rounded-md px-1 py-0.5">
      {items.map((item) => (
        <span key={item} className={cn("inline-flex h-5 items-center gap-1 rounded border border-edge-strong bg-surface-3 pr-0.5 pl-1.5 font-mono text-xs text-foreground", validate && !validate(item) && "border-danger/30 bg-danger/15 text-danger")}>
          {render ? render(item) : item}
          <button type="button" aria-label={t("ui.remove")} onClick={() => onChange(items.filter((other) => other !== item))} className="rounded p-0.5 text-faint-foreground hover:text-foreground">
            <X className="size-2.5" />
          </button>
        </span>
      ))}
      <input
        value={draft}
        list={options ? listId : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if ((event.key === "Enter" || event.key === ",") && !isImeKey(event)) {
            event.preventDefault();
            add(draft);
          } else if (event.key === "Backspace" && draft === "" && items.length > 0) {
            onChange(items.slice(0, -1));
          }
        }}
        onBlur={() => draft && add(draft)}
        placeholder={items.length === 0 ? placeholder : undefined}
        className={cn("h-5 min-w-16 flex-1 bg-transparent px-1 font-mono text-sm text-foreground outline-none placeholder:text-faint-foreground", draft && validate && !validate(draft.trim()) && "text-danger")}
      />
      {options && (
        <datalist id={listId}>
          {options.map((option) => <option key={option.value} value={option.value} />)}
        </datalist>
      )}
    </div>
  );
}

/**
 * Edits any JSON value as text: Apply writes it only when it parses, so the
 * file never holds a half-typed value. Used as the raw fallback of every form.
 */
export function JsonValueEditor({value, onCommit, height = 180, allowRemove = true}: {
  value: unknown;
  onCommit(value: unknown): void;
  height?: number;
  allowRemove?: boolean;
}) {
  const t = useT(messages);
  const formatted = React.useMemo(() => (value === undefined ? "" : JSON.stringify(value, null, 2)), [value]);
  const [draft, setDraft] = React.useState(formatted);
  React.useEffect(() => setDraft(formatted), [formatted]);
  const parsed = React.useMemo(() => {
    if (draft.trim() === "") return {ok: true as const, value: undefined};
    try {
      return {ok: true as const, value: JSON.parse(draft) as unknown};
    } catch (error) {
      return {ok: false as const, error: jsonErrorLocation(draft, error)};
    }
  }, [draft]);
  const dirty = draft !== formatted;
  return (
    <div className="space-y-1.5">
      <div className="well overflow-hidden rounded-md" style={{height}}>
        <CodeEditor value={draft} onChange={setDraft} language="json" lint className="h-full" minimal={height < 120} ariaLabel="JSON" />
      </div>
      <div className="flex items-center gap-1">
        {!parsed.ok ? (
          <span className="flex min-w-0 flex-1 items-center gap-1 truncate text-sm text-danger">
            <CircleAlert className="size-3 shrink-0" strokeWidth={1.75} />
            {t("ui.jsonError", {line: parsed.error.line, column: parsed.error.column})}
          </span>
        ) : (
          <span className="flex-1 text-xs text-faint-foreground">{dirty ? t("ui.jsonPending") : t("ui.jsonSynced")}</span>
        )}
        {dirty && <TextButton icon={RotateCcw} onClick={() => setDraft(formatted)}>{t("ui.revert")}</TextButton>}
        {allowRemove && value !== undefined && !dirty && (
          <TextButton icon={X} tone="danger" onClick={() => onCommit(undefined)}>{t("ui.removeKey")}</TextButton>
        )}
        <TextButton icon={Check} tone="primary" disabled={!dirty || !parsed.ok} onClick={() => parsed.ok && onCommit(parsed.value)}>
          {t("ui.apply")}
        </TextButton>
      </div>
    </div>
  );
}

/** "Form | JSON" switch for a settings group. */
export function useRawToggle(): [boolean, React.ReactNode] {
  const t = useT(messages);
  const [raw, setRaw] = React.useState(false);
  const toggle = (
    <TextButton icon={Braces} onClick={() => setRaw((value) => !value)} className={cn(raw && "bg-white/[0.08] text-foreground")}>
      {raw ? t("ui.form") : t("ui.json")}
    </TextButton>
  );
  return [raw, toggle];
}

/** A small inline text field for table cells. */
export const CellInput = React.forwardRef<HTMLInputElement, Omit<React.ComponentProps<"input">, "value" | "onChange"> & {
  value: string;
  onCommit(value: string): void;
  invalid?: boolean;
  mono?: boolean;
}>(function CellInput({value, onCommit, invalid, mono, className, ...props}, ref) {
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => setDraft(value), [value]);
  return (
    <input
      ref={ref}
      value={draft}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !isImeKey(event)) (event.target as HTMLInputElement).blur();
        if (event.key === "Escape") {
          setDraft(value);
          (event.target as HTMLInputElement).blur();
        }
      }}
      className={cn(
        "h-7 w-full min-w-0 rounded-md border border-transparent bg-transparent px-1.5 text-sm text-foreground outline-none transition-colors placeholder:text-faint-foreground hover:border-white/[0.06] focus:border-ring/60 focus:bg-black/20",
        mono && "font-mono",
        invalid && "text-danger",
        className,
      )}
      {...props}
    />
  );
});

export function IssueLine({level, children}: {level: "error" | "warning"; children: React.ReactNode}) {
  return (
    <p className={cn("flex items-start gap-1.5 text-sm leading-snug", level === "error" ? "text-danger" : "text-warning")}>
      {level === "error" ? <CircleAlert className="mt-px size-3 shrink-0" strokeWidth={1.75} /> : <AlertTriangle className="mt-px size-3 shrink-0" strokeWidth={1.75} />}
      <span className="min-w-0">{children}</span>
    </p>
  );
}
