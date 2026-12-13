import {bareTrigger, collapseTrigger, composedTrigger, keyTrigger, shortcutTrigger, typedTrigger, type LineTrigger} from "@/lib/story/line-triggers";
import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {Bold, GitBranch, Gauge, Hourglass, Italic, Link2, Palette, Strikethrough, Type, Underline, Zap} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {compositionStart, markKey, snapSelection} from "@/lib/story/mark-units";
import {useLocale, useT} from "@/lib/i18n";
import {useStoryLang} from "./story-lang";
import {story} from "@/lib/i18n/messages/story";
import {breakGroup} from "@/lib/story/history";
import {deleteMarkBefore, insertAt, wrapRange} from "@/lib/story/markup";
import {insertClickWait, insertMark, wrapCondition, wrapLink} from "@/lib/story/inline-tools";
import {ConditionForm, LinkForm, ValueForm} from "./InlineTools";
import {rowOf} from "./reach";
import {applySelectionStyle, selectionStyle, type StyleKey, type TextStyle} from "@/lib/story/text-style";
import {parseSpeakerLine} from "@/lib/story/parse";
import {useProject} from "@/lib/project/store";
import {nameColorOf} from "@/lib/cast/name-style";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {ColorPicker} from "@/components/studio/color-picker";
import {
  applySpeaker, commitDraft, insertEntry, commitText, dialogueToSpeakerBlock, draftInPlaceOf, dropPretypedDraft, editAdjacent, emptyDraftBackspace, emptyDraftEnter, flushEdits,
  insertSpeakerBlock, isCharacterSpeaker, joinDraftWithPrevious, joinWithPrevious, leaveDraft, lineSpeaker, newDraftAt, newDraftWithin, newLineBelow,
  openLineExtras, openSpeakerPicker,
  pasteText, registerFlush, speakerByNumber, speakerQuery, speakersNear, splitLine, startEdit, stopEdit, updateDraft,
  useEditor, doc, withNewVariable,
} from "./controller";
import {keepsFocus} from "./floating";
import type {NewVariableSpec} from "./CreateInPicker";
import {setActiveLineHandle, useActiveLine, type ActiveLineHandle} from "./active-line";
import {menuKey} from "./InsertMenu";
import {MarkupOverlay, TriggerOverlay} from "./Markup";
import {SpeakerMenu, speakerMenuChoice, speakerMenuMove, speakerMenuNumber} from "./SpeakerPicker";
import {unquote, useSpeakerLook} from "./media";
import {tutorialEvent} from "@/lib/story/tutorial/events";

// One line of prose being written: a transparent textarea over the same text
// with its tags tinted. It commits while typing (debounced), on leaving, and
// before any other editor action, and owns the writing keys.

export const proseClass = "block w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-sans text-prose leading-[var(--story-leading,1.75)] tracking-normal";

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
  // The line's text when an input method's composition began (null: none open).
  const composeFrom = useRef<string | null>(null);
  const committed = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(false);
  const lastSelection = useRef<[number, number] | null>(null);
  const [selection, setSelection] = useState<[number, number]>([0, 0]);
  const [focused, setFocused] = useState(false);
  const [toolbarHold, setToolbarHold] = useState(false);

  // Other panels (the Inspector's text style) see this line and its selection;
  // a line being written is published as index -1.
  const publish = useCallback((text: string, start: number, end: number) => {
    useActiveLine.setState({line: {index: mode === "draft" ? -1 : index, sub, text, start, end}});
  }, [mode, index, sub]);

  // Follow outside changes (undo, another view) unless they are our own commits.
  useEffect(() => {
    if (value !== localRef.current && value !== committed.current) {
      localRef.current = value;
      committed.current = value;
      setLocal(value);
      const [start, end] = lastSelection.current ?? [value.length, value.length];
      publish(value, Math.min(start, value.length), Math.min(end, value.length));
    }
  }, [value, publish]);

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
    lastSelection.current = [element.selectionStart, element.selectionEnd];
    publish(element.value, element.selectionStart, element.selectionEnd);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  // A rewrite from outside (the Inspector styling the line or its selection):
  // pending typing is written first, then the change as its own undo step, and
  // the selection follows the text without taking focus from the panel.
  useEffect(() => {
    const handle: ActiveLineHandle = {
      index: mode === "draft" ? -1 : index,
      sub,
      apply(transform, group) {
        const element = area.current;
        const [start, end] = lastSelection.current ?? [element?.selectionStart ?? 0, element?.selectionEnd ?? 0];
        const result = transform({text: localRef.current, start, end});
        if (result.text === localRef.current) return;
        if (mode === "block") {
          commit(false);
          if (doc) breakGroup(doc.path);
        }
        localRef.current = result.text;
        setLocal(result.text);
        if (mode === "draft") updateDraft({text: result.text});
        else {
          committed.current = result.text;
          commitText(index, sub, result.text, true, group);
        }
        lastSelection.current = [result.start, result.end];
        setSelection([result.start, result.end]);
        requestAnimationFrame(() => area.current?.setSelectionRange(result.start, result.end));
        publish(result.text, result.start, result.end);
      },
    };
    setActiveLineHandle(handle);
    return () => {
      setActiveLineHandle(null, handle);
      const line = useActiveLine.getState().line;
      if (line && line.index === handle.index && (line.sub ?? 0) === (sub ?? 0)) useActiveLine.setState({line: null});
    };
  }, [mode, index, sub, commit, publish]);

  const setText = (text: string, select?: [number, number]) => {
    localRef.current = text;
    setLocal(text);
    if (mode === "draft") updateDraft({text});
    else {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => commit(false), 450);
    }
    if (select) {
      lastSelection.current = select;
      requestAnimationFrame(() => {
        const element = area.current;
        if (!element) return;
        element.focus({preventScroll: true});
        element.setSelectionRange(select[0], select[1]);
        setSelection(select);
      });
    }
    publish(text, select?.[0] ?? area.current?.selectionStart ?? text.length, select?.[1] ?? area.current?.selectionEnd ?? text.length);
  };

  const rememberSelection = () => {
    const element = area.current;
    if (!element) return;
    // A click wait, a no-wait or an extend is one unit: the caret never stops inside one, and a
    // selection that cuts into one takes it whole (lib/story/mark-units.ts). Not while composing.
    if (composeFrom.current === null) {
      const previous = lastSelection.current;
      const direction = previous && element.selectionStart === element.selectionEnd
        ? (element.selectionStart < previous[0] ? -1 : element.selectionStart > previous[1] ? 1 : undefined) : undefined;
      const [start, end] = snapSelection(element.value, element.selectionStart, element.selectionEnd, direction);
      if (start !== element.selectionStart || end !== element.selectionEnd) element.setSelectionRange(start, end);
    }
    lastSelection.current = [element.selectionStart, element.selectionEnd];
    setSelection([element.selectionStart, element.selectionEnd]);
    publish(element.value, element.selectionStart, element.selectionEnd);
  };

  const wrap = (open: string, close: string) => {
    const element = area.current;
    if (!element) return;
    const [start, end] = lastSelection.current ?? [element.selectionStart, element.selectionEnd];
    const result = wrapRange(localRef.current, start, end, open, close);
    setText(result.text, [result.start, result.end]);
  };

  /** A style on the selected text, as the Inspector sets it: an existing tag is changed or removed, not nested. */
  const style = (key: StyleKey, value: string | boolean | undefined) => {
    const element = area.current;
    if (!element) return;
    const [start, end] = lastSelection.current ?? [element.selectionStart, element.selectionEnd];
    const result = applySelectionStyle(localRef.current, start, end, key, value);
    setText(result.text, [result.start, result.end]);
  };
  /** A whole piece of markup around the selection (a link, conditional text): never across a tag, never left open. */
  /**
   * A change the pickers make, with the variable "新增變數" made in them: the
   * line is written now and the declaration with it, one undo step.
   */
  const withCreated = (created: NewVariableSpec | undefined, change: () => void) => {
    if (!created) {
      change();
      return;
    }
    withNewVariable(mode === "draft" ? rowOf() : index, created, () => {
      change();
      if (mode === "block") commit(false);
    });
  };
  const wrapWith = (make: (text: string, start: number, end: number) => {text: string; start: number; end: number} | null, created?: NewVariableSpec) => {
    const element = area.current;
    if (!element) return;
    const [start, end] = lastSelection.current ?? [element.selectionStart, element.selectionEnd];
    if (start === end) return;
    const result = make(localRef.current, start, end);
    if (result) withCreated(created, () => setText(result.text, [result.start, result.end]));
  };
  /** A mark at the caret: a click wait or a `{…}` value. */
  const placeMark = (make: (text: string, caret: number) => {text: string; caret: number} | null, created?: NewVariableSpec) => {
    const element = area.current;
    if (!element) return;
    const [, end] = lastSelection.current ?? [element.selectionStart, element.selectionEnd];
    const result = make(localRef.current, end);
    if (result) withCreated(created, () => setText(result.text, [result.caret, result.caret]));
  };
  const [valuePanel, setValuePanel] = useState(false);
  const toggle = (key: "b" | "i" | "u" | "s" | "nowait") => {
    const element = area.current;
    if (!element) return;
    const [start, end] = lastSelection.current ?? [element.selectionStart, element.selectionEnd];
    style(key, !selectionStyle(localRef.current, start, end)[key]);
  };

  const insert = (text: string) => {
    const element = area.current;
    if (!element) return;
    const [start, end] = lastSelection.current ?? [element.selectionStart, element.selectionEnd];
    const result = insertAt(localRef.current, end, end, text);
    void start;
    setText(result.text, [result.caret, result.caret]);
  };

  /** Up/Down past the first/last visual line, Left/Right past the ends: the line above or below. */
  const cross = (up: boolean) => {
    if (mode === "draft") {
      const draft = useEditor.getState().draft;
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
  };

  /** An emptied line hands its place to a new line being written (see draftInPlaceOf). */
  const replaceWithDraft = (start = "") => {
    commit(true);
    draftInPlaceOf(index, sub, start);
  };

  /**
   * A pick from the "@" list: the "@query" goes, the speaker applies as the
   * chip's picker would. `asBlock` (Shift+Enter) starts a speaker block instead
   * of one line; narration has no block and is picked as usual.
   */
  const pickSpeaker = (value: string | null | undefined, asBlock = false, thenExpression = false) => {
    if (value === undefined) return;
    tutorialEvent({type: "suggestion", what: "speaker"});
    const purpose = useEditor.getState().speakerMenu;
    localRef.current = "";
    setLocal("");
    useEditor.setState({speakerMenu: null, speakerActive: 0});
    updateDraft({text: "", caret: 0});
    if (purpose === "speakerBlock" || asBlock) {
      if (value !== null) insertSpeakerBlock(value);
      else if (purpose !== "speakerBlock") applySpeaker(null);
    } else {
      applySpeaker(value);
      // Tab: on to the line's next field, the expression (Enter goes straight to the text).
      if (thenExpression && value !== null && isCharacterSpeaker(value)) openLineExtras("expression");
    }
  };

  /**
   * Shift+Enter at the end of a one-line `@name text`: it becomes a speaker
   * block and writing goes on inside it. False when this line is not one
   * (Shift+Enter then breaks the line as usual).
   */
  const toSpeakerBlock = (text: string): boolean => {
    if (mode === "block") {
      if (doc?.model.blocks[index]?.kind !== "dialogue") return false;
      // The conversion writes this text itself: keep the pending commit from writing it again.
      clearTimeout(timer.current);
      const before = committed.current;
      committed.current = text;
      if (dialogueToSpeakerBlock(index, text)) return true;
      committed.current = before;
      return false;
    }
    const draft = useEditor.getState().draft;
    if (!draft || text.startsWith("/")) return false;
    if (draft.speaker) {
      insertSpeakerBlock(draft.speaker, text);
      return true;
    }
    // "@name text" typed out (the list closed with Esc, or written straight through).
    const head = text.startsWith("@") ? parseSpeakerLine(text) : undefined;
    if (!head || head.options !== null) return false;
    insertSpeakerBlock(head.speaker, head.rest);
    return true;
  };

  const handleKey = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // An input method may report every key as "Process" while it is on; the two list shortcuts
    // (Ctrl+Shift+Space, Ctrl+Shift+2) still count when no composition is open.
    const listShortcut = shortcutTrigger({code: event.code, mod: event.ctrlKey || event.metaKey, shiftKey: event.shiftKey, altKey: event.altKey});
    if (isImeKey(event) && (event.nativeEvent.isComposing || !listShortcut)) return;
    const element = event.currentTarget;
    const mod = event.ctrlKey || event.metaKey;
    const text = localRef.current;
    // Left, Right and Delete at a click wait, a no-wait or an extend take it as one unit.
    const unit = markKey(text, element.selectionStart, element.selectionEnd,
      {key: event.key, shift: event.shiftKey, mod, alt: event.altKey}, event.nativeEvent.isComposing || composeFrom.current !== null);
    if (unit) {
      event.preventDefault();
      event.stopPropagation();
      if (unit.kind === "select") {
        element.setSelectionRange(unit.start, unit.end);
        rememberSelection();
      } else setText(unit.text, [unit.caret, unit.caret]);
      return;
    }
    const empty = text.length === 0;
    const state = useEditor.getState();
    const collapsed = element.selectionStart === element.selectionEnd;
    const plain = !mod && !event.altKey && !event.shiftKey;
    const handled = () => {
      event.preventDefault();
      event.stopPropagation();
    };

    // "@name": the speaker list under the line takes the list keys.
    if (mode === "draft" && state.speakerMenu && speakerQuery(text) !== null && !mod) {
      if (event.altKey && /^Digit\d$/u.test(event.code)) {
        handled();
        pickSpeaker(speakerMenuNumber(Number(event.code.slice(5))));
        return;
      }
      if (plain && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        handled();
        speakerMenuMove(event.key === "ArrowDown" ? 1 : -1);
        return;
      }
      if (plain && (event.key === "Enter" || event.key === "Tab")) {
        handled();
        pickSpeaker(speakerMenuChoice(), false, event.key === "Tab");
        return;
      }
      if (event.key === "Enter" && event.shiftKey && !event.altKey) {
        handled();
        pickSpeaker(speakerMenuChoice(), true);
        return;
      }
      if (plain && event.key === "Escape") {
        // Closes the list; "@name" stays as typed (Enter then writes it as Story syntax).
        // A bare "@" (no name typed yet) is no line: Escape takes it away.
        handled();
        if (bareTrigger(text)) leaveDraft(true);
        else useEditor.setState({speakerMenu: null});
        return;
      }
    }

    // A line opened with its "/" or "@" by the + button, nothing typed after it: one Backspace takes the line.
    if (mode === "draft" && event.key === "Backspace" && !mod && !event.altKey && collapsed && bareTrigger(text) &&
      element.selectionStart === 1 && state.draft?.pretyped) {
      handled();
      dropPretypedDraft();
      return;
    }

    // "/query": the insert menu takes the list keys.
    if (mode === "draft" && state.menuOpen && plain && ["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(event.key)) {
      if (menuKey(event.key)) {
        handled();
        return;
      }
    }

    // Alt+0..9: who speaks this line.
    if (event.altKey && !mod && /^Digit\d$/u.test(event.code)) {
      handled();
      if (mode === "block" && empty) replaceWithDraft();
      else commit(false);
      speakerByNumber(Number(event.code.slice(5)));
      return;
    }
    // Alt+W: wait for a click at the caret; Alt+I: a value ({…}) at the caret.
    if (event.altKey && !mod && !event.shiftKey && (event.code === "KeyW" || event.code === "KeyI")) {
      handled();
      lastSelection.current = [element.selectionStart, element.selectionEnd];
      if (event.code === "KeyW") placeMark(insertClickWait);
      else {
        setToolbarHold(true);
        setValuePanel(true);
      }
      return;
    }
    // Ctrl+U: underline the selected text.
    if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "u") {
      handled();
      lastSelection.current = [element.selectionStart, element.selectionEnd];
      if (element.selectionStart !== element.selectionEnd) toggle("u");
      return;
    }
    // Backspace right after a mark (a tag, a value, a click wait) takes the whole mark, and a pair's partner.
    if (event.key === "Backspace" && !mod && !event.altKey && collapsed && element.selectionStart > 0) {
      const removed = deleteMarkBefore(text, element.selectionStart);
      if (removed) {
        handled();
        setText(removed.text, [removed.caret, removed.caret]);
        return;
      }
    }
    if (mod && !event.altKey && (event.key.toLowerCase() === "b" || event.key.toLowerCase() === "i") && !event.shiftKey) {
      handled();
      lastSelection.current = [element.selectionStart, element.selectionEnd];
      // A collapsed caret gets an empty pair to type into; a selection toggles the style.
      if (element.selectionStart === element.selectionEnd) wrap(event.key.toLowerCase() === "b" ? "[b]" : "[i]", event.key.toLowerCase() === "b" ? "[/b]" : "[/i]");
      else toggle(event.key.toLowerCase() === "b" ? "b" : "i");
      return;
    }
    if (mod && event.code === "Space") {
      handled();
      // The same as the story.insert command, which this key runs outside a line.
      tutorialEvent({type: "command", id: "story.insert"});
      if (mode === "draft") {
        if (empty) setText("/");
        else if (commitDraft("next")) updateDraft({text: "/"});
      } else {
        commit(true);
        newLineBelow({text: "/"});
      }
      return;
    }
    // Ctrl+Shift+2: the speaker list, whatever the input method types for "@" (lib/story/line-triggers.ts).
    if (listShortcut === "@") {
      handled();
      tutorialEvent({type: "command", id: "story.speaker"});
      if (mode === "draft") {
        if (empty) openTrigger("@");
        else if (commitDraft("next")) {
          useEditor.setState({speakerMenu: "draft", speakerActive: 0});
          updateDraft({text: "@"});
        }
      } else {
        commit(true);
        newLineBelow({text: "@"});
      }
      return;
    }
    // "#" or ";" starting an empty line makes it a comment, "*" a label, ready to type into.
    // A new option's text is only text: no lists, comments or labels start there.
    const optionDraft = mode === "draft" && useEditor.getState().draft?.option === true;
    if ((event.key === "#" || event.key === ";" || event.key === "*") && empty && !mod && !event.altKey && !optionDraft) {
      handled();
      if (mode === "block") replaceWithDraft();
      insertEntry(event.key === "*" ? {type: "label", name: t("insert.newLabel")} : {type: "comment"});
      return;
    }
    // "@" or "/" starting an empty line opens its list; the character stays in the text.
    const trigger = keyTrigger(event.key);
    if (trigger && empty && !mod && !event.altKey && !optionDraft) {
      if (mode === "block") {
        handled();
        replaceWithDraft(trigger);
        return;
      }
      if (trigger === "/" && event.key !== "/") {
        handled();
        setText("/", [1, 1]);
        return;
      }
      if (trigger === "@") {
        handled();
        useEditor.setState({speakerMenu: "draft", speakerActive: 0});
        setText("@", [1, 1]);
        return;
      }
    }

    // Shift+Enter at the end of a one-line "@name text": a speaker block. Anywhere
    // else it is the textarea's own line break inside the line.
    if (event.key === "Enter" && event.shiftKey && !mod && !event.altKey && collapsed && element.selectionStart === text.length) {
      if (toSpeakerBlock(text)) {
        handled();
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey && !event.altKey) {
      handled();
      const caretAt = element.selectionStart;
      const atEnd = caretAt === text.length && element.selectionEnd === text.length;
      if (mode === "draft") {
        if (text.trim().length === 0) emptyDraftEnter();
        else if (!mod && collapsed && caretAt > 0 && !atEnd) {
          // In the middle: what is before the caret is written, the rest starts the next line.
          updateDraft({text: text.slice(0, caretAt)});
          if (commitDraft("next")) updateDraft({text: text.slice(caretAt), caret: 0});
        } else commitDraft("next");
        return;
      }
      if (!mod && collapsed && caretAt === 0 && text.trim().length > 0) {
        // At the very start: a new line opens above, this one stays as it is.
        commit(true);
        const block = doc?.model.blocks[index];
        if (block?.kind === "speaker" && sub !== undefined) newDraftWithin(index, sub - 1);
        else newDraftAt(index, {speaker: block?.kind === "dialogue" ? block.speaker : null});
        return;
      }
      if (!mod && !atEnd && collapsed) {
        splitLine(index, sub, text.slice(0, caretAt), text.slice(caretAt));
        return;
      }
      if (text.trim().length === 0) {
        replaceWithDraft();
        return;
      }
      commit(true);
      const block = doc?.model.blocks[index];
      if (block?.kind === "speaker") newDraftWithin(index, sub ?? block.texts.length - 1);
      else newDraftAt(index + 1, {speaker: block?.kind === "dialogue" ? block.speaker : null});
      return;
    }
    if (event.key === "Escape") {
      handled();
      if (mode === "draft") leaveDraft(true);
      else {
        commit(true);
        stopEdit();
      }
      return;
    }
    if (event.key === "Backspace" && !mod && !event.altKey) {
      if (empty) {
        handled();
        if (mode === "draft") emptyDraftBackspace();
        else {
          commit(true);
          editAdjacent(-1, {index, sub}, "end");
        }
        return;
      }
      // At the very start: join this line onto the one above (the reverse of Enter in the middle).
      if (collapsed && element.selectionStart === 0) {
        if (mode === "draft") {
          handled();
          if (joinDraftWithPrevious(text)) return;
          const draft = state.draft;
          if (draft?.speaker) updateDraft({speaker: null});
          else if (draft?.blankBefore) updateDraft({blankBefore: false});
          return;
        }
        // The join writes this text itself: keep the pending commit from writing it again.
        const before = committed.current;
        committed.current = text;
        clearTimeout(timer.current);
        if (joinWithPrevious(index, sub, text)) {
          handled();
          return;
        }
        committed.current = before;
        timer.current = setTimeout(() => commit(false), 450);
        return;
      }
    }
    if ((event.key === "ArrowUp" || event.key === "ArrowDown") && plain) {
      const up = event.key === "ArrowUp";
      if (up ? !onFirstLine(element) : !onLastLine(element)) return;
      handled();
      cross(up);
      return;
    }
    if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && plain && collapsed) {
      const left = event.key === "ArrowLeft";
      if (left ? element.selectionStart !== 0 : element.selectionEnd !== text.length) return;
      handled();
      cross(left);
      return;
    }
    // A line's fields in Tab order: who speaks, the expression, the text. The
    // text is the last: Tab goes on to the next line, Shift+Tab back to the
    // expression (a registered character's line) or the speaker.
    if (event.key === "Tab" && !mod && !event.altKey) {
      handled();
      if (event.shiftKey) previousField();
      else if (mode === "draft") {
        if (text.trim().length > 0 && !text.startsWith("/")) commitDraft("next");
      } else {
        commit(true);
        editAdjacent(1, {index, sub}, "start");
      }
    }
  };

  /** Shift+Tab from the text: the expression of a character's line, else who speaks it. */
  const previousField = () => {
    if (mode === "draft") {
      const draft = useEditor.getState().draft;
      if (!draft) return;
      if (draft.speaker && !draft.within && isCharacterSpeaker(draft.speaker) && openLineExtras("expression")) return;
      if (!draft.within) openSpeakerPicker("draft");
      return;
    }
    commit(false);
    const who = lineSpeaker(index, sub);
    const block = doc?.model.blocks[index];
    if (who?.form === "dialogue" && isCharacterSpeaker(who.speaker)) openLineExtras("expression", {index, sub});
    else if (block?.kind === "dialogue" || block?.kind === "speaker") openSpeakerPicker("block", index);
    else {
      // Narration has no field before its text: Shift+Tab leaves it, back to the line above.
      commit(true);
      editAdjacent(-1, {index, sub}, "end");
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

  /** Opens the list a trigger asks for, searching `query`; true when it did (the text is then set here). */
  const openTrigger = (trigger: LineTrigger | null, query = ""): boolean => {
    if (!trigger) return false;
    const text = `${trigger}${query}`;
    if (mode === "block") {
      replaceWithDraft(text);
      if (trigger === "@") useEditor.setState({speakerMenu: "draft", speakerActive: 0});
      return true;
    }
    if (trigger === "@") useEditor.setState({speakerMenu: "draft", speakerActive: 0});
    setText(text, [text.length, text.length]);
    return true;
  };

  const showToolbar = (focused || toolbarHold) && selection[0] !== selection[1];
  const recent = useMemo(() => (focused ? speakersNear().slice(0, 5) : []), [focused]);
  const speakerMenu = useEditor((state) => (mode === "draft" ? state.speakerMenu : null));
  const commandMenu = useEditor((state) => mode === "draft" && state.menuOpen);
  const draftSpeaker = useEditor((state) => (mode === "draft" ? state.draft?.speaker ?? null : null));
  const speakerOpen = speakerMenu !== null && speakerQuery(local) !== null;
  const trigger = speakerOpen ? "speaker" : commandMenu && local.startsWith("/") ? "command" : null;
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const storyLang = useStoryLang();
  const uiLocale = useLocale((state) => state.locale);

  return (
    <div ref={setHost} lang={storyLang} className={cn("relative min-w-0", className)}>
      <div aria-hidden className={cn(proseClass, "pointer-events-none min-h-[calc(var(--story-leading,1.75)*1em)] text-foreground")}>
        {local.length === 0 && placeholder ? (
          <span lang={uiLocale} className="text-faint-foreground">{placeholder}</span>
        ) : trigger ? (
          <TriggerOverlay text={local} kind={trigger} />
        ) : (
          <MarkupOverlay text={local} />
        )}
      </div>
      <textarea
        ref={area}
        value={local}
        rows={1}
        spellCheck={false}
        data-line-editor=""
        data-tour="story-line"
        onChange={(event) => {
          // An input method's "＠" or "／" (or "@", "/") on an empty line opens its list, like the key does.
          const composing = (event.nativeEvent as InputEvent).isComposing === true;
          if (openTrigger(typedTrigger(localRef.current, event.target.value, composing))) return;
          // "/" typed again after the "/" the + button typed: one "/" (lib/story/line-triggers.ts).
          const collapsed = mode === "draft" && !composing && composeFrom.current === null
            ? collapseTrigger(localRef.current, event.target.value, event.target.selectionStart) : null;
          if (collapsed) {
            setText(collapsed.text, [collapsed.caret, collapsed.caret]);
            setSelection([collapsed.caret, collapsed.caret]);
            return;
          }
          lastSelection.current = [event.target.selectionStart, event.target.selectionEnd];
          setText(event.target.value);
          setSelection([event.target.selectionStart, event.target.selectionEnd]);
        }}
        onCompositionStart={(event) => {
          // An input method types at the caret: never inside a mark, never over half of one.
          const element = event.currentTarget;
          const [start, end] = compositionStart(element.value, element.selectionStart, element.selectionEnd);
          if (start !== element.selectionStart || end !== element.selectionEnd) element.setSelectionRange(start, end);
          composeFrom.current = localRef.current;
        }}
        onCompositionEnd={(event) => {
          // Chrome sends the committed text's input before compositionend: look again now. A line
          // that was empty before the composition and now starts with ＠ or ／ opens that list, the
          // rest of the composition ("＠小") as its search (lib/story/line-triggers.ts).
          const value = event.currentTarget.value;
          const before = composeFrom.current ?? (value === localRef.current ? "" : localRef.current);
          composeFrom.current = null;
          const found = composedTrigger(before, value);
          if (!found) {
            // ／ composed after the "/" the + button typed: one trigger.
            const collapsed = mode === "draft" ? collapseTrigger(before, value, event.currentTarget.selectionStart) : null;
            if (collapsed) setText(collapsed.text, [collapsed.caret, collapsed.caret]);
            return;
          }
          localRef.current = "";
          setLocal("");
          openTrigger(found.trigger, found.query);
        }}
        onKeyDown={handleKey}
        onFocus={() => setFocused(true)}
        onBlur={handleBlur}
        onSelect={rememberSelection}
        onPaste={handlePaste}
        className={cn(proseClass, "absolute inset-0 resize-none overflow-hidden bg-transparent text-transparent caret-foreground outline-none selection:bg-blue/35")}
      />
      {showToolbar && (
        <MarkupToolbar
          anchor={area.current}
          current={selectionStyle(local, selection[0], selection[1])}
          onStyle={style}
          onToggle={toggle}
          onWrap={wrap}
          onWrapWith={wrapWith}
          row={mode === "draft" ? rowOf() : index}
          onInsert={insert}
          onHold={setToolbarHold}
          onDone={() => {
            setToolbarHold(false);
            requestAnimationFrame(() => area.current?.focus({preventScroll: true}));
          }}
        />
      )}
      {valuePanel && (
        <FloatingPanel
          anchor={area.current}
          onClose={() => {
            setValuePanel(false);
            setToolbarHold(false);
            requestAnimationFrame(() => area.current?.focus({preventScroll: true}));
          }}
        >
          <ValueForm
            row={mode === "draft" ? rowOf() : index}
            onInsert={(mark, created) => {
              setValuePanel(false);
              setToolbarHold(false);
              placeMark((text, caret) => insertMark(text, caret, mark), created);
            }}
          />
        </FloatingPanel>
      )}
      {speakerOpen && (
        <SpeakerMenu anchor={host} query={speakerQuery(local) ?? ""} purpose={speakerMenu} current={draftSpeaker} onChoose={pickSpeaker} />
      )}
      {focused && recent.length > 0 && !trigger && !(mode === "draft" && useEditor.getState().draft?.option) && (
        // In its own space under the line (never drawn over the next row), with the names the author sees.
        <p className="pointer-events-none mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 pb-0.5 text-meta text-faint-foreground">
          {recent.map((name, at) => <RecentKey key={name} name={name} number={at + 1} />)}
          <span><kbd className="font-mono">Alt+0</kbd> {t("block.narration")}</span>
          {(mode === "block" ? lineSpeaker(index, sub) !== null : draftSpeaker !== null) && (
            <span><kbd className="font-mono">Alt+E</kbd> {t("inspector.expression")} · <kbd className="font-mono">Alt+A</kbd> {t("inspector.act")}</span>
          )}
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

/** A panel under the line being written (the value picker), closed by Escape or a click outside it. */
function FloatingPanel({anchor, onClose, children}: {anchor: HTMLElement | null; onClose(): void; children: React.ReactNode}) {
  const panel = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    if (anchor) setRect(anchor.getBoundingClientRect());
  }, [anchor]);
  // Placed by its real height: under the line when it fits, else right above it.
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setHeight(element.offsetHeight));
    observer.observe(element);
    setHeight(element.offsetHeight);
    return () => observer.disconnect();
  }, [rect]);
  useEffect(() => {
    const down = (event: MouseEvent) => {
      // A popover opened from the panel ("新增變數") is part of it.
      if (event.target instanceof Element && event.target.closest("[data-floating-child]")) return;
      if (panel.current && !panel.current.contains(event.target as Node)) onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("mousedown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("mousedown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [onClose]);
  if (!rect) return null;
  const below = rect.bottom + 6;
  const top = below + height + 8 > window.innerHeight ? Math.max(8, rect.top - height - 6) : below;
  return createPortal(
    <div
      ref={panel}
      data-story-keep=""
      className="glass-strong fixed z-50 rounded-lg border border-white/10 p-1.5"
      style={{left: Math.max(8, Math.min(rect.left, window.innerWidth - 310)), top}}
    >
      {children}
    </div>,
    document.body,
  );
}

function MarkupToolbar({anchor, current, row, onStyle, onToggle, onWrap, onWrapWith, onInsert, onHold, onDone}: {
  anchor: HTMLElement | null;
  /** The selection's style (tags wrapping exactly it), shown as pressed buttons. */
  current: TextStyle;
  /** Where the line is (what its conditions can read). */
  row: number;
  onStyle(key: StyleKey, value: string | boolean | undefined): void;
  onToggle(key: "b" | "i" | "u" | "s" | "nowait"): void;
  onWrap(open: string, close: string): void;
  onWrapWith(make: (text: string, start: number, end: number) => {text: string; start: number; end: number} | null, created?: NewVariableSpec): void;
  onInsert(text: string): void;
  onHold(hold: boolean): void;
  onDone(): void;
}) {
  const t = useT(story);
  const characters = useProject((state) => state.characters);
  const swatches = useMemo(() => [...new Set(characters.map((character) => nameColorOf(character.doc)).filter((color): color is string => !!color))], [characters]);
  const [color, setColor] = useState(current.color ?? "#E8B4C8");
  const [reading, setReading] = useState("");
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const act = (action: () => void) => () => {
    action();
    setOpenMenu(null);
    onDone();
  };
  const [rect, setRect] = useState<DOMRect | null>(null);
  const bar = useRef<HTMLDivElement>(null);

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
      ref={bar}
      data-story-keep=""
      className="glass-strong fixed z-50 flex items-center gap-0.5 rounded-lg p-0.5"
      // At the line's start, and never past the window's right edge (a narrow window, a line far right).
      style={{left: Math.max(8, Math.min(rect.left, window.innerWidth - (bar.current?.offsetWidth ?? 0) - 8)), top}}
      onMouseDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
      }}
    >
      <ToolbarButton icon={Bold} label={`${t("markup.bold")} (Ctrl+B)`} active={!!current.b} onClick={() => onToggle("b")} />
      <ToolbarButton icon={Italic} label={`${t("markup.italic")} (Ctrl+I)`} active={!!current.i} onClick={() => onToggle("i")} />
      <ToolbarButton icon={Underline} label={`${t("markup.underline")} (Ctrl+U)`} active={!!current.u} onClick={() => onToggle("u")} />
      <ToolbarButton icon={Strikethrough} label={t("markup.strike")} active={!!current.s} onClick={() => onToggle("s")} />
      {popover("link",
        <button type="button" title={t("markup.link")} aria-label={t("markup.link")} className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">
          <Link2 className="size-3.5" strokeWidth={1.75} />
        </button>,
        <LinkForm onApply={(target) => act(() => onWrapWith((text, start, end) => wrapLink(text, start, end, target)))()} />,
      )}
      {popover("condition",
        <button type="button" title={t("markup.condition")} aria-label={t("markup.condition")} className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">
          <GitBranch className="size-3.5" strokeWidth={1.75} />
        </button>,
        <ConditionForm row={row} onApply={(condition, otherwise, created) => act(() => onWrapWith((text, start, end) => wrapCondition(text, start, end, condition, otherwise), created))()} />,
      )}
      {popover("size",
        <button type="button" title={t("markup.size")} className="flex h-7 items-center gap-1 rounded-md px-1.5 text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">
          <Type className="size-3.5" strokeWidth={1.75} />
        </button>,
        <div className="w-24">{sizes.map((size) => option(size, () => onStyle("size", size)))}</div>,
      )}
      {popover("color",
        <button type="button" title={t("markup.color")} className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">
          <Palette className="size-3.5" strokeWidth={1.75} />
        </button>,
        <div className="space-y-2 p-1.5">
          <ColorPicker value={color} onChange={setColor} swatches={swatches} />
          <button
            type="button"
            onClick={act(() => onStyle("color", color))}
            className="h-7 w-full rounded-md bg-primary text-sm font-medium text-primary-foreground"
          >
            {t("markup.apply")}
          </button>
        </div>,
      )}
      {popover("ruby",
        <button type="button" title={t("markup.ruby")} className="flex h-7 items-center rounded-md px-1.5 text-sm text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">
          <ruby>字<rt className="text-meta">じ</rt></ruby>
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
            className="field h-7 min-w-0 flex-1 rounded-md px-2 text-sm outline-none"
          />
          <button type="submit" className="h-7 rounded-md bg-primary px-2 text-sm font-medium text-primary-foreground">{t("markup.apply")}</button>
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
        <div className="w-24">{speeds.map((speed) => option(speed, () => onStyle("speed", speed)))}</div>,
      )}
      <ToolbarButton icon={Zap} label={t("markup.nowait")} active={!!current.nowait} onClick={() => onToggle("nowait")} />
    </div>,
    document.body,
  );
}

/** Flushes and closes any in-place editor (for actions started outside the editor). */
export function finishEditing() {
  flushEdits();
}

/** "Alt+1 白音": a recent speaker's key, with the name the author sees (not the script alias). */
function RecentKey({name, number}: {name: string; number: number}) {
  const look = useSpeakerLook(name);
  return <span><kbd className="font-mono">Alt+{number}</kbd> {look.label || unquote(name)}</span>;
}
