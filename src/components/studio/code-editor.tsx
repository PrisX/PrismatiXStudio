import {useEffect, useRef} from "react";
import {basicSetup} from "codemirror";
import {Compartment, EditorState, type Extension} from "@codemirror/state";
import {EditorView, keymap, placeholder as placeholderExtension} from "@codemirror/view";
import {indentWithTab} from "@codemirror/commands";
import {HighlightStyle, syntaxHighlighting} from "@codemirror/language";
import {json, jsonParseLinter} from "@codemirror/lang-json";
import {javascript} from "@codemirror/lang-javascript";
import {markdown} from "@codemirror/lang-markdown";
import {linter, lintGutter, setDiagnostics, type Diagnostic as LintDiagnostic} from "@codemirror/lint";
import type {CompletionSource} from "@codemirror/autocomplete";
import {tags} from "@lezer/highlight";
import {cn} from "@/lib/utils";

// A CodeMirror 6 editor dressed for the Studio's dark glass: recessed well,
// Geist Mono, blue selection. Shared by the Extensions and Project
// workspaces for manifests, scripts, macro bodies, JSON and Markdown.

export type CodeLanguage = "json" | "javascript" | "typescript" | "tsx" | "markdown" | "story" | "text";

/** A finding from outside the editor (a build or type check), shown inline. */
export interface EditorDiagnostic {
  /** 1-based. */
  line: number;
  /** 1-based; the whole line when omitted. */
  column?: number;
  endLine?: number;
  endColumn?: number;
  severity: "error" | "warning" | "info";
  message: string;
  source?: string;
}

/** The language a script file is edited in, by extension. */
export function scriptLanguage(path: string | null | undefined): CodeLanguage {
  return path && /\.(?:ts|mts|cts)$/iu.test(path) ? "typescript" : "javascript";
}

const theme = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "var(--text-sm)",
    color: "var(--foreground)",
    backgroundColor: "transparent",
  },
  ".cm-scroller": {
    fontFamily: "\"Geist Mono Variable\", \"Cascadia Mono\", \"SF Mono\", Consolas, var(--font-cjk), monospace",
    lineHeight: "1.6",
  },
  ".cm-content": {caretColor: "var(--blue)", padding: "8px 0"},
  "&.cm-focused": {outline: "none"},
  ".cm-cursor, .cm-dropCursor": {borderLeftColor: "var(--blue)", borderLeftWidth: "2px"},
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "rgb(82 168 255 / 0.28) !important",
  },
  ".cm-gutters": {
    backgroundColor: "transparent",
    color: "var(--faint-foreground)",
    border: "none",
    paddingRight: "4px",
  },
  ".cm-activeLineGutter": {backgroundColor: "transparent", color: "var(--muted-foreground)"},
  ".cm-activeLine": {backgroundColor: "oklch(1 0 0 / 0.025)"},
  ".cm-lineNumbers .cm-gutterElement": {minWidth: "2rem", fontVariantNumeric: "tabular-nums"},
  ".cm-foldPlaceholder": {backgroundColor: "oklch(1 0 0 / 0.08)", border: "none", color: "var(--muted-foreground)"},
  ".cm-tooltip": {
    backgroundColor: "var(--popover)",
    border: "1px solid var(--glass-border)",
    borderRadius: "8px",
    backdropFilter: "blur(24px)",
  },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {backgroundColor: "rgb(82 168 255 / 0.2)", color: "var(--foreground)"},
  ".cm-panels": {backgroundColor: "var(--glass-strong)", color: "var(--foreground)"},
  ".cm-panels.cm-panels-top": {borderBottom: "1px solid var(--border)"},
  ".cm-search input, .cm-search button": {fontSize: "var(--text-xs)"},
  ".cm-textfield": {backgroundColor: "var(--well)", border: "1px solid oklch(1 0 0 / 0.08)", borderRadius: "4px", color: "var(--foreground)"},
  ".cm-button": {backgroundImage: "none", backgroundColor: "oklch(1 0 0 / 0.07)", border: "none", borderRadius: "4px", color: "var(--foreground)"},
  ".cm-searchMatch": {backgroundColor: "oklch(0.83 0.13 80 / 0.25)"},
  ".cm-searchMatch.cm-searchMatch-selected": {backgroundColor: "rgb(82 168 255 / 0.4)"},
  ".cm-matchingBracket": {backgroundColor: "oklch(1 0 0 / 0.1) !important", outline: "none"},
  ".cm-lintRange-error": {backgroundImage: "none", textDecoration: "underline wavy var(--danger)"},
  ".cm-diagnostic-error": {borderLeftColor: "var(--danger)"},
  ".cm-lintRange-warning": {backgroundImage: "none", textDecoration: "underline wavy var(--warning)"},
  ".cm-diagnostic-warning": {borderLeftColor: "var(--warning)"},
  ".cm-diagnostic": {fontSize: "var(--text-xs)", padding: "4px 8px"},
  ".cm-placeholder": {color: "var(--faint-foreground)"},
  ".cm-flash-line": {backgroundColor: "rgb(82 168 255 / 0.18)"},
}, {dark: true});

const highlight = HighlightStyle.define([
  {tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword, tags.operatorKeyword], color: "oklch(0.77 0.11 300)"},
  {tag: [tags.string, tags.special(tags.string)], color: "oklch(0.8 0.12 165)"},
  {tag: [tags.number, tags.bool, tags.null, tags.atom], color: "oklch(0.84 0.12 80)"},
  {tag: [tags.propertyName], color: "oklch(0.79 0.1 230)"},
  {tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "oklch(0.86 0.08 250)"},
  {tag: [tags.comment, tags.lineComment, tags.blockComment], color: "var(--faint-foreground)", fontStyle: "italic"},
  {tag: [tags.heading], color: "var(--foreground)", fontWeight: "600"},
  {tag: [tags.link, tags.url], color: "var(--blue)"},
  {tag: [tags.emphasis], fontStyle: "italic"},
  {tag: [tags.strong], fontWeight: "600"},
  {tag: [tags.monospace], color: "oklch(0.8 0.12 165)"},
  {tag: [tags.punctuation, tags.bracket], color: "var(--muted-foreground)"},
  {tag: [tags.variableName, tags.definition(tags.variableName)], color: "var(--foreground)"},
  {tag: [tags.typeName, tags.className], color: "oklch(0.77 0.13 350)"},
  {tag: [tags.invalid], color: "var(--danger)"},
]);

function languageExtension(language: CodeLanguage, lint: boolean): Extension {
  switch (language) {
    case "json":
      return lint ? [json(), linter(jsonParseLinter(), {delay: 250}), lintGutter()] : json();
    case "javascript":
      return javascript();
    case "typescript":
      return javascript({typescript: true});
    case "tsx":
      return javascript({typescript: true, jsx: true});
    case "markdown":
      return [markdown(), EditorView.lineWrapping];
    case "story":
      return EditorView.lineWrapping;
    default:
      return [];
  }
}

export interface CodeEditorProps {
  value: string;
  onChange?(value: string): void;
  language?: CodeLanguage;
  readOnly?: boolean;
  /** Show JSON parse errors inline (json only). */
  lint?: boolean;
  placeholder?: string;
  /** Move the cursor to this 1-based line whenever `nonce` changes (and focus the editor unless `focus` is false). */
  goto?: {line: number; column?: number; nonce: number; focus?: boolean} | null;
  /** The 1-based line the cursor moved to, while the author works in the editor. */
  onCursorLine?(line: number): void;
  /** Wrap long lines (a narrow pane). */
  wrap?: boolean;
  className?: string;
  /** Hide line numbers and folding (small embedded editors). */
  minimal?: boolean;
  ariaLabel?: string;
  /** Findings to underline (with a gutter marker); positions follow `value`. */
  diagnostics?: readonly EditorDiagnostic[];
  /** More completions beside the language's own (the extension script API); fixed when the editor is created. */
  completions?: CompletionSource;
  /** Inserts `text` at the cursor (on a line of its own) whenever `nonce` changes. */
  insert?: {text: string; nonce: number} | null;
}

function lintDiagnostics(view: EditorView, diagnostics: readonly EditorDiagnostic[]): LintDiagnostic[] {
  const doc = view.state.doc;
  const at = (line: number, column: number | undefined, end: boolean) => {
    const target = doc.line(Math.max(1, Math.min(line, doc.lines)));
    if (column === undefined) return end ? target.to : target.from;
    return Math.min(target.to, target.from + Math.max(0, column - 1));
  };
  return diagnostics.map((item) => {
    const from = at(item.line, item.column, false);
    let to = at(item.endLine ?? item.line, item.endColumn ?? (item.column === undefined ? undefined : item.column + 1), true);
    if (to <= from) to = Math.min(doc.length, from + 1);
    return {from, to, severity: item.severity, message: item.message, ...(item.source ? {source: item.source} : {})};
  });
}

export function CodeEditor({value, onChange, language = "text", readOnly, lint, placeholder, goto, className, minimal, ariaLabel, diagnostics, onCursorLine, wrap, completions, insert}: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onCursorRef = useRef(onCursorLine);
  onCursorRef.current = onCursorLine;
  const languageSlot = useRef(new Compartment());
  const readOnlySlot = useRef(new Compartment());

  useEffect(() => {
    if (!host.current) return;
    const state = EditorState.create({
      doc: value,
      extensions: [
        minimal ? [] : basicSetup,
        minimal || wrap ? [EditorView.lineWrapping] : [],
        keymap.of([indentWithTab]),
        theme,
        syntaxHighlighting(highlight),
        languageSlot.current.of(languageExtension(language, lint ?? false)),
        readOnlySlot.current.of([EditorState.readOnly.of(readOnly ?? false), EditorView.editable.of(!readOnly)]),
        placeholder ? placeholderExtension(placeholder) : [],
        diagnostics ? lintGutter() : [],
        completions ? EditorState.languageData.of(() => [{autocomplete: completions}]) : [],
        EditorView.contentAttributes.of({"aria-label": ariaLabel ?? "Code", spellcheck: "false"}),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onChangeRef.current?.(update.state.doc.toString());
          // The author's own moves only (a click or a key), not a goto from outside.
          if (update.selectionSet && update.view.hasFocus && update.transactions.some((transaction) => transaction.isUserEvent("select") || transaction.isUserEvent("input") || transaction.isUserEvent("delete"))) {
            onCursorRef.current?.(update.state.doc.lineAt(update.state.selection.main.head).number);
          }
        }),
      ],
    });
    view.current = new EditorView({state, parent: host.current});
    return () => {
      view.current?.destroy();
      view.current = null;
    };
    // The editor is created once; later prop changes are applied below.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    view.current?.dispatch({effects: languageSlot.current.reconfigure(languageExtension(language, lint ?? false))});
  }, [language, lint]);

  useEffect(() => {
    view.current?.dispatch({effects: readOnlySlot.current.reconfigure([EditorState.readOnly.of(readOnly ?? false), EditorView.editable.of(!readOnly)])});
  }, [readOnly]);

  // Follow outside changes (another view, an external editor) without
  // disturbing the text the author is typing.
  useEffect(() => {
    const current = view.current;
    if (!current) return;
    const text = current.state.doc.toString();
    if (text === value) return;
    const head = Math.min(current.state.selection.main.head, value.length);
    current.dispatch({changes: {from: 0, to: text.length, insert: value}, selection: {anchor: head}});
  }, [value]);

  // Outside findings follow the text they were reported for; an edited file
  // keeps them until the next check.
  useEffect(() => {
    const current = view.current;
    if (!current || !diagnostics) return;
    current.dispatch(setDiagnostics(current.state, lintDiagnostics(current, diagnostics)));
  }, [diagnostics, value]);

  useEffect(() => {
    const current = view.current;
    if (!current || !goto) return;
    const lineNumber = Math.max(1, Math.min(goto.line, current.state.doc.lines));
    const line = current.state.doc.line(lineNumber);
    const position = Math.min(line.to, line.from + Math.max(0, (goto.column ?? 1) - 1));
    current.dispatch({selection: {anchor: position}, effects: EditorView.scrollIntoView(position, {y: "center"})});
    if (goto.focus !== false) current.focus();
  }, [goto?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const current = view.current;
    if (!current || !insert) return;
    const head = current.state.selection.main.head;
    const line = current.state.doc.lineAt(head);
    // On a line of its own: after the cursor's line, or in place of an empty one.
    const empty = line.text.trim() === "";
    const at = empty ? line.from : line.to;
    const text = empty ? insert.text : `\n${insert.text}`;
    current.dispatch({changes: {from: at, to: empty ? line.to : at, insert: text}, selection: {anchor: at + text.length},
      effects: EditorView.scrollIntoView(at, {y: "center"}), userEvent: "input"});
    current.focus();
  }, [insert?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={host} className={cn("selectable min-h-0 overflow-hidden", className)} />;
}

/** Where a JSON.parse error points, as 1-based line and column. */
export function jsonErrorLocation(text: string, error: unknown): {line: number; column: number; message: string} {
  const message = error instanceof Error ? error.message : String(error);
  const lineColumn = /line (\d+) column (\d+)/u.exec(message);
  if (lineColumn) return {line: Number(lineColumn[1]), column: Number(lineColumn[2]), message};
  const position = /position (\d+)/u.exec(message);
  if (position) {
    const offset = Number(position[1]);
    const before = text.slice(0, offset).split(/\r?\n/u);
    return {line: before.length, column: (before.at(-1)?.length ?? 0) + 1, message};
  }
  return {line: 1, column: 1, message};
}
