import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {Bold, Gauge, Hourglass, Italic, Palette, Type, Zap} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {insertAt, wrapRange} from "@/lib/story/markup";
import {useProject} from "@/lib/project/store";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {ColorPicker} from "@/components/studio/color-picker";
import {
  commitDraft, commitText, editAdjacent, emptyDraftBackspace, emptyDraftEnter, flushEdits, leaveDraft, newDraftAt,
  newDraftWithin, newLineBelow, openSpeakerPicker, pasteText, registerFlush, speakerByNumber, speakersNear,
  splitLine, startEdit, stopEdit, updateDraft, useEditor, doc,
} from "./controller";
import {keepsFocus} from "./floating";
import {menuKey} from "./InsertMenu";
import {MarkupOverlay} from "./Markup";
import {unquote} from "./media";

// One line of prose being written: a transparent textarea over the same text
// with its tags tinted. It commits while typing (debounced), on leaving, and
// before any other editor action, and owns the writing keys.

export const proseClass = "block w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-sans text-sm leading-[1.7] tracking-normal";

type Caret = "start" | "end" | "all" | number | undefined;

function placeCaret(element: HTMLTextAreaElement, caret: Caret) {
  const length = element.value.length;
  if (caret === "all") element.setSelectionRange(0, length);
  else if (caret === "start") element.setSelectionRange(0, 0);
  else if (typeof caret === "number") element.setSelectionRange(Math.min(caret, length), Math.min(caret, length));
  else element.setSelectionRange(length, length);
}

function onFirstLine(element: HTMLTextAreaElement): boolean {
  const before = element.value.slice(0, element.selectionStart);
  if (before.includes("\n")) return false;
  const style = getComputedStyle(element);
  const line = Number.parseFloat(style.lineHeight) || 22;
  if (element.scrollHeight <= line * 1.6 + Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom)) return true;
  return element.selectionStart === 0;
}

function onLastLine(element: HTMLTextAreaElement): boolean {
  const after = element.value.slice(element.selectionEnd);
  if (after.includes("\n")) return false;
  const style = getComputedStyle(element);
  const line = Number.parseFloat(style.lineHeight) || 22;
  if (element.scrollHeight <= line * 1.6 + Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom)) return true;
  return element.selectionEnd === element.value.length;
}

export interface LineEditorProps {
  mode: "block" | "draft";
  value: string;
  index?: number;
  sub?: number;
  caret?: Caret;
  nonce: number;
  placeholder?: string;
  className?: string;
}

export function LineEditor({mode, value, index = -1, sub, caret, nonce, placeholder, className}: LineEditorProps) {
  const t = useT(story);
  const area = useRef<HTMLTextAreaElement>(null);
  const [local, setLocal] = useState(value);
  const localRef = useRef(value);
  const committed = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(false);
  const lastSelection = useRef<[number, number] | null>(null);
  const [selection, setSelection] = useState<[number, number]>([0, 0]);
  const [focused, setFocused] = useState(false);
  const [toolbarHold, setToolbarHold] = useState(false);

  // Follow outside changes (undo, another view) unless they are our own commits.
  useEffect(() => {
    if (value !== localRef.current && value !== committed.current) {
      localRef.current = value;
      committed.current = value;
      setLocal(value);
    }
  }, [value]);

  const commit = useCallback((final: boolean) => {
    clearTimeout(timer.current);
    if (mode !== "block") return;
    const text = localRef.current;
    if (text === committed.current && !final) return;
    if (commitText(index, sub, text, final) || final) committed.current = text;
  }, [mode, index, sub]);

  useEffect(() => {
    if (mode !== "block") return;
    const unregister = registerFlush(() => commit(false));
    return () => {
      unregister();
      commit(false);
    };
  }, [mode, commit]);

  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    element.focus({preventScroll: true});
    if (!mounted.current || !lastSelection.current) placeCaret(element, caret);
    else element.setSelectionRange(lastSelection.current[0], lastSelection.current[1]);
    mounted.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  const setText = (text: string, select?: [number, number]) => {
    localRef.current = text;
    setLocal(text);
    if (mode === "draft") updateDraft({text});
    else {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => commit(false), 450);
    }
    if (select) {
      requestAnimationFrame(() => {
        const element = area.current;
        if (!element) return;
        element.focus({preventScroll: true});
        element.setSelectionRange(select[0], select[1]);
        setSelection(select);
      });
    }
  };

  const rememberSelection = () => {
    const element = area.current;
    if (!element) return;
    lastSelection.current = [element.selectionStart, element.selectionEnd];
    setSelection([element.selectionStart, element.selectionEnd]);
  };

  const wrap = (open: string, close: string) => {
    const element = area.current;
    if (!element) return;
    const [start, end] = lastSelection.current ?? [element.selectionStart, element.selectionEnd];
    const result = wrapRange(localRef.current, start, end, open, close);
    setText(result.text, [result.start, result.end]);
  };

  const insert = (text: string) => {
    const element = area.current;
    if (!element) return;
    const [start, end] = lastSelection.current ?? [element.selectionStart, element.selectionEnd];
    const result = insertAt(localRef.current, end, end, text);
    void start;
    setText(result.text, [result.caret, result.caret]);
  };

  const handleKey = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const element = event.currentTarget;
    const mod = event.ctrlKey || event.metaKey;
    const text = localRef.current;
    const empty = text.length === 0;
    const state = useEditor.getState();

    if (mode === "draft" && state.menuOpen && !mod && !event.altKey) {
      if (["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(event.key) && !event.shiftKey) {
        if (menuKey(event.key)) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
    }

    // Alt+0..9: who speaks this line.
    if (event.altKey && !mod && /^Digit\d$/u.test(event.code)) {
      event.preventDefault();
      event.stopPropagation();
      commit(false);
      speakerByNumber(Number(event.code.slice(5)));
      return;
    }
    if (mod && !event.altKey && (event.key.toLowerCase() === "b" || event.key.toLowerCase() === "i") && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      lastSelection.current = [element.selectionStart, element.selectionEnd];
      wrap(event.key.toLowerCase() === "b" ? "[b]" : "[i]", event.key.toLowerCase() === "b" ? "[/b]" : "[/i]");
      return;
    }
    if (mod && event.code === "Space") {
      event.preventDefault();
      event.stopPropagation();
      if (mode === "draft") {
        if (empty) setText("/");
        else if (commitDraft("next")) updateDraft({text: "/"});
      } else {
        commit(true);
        newLineBelow({text: "/"});
      }
      return;
    }
    if (event.key === "@" && empty && !mod) {
      event.preventDefault();
      event.stopPropagation();
      openSpeakerPicker(mode === "draft" ? "draft" : "block", mode === "draft" ? undefined : index);
      return;
    }

    if (event.key === "Enter" && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      event.stopPropagation();
      if (mode === "draft") {
        if (text.trim().length === 0) emptyDraftEnter();
        else commitDraft("next");
        return;
      }
      const atEnd = element.selectionStart === text.length && element.selectionEnd === text.length;
      if (!mod && !atEnd && element.selectionStart === element.selectionEnd) {
        splitLine(index, sub, text.slice(0, element.selectionStart), text.slice(element.selectionStart));
        return;
      }
      if (text.trim().length === 0) {
        // An emptied line becomes a new line to write in its place.
        commit(true);
        const block = doc?.model.blocks[index];
        if (block?.kind === "speaker") newDraftWithin(index, (sub ?? 0) - 1);
        else newDraftAt(index);
        return;
      }
      commit(true);
      const block = doc?.model.blocks[index];
      if (block?.kind === "speaker") newDraftWithin(index, sub ?? block.texts.length - 1);
      else newDraftAt(index + 1, {speaker: block?.kind === "dialogue" ? block.speaker : null});
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (mode === "draft") leaveDraft(true);
      else {
        commit(true);
        stopEdit();
      }
      return;
    }
    if (event.key === "Backspace" && empty && !mod) {
      event.preventDefault();
      event.stopPropagation();
      if (mode === "draft") emptyDraftBackspace();
      else {
        commit(true);
        editAdjacent(-1, {index, sub}, "end");
      }
      return;
    }
    if ((event.key === "ArrowUp" || event.key === "ArrowDown") && !event.shiftKey && !mod && !event.altKey) {
      const up = event.key === "ArrowUp";
      if (up ? !onFirstLine(element) : !onLastLine(element)) return;
      event.preventDefault();
      event.stopPropagation();
      if (mode === "draft") {
        const draft = state.draft;
        if (!draft) return;
        const written = draft.text.trim().length > 0 && !draft.text.startsWith("/");
        if (draft.within) {
          const target = up ? draft.within.sub : draft.within.sub + (written ? 2 : 1);
          const block = doc?.model.blocks[draft.within.index];
          if (block?.kind === "speaker" && target >= 0 && target < block.texts.length + (written ? 1 : 0)) {
            startEdit(draft.within.index, {kind: "text", sub: target}, up ? "end" : "start");
          } else editAdjacent(up ? -1 : 1, {index: draft.within.index}, up ? "end" : "start");
        } else editAdjacent(up ? -1 : 1, {index: up ? draft.at : draft.at - 1}, up ? "end" : "start");
        return;
      }
      commit(true);
      editAdjacent(up ? -1 : 1, {index, sub});
    }
  };

  const handleBlur = (event: React.FocusEvent<HTMLTextAreaElement>) => {
    setFocused(false);
    rememberSelection();
    if (keepsFocus(event.relatedTarget) || toolbarHold) return;
    const state = useEditor.getState();
    if (state.picker) return;
    if (mode === "draft") {
      if (state.draft && state.draft.nonce === nonce) leaveDraft(false);
      return;
    }
    commit(true);
    const editing = useEditor.getState().editing;
    if (editing && editing.index === index && (editing.target.kind !== "text" || editing.target.sub === sub)) {
      useEditor.setState({editing: null});
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = event.clipboardData.getData("text/plain");
    if (!pasted.includes("\n") || localRef.current.trim().length > 0) return;
    event.preventDefault();
    if (mode === "block") commit(true);
    pasteText(pasted);
  };

  const showToolbar = (focused || toolbarHold) && selection[0] !== selection[1];
  const recent = useMemo(() => (focused ? speakersNear().slice(0, 5) : []), [focused]);

  return (
    <div className={cn("relative min-w-0", className)}>
      <div aria-hidden className={cn(proseClass, "pointer-events-none min-h-[1.7em] text-foreground")}>
        {local.length === 0 && placeholder ? <span className="text-faint-foreground">{placeholder}</span> : <MarkupOverlay text={local} />}
      </div>
      <textarea
        ref={area}
        value={local}
        rows={1}
        spellCheck={false}
        onChange={(event) => {
          setText(event.target.value);
          setSelection([event.target.selectionStart, event.target.selectionEnd]);
        }}
        onKeyDown={handleKey}
        onFocus={() => setFocused(true)}
        onBlur={handleBlur}
        onSelect={rememberSelection}
        onPaste={handlePaste}
        className={cn(proseClass, "absolute inset-0 resize-none overflow-hidden bg-transparent text-transparent caret-foreground outline-none selection:bg-iris/35")}
      />
      {showToolbar && (
        <MarkupToolbar
          anchor={area.current}
          onWrap={wrap}
          onInsert={insert}
          onHold={setToolbarHold}
          onDone={() => {
            setToolbarHold(false);
            requestAnimationFrame(() => area.current?.focus({preventScroll: true}));
          }}
        />
      )}
      {focused && recent.length > 0 && !useEditor.getState().menuOpen && (
        <p className="pointer-events-none absolute top-full right-0 z-10 mt-0.5 flex items-center gap-2 font-mono text-[10px] text-faint-foreground/80">
          {recent.map((name, at) => (
            <span key={name}>Alt+{at + 1} <span className="font-sans">{unquote(name)}</span></span>
          ))}
          <span>Alt+0 {t("block.narration")}</span>
        </p>
      )}
    </div>
  );
}

// Markup toolbar -----------------------------------------------------------------------

const sizes = ["50%", "75%", "125%", "150%", "200%"];
const pauses = ["250ms", "500ms", "1s", "2s"];
const speeds = ["25%", "50%", "200%", "400%"];

function ToolbarButton({icon: Icon, label, onClick, active}: {icon: typeof Bold; label: string; onClick?: () => void; active?: boolean}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn("flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground", active && "bg-white/[0.08] text-foreground")}
    >
      <Icon className="size-3.5" strokeWidth={1.75} />
    </button>
  );
}

function MarkupToolbar({anchor, onWrap, onInsert, onHold, onDone}: {
  anchor: HTMLElement | null;
  onWrap(open: string, close: string): void;
  onInsert(text: string): void;
  onHold(hold: boolean): void;
  onDone(): void;
}) {
  const t = useT(story);
  const characters = useProject((state) => state.characters);
  const swatches = useMemo(() => [...new Set(characters.map((character) => character.doc?.nameColor).filter((color): color is string => !!color))], [characters]);
  const [color, setColor] = useState("#E8B4C8");
  const [reading, setReading] = useState("");
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const act = (action: () => void) => () => {
    action();
    setOpenMenu(null);
    onDone();
  };
  const [rect, setRect] = useState<DOMRect | null>(null);

  useLayoutEffect(() => {
    if (!anchor) return;
    let frame = 0;
    const tick = () => {
      const next = anchor.getBoundingClientRect();
      setRect((current) => (current && current.top === next.top && current.left === next.left ? current : next));
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [anchor]);

  if (!rect) return null;
  const top = rect.top - 40 < 8 ? rect.bottom + 6 : rect.top - 40;

  const popover = (id: string, trigger: React.ReactNode, content: React.ReactNode, width = "w-auto") => (
    <Popover
      open={openMenu === id}
      onOpenChange={(open) => {
        setOpenMenu(open ? id : null);
        if (open) onHold(true);
        else onDone();
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        data-story-keep=""
        side="bottom"
        align="start"
        className={cn("glass-strong border-white/10 p-1.5", width)}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        {content}
      </PopoverContent>
    </Popover>
  );

  const option = (label: string, action: () => void) => (
    <button
      key={label}
      type="button"
      onClick={act(action)}
      className="flex h-7 w-full items-center rounded-md px-2 font-mono text-xs text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"
    >
      {label}
    </button>
  );

  return createPortal(
    <div
      data-story-keep=""
      className="glass-strong fixed z-50 flex items-center gap-0.5 rounded-lg p-0.5"
      style={{left: Math.max(8, rect.left), top}}
      onMouseDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
      }}
    >
      <ToolbarButton icon={Bold} label={`${t("markup.bold")} (Ctrl+B)`} onClick={() => onWrap("[b]", "[/b]")} />
      <ToolbarButton icon={Italic} label={`${t("markup.italic")} (Ctrl+I)`} onClick={() => onWrap("[i]", "[/i]")} />
      {popover("size",
        <button type="button" title={t("markup.size")} className="flex h-7 items-center gap-1 rounded-md px-1.5 text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">
          <Type className="size-3.5" strokeWidth={1.75} />
        </button>,
        <div className="w-24">{sizes.map((size) => option(size, () => onWrap(`[size=${size}]`, "[/size]")))}</div>,
      )}
      {popover("color",
        <button type="button" title={t("markup.color")} className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">
          <Palette className="size-3.5" strokeWidth={1.75} />
        </button>,
        <div className="space-y-2 p-1.5">
          <ColorPicker value={color} onChange={setColor} swatches={swatches} />
          <button
            type="button"
            onClick={act(() => onWrap(`[color=${color}]`, "[/color]"))}
            className="h-7 w-full rounded-md bg-primary text-xs font-medium text-primary-foreground"
          >
            {t("markup.apply")}
          </button>
        </div>,
      )}
      {popover("ruby",
        <button type="button" title={t("markup.ruby")} className="flex h-7 items-center rounded-md px-1.5 text-xs text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">
          <ruby>字<rt className="text-[7px]">じ</rt></ruby>
        </button>,
        <form
          className="flex w-56 items-center gap-1.5 p-1"
          onSubmit={(event) => {
            event.preventDefault();
            const value = reading.trim();
            setReading("");
            act(() => {
              if (value) onWrap(`[ruby=${value}]`, "[/ruby]");
            })();
          }}
        >
          <input
            autoFocus
            value={reading}
            onChange={(event) => setReading(event.target.value)}
            placeholder={t("markup.rubyReading")}
            className="well h-7 min-w-0 flex-1 rounded-md px-2 text-xs outline-none focus:border-ring/60"
          />
          <button type="submit" className="h-7 rounded-md bg-primary px-2 text-xs font-medium text-primary-foreground">{t("markup.apply")}</button>
        </form>,
      )}
      <span className="mx-0.5 h-4 w-px bg-white/10" />
      {popover("pause",
        <button type="button" title={t("markup.pause")} className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">
          <Hourglass className="size-3.5" strokeWidth={1.75} />
        </button>,
        <div className="w-24">{pauses.map((pause) => option(`[w ${pause}]`, () => onInsert(`[w ${pause}]`)))}</div>,
      )}
      {popover("speed",
        <button type="button" title={t("markup.speed")} className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">
          <Gauge className="size-3.5" strokeWidth={1.75} />
        </button>,
        <div className="w-24">{speeds.map((speed) => option(speed, () => onWrap(`[speed ${speed}]`, "[/speed]")))}</div>,
      )}
      <ToolbarButton icon={Zap} label={t("markup.nowait")} onClick={() => onWrap("[nowait]", "[/nowait]")} />
    </div>,
    document.body,
  );
}

/** Flushes and closes any in-place editor (for actions started outside the editor). */
export function finishEditing() {
  flushEdits();
}
