import * as React from "react";
import {basicSetup} from "codemirror";
import {EditorState} from "@codemirror/state";
import {EditorView, keymap} from "@codemirror/view";
import {indentWithTab} from "@codemirror/commands";
import {cpp} from "@codemirror/lang-cpp";
import {json} from "@codemirror/lang-json";
import {HighlightStyle, syntaxHighlighting} from "@codemirror/language";
import {tags} from "@lezer/highlight";

// A CodeMirror 6 editor in the Studio's dark glass style, for HLSL (through
// the C/C++ grammar, which covers its syntax) and JSON.

const theme = EditorView.theme({
  "&": {height: "100%", fontSize: "var(--text-sm)", backgroundColor: "transparent", color: "var(--foreground)"},
  ".cm-scroller": {fontFamily: "var(--font-mono)", lineHeight: "1.6"},
  ".cm-content": {caretColor: "var(--blue)", padding: "8px 0"},
  ".cm-gutters": {backgroundColor: "transparent", color: "var(--faint-foreground)", border: "none"},
  ".cm-activeLineGutter": {backgroundColor: "transparent", color: "var(--muted-foreground)"},
  ".cm-activeLine": {backgroundColor: "oklch(1 0 0 / 0.03)"},
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": {backgroundColor: "rgb(82 168 255 / 0.25) !important"},
  ".cm-cursor": {borderLeftColor: "var(--blue)"},
  ".cm-matchingBracket": {backgroundColor: "oklch(1 0 0 / 0.08)", outline: "none"},
  ".cm-tooltip": {backgroundColor: "var(--popover)", border: "1px solid oklch(1 0 0 / 0.1)", borderRadius: "6px"},
  ".cm-foldPlaceholder": {backgroundColor: "oklch(1 0 0 / 0.08)", border: "none", color: "var(--muted-foreground)"},
  ".cm-panels": {backgroundColor: "var(--popover)", color: "var(--foreground)"},
}, {dark: true});

const highlight = HighlightStyle.define([
  {tag: [tags.keyword, tags.modifier, tags.controlKeyword], color: "var(--cat-system)"},
  {tag: [tags.typeName, tags.standard(tags.typeName)], color: "var(--cat-stage)"},
  {tag: [tags.number, tags.bool], color: "var(--cat-flow)"},
  {tag: [tags.string, tags.special(tags.string)], color: "var(--cat-audio)"},
  {tag: [tags.comment, tags.lineComment, tags.blockComment], color: "var(--faint-foreground)", fontStyle: "italic"},
  {tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "var(--cat-effect)"},
  {tag: [tags.propertyName], color: "var(--cat-stage)"},
  {tag: [tags.operator, tags.punctuation], color: "var(--muted-foreground)"},
  {tag: [tags.processingInstruction, tags.macroName], color: "var(--cat-flow)"},
]);

export function CodeEditor({value, onChange, language, className}: {
  value: string;
  onChange(value: string): void;
  language: "hlsl" | "json";
  className?: string;
}) {
  const host = React.useRef<HTMLDivElement>(null);
  const view = React.useRef<EditorView | null>(null);
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;

  React.useEffect(() => {
    if (!host.current) return;
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          keymap.of([indentWithTab]),
          language === "hlsl" ? cpp() : json(),
          theme,
          syntaxHighlighting(highlight),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onChangeRef.current(update.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, [language]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const current = editor.state.doc.toString();
    if (current !== value) editor.dispatch({changes: {from: 0, to: current.length, insert: value}});
  }, [value]);

  return <div ref={host} className={className} />;
}
