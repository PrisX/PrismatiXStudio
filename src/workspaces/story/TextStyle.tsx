import {useMemo, useState} from "react";
import {toast} from "sonner";
import {Bold, Italic, Strikethrough, Underline, Zap, type LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {useProject} from "@/lib/project/store";
import {nameColorOf} from "@/lib/cast/name-style";
import {
  applyLineStyle, applySelectionStyle, coreRange, hasLineStyle, lineStyle, percentOf, selectionStyle, textStyleOpen, type StyleKey, type TextStyle,
} from "@/lib/story/text-style";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Field, NumberInput, Picker} from "@/components/studio/fields";
import {effectMayLeadLine, effectName} from "@/lib/story/markup";
import {effectLabel, useTextEffects} from "./Markup";
import {ColorPicker, parseHex} from "@/components/studio/color-picker";
import {Section, Segmented} from "@/components/studio/primitives";
import {commitText, refocusEditor, useEditor} from "./controller";
import {activeLineHandle, useActiveLine} from "./active-line";

// The Inspector's text style for one prose line: colour, size, reveal speed,
// bold, italic and no-wait, read from and written as the markup around the
// whole line, or around the text selected in the line being edited. The
// section keeps an open line editor open (data-story-keep), so its selection
// and caret survive a trip to these controls.

type Scope = "line" | "selection";

/** The author opened the Text style section (kept in the WebView's storage: a layout choice). */
const expandedKey = "prismatix.story.textStyleOpen";

function readExpanded(): boolean {
  try {
    return localStorage.getItem(expandedKey) === "1";
  } catch {
    return false;
  }
}

export function TextStyleSection({index, sub, text, title, lines}: {
  index: number;
  sub?: number;
  text: string;
  title?: string;
  /** A speaker block's lines to choose from (when none is being edited). */
  lines?: {count: number; current: number; choose(sub: number): void};
}) {
  const t = useT(story);
  const active = useActiveLine((state) => (state.line && state.line.index === index && (state.line.sub ?? 0) === (sub ?? 0) ? state.line : null));
  const editing = useEditor((state) => state.editing !== null && state.editing.index === index && state.editing.target.kind === "text" && (state.editing.target.sub ?? 0) === (sub ?? 0));
  const [preferred, setPreferred] = useState<Scope>("selection");
  const [expanded, setExpanded] = useState(readExpanded);
  const source = editing && active ? active.text : text;
  const hasSelection = editing && !!active && active.start !== active.end;
  const scope: Scope = hasSelection && preferred === "selection" ? "selection" : "line";
  const whole = useMemo(() => lineStyle(source), [source]);
  const style: TextStyle = scope === "selection" && active ? selectionStyle(source, active.start, active.end) : whole.style;
  const selected = hasSelection && active ? source.slice(active.start, active.end) : "";

  const apply = (key: StyleKey, value: string | boolean | undefined, continuous = false) => {
    // Dragging a colour or scrubbing a number is one undo step; each toggle is its own.
    const group = `style:${index}:${sub ?? 0}:${key}${continuous ? "" : `:${Date.now()}`}`;
    const handle = editing ? activeLineHandle(index, sub) : null;
    if (handle && scope === "selection") {
      handle.apply((state) => applySelectionStyle(state.text, state.start, state.end, key, value), group);
    } else if (handle) {
      handle.apply((state) => {
        const before = coreRange(state.text);
        const next = applyLineStyle(state.text, key, value);
        const after = coreRange(next);
        const map = (at: number) => Math.max(after.start, Math.min(after.end, at - before.start + after.start));
        return {text: next, start: map(state.start), end: map(state.end)};
      }, group);
    } else {
      const next = applyLineStyle(text, key, value);
      if (next !== text) commitText(index, sub, next, true, group);
    }
    if (handle && !continuous) refocusEditor();
  };

  // Text motion ([wave], [shake], an extension's tag): one effect, its strength for the engine's own.
  const effects = useTextEffects();
  const effect = effectName(style.fx);
  const amp = /(?:^|\s)amp=(\d+(?:\.\d+)?)/u.exec(style.fx ?? "")?.[1];
  const ampDefault = effects.find((item) => item.name === effect && !item.extension)?.parameters?.find((parameter) => parameter.name === "amp")?.default;
  /** Whether putting `name` on the line (or the selection) would open the line with it: that line would be a command. */
  const leads = (name: string) => {
    if (effectMayLeadLine(name)) return false;
    const next = scope === "selection" && active ? applySelectionStyle(source, active.start, active.end, "fx", name).text : applyLineStyle(source, "fx", name);
    return next.trimStart().startsWith(`[${name}`);
  };

  const size = percentOf(style.size);
  const speed = percentOf(style.speed);
  const disabled = whole.empty;

  // Closed for a plain line; open with a selection, a styled line, or when the author opened it (remembered).
  const open = textStyleOpen({expanded, selection: hasSelection, styled: hasLineStyle(source)});
  const setOpen = (next: boolean) => {
    setExpanded(next);
    try {
      localStorage.setItem(expandedKey, next ? "1" : "0");
    } catch {
      // Only a convenience.
    }
  };

  return (
    <Section title={title ?? t("style.title")} open={open} onOpenChange={setOpen}>
      <div
        data-story-keep=""
        className="space-y-2.5"
        onMouseDown={(event) => {
          // Clicks here leave the keyboard in the line being edited (its selection stays); fields still take focus.
          if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
        }}
      >
        {lines && (
          <div className="flex flex-wrap gap-1">
            {Array.from({length: lines.count}, (_, at) => (
              <button
                key={at}
                type="button"
                onClick={() => lines.choose(at)}
                className={cn("h-6 min-w-6 rounded-md border px-1.5 font-mono text-xs tabular-nums", at === lines.current ? "border-blue/50 bg-blue/15 text-blue" : "border-edge-strong text-muted-foreground hover:text-foreground")}
              >
                {at + 1}
              </button>
            ))}
          </div>
        )}
        {hasSelection && (
          <Segmented<Scope>
            size="xs"
            value={scope}
            onChange={setPreferred}
            className="w-full [&>*]:flex-1"
            options={[
              {value: "line", label: t("style.wholeLine")},
              {value: "selection", label: t("style.selection")},
            ]}
          />
        )}
        {scope === "selection" ? (
          <p className="truncate text-xs text-faint-foreground">{t("style.selectionHint", {text: selected})}</p>
        ) : disabled ? (
          <p className="text-xs text-faint-foreground">{t("style.empty")}</p>
        ) : whole.partial > 0 && (
          <p className="text-sm leading-snug text-warning/90">{t("style.partial", {count: whole.partial})}</p>
        )}
        <fieldset disabled={disabled && scope === "line"} className="space-y-2.5 disabled:opacity-50">
          <div className="flex items-center gap-1">
            <Toggle icon={Bold} label={t("style.bold")} shortcut="Ctrl+B" on={!!style.b} onChange={(on) => apply("b", on)} />
            <Toggle icon={Italic} label={t("style.italic")} shortcut="Ctrl+I" on={!!style.i} onChange={(on) => apply("i", on)} />
            <Toggle icon={Underline} label={t("style.underline")} shortcut="Ctrl+U" on={!!style.u} onChange={(on) => apply("u", on)} />
            <Toggle icon={Strikethrough} label={t("style.strike")} on={!!style.s} onChange={(on) => apply("s", on)} />
            <Toggle icon={Zap} label={t("style.nowait")} on={!!style.nowait} onChange={(on) => apply("nowait", on)} />
          </div>
          <Field label={t("style.color")} onReset={style.color ? () => apply("color", undefined) : undefined}>
            <ColorField value={style.color} onChange={(value) => apply("color", value, true)} />
          </Field>
          <Field label={t("style.size")} onReset={style.size ? () => apply("size", undefined) : undefined}>
            <NumberInput
              value={size?.amount}
              min={size?.unit === "px" ? 1 : 10}
              max={400}
              step={size?.unit === "px" ? 1 : 5}
              unit={size?.unit ?? "%"}
              placeholder="100"
              onCommit={(value) => apply("size", value === undefined ? undefined : `${value}${size?.unit === "px" ? "" : "%"}`, true)}
            />
          </Field>
          <Field label={t("style.effect")} onReset={style.fx ? () => apply("fx", undefined) : undefined}>
            <Picker
              value={effect || undefined}
              emptyLabel={t("style.effect.none")}
              onCommit={(name) => {
                // Opening the line with it would turn the line into a command: said, not written.
                if (name && leads(name)) toast.info(t("style.effect.leads"));
                else apply("fx", name);
              }}
              renderValue={(_, value) => <span className={value ? "text-cat-effect" : "text-faint-foreground"}>{value ? effectLabel(t, value) : t("style.effect.none")}</span>}
              options={effects.map((item) => ({
                value: item.name,
                label: <span className="underline decoration-cat-effect/70 decoration-wavy underline-offset-4">{effectLabel(t, item.name)}</span>,
                keywords: `${item.name} ${effectLabel(t, item.name)}`,
                ...(leads(item.name) ? {detail: t("style.effect.selectedOnly")} : {}),
              }))}
            />
          </Field>
          {ampDefault !== undefined && (
            <Field label={t("style.effect.amp")} onReset={amp ? () => apply("fx", effect) : undefined}>
              <NumberInput
                value={amp === undefined ? undefined : Number(amp)}
                min={0}
                max={40}
                step={1}
                unit="px"
                placeholder={String(ampDefault)}
                onCommit={(value) => apply("fx", value === undefined ? effect : `${effect} amp=${value}`, true)}
              />
            </Field>
          )}
          <Field label={t("style.speed")} onReset={style.speed ? () => apply("speed", undefined) : undefined}>
            <NumberInput
              value={speed?.amount}
              min={10}
              max={1000}
              step={5}
              unit="%"
              placeholder="100"
              onCommit={(value) => apply("speed", value === undefined ? undefined : `${value}%`, true)}
            />
          </Field>
        </fieldset>
      </div>
    </Section>
  );
}

function Toggle({icon: Icon, label, shortcut, on, onChange}: {icon: LucideIcon; label: string; shortcut?: string; on: boolean; onChange(on: boolean): void}) {
  return (
    <button
      type="button"
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={on}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onChange(!on)}
      className={cn(
        "flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border text-sm transition-colors",
        on ? "border-blue/50 bg-blue/15 text-blue" : "border-edge-strong bg-surface text-muted-foreground hover:border-edge-hover hover:text-foreground",
      )}
    >
      <Icon className="size-3.5" strokeWidth={1.75} />
      <span className="truncate">{label}</span>
    </button>
  );
}

/** A colour swatch that opens the picker, with the characters' name colours one click away. */
function ColorField({value, onChange}: {value: string | undefined; onChange(value: string): void}) {
  const characters = useProject((state) => state.characters);
  const named = useMemo(() => characters.filter((character) => nameColorOf(character.doc)).map((character) => ({name: character.displayName, color: nameColorOf(character.doc)!})), [characters]);
  const valid = parseHex(value) !== null;
  const shown = value && valid && !value.startsWith("#") ? `#${value}` : value;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="field flex h-7 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm">
          <span className="checker size-4 shrink-0 overflow-hidden rounded-[4px] ring-1 ring-white/15">
            <span className="block size-full" style={{background: valid ? shown : "transparent"}} />
          </span>
          <span className={cn("truncate font-mono uppercase", !value && "text-faint-foreground")}>{value ?? "—"}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent data-story-keep="" align="end" collisionPadding={8} className="glass-strong w-auto space-y-2.5 border-white/10 p-3" onCloseAutoFocus={(event) => event.preventDefault()}>
        {named.length > 0 && (
          <div className="flex max-w-56 flex-wrap gap-1">
            {named.map((entry) => (
              <button
                key={entry.name}
                type="button"
                title={entry.color}
                onClick={() => onChange(entry.color)}
                className="flex h-6 items-center gap-1.5 rounded-md border border-edge-strong px-1.5 text-sm hover:border-edge-hover"
              >
                <span className="size-2.5 rounded-full" style={{background: entry.color}} />
                <span style={{color: entry.color}}>{entry.name}</span>
              </button>
            ))}
          </div>
        )}
        <ColorPicker value={shown ?? "#FFFFFF"} onChange={onChange} />
      </PopoverContent>
    </Popover>
  );
}
