import * as React from "react";
import {common as commonMessages} from "@/lib/i18n/messages/common";
import {t as translateNow} from "@/lib/i18n";
import {Check, ChevronDown, RotateCcw} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Switch} from "@/components/ui/switch";
import {ColorPicker, parseHex} from "./color-picker";
import {FieldA11yContext, fieldIds, InfoTip, useFieldA11y} from "./info-tip";

// Inspector fields. Every field is a label column plus a control; a field
// whose value differs from the engine default shows a reset button. The
// explanation (`hint`) sits behind an info mark beside the label and reaches
// screen readers through aria-describedby on the control (info-tip.tsx).

export function Field({label, children, hint, onReset, className, stacked}: {
  label: React.ReactNode;
  children: React.ReactNode;
  hint?: React.ReactNode;
  onReset?: () => void;
  className?: string;
  stacked?: boolean;
}) {
  const base = React.useId();
  const ids = fieldIds(base, {description: Boolean(hint)});
  const labelText = typeof label === "string" ? label : undefined;
  return (
    <FieldA11yContext.Provider value={ids}>
      <div className={cn(stacked ? "space-y-1.5" : "grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-2", "group/field", className)}>
        <div className="flex min-w-0 items-center gap-0.5">
          <span id={ids.labelId} className="truncate text-sm text-muted-foreground" title={labelText}>{label}</span>
          {hint && <InfoTip label={labelText} descriptionId={ids.descriptionId} className="-ml-1">{hint}</InfoTip>}
          {onReset && (
            <button
              type="button"
              aria-label={translateNow(commonMessages, "a11y.reset")}
              onClick={onReset}
              className="-my-1.5 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-faint-foreground opacity-0 transition-opacity group-hover/field:opacity-100 hover:text-foreground focus-visible:opacity-100"
            >
              <RotateCcw className="size-3" />
            </button>
          )}
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </FieldA11yContext.Provider>
  );
}

export const inputClass =
  "field h-7 w-full min-w-0 rounded-md px-2 text-sm text-foreground outline-none placeholder:text-faint-foreground disabled:opacity-50";

export const TextInput = React.forwardRef<HTMLInputElement, Omit<React.ComponentProps<"input">, "onChange" | "value"> & {
  value: string | undefined;
  onCommit(value: string): void;
  /** Commit on every keystroke instead of on blur/Enter. */
  live?: boolean;
  mono?: boolean;
}>(function TextInput({value, onCommit, live, mono, className, ...props}, ref) {
  const a11y = useFieldA11y(props);
  const [draft, setDraft] = React.useState(value ?? "");
  React.useEffect(() => setDraft(value ?? ""), [value]);
  return (
    <input
      ref={ref}
      value={draft}
      spellCheck={false}
      onChange={(event) => {
        setDraft(event.target.value);
        if (live) onCommit(event.target.value);
      }}
      onBlur={() => {
        if (!live && draft !== (value ?? "")) onCommit(draft);
      }}
      onKeyDown={(event) => {
        if (isImeKey(event)) return;
        if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        if (event.key === "Escape") {
          setDraft(value ?? "");
          (event.target as HTMLInputElement).blur();
        }
      }}
      className={cn(inputClass, mono && "font-mono", className)}
      {...props}
      {...a11y}
    />
  );
});

/** A number field whose label-side handle scrubs the value by dragging. */
export function NumberInput({value, onCommit, min, max, step = 1, unit, placeholder, className}: {
  value: number | undefined;
  onCommit(value: number | undefined): void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  placeholder?: string;
  className?: string;
}) {
  const a11y = useFieldA11y();
  const [draft, setDraft] = React.useState(value === undefined ? "" : String(value));
  React.useEffect(() => setDraft(value === undefined ? "" : String(value)), [value]);
  const clamp = (input: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, input));
  const decimals = step < 1 ? Math.min(4, String(step).split(".")[1]?.length ?? 2) : 0;
  const round = (input: number) => Number(clamp(input).toFixed(decimals));

  const [scrubbing, setScrubbing] = React.useState(false);

  // Adobe-style scrubbing: press on the number and drag (up/right raises it,
  // down/left lowers it; Shift ×10, Alt ×0.1). A press that doesn't move
  // focuses the field for typing instead.
  const scrub = (event: React.PointerEvent<HTMLInputElement>) => {
    const element = event.currentTarget;
    if (event.button !== 0 || document.activeElement === element) return;
    event.preventDefault();
    const initial = value ?? Number(placeholder);
    let current = Number.isFinite(initial) ? initial : 0;
    // Value moved but not yet a whole step; the clamp absorbs any overshoot,
    // so turning back at a limit responds at once instead of feeling stuck.
    let pending = 0;
    let travel = 0;
    let last = {x: event.clientX, y: event.clientY};
    let active = false;
    // A step per pixel. Fine-step fields with a small range (0–1 opacity,
    // 0–2 scale) cross it in about 300px instead, or they barely move.
    const range = min !== undefined && max !== undefined ? max - min : Infinity;
    const perPixel = step < 1 && range <= 10 ? Math.max(step, range / 300) : step;
    const move = (moveEvent: PointerEvent) => {
      // Under pointer lock the pointer doesn't move; movementX/Y still do.
      const locked = document.pointerLockElement === element;
      const dx = locked ? moveEvent.movementX : moveEvent.clientX - last.x;
      const dy = locked ? moveEvent.movementY : moveEvent.clientY - last.y;
      last = {x: moveEvent.clientX, y: moveEvent.clientY};
      const pixels = dx - dy;
      if (!active) {
        travel += pixels;
        if (Math.abs(travel) < 3) return;
        active = true;
        setScrubbing(true);
        element.requestPointerLock?.()?.catch?.(() => undefined);
      }
      // Fast flicks cover more ground; slow drags stay precise.
      const speed = Math.abs(pixels);
      const accel = speed > 6 ? Math.min(8, speed / 6) : 1;
      const factor = moveEvent.shiftKey ? 10 : moveEvent.altKey ? 0.1 : 1;
      const quantum = step * factor;
      pending += pixels * accel * perPixel * factor;
      const steps = Math.trunc(pending / quantum);
      if (steps === 0) return;
      pending -= steps * quantum;
      const places = Math.min(6, Math.max(decimals, (String(quantum).split(".")[1] ?? "").length));
      const next = Number(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, current + steps * quantum)).toFixed(places));
      if (next === current) {
        pending = 0;
        return;
      }
      current = next;
      setDraft(String(next));
      onCommit(next);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (document.pointerLockElement === element) document.exitPointerLock();
      setScrubbing(false);
      if (!active) {
        element.focus();
        element.select();
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const commit = () => {
    if (draft.trim() === "") {
      if (value !== undefined) onCommit(undefined);
      return;
    }
    const parsed = Number(draft);
    if (Number.isFinite(parsed)) onCommit(round(parsed));
    else setDraft(value === undefined ? "" : String(value));
  };

  return (
    <div className={cn("field flex h-7 min-w-0 items-center rounded-md", scrubbing && "border-blue", className)}>
      <input
        {...a11y}
        onPointerDown={scrub}
        value={draft}
        inputMode="decimal"
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") (event.target as HTMLInputElement).blur();
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            const factor = event.shiftKey ? 10 : event.altKey ? 0.1 : 1;
            const next = round((value ?? (Number(placeholder) || 0)) + (event.key === "ArrowUp" ? 1 : -1) * step * factor);
            setDraft(String(next));
            onCommit(next);
          }
        }}
        className={cn(
          "h-full min-w-0 flex-1 touch-none bg-transparent pr-1 pl-2 font-mono text-sm tabular-nums text-foreground outline-none focus-visible:outline-none placeholder:text-faint-foreground",
          // Not focused: the field is a scrubber, so say so with the cursor.
          "cursor-ns-resize focus:cursor-text",
        )}
      />
      {unit && <span className="pr-2 text-xs text-faint-foreground">{unit}</span>}
    </div>
  );
}

/** Durations as Story writes them: "500ms", "1.5s". */
export function parseDuration(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = /^(\d+(?:\.\d*)?|\.\d+)(ms|s)?$/u.exec(value.trim());
  if (!match) return undefined;
  const amount = Number(match[1]);
  return match[2] === "s" ? amount * 1000 : amount;
}

export function formatDuration(ms: number): string {
  if (ms >= 1000 && ms % 100 === 0) return `${Number((ms / 1000).toFixed(2))}s`;
  return `${Math.round(ms)}ms`;
}

export function DurationInput({value, onCommit, presets = [], placeholder, maxMs}: {
  value: string | undefined;
  onCommit(value: string | undefined): void;
  presets?: number[];
  placeholder?: string;
  maxMs?: number;
}) {
  const ms = parseDuration(value);
  return (
    <div className="space-y-1.5">
      <NumberInput
        value={ms}
        min={0}
        max={maxMs}
        step={50}
        unit="ms"
        placeholder={placeholder ? String(parseDuration(placeholder) ?? "") : undefined}
        onCommit={(next) => onCommit(next === undefined ? undefined : formatDuration(next))}
      />
      {presets.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => onCommit(formatDuration(preset))}
              className={cn(
                "h-5 rounded border border-edge-strong bg-surface px-1.5 font-mono text-xs tabular-nums text-muted-foreground transition-colors hover:border-edge-hover hover:text-foreground",
                ms === preset && "border-edge-hover bg-surface-3 text-foreground",
              )}
            >
              {formatDuration(preset)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ColorInput({value, onCommit, alpha, placeholder, swatches}: {
  value: string | undefined;
  onCommit(value: string | undefined): void;
  alpha?: boolean;
  placeholder?: string;
  swatches?: string[];
}) {
  const shown = value ?? placeholder;
  const valid = parseHex(shown) !== null;
  const display = shown && !shown.startsWith("#") && valid ? `#${shown}` : shown;
  const a11y = useFieldA11y();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" {...a11y} className={cn(inputClass, "flex items-center gap-2 text-left")}>
          <span className="checker size-4 shrink-0 overflow-hidden rounded-[4px] ring-1 ring-white/15">
            <span className="block size-full" style={{background: valid ? display : "transparent"}} />
          </span>
          <span className={cn("truncate font-mono uppercase", value === undefined && "text-faint-foreground")}>{display ?? "—"}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-3" align="start">
        <ColorPicker value={display} alpha={alpha} swatches={swatches} onChange={(next) => onCommit(next)} />
      </PopoverContent>
    </Popover>
  );
}

export function SwitchInput({value, onCommit, label}: {value: boolean | undefined; onCommit(value: boolean): void; label?: string}) {
  const a11y = useFieldA11y(label ? {"aria-label": label} : undefined);
  return (
    <label className="flex h-7 items-center gap-2">
      <Switch checked={value ?? false} onCheckedChange={onCommit} {...a11y} />
      {label && <span className="text-sm text-muted-foreground">{label}</span>}
    </label>
  );
}

export interface PickerOption {
  value: string;
  label: React.ReactNode;
  /** Shown right-aligned and dimmed. */
  detail?: React.ReactNode;
  icon?: React.ReactNode;
  keywords?: string;
  group?: string;
}

/** A searchable dropdown; free text is allowed when `allowCustom` is set. */
export function Picker({value, options, onCommit, placeholder, allowCustom, emptyLabel, className, renderValue}: {
  value: string | undefined;
  options: PickerOption[];
  onCommit(value: string | undefined): void;
  placeholder?: string;
  allowCustom?: boolean;
  emptyLabel?: string;
  className?: string;
  renderValue?: (option: PickerOption | undefined, value: string | undefined) => React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const a11y = useFieldA11y();
  const selected = options.find((option) => option.value === value);
  const lowered = query.trim().toLowerCase();
  const matching = lowered
    ? options.filter((option) => `${option.value} ${typeof option.label === "string" ? option.label : ""} ${option.keywords ?? ""} ${option.group ?? ""}`.toLowerCase().includes(lowered))
    : options;
  // Options of one group together, the groups in the order they first come, each under its name.
  const groupOrder = [...new Set(matching.map((option) => option.group))];
  const filtered = groupOrder.length > 1 ? groupOrder.flatMap((group) => matching.filter((option) => option.group === group)) : matching;
  // Typing an option's name (its label, as a pack's entry 秘密 for the id secret) picks that option, not the words as a value of their own.
  const custom = allowCustom && query.trim() && !options.some((option) => option.value === query.trim() ||
    (typeof option.label === "string" && option.label.trim().toLowerCase() === lowered));
  const rows = [...(custom ? [{value: query.trim(), label: query.trim(), detail: "↵"} as PickerOption] : []), ...filtered].slice(0, 200);
  React.useEffect(() => setActive(0), [query, open]);

  const choose = (option: PickerOption | undefined) => {
    onCommit(option?.value);
    setOpen(false);
    setQuery("");
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" {...a11y} className={cn(inputClass, "flex items-center gap-1.5 text-left", className)}>
          {renderValue ? renderValue(selected, value) : (
            <>
              {selected?.icon}
              <span className={cn("min-w-0 flex-1 truncate", !value && "text-faint-foreground")}>
                {selected?.label ?? value ?? placeholder ?? "—"}
              </span>
            </>
          )}
          <ChevronDown className="ml-auto size-3 shrink-0 text-faint-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-72 p-1" align="start">
        <input
          autoFocus
          value={query}
          placeholder={placeholder}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (isImeKey(event)) return;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((index) => Math.min(rows.length - 1, index + 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((index) => Math.max(0, index - 1));
            } else if (event.key === "Enter" || (event.key === "Tab" && !event.shiftKey)) {
              // Tab picks too, as in code editors' suggestion lists.
              event.preventDefault();
              if (rows[active]) choose(rows[active]);
            }
          }}
          className="field mb-1 h-7 w-full rounded-md px-2 text-sm outline-none placeholder:text-faint-foreground"
        />
        <div className="max-h-72 overflow-y-auto">
          {emptyLabel && (
            <button type="button" onClick={() => choose(undefined)} className="flex h-7 w-full items-center rounded-md px-2 text-left text-sm text-muted-foreground hover:bg-white/[0.06]">
              {emptyLabel}
            </button>
          )}
          {rows.map((option, index) => (
            <React.Fragment key={`${option.value}-${index}`}>
            {option.group && option.group !== rows[index - 1]?.group && (
              <p className="px-2 pb-1 pt-2 text-xs font-medium text-faint-foreground first:pt-1">{option.group}</p>
            )}
            <button
              type="button"
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(option)}
              className={cn(
                "flex min-h-7 w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm",
                index === active ? "bg-white/[0.07] text-foreground" : "text-muted-foreground",
              )}
            >
              {option.icon}
              <span className="min-w-0 flex-1 truncate" title={typeof option.label === "string" ? option.label : undefined}>{option.label}</span>
              {option.detail && <span className="max-w-[45%] shrink-0 truncate text-xs text-faint-foreground">{option.detail}</span>}
              {option.value === value && <Check className="size-3 shrink-0 text-blue" />}
            </button>
            </React.Fragment>
          ))}
          {rows.length === 0 && <p className="px-2 py-3 text-center text-xs text-faint-foreground">—</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function Vec2Input({value, onCommit}: {value: string | undefined; onCommit(value: string | undefined): void}) {
  const [x, y] = (value ?? "").split(",").map((part) => (part.trim() === "" ? undefined : Number(part)));
  const write = (nextX: number | undefined, nextY: number | undefined) =>
    onCommit(nextX === undefined && nextY === undefined ? undefined : `${nextX ?? 0},${nextY ?? 0}`);
  return (
    <div className="grid grid-cols-2 gap-1.5">
      <NumberInput value={Number.isFinite(x) ? x : undefined} unit="x" onCommit={(next) => write(next, y)} />
      <NumberInput value={Number.isFinite(y) ? y : undefined} unit="y" onCommit={(next) => write(x, next)} />
    </div>
  );
}
