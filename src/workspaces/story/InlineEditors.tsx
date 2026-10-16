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
  commitBlock, commitLines, doc, focusSurface, inlineParams, newDraftAt, registerFlush, setParam, startEdit, stopEdit,
  useEditor, type Editing,
} from "./controller";
import {FloatingPanel, keepsFocus} from "./floating";
import {AssetThumb, Avatar, ExpressionThumb, unquote} from "./media";
import {useProjectScan} from "./scan";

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

type Finish = "enter" | "tab" | "blur" | "escape";

/** A one-line input with an optional suggestion list (arrows choose, Enter takes). */
export function InlineInput({initial, caret, nonce, suggestions = [], placeholder, mono, onFinish, className, prefix}: {
  initial: string;
  caret?: Editing["caret"];
  nonce: number;
  suggestions?: Suggestion[];
  placeholder?: string;
  mono?: boolean;
  className?: string;
  prefix?: ReactNode;
  onFinish(value: string, how: Finish): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initial);
  const valueRef = useRef(initial);
  const done = useRef(false);
  const [active, setActive] = useState(0);
  const [typed, setTyped] = useState(false);

  useLayoutEffect(() => {
    const element = input.current;
    if (!element) return;
    element.focus({preventScroll: true});
    placeInput(element, caret);
    done.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  const filtered = useMemo(() => {
    const query = typed ? value.trim() : "";
    if (!query) return suggestions.slice(0, 80);
    return suggestions
      .map((item) => ({item, score: Math.max(fuzzyScore(query, item.value), fuzzyScore(query, item.keywords ?? ""))}))
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 80)
      .map((entry) => entry.item);
  }, [suggestions, value, typed]);

  useEffect(() => setActive(0), [value]);

  // Other actions flush the value as if the field were left.
  useEffect(() => registerFlush(() => {
    if (!done.current && valueRef.current !== initial) {
      done.current = true;
      onFinish(valueRef.current, "blur");
    }
  }), [initial, onFinish]);

  const finish = (how: Finish, chosen?: string) => {
    if (done.current) return;
    done.current = true;
    onFinish(chosen ?? valueRef.current, how);
  };

  const showList = filtered.length > 0 && (typed || value.length === 0);

  return (
    <span className={cn("relative inline-flex min-w-0 flex-1 items-center gap-1", className)}>
      {prefix}
      <input
        ref={input}
        value={value}
        spellCheck={false}
        placeholder={placeholder}
        onChange={(event) => {
          valueRef.current = event.target.value;
          setValue(event.target.value);
          setTyped(true);
        }}
        onBlur={(event) => {
          if (keepsFocus(event.relatedTarget)) return;
          finish("blur");
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (["Enter", "Tab", "Escape", "ArrowUp", "ArrowDown"].includes(event.key) && !event.altKey) event.stopPropagation();
          if (event.key === "ArrowDown" && showList) {
            event.preventDefault();
            setActive((index) => Math.min(filtered.length - 1, index + 1));
          } else if (event.key === "ArrowUp" && showList) {
            event.preventDefault();
            setActive((index) => Math.max(0, index - 1));
          } else if (event.key === "Enter" || event.key === "Tab") {
            event.preventDefault();
            const exact = filtered.some((item) => item.value === valueRef.current.trim());
            const pick = showList && !exact && valueRef.current.trim() !== "" ? filtered[active]?.value : undefined;
            const chosen = showList && valueRef.current.trim() === "" && event.key === "Enter" ? undefined : pick;
            finish(event.key === "Tab" ? "tab" : "enter", chosen);
          } else if (event.key === "Escape") {
            event.preventDefault();
            finish("escape", initial);
          }
        }}
        className={cn("h-6 min-w-[6rem] flex-1 rounded-[5px] bg-white/[0.06] px-1.5 text-xs text-foreground outline-none ring-1 ring-iris/50 placeholder:text-faint-foreground", mono && "font-mono")}
      />
      {showList && (
        <FloatingPanel anchor={input.current} width={300} className="p-1">
          <div className="max-h-64 overflow-y-auto overscroll-contain">
            {filtered.map((item, index) => (
              <button
                key={`${item.value}-${index}`}
                type="button"
                onMouseEnter={() => setActive(index)}
                onClick={() => finish("enter", item.value)}
                className={cn("flex min-h-7 w-full items-center gap-2 rounded-md px-2 py-0.5 text-left text-xs", index === active ? "bg-white/[0.08] text-foreground" : "text-muted-foreground")}
              >
                {item.icon}
                <span className="min-w-0 flex-1 truncate">{item.label ?? item.value}</span>
                {item.detail && <span className="shrink-0 truncate font-mono text-2xs text-faint-foreground">{item.detail}</span>}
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

  return useMemo(() => {
    if (!kind || !block) return [];
    switch (kind.type) {
      case "asset":
        return assets.map((asset) => ({
          value: asset.name,
          detail: asset.rel !== asset.name ? asset.rel : undefined,
          icon: fileKind(asset.path) === "image" ? <AssetThumb category={kind.category} name={asset.name} className="h-5 w-8" /> : undefined,
        }));
      case "resource":
        return files
          .filter((file) => file.kind === "file" && (kind.extensions.length === 0 || kind.extensions.some((extension) => file.path.toLowerCase().endsWith(extension))))
          .map((file) => ({value: file.path.startsWith(`${root}/`) ? file.path.slice(root.length + 1) : file.path}));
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
  }, [kind, block, assets, files, root, characters, scenes, scan, t]);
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
    if (how !== "escape" && trimmed !== current) setParam(index, editing.target.param, trimmed === "" ? undefined : trimmed);
    const state = useEditor.getState().editing;
    const stillHere = state?.index === index && state.target.kind === "param" && state.target.param === editing.target.param;
    if (how === "blur") {
      if (stillHere) useEditor.setState({editing: null});
      return;
    }
    if (how === "escape") {
      stopEdit();
      return;
    }
    const at = chain.findIndex((item) => item.name === editing.target.param);
    const next = chain[at + 1];
    if (next && (how === "tab" || trimmed !== "")) {
      startEdit(index, {kind: "param", param: next.name}, "all", editing.fresh);
      return;
    }
    stopEdit();
    if (editing.fresh && how === "enter") newDraftAt(index + 1);
  };

  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <span className="shrink-0 text-2xs text-faint-foreground">{paramLabel(t, editing.target.param)}</span>
      <InlineInput
        key={`${editing.target.param}-${editing.nonce}`}
        initial={current}
        caret={editing.caret}
        nonce={editing.nonce}
        suggestions={suggestions}
        mono={param?.kind.type !== "text" && param?.kind.type !== "condition"}
        placeholder={param?.defaultValue}
        onFinish={onFinish}
      />
      {chain.length > 1 && (
        <span className="flex shrink-0 items-center gap-1">
          {chain.map((item) => (
            <span key={item.name} className={cn("size-1 rounded-full", item.name === editing.target.param ? "bg-iris" : "bg-white/20")} />
          ))}
        </span>
      )}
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
        if (how !== "escape" && name && name !== block.name) commitBlock(index, withChanges(block, {name}));
        if (how === "blur") {
          if (useEditor.getState().editing?.index === index) useEditor.setState({editing: null});
          return;
        }
        stopEdit();
        if (editing.fresh && how === "enter") newDraftAt(index + 1);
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
        if (how !== "escape" && value !== block.text) commitBlock(index, withChanges(block, {text: value}));
        if (how === "blur") {
          if (useEditor.getState().editing?.index === index) useEditor.setState({editing: null});
          return;
        }
        stopEdit();
        if (editing.fresh && how === "enter") newDraftAt(index + 1);
      }}
    />
  );
}

export function OptionInline({block, index, editing, sub}: {block: ChoiceBlock; index: number; editing: Editing; sub: number}) {
  const t = useT(story);
  const option = block.items[sub]?.option;
  if (!option) return null;
  return (
    <InlineInput
      initial={option.text}
      caret={editing.caret}
      nonce={editing.nonce}
      onFinish={(value, how) => {
        const text = value.trim();
        let items = block.items;
        if (how !== "escape" && text && text !== option.text) {
          items = block.items.map((item, at) => (at === sub && item.option ? {option: {...item.option, text}} : item));
          commitBlock(index, withChanges(block, {items}));
        }
        if (how === "blur") {
          if (useEditor.getState().editing?.index === index) useEditor.setState({editing: null});
          return;
        }
        if (how === "escape") {
          stopEdit();
          return;
        }
        const next = items.findIndex((item, at) => at > sub && item.option);
        if (next >= 0) {
          startEdit(index, {kind: "option", sub: next}, "all");
          return;
        }
        if (how === "enter" && text) {
          // A new option after the last one.
          const fresh = withChanges(block, {items: [...items, {option: {text: t("insert.newOption"), target: option.target, condition: null}}]});
          const current = doc?.model.blocks[index];
          if (current?.kind === "choice") commitLines(index, fresh.lines);
          startEdit(index, {kind: "option", sub: items.length}, "all");
          return;
        }
        stopEdit();
      }}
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
    onFinish(how === "escape" ? initial : valueRef.current, how);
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
    <div className="well flex min-w-0 flex-1 rounded-md px-2 py-1 ring-1 ring-iris/40">
      <CodeInline
        initial={initial}
        caret={editing.caret}
        nonce={editing.nonce}
        multiline={block.lines.length > 1}
        onFinish={(value, how) => {
          if (how !== "escape" && value !== initial) commitLines(index, value.split("\n"), `raw:${index}`);
          if (how === "blur") {
            if (useEditor.getState().editing?.index === index) useEditor.setState({editing: null});
            return;
          }
          stopEdit();
          if (editing.fresh && how === "enter") newDraftAt(index + 1);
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
        if (how !== "escape" && value !== initial) commitBlock(index, withChanges(block, {body: value.split("\n")}), `body:${index}`);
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
