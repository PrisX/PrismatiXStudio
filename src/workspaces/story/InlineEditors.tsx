import {useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {paramLabel, story, valueLabel} from "@/lib/i18n/messages/story";
import {useStoryAssetNames} from "@/lib/project/assets";
import {useProject} from "@/lib/project/store";
import {fileKind} from "@/lib/project/assets";
import {commandSpec, easeNames, type AssetCategory, type ParamSpec} from "@/lib/story/catalog";
import {readParam} from "@/lib/story/edit";
import {fuzzyScore} from "@/lib/story/editor-ops";
import type {BodyBlock, ChoiceBlock, CommandBlock, CommentBlock, LabelBlock, StoryBlock} from "@/lib/story/model";
import {withChanges} from "@/lib/story/parse";
import {formatDuration} from "@/components/studio/fields";
import {findCharacter} from "@/components/stage/StageView";
import {
  commitBlock, commitLines, doc, editAdjacent, focusSurface, inlineParams, newDraftAt, registerFlush, setParam, startEdit,
  stopEdit, useEditor, type Editing, type OptionField,
} from "./controller";
import {tutorialEvent} from "@/lib/story/tutorial/events";
import {FloatingPanel, keepsFocus} from "./floating";
import {AssetThumb, Avatar, ExpressionThumb, unquote} from "./media";
import {useProjectScan} from "./scan";
import {resourceTest, siblingValues} from "./ParamFields";
import {useParameterOptions} from "@/lib/extensions/options";

// Editors that replace a block's summary while it is being edited: one
// command parameter at a time (with suggestions), a label or comment, one
// choice option, a macro or credits body, or the block's source lines.

export interface Suggestion {
  value: string;
  label?: ReactNode;
  detail?: ReactNode;
  icon?: ReactNode;
  keywords?: string;
}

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
 * A one-line input with an optional suggestion list. While the list is open
 * Up/Down move the highlight and Enter or Tab take the highlighted value into
 * the field (the field stays open; Enter again goes on), Escape closes the
 * list first, and nothing leaves the field. With nothing typed the list only
 * offers values: no row is highlighted until an arrow key picks one, so Enter
 * on an empty optional field still skips it. Ctrl+Space opens the full list.
 */
export function InlineInput({initial, caret, nonce, suggestions = [], placeholder, mono, onFinish, onAccept, completeWord, className, prefix}: {
  initial: string;
  caret?: Editing["caret"];
  nonce: number;
  suggestions?: Suggestion[];
  placeholder?: string;
  mono?: boolean;
  className?: string;
  prefix?: ReactNode;
  onFinish(value: string, how: Finish): void;
  /** A suggestion was taken (the field stays open); apply it at once. */
  onAccept?(value: string): void;
  /** Suggestions complete the word being typed (conditions) instead of replacing the value. */
  completeWord?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(initial);
  const valueRef = useRef(initial);
  const done = useRef(false);
  const [active, setActive] = useState(-1);
  const [typed, setTyped] = useState(false);
  // Escape hides the list first; typing shows it again.
  const [dismissed, setDismissed] = useState(false);
  // Ctrl+Space: every suggestion, whatever is in the field.
  const [browsing, setBrowsing] = useState(false);
  // The list is pinned to the input, which exists only after the first render.
  const [anchor, setAnchor] = useState<HTMLInputElement | null>(null);
  useLayoutEffect(() => setAnchor(input.current), []);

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
    if (!query) return suggestions.slice(0, 80);
    return suggestions
      .map((item) => ({item, score: Math.max(fuzzyScore(query, item.value), fuzzyScore(query, item.keywords ?? ""))}))
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 80)
      .map((entry) => entry.item);
  }, [suggestions, query]);

  // Typing highlights the best match; an untouched list highlights nothing.
  useEffect(() => setActive(query ? 0 : -1), [query]);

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

  const finish = (how: Finish) => {
    if (done.current) return;
    done.current = true;
    onFinish(valueRef.current, how);
  };

  const accept = (picked: string) => {
    const word = completeWord ? trailingWord(valueRef.current) : "";
    const next = completeWord ? `${valueRef.current.slice(0, valueRef.current.length - word.length)}${picked}` : picked;
    valueRef.current = next;
    setValue(next);
    setTyped(false);
    setBrowsing(false);
    // A completed word closes the list until the next one is typed.
    setDismissed(completeWord === true);
    setActive(-1);
    onAccept?.(next);
    tutorialEvent({type: "suggestion", what: "value"});
    requestAnimationFrame(() => {
      if (input.current) placeInput(input.current, "end");
    });
  };

  const showList = filtered.length > 0 && !dismissed && (browsing || typed || value.length === 0);

  return (
    <span className={cn("relative inline-flex min-w-0 flex-1 items-center gap-1", className)}>
      {prefix}
      <input
        ref={input}
        value={value}
        spellCheck={false}
        placeholder={placeholder}
        role="combobox"
        aria-expanded={showList}
        onChange={(event) => {
          valueRef.current = event.target.value;
          setValue(event.target.value);
          setTyped(true);
          setBrowsing(false);
          setDismissed(false);
        }}
        onBlur={(event) => {
          if (keepsFocus(event.relatedTarget)) return;
          finish("blur");
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (["Enter", "Tab", "Escape", "ArrowUp", "ArrowDown"].includes(event.key) && !event.altKey) event.stopPropagation();
          const mod = event.ctrlKey || event.metaKey;
          if (event.key === " " && mod) {
            event.preventDefault();
            event.stopPropagation();
            if (suggestions.length > 0) {
              setBrowsing(true);
              setDismissed(false);
              setActive(0);
              tutorialEvent({type: "browse"});
            }
          } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !event.altKey && !mod && !event.shiftKey) {
            event.preventDefault();
            if (showList) {
              const step = event.key === "ArrowDown" ? 1 : -1;
              setActive((index) => (index < 0 ? (step > 0 ? 0 : filtered.length - 1) : (index + step + filtered.length) % filtered.length));
            } else finish(event.key === "ArrowDown" ? "down" : "up");
          } else if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey && showList && filtered[active]) {
            // The list is open with a row highlighted: take it and stay in the field.
            event.preventDefault();
            accept(filtered[active]!.value);
          } else if (event.key === "Tab" && event.shiftKey) {
            event.preventDefault();
            finish("backtab");
          } else if (event.key === "Enter" || event.key === "Tab") {
            event.preventDefault();
            finish(event.key === "Tab" ? "tab" : "enter");
          } else if (event.key === "Escape") {
            event.preventDefault();
            if (showList) {
              setDismissed(true);
              setBrowsing(false);
            } else finish("escape");
          }
        }}
        className={cn("h-6 min-w-[6rem] flex-1 rounded-[5px] bg-white/[0.06] px-1.5 text-xs text-foreground outline-none ring-1 ring-blue/50 placeholder:text-faint-foreground", mono && "font-mono")}
      />
      {showList && (
        <FloatingPanel anchor={anchor} width={300} className="p-1" tour="story-suggestions">
          <div ref={list} role="listbox" className="max-h-64 overflow-y-auto overscroll-contain">
            {filtered.map((item, index) => (
              <button
                key={`${item.value}-${index}`}
                type="button"
                role="option"
                aria-selected={index === active}
                data-active={index === active}
                onMouseEnter={() => setActive(index)}
                onClick={() => accept(item.value)}
                className={cn("flex min-h-7 w-full items-center gap-2 rounded-md px-2 py-0.5 text-left text-xs", index === active ? "bg-white/[0.08] text-foreground" : "text-muted-foreground")}
              >
                {item.icon}
                <span className="min-w-0 flex-1 truncate">{item.label ?? item.value}</span>
                {item.detail && <span className="max-w-[50%] min-w-0 truncate font-mono text-2xs text-faint-foreground">{item.detail}</span>}
              </button>
            ))}
          </div>
        </FloatingPanel>
      )}
    </span>
  );
}

// Suggestions per parameter kind ------------------------------------------------------------

export function useParamSuggestions(block: CommandBlock | null, param: ParamSpec | null): Suggestion[] {
  const t = useT(story);
  const kind = param?.kind;
  const category: AssetCategory = kind?.type === "asset" ? kind.category : "bg";
  const assets = useStoryAssetNames(category);
  const characters = useProject((state) => state.characters);
  const files = useProject((state) => state.files);
  const root = useProject((state) => state.root) ?? "";
  const scenes = useProject((state) => state.scenes);
  const needsScan = kind?.type === "variable" || kind?.type === "condition";
  const scan = useProjectScan(needsScan);
  const optionsKind = kind?.type === "options" ? kind : null;
  const extensionOptions = useParameterOptions(optionsKind?.source ?? null,
    optionsKind && block ? siblingValues(optionsKind.siblings, (name) => readParam(block, name)) : {});

  return useMemo(() => {
    if (!kind || !block) return [];
    switch (kind.type) {
      case "asset":
        return assets.map((asset) => ({
          value: asset.name,
          detail: asset.rel !== asset.name ? asset.rel : undefined,
          icon: fileKind(asset.path) === "image" ? <AssetThumb category={kind.category} name={asset.name} className="h-5 w-8" /> : undefined,
        }));
      case "resource": {
        const fits = resourceTest(kind);
        return files
          .filter((file) => file.kind === "file" && fits(file.path))
          .map((file) => ({value: file.path.startsWith(`${root}/`) ? file.path.slice(root.length + 1) : file.path}));
      }
      case "options":
        return extensionOptions.options.map((option) => ({value: option.value, label: option.label, detail: option.label ? option.value : undefined}));
      case "character":
        return [
          ...(kind.allowAll ? [{value: "all", label: t("inspector.allCharacters")}] : []),
          ...characters.map((character) => ({
            value: character.alias, label: character.displayName, detail: character.alias,
            icon: <Avatar character={character} size={18} />, keywords: `${character.displayName} ${character.doc?.aliases.join(" ") ?? ""}`,
          })),
        ];
      case "expression": {
        const alias = readParam(block, "character");
        const character = alias ? findCharacter(characters, unquote(alias)) : undefined;
        return (character?.doc?.expressions ?? []).map((expression) => {
          const value = expression.aliases[0] ?? expression.name;
          return {
            value, label: value, detail: expression.name !== value ? expression.name : undefined,
            icon: <ExpressionThumb character={character} expression={value} size={22} />,
            keywords: `${expression.name} ${expression.aliases.join(" ")}`,
          };
        });
      }
      case "position":
        return ["left", "center", "right"].map((value) => ({value, label: valueLabel(t, value), detail: value}));
      case "label":
        return (doc?.facts.labels ?? []).map((label) => ({value: label.name, detail: `L${label.line}`}));
      case "scene":
        return [{value: "next", label: t("block.nextScene"), detail: "next"}, ...scenes.map((scene) => ({value: scene.id, label: scene.title, detail: scene.id}))];
      case "duration":
        return (kind.presets ?? [250, 500, 1000, 2000]).map((ms) => ({value: formatDuration(ms)}));
      case "enum":
        return kind.values.map((value) => ({value, label: valueLabel(t, value), detail: value}));
      case "boolean":
        return ["true", "false"].map((value) => ({value, label: valueLabel(t, value), detail: value}));
      case "ease":
        return easeNames.map((value) => ({value}));
      case "imageLayer":
        return [...(kind.allowAll ? [{value: "all", label: t("block.all")}] : []), ...(doc?.facts.imageLayers ?? []).map((value) => ({value}))];
      case "variable":
      case "condition":
        return scan.variables.map((variable) => ({value: variable.name, detail: variable.type}));
      default:
        return [];
    }
  }, [kind, block, assets, files, root, characters, scenes, scan, t, extensionOptions]);
}

/** Edits the command's parameters one after another, inline. */
export function ParamInline({block, index, editing}: {block: CommandBlock; index: number; editing: Editing & {target: {kind: "param"; param: string}}}) {
  const t = useT(story);
  const spec = commandSpec(block.name);
  const chain = inlineParams(block.name);
  const param = spec?.params.find((item) => item.name === editing.target.param) ?? null;
  const suggestions = useParamSuggestions(block, param);
  const current = readParam(block, editing.target.param) ?? "";

  const onFinish = (value: string, how: Finish) => {
    const trimmed = value.trim();
    if (trimmed !== current) setParam(index, editing.target.param, trimmed === "" ? undefined : trimmed);
    const state = useEditor.getState().editing;
    const stillHere = state?.index === index && state.target.kind === "param" && state.target.param === editing.target.param;
    if (how === "blur") {
      if (stillHere) useEditor.setState({editing: null});
      return;
    }
    // Tab / Shift+Tab walk the parameters; Enter goes on while there is a value (an empty Enter finishes).
    const at = chain.findIndex((item) => item.name === editing.target.param);
    const next = chain[at + 1];
    const previous = chain[at - 1];
    if (how === "backtab" && previous) {
      startEdit(index, {kind: "param", param: previous.name}, "all", editing.fresh);
      return;
    }
    if (next && (how === "tab" || (how === "enter" && trimmed !== ""))) {
      startEdit(index, {kind: "param", param: next.name}, "all", editing.fresh);
      return;
    }
    leaveField(how, index, editing.fresh);
  };

  // The other parameters stay in view as compact chips, so a value written a
  // Tab ago is still visibly there: filled ones before the field being edited,
  // the ones still to come after it.
  const at = chain.findIndex((item) => item.name === editing.target.param);
  const chip = (item: (typeof chain)[number], upcoming: boolean) => {
    const value = readParam(block, item.name);
    return (
      <span
        key={item.name}
        title={`${paramLabel(t, item.name)}${value ? `: ${value}` : ""}`}
        className={cn(
          "flex h-5 max-w-36 min-w-0 shrink items-center gap-1 rounded-[5px] px-1.5 text-2xs",
          upcoming ? "text-faint-foreground/70" : "bg-white/[0.05] text-muted-foreground",
        )}
      >
        <span className="shrink-0">{paramLabel(t, item.name)}</span>
        {value && <span className="truncate font-mono text-foreground/80">{value}</span>}
      </span>
    );
  };
  const before = chain.slice(0, Math.max(0, at)).filter((item) => readParam(block, item.name));
  const after = chain.slice(at + 1);

  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      {before.length > 0 && <span className="flex min-w-0 shrink items-center gap-1 overflow-hidden">{before.map((item) => chip(item, false))}</span>}
      <span className="shrink-0 text-2xs text-blue">{paramLabel(t, editing.target.param)}</span>
      <InlineInput
        key={`${editing.target.param}-${editing.nonce}`}
        initial={current}
        caret={editing.caret}
        nonce={editing.nonce}
        suggestions={suggestions}
        mono={param?.kind.type !== "text" && param?.kind.type !== "condition"}
        placeholder={param?.defaultValue}
        completeWord={param?.kind.type === "condition"}
        onAccept={(value) => setParam(index, editing.target.param, value.trim() === "" ? undefined : value.trim())}
        onFinish={onFinish}
      />
      {after.length > 0 && <span className="flex min-w-0 shrink items-center gap-1 overflow-hidden">{after.map((item) => chip(item, true))}</span>}
    </span>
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
export function OptionInline({block, index, editing, sub}: {block: ChoiceBlock; index: number; editing: Editing; sub: number}) {
  const t = useT(story);
  const option = block.items[sub]?.option;
  const field: OptionField = editing.target.kind === "option" ? editing.target.field ?? "text" : "text";
  const scan = useProjectScan(field === "condition");
  const suggestions = useMemo<Suggestion[]>(() => {
    if (field === "target") return (doc?.facts.labels ?? []).map((label) => ({value: label.name, detail: `L${label.line}`}));
    if (field === "condition") return scan.variables.map((variable) => ({value: variable.name, detail: variable.type}));
    return [];
  }, [field, scan]);
  if (!option) return null;
  const subs = block.items.flatMap((item, at) => (item.option ? [at] : []));
  const order = subs.indexOf(sub);
  const go = (at: number, to: OptionField) => startEdit(index, {kind: "option", sub: at, field: to}, to === "text" ? "all" : "end", editing.fresh);
  const initial = field === "text" ? option.text : field === "target" ? option.target : option.condition ?? "";

  const onFinish = (value: string, how: Finish) => {
    const trimmed = value.trim();
    let items = block.items;
    const change = field === "text" ? (trimmed ? {text: trimmed} : null) : field === "target" ? {target: trimmed} : {condition: trimmed || null};
    if (change && trimmed !== initial.trim()) {
      items = block.items.map((item, at) => (at === sub && item.option ? {option: {...item.option, ...change}} : item));
      commitBlock(index, withChanges(block, {items}));
    }
    const step = optionFields.indexOf(field);
    if (how === "tab") {
      if (step < optionFields.length - 1) go(sub, optionFields[step + 1]!);
      else if (subs[order + 1] !== undefined) go(subs[order + 1]!, "text");
      else leaveField(how, index, editing.fresh);
      return;
    }
    if (how === "backtab") {
      if (step > 0) go(sub, optionFields[step - 1]!);
      else if (subs[order - 1] !== undefined) go(subs[order - 1]!, "condition");
      else leaveField(how, index);
      return;
    }
    if (how === "up" || how === "down") {
      const other = subs[order + (how === "up" ? -1 : 1)];
      if (other !== undefined) go(other, field);
      else leaveField(how, index);
      return;
    }
    if (how !== "enter") {
      leaveField(how, index);
      return;
    }
    if (field === "text" && !trimmed) {
      // An emptied option and Enter: drop it and leave the choice.
      if (subs.length > 1) commitBlock(index, withChanges(block, {items: block.items.filter((_, at) => at !== sub)}));
      leaveField("enter", index, editing.fresh);
      return;
    }
    if (field === "text" && !option.target) {
      go(sub, "target");
      return;
    }
    if (subs[order + 1] !== undefined) {
      go(subs[order + 1]!, "text");
      return;
    }
    // A new option after the last one; its target is asked for next.
    const fresh = withChanges(block, {items: [...items, {option: {text: t("insert.newOption"), target: "", condition: null}}]});
    if (doc?.model.blocks[index]?.kind === "choice") commitLines(index, fresh.lines);
    go(items.length, "text");
  };

  return (
    <InlineInput
      key={`${sub}-${field}-${editing.nonce}`}
      initial={initial}
      caret={editing.caret}
      nonce={editing.nonce}
      suggestions={suggestions}
      completeWord={field === "condition"}
      mono={field !== "text"}
      placeholder={field === "target" ? t("option.targetPlaceholder") : field === "condition" ? t("option.conditionPlaceholder") : undefined}
      prefix={field === "text" ? undefined : <span className="shrink-0 font-mono text-2xs text-cat-flow">{field === "target" ? "->" : "if"}</span>}
      className={field === "text" ? undefined : "max-w-[55%]"}
      onFinish={onFinish}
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
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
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
        className="absolute inset-0 resize-none overflow-hidden rounded-[4px] bg-transparent font-mono text-xs leading-[1.6] break-all text-foreground caret-foreground outline-none"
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
