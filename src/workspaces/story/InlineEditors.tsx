import {useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {Check, Plus} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {paramLabel, story} from "@/lib/i18n/messages/story";
import {commandSpec, type ParamSpec} from "@/lib/story/catalog";
import {macroParamKind} from "@/lib/story/macros";
import type {MacroField} from "@/lib/story/macro-rows";
import {readParam} from "@/lib/story/edit";
import {fuzzyScore} from "@/lib/story/editor-ops";
import {newLabelUnavailable} from "@/lib/story/new-label";
import {moveHighlight} from "@/lib/story/picker-keys";
import {moreParams, neighbourStop, type ParamStop} from "@/lib/story/tab-stops";
import type {BodyBlock, CommandBlock, CommentBlock, LabelBlock, OptionBlock, StoryBlock} from "@/lib/story/model";
import {bodyRange, choiceStructure, optionRowsOf} from "@/lib/story/flat";
import {withChanges} from "@/lib/story/parse";
import {
  abandonUnfinished, blocks, commandStops, commitBlock, commitLines, currentCommand, doc, editAdjacent, focusSurface, newDraftAt, newLabelForOption, optionPlaceholders,
  registerFlush, removeOption, setOption, setParam, startEdit, stopEdit, toggleCollapsed, useEditor, type Editing, type OptionField,
} from "./controller";
import {dropsOption, focusDestination, type FocusTarget, type OptionExit} from "@/lib/story/option-exit";

/** What the element focus went to is, for the option fields (lib/story/option-exit.ts). */
function focusTargetOf(element: Element | null): FocusTarget | null {
  if (!element) return null;
  const row = element.closest("[data-row]")?.getAttribute("data-row");
  return {
    overlay: element.closest("[data-story-keep], [data-radix-popper-content-wrapper], [role=menu], [role=listbox], [role=dialog]") !== null,
    row: row === undefined || row === null ? null : Number(row),
    details: element.closest("[data-story-details]") !== null,
    surface: element.closest("[data-story-surface]") !== null,
  };
}

// The element last pressed (a click on something that takes no focus blurs a field with no related target).
let pressed: {element: Element; at: number} | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", (event) => {
    if (event.target instanceof Element) pressed = {element: event.target, at: performance.now()};
  }, true);
}
function recentPointerTarget(): Element | null {
  return pressed && performance.now() - pressed.at < 1000 ? pressed.element : null;
}

/** The target picker's "+ New label" row: its value is this and the typed name. */
const newLabelPrefix = "+new-label:";
import {tutorialEvent} from "@/lib/story/tutorial/events";
import {ConditionInline} from "./ConditionInline";
import {FloatingPanel, keepsFocus} from "./floating";
import {Hint, playSuggestion, useOptionPicker, useParamPicker, type PickerBehavior, type Suggestion} from "./ParamPicker";
import {FieldChip, useMacroFields, type MacroFieldsInfo} from "./macro-fields";

export type {Suggestion} from "./ParamPicker";

// Editors that replace a block's summary while it is being edited: one
// command parameter at a time (with the picker of its kind), a label or
// comment, one choice option, a macro or credits body, or the block's source
// lines.

function placeInput(element: HTMLInputElement | HTMLTextAreaElement, caret: Editing["caret"]) {
  const length = element.value.length;
  if (caret === "all") element.setSelectionRange(0, length);
  else if (caret === "start") element.setSelectionRange(0, 0);
  else if (typeof caret === "number") element.setSelectionRange(caret, caret);
  else element.setSelectionRange(length, length);
}

/**
 * How a field was left. Every way keeps what was typed (Ctrl+Z undoes):
 * Enter/Tab go on, Shift+Tab goes back, Up/Down (with no list open) cross to
 * the line above or below, Escape steps out to the block.
 */
type Finish = "enter" | "tab" | "backtab" | "up" | "down" | "blur" | "escape";

/** Where a finished field hands over when it does not move within its own block. */
function leaveField(how: Finish, index: number, fresh?: boolean) {
  if (how === "blur") {
    if (useEditor.getState().editing?.index === index) useEditor.setState({editing: null});
    return;
  }
  if (how === "up" || how === "down") {
    editAdjacent(how === "up" ? -1 : 1, {index});
    return;
  }
  // Escape on a command just inserted that still lacks what it needs: it goes (no stub row is left).
  if (how === "escape" && fresh) abandonUnfinished(index);
  // A block just inserted from the "/" menu: finishing it goes on writing below
  // (the new line takes the focus; handing it to the block list would close it).
  const goOn = fresh && (how === "enter" || how === "tab");
  stopEdit({focus: !goOn});
  if (goOn) newDraftAt(index + 1);
}

/** The identifier being typed at the end of a condition, which suggestions complete. */
function trailingWord(value: string): string {
  return /([A-Za-z_][A-Za-z0-9_.]*)$/u.exec(value)?.[1] ?? "";
}

/**
 * A one-line input with the picker of its kind. The same keys everywhere:
 * typing filters and highlights the best match; Up/Down (and Left/Right in a
 * grid) move the highlight; Enter takes the highlighted value into the field
 * and stays (Enter again goes on); Tab takes it and goes on to the next
 * field, Shift+Tab goes back; Escape closes the picker first, keeping what
 * was typed, then leaves. With nothing typed no row is highlighted, so Enter
 * or Tab on an untouched optional field skips it. Ctrl+Space lists every
 * value whatever is typed. Kinds add their own keys (PickerBehavior): arrows
 * step a number, Space flips a boolean, Shift+Space plays a sound.
 */
export function InlineInput({initial, caret, nonce, suggestions = [], placeholder, mono, onFinish, onAccept, completeWord, className, prefix, picker = {}}: {
  initial: string;
  caret?: Editing["caret"];
  nonce: number;
  suggestions?: Suggestion[];
  placeholder?: string;
  mono?: boolean;
  className?: string;
  prefix?: ReactNode;
  picker?: PickerBehavior;
  /** `related`: on "blur", the element focus went to (null when none did). */
  onFinish(value: string, how: Finish, related?: Element | null): void;
  /** A suggestion was taken; apply it at once. Returning true means it also moved on (the field is done). */
  onAccept?(value: string): boolean | void;
  /** Suggestions complete the word being typed (conditions) instead of replacing the value. */
  completeWord?: boolean;
}) {
  const t = useT(story);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(initial);
  const valueRef = useRef(initial);
  const done = useRef(false);
  const [highlight, setHighlight] = useState<{query: string; index: number}>({query: "", index: -1});
  const [typed, setTyped] = useState(false);
  // Escape hides the picker first; typing shows it again.
  const [dismissed, setDismissed] = useState(false);
  // Ctrl+Space: every suggestion, whatever is in the field.
  const [browsing, setBrowsing] = useState(false);
  // The list is pinned to the input, which exists only after the first render.
  const [anchor, setAnchor] = useState<HTMLInputElement | null>(null);
  useLayoutEffect(() => setAnchor(input.current), []);
  const columns = picker.columns ?? 1;

  useLayoutEffect(() => {
    const element = input.current;
    if (!element) return;
    element.focus({preventScroll: true});
    placeInput(element, caret);
    done.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  const query = browsing || !typed ? "" : completeWord ? trailingWord(value) : value.trim();
  const filtered = useMemo(() => {
    if (picker.choices) return picker.choices(query ? value : "").slice(0, 120);
    if (!query) return suggestions.slice(0, 120);
    return suggestions
      .map((item) => ({item, score: Math.max(fuzzyScore(query, item.value), fuzzyScore(query, item.keywords ?? ""))}))
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 120)
      .map((entry) => entry.item);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestions, query, picker.choices]);

  // Typing highlights the best match; an untouched list highlights nothing.
  // Derived in render (not set from an effect) so a key pressed right after
  // typing already sees the match highlighted.
  const active = highlight.query === query ? highlight.index : query ? 0 : -1;
  const setActive = (next: number | ((current: number) => number), forQuery = query) =>
    setHighlight({query: forQuery, index: typeof next === "function" ? next(active) : next});

  useEffect(() => {
    list.current?.querySelector("[data-active=true]")?.scrollIntoView({block: "nearest"});
  }, [active]);

  // Other actions flush the value as if the field were left.
  useEffect(() => registerFlush(() => {
    if (!done.current && valueRef.current !== initial) {
      done.current = true;
      onFinish(valueRef.current, "blur");
    }
  }), [initial, onFinish]);

  const finish = (how: Finish, related?: Element | null) => {
    if (done.current) return;
    done.current = true;
    onFinish(valueRef.current, how, related);
  };

  const setTo = (next: string) => {
    valueRef.current = next;
    setValue(next);
    requestAnimationFrame(() => {
      if (input.current) placeInput(input.current, "end");
    });
  };

  /** Takes a value into the field; true when the caller moved on with it. */
  const accept = (picked: string): boolean => {
    const word = completeWord ? trailingWord(valueRef.current) : "";
    const next = completeWord ? `${valueRef.current.slice(0, valueRef.current.length - word.length)}${picked}` : picked;
    setTo(next);
    setTyped(false);
    setBrowsing(false);
    // A completed word closes the list until the next one is typed.
    setDismissed(completeWord === true);
    setActive(-1, "");
    tutorialEvent({type: "suggestion", what: "value"});
    if (onAccept?.(next) === true) {
      done.current = true;
      return true;
    }
    return false;
  };

  const listOpen = filtered.length > 0 && !dismissed && (browsing || typed || value.length === 0 || picker.openOnFocus === true);
  const footer = dismissed ? null : picker.footer?.(value, filtered[active]) ?? null;
  const panelOpen = listOpen || (footer !== null && picker.openOnFocus === true);

  return (
    <span className={cn("relative inline-flex min-w-0 flex-1 items-center gap-1", className)}>
      {prefix}
      {picker.adornment?.(value)}
      <input
        ref={input}
        value={value}
        spellCheck={false}
        placeholder={placeholder}
        role="combobox"
        aria-expanded={listOpen}
        onChange={(event) => {
          valueRef.current = event.target.value;
          setValue(event.target.value);
          setTyped(true);
          setBrowsing(false);
          setDismissed(false);
        }}
        onBlur={(event) => {
          if (keepsFocus(event.relatedTarget)) return;
          // The window lost focus (alt-tab): the field stays as it is and gets focus back with the window.
          if (!document.hasFocus()) return;
          finish("blur", event.relatedTarget instanceof Element ? event.relatedTarget : null);
        }}
        onKeyDown={(event) => {
          if (isImeKey(event)) return;
          if (["Enter", "Tab", "Escape", "ArrowUp", "ArrowDown"].includes(event.key) && !event.altKey) event.stopPropagation();
          const mod = event.ctrlKey || event.metaKey;
          const handled = () => {
            event.preventDefault();
            event.stopPropagation();
          };
          const highlighted = listOpen ? filtered[active] : undefined;
          if (event.key === " " && mod) {
            handled();
            if (suggestions.length > 0 || picker.choices || picker.footer) {
              setBrowsing(true);
              setDismissed(false);
              setActive(0, "");
              tutorialEvent({type: "browse"});
            }
          } else if (event.key === " " && !mod && !event.altKey && event.shiftKey && playSuggestion(highlighted)) {
            handled();
          } else if (event.key === " " && !mod && !event.altKey && !event.shiftKey && picker.toggle) {
            handled();
            accept(picker.toggle(valueRef.current));
          } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !event.altKey && !mod && picker.step && !(listOpen && active >= 0)) {
            handled();
            setTo(picker.step(valueRef.current, event.key === "ArrowUp" ? 1 : -1, event.shiftKey));
            setTyped(false);
          } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !event.altKey && !mod && !event.shiftKey) {
            event.preventDefault();
            if (listOpen) setActive((at) => moveHighlight(at, event.key, filtered.length, columns));
            else finish(event.key === "ArrowDown" ? "down" : "up");
          } else if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && !event.altKey && !mod && !event.shiftKey && columns > 1 && listOpen && (active >= 0 || !typed)) {
            handled();
            setActive((at) => moveHighlight(at, event.key, filtered.length, columns));
          } else if (event.key === "Enter" && !event.shiftKey && highlighted) {
            // A row is highlighted: take it and stay in the field.
            event.preventDefault();
            accept(highlighted.value);
          } else if (event.key === "Tab" && !event.shiftKey && !mod && highlighted) {
            // Take it and go on (a completed word stays to be written on).
            event.preventDefault();
            if (!accept(highlighted.value) && !completeWord) finish("tab");
          } else if (event.key === "Tab" && event.shiftKey) {
            event.preventDefault();
            finish("backtab");
          } else if (event.key === "Enter" || event.key === "Tab") {
            event.preventDefault();
            finish(event.key === "Tab" ? "tab" : "enter");
          } else if (event.key === "Escape") {
            event.preventDefault();
            if (panelOpen) {
              setDismissed(true);
              setBrowsing(false);
            } else finish("escape");
          }
        }}
        className={cn("h-6 min-w-[6rem] flex-1 rounded-[5px] bg-white/[0.06] px-1.5 text-sm text-foreground outline-none ring-1 ring-blue/50 placeholder:text-faint-foreground", mono && "font-mono")}
      />
      {panelOpen && (
        <FloatingPanel anchor={anchor} width={picker.width ?? 300} className="p-1" tour="story-suggestions">
          {listOpen && (
            <div
              ref={list}
              role="listbox"
              className={cn("max-h-64 overflow-y-auto overscroll-contain", columns > 1 && "grid gap-1 p-px")}
              style={columns > 1 ? {gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`} : undefined}
            >
              {filtered.map((item, index) => {
                const current = item.value === initial && initial !== "";
                const key = `${item.value}-${index}`;
                const props = {
                  type: "button" as const,
                  role: "option",
                  "aria-selected": index === active,
                  "data-active": index === active,
                  onMouseEnter: () => setActive(index),
                  onClick: () => {
                    if (!accept(item.value)) input.current?.focus({preventScroll: true});
                  },
                };
                return columns > 1 ? (
                  <button
                    key={key}
                    {...props}
                    title={typeof item.detail === "string" ? item.detail : typeof item.label === "string" ? item.label : item.value}
                    className={cn(
                      "flex min-h-9 min-w-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-md border px-1 py-1 text-center text-sm transition-colors",
                      current ? "border-blue bg-blue/10 text-blue" : index === active ? "border-edge-hover bg-white/[0.08] text-foreground" : "border-transparent bg-white/[0.03] text-muted-foreground",
                    )}
                  >
                    {item.icon}
                    <span className="line-clamp-2 w-full leading-tight break-words">{item.label ?? item.value}</span>
                  </button>
                ) : (
                  <button
                    key={key}
                    {...props}
                    className={cn("flex min-h-7 w-full items-center gap-2 rounded-md px-2 py-0.5 text-left text-sm", index === active ? "bg-white/[0.08] text-foreground" : "text-muted-foreground")}
                  >
                    {item.icon}
                    <span className="min-w-0 flex-1 truncate">{item.label ?? item.value}</span>
                    {item.detail && <span className="max-w-[50%] min-w-0 truncate font-mono text-xs text-faint-foreground">{item.detail}</span>}
                    {current && <Check className="size-3 shrink-0 text-blue" />}
                  </button>
                );
              })}
            </div>
          )}
          {footer && <div className={cn("px-1.5 pt-1 pb-0.5", listOpen && "hairline-t mt-1")}>{footer}</div>}
          <p className={cn("px-1.5 pt-1 pb-0.5 text-xs text-faint-foreground", (listOpen || footer) && "hairline-t mt-1")}>
            {t(picker.step ? "picker.keysNumber" : picker.toggle ? "picker.keysToggle" : listOpen ? "picker.keys" : "picker.keysText")}
          </p>
        </FloatingPanel>
      )}
    </span>
  );
}

// Command parameters --------------------------------------------------------------------

/** A picker's list with a definition's fields first (those of the parameter's kind, then the rest). */
function withFieldSuggestions(own: {suggestions: Suggestion[]; picker: PickerBehavior}, macro: MacroFieldsInfo | null, param: ParamSpec | null): {suggestions: Suggestion[]; picker: PickerBehavior} {
  if (!macro || !param || macro.fields.length === 0) return own;
  const fits = (field: MacroField) => macroParamKind(field.type).type === param.kind.type;
  const ordered = [...macro.fields.filter(fits), ...macro.fields.filter((field) => !fits(field))];
  const fields: Suggestion[] = ordered.map((field) => ({
    value: `%${field.name}`,
    label: <FieldChip field={field} />,
    keywords: `%${field.name} ${field.name} ${field.description ?? ""} ${Object.values(field.labels).join(" ")}`,
  }));
  const matching = (typed: string) => fields.filter((item) => typed === "" || item.keywords!.toLowerCase().includes(typed.toLowerCase().replace(/^%/u, "")));
  const choices = own.picker.choices;
  return {
    suggestions: [...fields, ...own.suggestions],
    picker: {...own.picker, openOnFocus: true, ...(choices ? {choices: (typed: string) => [...matching(typed), ...choices(typed)]} : {})},
  };
}

/** Edits a command's parameters one stop after another, inline (see tab-stops.ts). */
export function ParamInline({block, index, editing}: {block: CommandBlock; index: number; editing: Editing & {target: {kind: "param"} | {kind: "more"}}}) {
  const t = useT(story);
  const spec = commandSpec(block.name);
  const added = editing.added ?? [];
  const only = editing.only;
  const stops = commandStops(block, added, only);
  const name = editing.target.kind === "param" ? editing.target.param : null;
  const param = name ? spec?.params.find((item) => item.name === name) ?? null : null;
  const own = useParamPicker(block, param);
  // In a custom command's definition its fields come first: a value can be `%誰`, what each use passes.
  const macro = useMacroFields();
  const {suggestions, picker} = useMemo(() => withFieldSuggestions(own, macro, param), [own, macro, param]);
  const current = name ? readParam(block, name) ?? "" : "";
  const here: ParamStop = name ? {kind: "param", name} : {kind: "more"};

  /** Moves to the stop after or before this one; false when there is none (the command is left). */
  const go = (direction: 1 | -1, extra: string[] = added): boolean => {
    const latest = currentCommand(index) ?? block;
    const target = neighbourStop(commandStops(latest, extra, only), here, direction);
    if (!target) return false;
    startEdit(index, target.kind === "more" ? {kind: "more"} : {kind: "param", param: target.name}, "all", editing.fresh, extra, only);
    return true;
  };

  /** Writes a value; a label of another scene ("label scene=id") also sets the scene. */
  const write = (value: string) => {
    if (!name) return;
    const trimmed = value.trim();
    const elsewhere = param?.kind.type === "label" ? /^(\S+)\s+scene=(\S+)$/u.exec(trimmed) : null;
    if (elsewhere && spec?.params.some((item) => item.name === "scene")) {
      setParam(index, name, elsewhere[1]);
      setParam(index, "scene", elsewhere[2]);
      return;
    }
    if (trimmed !== current) setParam(index, name, trimmed === "" ? undefined : trimmed);
  };

  const onFinish = (value: string, how: Finish) => {
    write(value);
    if (how === "blur") {
      const state = useEditor.getState().editing;
      if (state?.index === index && (state.target.kind === "more" || (state.target.kind === "param" && state.target.param === name))) useEditor.setState({editing: null});
      return;
    }
    // Tab / Shift+Tab walk the stops; Enter goes on while there is a value (an empty Enter finishes).
    if (how === "backtab" && go(-1)) return;
    if ((how === "tab" || (how === "enter" && value.trim() !== "")) && go(1)) return;
    leaveField(how, index, editing.fresh);
  };

  // Every stop has a slot of its own, in Tab order and of a fixed width, the
  // same whether it is being edited (the field) or not (a chip a click
  // edits): Tab moves the field from slot to slot and nothing else moves, at
  // any window width. Slots that do not fit scroll, the field kept in view.
  const at = stops.findIndex((stop) => (stop.kind === "more" ? here.kind === "more" : here.kind === "param" && stop.name === here.name));
  const lone = stops.filter((stop) => stop.kind === "param").length <= 1;
  // A stop edited from elsewhere that is not one of the slots (the Inspector's) goes first.
  const slots = at >= 0 ? stops : [here, ...stops];
  const active = Math.max(0, at);
  const slotClass = (stop: ParamStop, editingIt = false) => {
    if (stop.kind === "more") return editingIt ? "w-[12rem]" : "w-auto";
    if (lone) return "min-w-0 flex-1";
    const kind = spec?.params.find((item) => item.name === stop.name)?.kind.type;
    return kind === "text" || kind === "condition" || kind === "formula" ? "w-[16rem]" : "w-[8.5rem]";
  };
  const activeSlot = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    activeSlot.current?.scrollIntoView({block: "nearest", inline: "nearest"});
  }, [active, editing.nonce]);
  const chip = (stop: ParamStop, upcoming: boolean) => {
    if (stop.kind === "more") {
      const count = spec ? moreParams(spec, (item) => readParam(block, item) !== undefined, added).length : 0;
      return (
        <button
          key="+more"
          type="button"
          title={t("picker.more")}
          onMouseDown={(event) => {
            event.preventDefault();
            startEdit(index, {kind: "more"}, "all", editing.fresh, added);
          }}
          className="flex h-5 shrink-0 items-center gap-0.5 rounded-[5px] border border-dashed border-white/15 px-1 text-xs text-faint-foreground hover:text-foreground"
        >
          <Plus className="size-2.5" strokeWidth={2} />{count}
        </button>
      );
    }
    const value = readParam(block, stop.name);
    return (
      <button
        key={stop.name}
        type="button"
        title={`${paramLabel(t, stop.name, block.name)}${value ? `: ${value}` : ""}`}
        onMouseDown={(event) => {
          event.preventDefault();
          startEdit(index, {kind: "param", param: stop.name}, "all", editing.fresh, added, only);
        }}
        className={cn(
          "flex h-5 shrink-0 items-center gap-1 overflow-hidden rounded-[5px] px-1.5 text-sm transition-colors hover:text-foreground",
          slotClass(stop),
          upcoming && !value ? "text-faint-foreground ring-1 ring-white/[0.06] ring-inset" : "bg-white/[0.05] text-muted-foreground",
        )}
      >
        <span className="shrink-0">{paramLabel(t, stop.name, block.name)}</span>
        {value && <span className="min-w-0 truncate font-mono text-foreground/80">{value}</span>}
      </button>
    );
  };

  return (
    <span className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
      {slots.map((stop, position) => {
        if (position !== active) return chip(stop, position > active);
        return (
          <span key={stop.kind === "more" ? "+more" : stop.name} ref={activeSlot} className={cn("flex shrink-0 items-center gap-1", slotClass(stop, true))}>
            {name ? (
              <>
                <span className="shrink-0 text-sm text-blue">
                  {paramLabel(t, name, block.name)}{param?.required && <span className="text-warning">*</span>}
                </span>
                {param?.kind.type === "condition" ? (
                  <ConditionInline
                    key={`${name}-${editing.nonce}`}
                    value={current || undefined}
                    row={index}
                    placeholder={param.defaultValue}
                    className="min-w-0"
                    onChange={(next) => setParam(index, name, next, `condition:${index}:${editing.nonce}`)}
                    onFinish={(how) => onFinish(readParam(currentCommand(index) ?? block, name) ?? "", how)}
                  />
                ) : <InlineInput
                  key={`${name}-${editing.nonce}`}
                  initial={current}
                  caret={editing.caret}
                  nonce={editing.nonce}
                  suggestions={suggestions}
                  picker={picker}
                  mono={param?.kind.type !== "text"}
                  placeholder={param?.defaultValue}
                  onAccept={(value) => write(value)}
                  onFinish={onFinish}
                  className="min-w-0"
                />}
              </>
            ) : (
              <MoreInline block={block} index={index} editing={editing} onBack={() => go(-1)} />
            )}
          </span>
        );
      })}
    </span>
  );
}

/** The "more" stop: the advanced parameters not written yet; picking one makes it a stop and goes there. */
function MoreInline({block, index, editing, onBack}: {block: CommandBlock; index: number; editing: Editing; onBack(): boolean}) {
  const t = useT(story);
  const spec = commandSpec(block.name);
  const added = editing.added ?? [];
  const remaining = useMemo(() => (spec ? moreParams(spec, (name) => readParam(block, name) !== undefined, added) : []), [spec, block, added]);
  const suggestions = useMemo<Suggestion[]>(() => remaining.map((param) => ({
    value: param.name,
    label: paramLabel(t, param.name, block.name),
    detail: param.defaultValue !== undefined ? `${param.name} = ${param.defaultValue}` : param.name,
    keywords: `${param.name} ${paramLabel(t, param.name, block.name)}`,
  })), [remaining, t]);
  const open = (name: string): boolean => {
    if (!remaining.some((param) => param.name === name)) return false;
    startEdit(index, {kind: "param", param: name}, "all", editing.fresh, [...added, name]);
    return true;
  };
  return (
    <>
      <span className="flex shrink-0 items-center gap-1 text-sm text-blue"><Plus className="size-3" strokeWidth={2} />{t("picker.more")}</span>
      <InlineInput
        key={`more-${editing.nonce}`}
        initial=""
        nonce={editing.nonce}
        suggestions={suggestions}
        picker={{openOnFocus: true, footer: () => <Hint>{t("picker.moreHint")}</Hint>}}
        mono
        placeholder={t("picker.morePlaceholder")}
        onAccept={open}
        onFinish={(value, how) => {
          if (how === "blur") {
            if (useEditor.getState().editing?.target.kind === "more") useEditor.setState({editing: null});
            return;
          }
          if ((how === "enter" || how === "tab") && open(value.trim())) return;
          if (how === "backtab" && onBack()) return;
          leaveField(how, index, editing.fresh);
        }}
      />
    </>
  );
}


export function LabelInline({block, index, editing}: {block: LabelBlock; index: number; editing: Editing}) {
  return (
    <InlineInput
      initial={block.name}
      caret={editing.caret}
      nonce={editing.nonce}
      mono
      onFinish={(value, how) => {
        const name = value.trim().replace(/\s+/gu, "_");
        if (name && name !== block.name) commitBlock(index, withChanges(block, {name}));
        leaveField(how, index, editing.fresh);
      }}
    />
  );
}

export function CommentInline({block, index, editing}: {block: CommentBlock; index: number; editing: Editing}) {
  return (
    <InlineInput
      initial={block.text}
      caret={editing.caret}
      nonce={editing.nonce}
      onFinish={(value, how) => {
        if (value !== block.text) commitBlock(index, withChanges(block, {text: value}));
        leaveField(how, index, editing.fresh);
      }}
    />
  );
}

const optionFields: OptionField[] = ["text", "target", "condition"];

/**
 * One field of one choice option: its text, the label it jumps to, or the
 * condition that shows it. Tab walks text -> target -> condition -> next
 * option (Shift+Tab back); Enter on the text asks for a missing target,
 * otherwise moves to the next option, adding one after the last; Enter on an
 * emptied text removes that option and leaves the choice, like an empty
 * bullet ends a list. Up/Down move between options.
 */
export function OptionInline({block, index, editing}: {block: OptionBlock; index: number; editing: Editing}) {
  const t = useT(story);
  const option = block.option;
  const field: OptionField = editing.target.kind === "option" ? editing.target.field ?? "text" : "text";
  const {suggestions, picker: basePicker} = useOptionPicker(field, index);
  // The target field offers, first, to make the label that does not exist yet ("+ New label 'umbrella'"),
  // except where a new label would have to go inside an [if] or an option's lines: one line says why instead.
  const unavailable = field === "target" && doc ? newLabelUnavailable(doc.model, index) : null;
  const picker = useMemo<PickerBehavior>(() => field !== "target" ? basePicker : {
    ...basePicker,
    choices: (typed) => {
      const name = typed.trim();
      const base = basePicker.choices ? basePicker.choices(typed) : !name ? suggestions
        : suggestions.map((item) => ({item, score: Math.max(fuzzyScore(name, item.value), fuzzyScore(name, item.keywords ?? ""))}))
          .filter((entry) => entry.score >= 0).sort((a, b) => b.score - a.score).map((entry) => entry.item);
      const exists = suggestions.some((item) => item.value === name || item.value.split(" ")[0] === name);
      if (!name || exists || /\s|scene=/u.test(name) || unavailable) return base;
      return [{value: `${newLabelPrefix}${name}`, label: <span className="text-cat-flow">{t("option.newLabel", {name})}</span>}, ...base];
    },
    footer: (value, active) => {
      const name = value.trim();
      const exists = suggestions.some((item) => item.value === name || item.value.split(" ")[0] === name);
      if (unavailable && name && !exists && !/\s|scene=/u.test(name)) return <Hint tone="warning">{t("option.newLabelInsideIf")}</Hint>;
      return basePicker.footer?.(value, active) ?? null;
    },
  }, [basePicker, field, suggestions, t, unavailable]);
  if (!option) return null;
  const list = doc?.model.blocks ?? [];
  const rows = optionRowsOf(list, index);
  const order = rows.indexOf(index);
  const go = (row: number, to: OptionField) => startEdit(row, {kind: "option", field: to}, to === "text" ? "all" : "end", editing.fresh);
  const initial = field === "text" ? option.text : field === "target" ? option.target : option.condition ?? "";

  const onFinish = (value: string, how: Finish, related?: Element | null) => {
    const trimmed = value.trim();
    const change = field === "text" ? (trimmed ? {text: trimmed} : null) : field === "target" ? {target: trimmed} : {condition: trimmed || null};
    const now = {...option, ...(change ?? (field === "text" ? {text: ""} : {}))};
    if (change && trimmed !== initial.trim()) setOption(index, now, `option:${index}`);
    const [from, to] = bodyRange(list, index);
    const hasLines = to > from;
    const step = optionFields.indexOf(field);
    // An option the Studio added with its placeholder text (the details panel's "Add option") that the author
    // leaves unwritten is dropped when they leave the choice; focus going to a picker, menu, the details
    // panel or another window keeps it (lib/story/option-exit.ts).
    const exit: OptionExit = how === "blur"
      ? {by: "focus", to: focusDestination({documentFocused: document.hasFocus(), target: focusTargetOf(related ?? recentPointerTarget()), choiceRow: index, selectedRow: useEditor.getState().focus})}
      : {by: "key", key: how, leavesChoice: how === "escape" || how === "up" || how === "down" ||
          (how === "backtab" && step === 0 && order === 0) || (how === "tab" && step === optionFields.length - 1 && order === rows.length - 1)};
    if (how !== "enter" && !hasLines && dropsOption(exit, now, optionPlaceholders, rows.length)) {
      removeOption(index);
      if (how !== "blur") focusSurface();
      return;
    }
    if (how === "tab") {
      if (step < optionFields.length - 1) go(index, optionFields[step + 1]!);
      else if (rows[order + 1] !== undefined) go(rows[order + 1]!, "text");
      else leaveField(how, index, editing.fresh);
      return;
    }
    if (how === "backtab") {
      if (step > 0) go(index, optionFields[step - 1]!);
      else if (rows[order - 1] !== undefined) go(rows[order - 1]!, "condition");
      else leaveField(how, index);
      return;
    }
    if (how !== "enter") {
      leaveField(how, index);
      return;
    }
    if (field === "text" && !trimmed) {
      // An emptied option and Enter: drop it (when it has no lines and is not the only one) and leave the choice.
      const structure = choiceStructure(list);
      const end = structure.end.get(structure.head[index] ?? -1) ?? index;
      if (!hasLines && rows.length > 1) {
        removeOption(index);
        newDraftAt(end - (to - index));
      } else newDraftAt(end + 1);
      return;
    }
    // Enter: on to the option's lines (the first one, or a new one when it has none).
    const after = blocks();
    const first = bodyRange(after, index);
    const row = after.slice(first[0], first[1]).findIndex((item) => item.kind !== "blank");
    if (row < 0) {
      newDraftAt(index + 1);
      return;
    }
    toggleCollapsed(index, {value: false});
    startEdit(first[0] + row, undefined, "end");
  };

  if (field === "condition") {
    return (
      <ConditionInline
        key={`${index}-${field}-${editing.nonce}`}
        value={option.condition ?? undefined}
        row={index}
        placeholder={t("option.conditionPlaceholder")}
        prefix={<span className="shrink-0 font-mono text-xs text-cat-flow">if</span>}
        className="max-w-[55%]"
        onChange={(next) => setOption(index, {...option, condition: next ?? null}, `option:${index}:${editing.nonce}`)}
        onFinish={(how) => onFinish(option.condition ?? "", how)}
      />
    );
  }
  return (
    <InlineInput
      key={`${index}-${field}-${editing.nonce}`}
      initial={initial}
      caret={editing.caret}
      nonce={editing.nonce}
      suggestions={suggestions}
      picker={picker}
      mono={field !== "text"}
      placeholder={field === "target" ? t("option.targetPlaceholder") : t("choice.optionPlaceholder")}
      prefix={field === "text" ? undefined : <span className="shrink-0 font-mono text-xs text-cat-flow">{field === "target" ? "->" : "if"}</span>}
      className={field === "text" ? undefined : "max-w-[55%]"}
      onFinish={onFinish}
      onAccept={field === "target" ? (value) => {
        if (!value.startsWith(newLabelPrefix)) return undefined;
        newLabelForOption(index, value.slice(newLabelPrefix.length), t("option.newLabelLine", {name: value.slice(newLabelPrefix.length)}));
        return true;
      } : undefined}
    />
  );
}

/** A small auto-growing monospace textarea for source lines and bodies. */
export function CodeInline({initial, caret, nonce, onFinish, multiline}: {
  initial: string;
  caret?: Editing["caret"];
  nonce: number;
  multiline: boolean;
  onFinish(value: string, how: Finish): void;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(initial);
  const valueRef = useRef(initial);
  const done = useRef(false);
  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    element.focus({preventScroll: true});
    placeInput(element, caret);
    done.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);
  useEffect(() => registerFlush(() => {
    if (!done.current && valueRef.current !== initial) {
      done.current = true;
      onFinish(valueRef.current, "blur");
    }
  }), [initial, onFinish]);
  const finish = (how: Finish) => {
    if (done.current) return;
    done.current = true;
    onFinish(valueRef.current, how);
  };
  return (
    <div className="relative min-w-0 flex-1">
      <div aria-hidden className="invisible min-h-[1.6em] font-mono text-xs leading-[1.6] break-all whitespace-pre-wrap">{value}{"​"}</div>
      <textarea
        ref={area}
        value={value}
        spellCheck={false}
        onChange={(event) => {
          valueRef.current = event.target.value;
          setValue(event.target.value);
        }}
        onBlur={(event) => {
          if (!keepsFocus(event.relatedTarget)) finish("blur");
        }}
        onKeyDown={(event) => {
          if (isImeKey(event)) return;
          const mod = event.ctrlKey || event.metaKey;
          if (["Enter", "Tab", "Escape"].includes(event.key)) event.stopPropagation();
          if (event.key === "Enter" && (mod || (!multiline && !event.shiftKey))) {
            event.preventDefault();
            finish("enter");
          } else if (event.key === "Escape") {
            event.preventDefault();
            finish("escape");
          } else if (event.key === "Tab" && !mod) {
            event.preventDefault();
            const element = event.currentTarget;
            const start = element.selectionStart;
            const next = `${valueRef.current.slice(0, start)}  ${valueRef.current.slice(element.selectionEnd)}`;
            valueRef.current = next;
            setValue(next);
            requestAnimationFrame(() => element.setSelectionRange(start + 2, start + 2));
          }
        }}
        className="absolute inset-0 resize-none overflow-hidden rounded-[4px] bg-transparent font-mono text-sm leading-[1.6] break-all text-foreground caret-foreground outline-none"
      />
    </div>
  );
}

export function RawInline({block, index, editing}: {block: StoryBlock; index: number; editing: Editing}) {
  const initial = block.lines.join("\n");
  return (
    <div className="well flex min-w-0 flex-1 rounded-md px-2 py-1 ring-1 ring-blue/40">
      <CodeInline
        initial={initial}
        caret={editing.caret}
        nonce={editing.nonce}
        multiline={block.lines.length > 1}
        onFinish={(value, how) => {
          if (value !== initial) commitLines(index, value.split("\n"), `raw:${index}`);
          leaveField(how, index, editing.fresh);
        }}
      />
    </div>
  );
}

export function BodyInline({block, index, editing}: {block: BodyBlock; index: number; editing: Editing}) {
  const initial = block.body.join("\n");
  return (
    <CodeInline
      initial={initial}
      caret={editing.caret}
      nonce={editing.nonce}
      multiline
      onFinish={(value, how) => {
        if (value !== initial) commitBlock(index, withChanges(block, {body: value.split("\n")}), `body:${index}`);
        if (how === "blur") {
          if (useEditor.getState().editing?.index === index) useEditor.setState({editing: null});
          return;
        }
        stopEdit();
        focusSurface();
      }}
    />
  );
}
