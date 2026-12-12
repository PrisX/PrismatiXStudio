import {useEffect, useRef, useState} from "react";
import {useStoryLang} from "./story-lang";
import {Annotation, EditorState} from "@codemirror/state";
import {
  EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers,
} from "@codemirror/view";
import {defaultKeymap, history, historyKeymap} from "@codemirror/commands";
import {bracketMatching, foldGutter, foldKeymap, foldService, indentOnInput, indentService} from "@codemirror/language";
import type {Text} from "@codemirror/state";
import {parseStoryText} from "@/lib/story/parse";
import {choiceStructure} from "@/lib/story/flat";
import {formatStory, setStoryTextFocused, storyEditedHere, storyIndentationAfter} from "@/lib/story/format";
import {restoreEndings} from "@/lib/story/line-endings";
import {getPref} from "@/lib/prefs";
import type {StoryDocumentModel} from "@/lib/story/model";
import {highlightSelectionMatches, openSearchPanel, search, searchKeymap} from "@codemirror/search";
import {lintGutter, setDiagnostics, type Diagnostic as LintDiagnostic} from "@codemirror/lint";
import {useFileDiagnostics} from "@/lib/project/diagnostics";
import {diagnosticHeadline, diagnosticHint} from "@/components/studio/diagnostic-text";
import {useStoryCursor} from "@/lib/story/cursor";
import {blockAtLine} from "@/lib/story/editor-ops";
import {doc, registerFlush, rememberSourcePlace, storedLine, useEditor, writeText} from "./controller";
import {setSourceSearch} from "./find-state";
import {setSourceSelectionLines} from "./source-selection";
import {breakpointGutter, setDebugMarks, type DotKind} from "./source-breakpoints";
import {breakpointKey, toggleBreakpoint, useStoryDebug, type DebugState} from "@/lib/debug/store";
import {breakpointLook, ConditionEditor, storyRel, type DebugKey} from "@/components/debug/breakpoints";
import {debug as debugMessages} from "@/lib/i18n/messages/debug";
import {Popover, PopoverAnchor, PopoverContent} from "@/components/ui/popover";
import {pxstoryHighlight, pxstoryLanguage, studioTheme} from "./pxstory-language";
import {autocompletion, type CompletionContext, type CompletionResult} from "@codemirror/autocomplete";
import {t as translate, type Translate} from "@/lib/i18n";
import {commandLabel, paramLabel, story, valueLabel, type StoryKey} from "@/lib/i18n/messages/story";
import {storyCompletionsAt} from "@/lib/story/source-complete";

const storyWords: Translate<StoryKey> = (key, values) => translate(story, key, values);

/** Commands, their arguments and values while typing, each with its words in the interface language. */
function storyCompletions(context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos);
  const before = line.text.slice(0, context.pos - line.from);
  const found = storyCompletionsAt(before, {
    command: (name) => commandLabel(storyWords, name),
    param: (name, command) => paramLabel(storyWords, name, command),
    value: (value, command, param) => valueLabel(storyWords, value, command, param),
  });
  if (!found) return null;
  // Only while typing a word, or right after "[" / "=" / a space in a command; never in prose.
  if (!context.explicit && found.from === before.length && !/[[=\s]$/u.test(before)) return null;
  return {
    from: line.from + found.from,
    options: found.options.map((option, rank) => ({
      label: option.label, apply: option.apply, detail: option.detail !== option.label ? option.detail : undefined,
      type: option.type === "command" ? "keyword" : option.type === "argument" ? "property" : "enum", boost: -rank / 1000,
    })),
    validFor: /^[\w.-]*$/u,
  };
}

// Source mode: the same document as plain text in CodeMirror, highlighted as
// .pxstory, with the project's diagnostics for this file as lint marks.

const external = Annotation.define<boolean>();

/** The last mode-switch or "go to line" request applied: one is applied once, never again by a later editor. */
let appliedReveal = 0;

/** The file's byte order mark, if it has one (the SDK reads past it; line 1 starts after it). */
const bomOf = (text: string) => (text.startsWith("﻿") ? "﻿" : "");

/** Lays the editor's text out as `prismatix format` does (only lines whose leading whitespace changes are touched). */
function layOut(editor: EditorView): boolean {
  const text = editor.state.doc.toString();
  const formatted = formatStory(text);
  if (formatted === text) return false;
  // CodeMirror's text always uses "\n" between lines.
  const before = text.split("\n");
  const after = formatted.split("\n");
  const changes: {from: number; to: number; insert: string}[] = [];
  let offset = 0;
  for (let at = 0; at < before.length; at += 1) {
    const line = before[at]!;
    const next = after[at] ?? line;
    if (line !== next) {
      const old = /^[ \t　]*/u.exec(line)![0].length;
      const fresh = /^[ \t　]*/u.exec(next)![0];
      changes.push({from: offset, to: offset + old, insert: fresh});
    }
    offset += line.length + 1;
  }
  editor.dispatch({changes});
  return true;
}

/** The 排版 command: lays the open text out (one undo step in the text editor). */
let formatOpen: (() => boolean) | null = null;
export function formatOpenStory(): boolean {
  return formatOpen?.() ?? false;
}

// Rows of the text in the editor, for folding (read once per version of the text).
const parsedTexts = new WeakMap<Text, {model: StoryDocumentModel; starts: number[]}>();
function parsedOf(text: Text): {model: StoryDocumentModel; starts: number[]} {
  let parsed = parsedTexts.get(text);
  if (!parsed) {
    const model = parseStoryText(text.toString());
    const starts: number[] = [];
    let line = 1;
    for (const block of model.blocks) {
      starts.push(line);
      line += block.lines.length;
    }
    parsed = {model, starts};
    parsedTexts.set(text, parsed);
  }
  return parsed;
}

/** Enter takes the indentation `prismatix format` gives the next line: under an option, its lines' depth. */
const storyIndent = indentService.of((context, pos) => {
  const line = context.state.doc.lineAt(pos);
  const before = pos > line.from ? line.number - 1 : line.number - 2;
  if (before < 0) return 0;
  return storyIndentationAfter(context.state.doc.toString(), before).length;
});

/** A choice folds from its [choice] line to [endchoice]; an option folds its lines. */
const storyFolding = foldService.of((state, from) => {
  const {model, starts} = parsedOf(state.doc);
  const number = state.doc.lineAt(from).number;
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle]! <= number) low = middle;
    else high = middle - 1;
  }
  const row = low;
  const block = model.blocks[row];
  if (!block || starts[row] !== number || (block.kind !== "choiceHead" && block.kind !== "option")) return null;
  const structure = choiceStructure(model.blocks);
  const end = block.kind === "choiceHead" ? (structure.end.get(row) ?? row) - 1 : (structure.bodyEnd.get(row) ?? row + 1) - 1;
  let lastRow = Math.min(end, model.blocks.length - 1);
  while (lastRow > row && model.blocks[lastRow]!.kind === "blank") lastRow -= 1;
  if (lastRow <= row) return null;
  const lastLine = starts[lastRow]! + model.blocks[lastRow]!.lines.length - 1;
  if (lastLine <= number || lastLine > state.doc.lines) return null;
  return {from: state.doc.line(number).to, to: state.doc.line(lastLine).to};
});

export function SourceEditor({path, text, sceneId}: {path: string; text: string; sceneId: string | null}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const written = useRef(text);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const placeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const diagnostics = useFileDiagnostics(path);
  const reveal = useEditor((state) => state.sourceReveal);
  const lang = useStoryLang();
  /** A right-click on the breakpoint gutter: the condition popover, where it was clicked. */
  const [condition, setCondition] = useState<{line: number; x: number; y: number} | null>(null);

  useEffect(() => {
    if (!host.current) return;
    // CodeMirror joins lines with a line feed: the file's own endings go back on, and nothing is written unless the author changed the text.
    const flush = (value: string) => {
      clearTimeout(timer.current);
      // The byte order mark is the file's, not text: kept out of the editor and put back first.
      const next = restoreEndings(written.current, bomOf(written.current) + value);
      if (next === written.current) return;
      written.current = next;
      writeText(next, "source");
    };
    const instance = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: text.slice(bomOf(text).length),
        extensions: [
          ...(lang ? [EditorView.contentAttributes.of({lang})] : []),
          breakpointGutter({
            toggle: (line) => toggleBreakpoint(storyRel(path), line),
            condition: (line, x, y) => setCondition({line, x, y}),
          }),
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          history(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          search({top: true}),
          lintGutter(),
          foldGutter(),
          storyIndent,
          storyFolding,
          pxstoryLanguage,
          pxstoryHighlight,
          autocompletion({override: [storyCompletions], icons: false}),
          studioTheme,
          EditorView.lineWrapping,
          keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, ...foldKeymap]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((transaction) => transaction.annotation(external))) {
              const value = update.state.doc.toString();
              clearTimeout(timer.current);
              timer.current = setTimeout(() => flush(value), 250);
            }
            if (update.selectionSet || update.docChanged) {
              const line = update.state.doc.lineAt(update.state.selection.main.head).number;
              const {from, to} = update.state.selection.main;
              const last = update.state.doc.lineAt(to);
              // A selection that ends at the start of a line does not take that line.
              setSourceSelectionLines([update.state.doc.lineAt(from).number, to > from && last.from === to ? last.number - 1 : last.number]);
              useStoryCursor.getState().set(sceneId, sceneId ? line : null);
              // Story reopens at this line (in either mode).
              clearTimeout(placeTimer.current);
              placeTimer.current = setTimeout(() => rememberSourcePlace(path, line, line - 3), 400);
              if (doc) {
                const index = blockAtLine(doc.starts, line - 1);
                if (index >= 0 && useEditor.getState().focus !== index) useEditor.setState({focus: index, anchor: index});
              }
            }
          }),
          EditorView.domEventHandlers({
            focus: () => {
              setStoryTextFocused(path, true);
              return false;
            },
            blur: (_, editor) => {
              // Format on save lays the text out now that nobody is typing in it.
              setStoryTextFocused(path, false);
              if (getPref("formatOnSave") !== false && storyEditedHere(path)) layOut(editor);
              flush(editor.state.doc.toString());
              return false;
            },
          }),
        ],
      }),
    });
    view.current = instance;
    // Opened without a request for a line (the Studio reopened, another scene): where the author left this one.
    const pending = useEditor.getState().sourceReveal;
    if (!pending || pending.nonce === appliedReveal) {
      const saved = storedLine(path);
      if (saved !== null) {
        const line = instance.state.doc.line(Math.max(1, Math.min(saved, instance.state.doc.lines)));
        instance.dispatch({selection: {anchor: line.from}, effects: EditorView.scrollIntoView(line.from, {y: "center"})});
      }
    }
    formatOpen = () => {
      const changed = layOut(instance);
      flush(instance.state.doc.toString());
      return changed;
    };
    // Typing waits 250 ms before it reaches the store; saves and disk changes flush it first.
    const unregisterFlush = registerFlush(() => flush(instance.state.doc.toString()));
    setSourceSearch(() => {
      instance.focus();
      openSearchPanel(instance);
    });
    return () => {
      clearTimeout(placeTimer.current);
      formatOpen = null;
      setStoryTextFocused(path, false);
      unregisterFlush();
      flush(instance.state.doc.toString());
      setSourceSearch(null);
      setSourceSelectionLines(null);
      instance.destroy();
      view.current = null;
    };
    // The view is created once per file; later text arrives through the sync below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // Changes from elsewhere (undo in block mode, other views, the disk).
  useEffect(() => {
    const instance = view.current;
    if (!instance) return;
    const current = instance.state.doc.toString();
    if (text === written.current) return;
    written.current = text;
    const shown = text.slice(bomOf(text).length);
    if (shown === current) return;
    let start = 0;
    while (start < current.length && start < shown.length && current[start] === shown[start]) start += 1;
    let endCurrent = current.length;
    let endText = shown.length;
    while (endCurrent > start && endText > start && current[endCurrent - 1] === shown[endText - 1]) {
      endCurrent -= 1;
      endText -= 1;
    }
    instance.dispatch({changes: {from: start, to: endCurrent, insert: shown.slice(start, endText)}, annotations: external.of(true)});
  }, [text]);

  useEffect(() => {
    const instance = view.current;
    if (!instance) return;
    const lower = path.toLowerCase();
    const lint: LintDiagnostic[] = [];
    for (const diagnostic of diagnostics) {
      if (diagnostic.file?.toLowerCase() !== lower || !diagnostic.line) continue;
      if (diagnostic.line > instance.state.doc.lines) continue;
      const line = instance.state.doc.line(diagnostic.line);
      const from = Math.min(line.to, line.from + Math.max(0, (diagnostic.column ?? 1) - 1));
      lint.push({
        from, to: line.to > from ? line.to : from,
        severity: diagnostic.severity === "error" ? "error" : "warning",
        message: `${diagnostic.code ? `${diagnostic.code} ` : ""}${diagnosticHeadline(diagnostic)}${diagnosticHint(diagnostic) ? `\n${diagnosticHint(diagnostic)}` : ""}`,
      });
    }
    instance.dispatch(setDiagnostics(instance.state, lint));
  }, [diagnostics, path, text]);

  // The Story debugger's marks for this file: breakpoints and the line it is paused at.
  useEffect(() => {
    const file = storyRel(path);
    const marksOf = (state: DebugState) => {
      const breakpoints = new Map<number, {kind: DotKind; title: string}>();
      const t: Translate<DebugKey> = (key, values) => translate(debugMessages, key, values);
      for (const point of state.breakpoints) {
        if (point.file !== file) continue;
        breakpoints.set(point.line, breakpointLook(point, point.line, state.verified[breakpointKey(file, point.line)], t));
      }
      const frame = state.stopped?.event.frames[0];
      return {breakpoints, stopped: frame && frame.file === file ? frame.line : null};
    };
    const apply = (state: DebugState) => view.current?.dispatch({effects: setDebugMarks.of(marksOf(state))});
    apply(useStoryDebug.getState());
    return useStoryDebug.subscribe((state, previous) => {
      if (state.breakpoints !== previous.breakpoints || state.verified !== previous.verified || state.stopped !== previous.stopped) apply(state);
    });
  }, [path]);

  useEffect(() => {
    const instance = view.current;
    if (!instance || !reveal || reveal.nonce === appliedReveal) return;
    appliedReveal = reveal.nonce;
    const number = Math.max(1, Math.min(reveal.line, instance.state.doc.lines));
    const line = instance.state.doc.line(number);
    instance.dispatch({selection: {anchor: line.from}, effects: EditorView.scrollIntoView(line.from, {y: "center"})});
    instance.focus();
  }, [reveal]);

  return (
    <>
      <div ref={host} data-tour="story-editor" className="min-h-0 flex-1 overflow-hidden" />
      <Popover open={condition !== null} onOpenChange={(open) => !open && setCondition(null)}>
        <PopoverAnchor asChild>
          <span aria-hidden className="pointer-events-none fixed size-0" style={{left: condition?.x ?? 0, top: condition?.y ?? 0}} />
        </PopoverAnchor>
        <PopoverContent side="right" align="start" className="w-72 p-3" onOpenAutoFocus={(event) => event.preventDefault()}>
          {condition && <ConditionEditor file={storyRel(path)} line={condition.line} onDone={() => setCondition(null)} />}
        </PopoverContent>
      </Popover>
    </>
  );
}
