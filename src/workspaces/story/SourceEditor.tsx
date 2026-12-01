import {useEffect, useRef} from "react";
import {Annotation, EditorState} from "@codemirror/state";
import {
  EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers,
} from "@codemirror/view";
import {defaultKeymap, history, historyKeymap} from "@codemirror/commands";
import {bracketMatching, indentOnInput} from "@codemirror/language";
import {highlightSelectionMatches, openSearchPanel, search, searchKeymap} from "@codemirror/search";
import {lintGutter, setDiagnostics, type Diagnostic as LintDiagnostic} from "@codemirror/lint";
import {useFileDiagnostics} from "@/lib/project/diagnostics";
import {diagnosticHeadline, diagnosticHint} from "@/components/studio/diagnostic-text";
import {useStoryCursor} from "@/lib/story/cursor";
import {blockAtLine} from "@/lib/story/editor-ops";
import {doc, registerFlush, useEditor, writeText} from "./controller";
import {setSourceSearch} from "./find-state";
import {pxstoryHighlight, pxstoryLanguage, studioTheme} from "./pxstory-language";

// Source mode: the same document as plain text in CodeMirror, highlighted as
// .pxstory, with the project's diagnostics for this file as lint marks.

const external = Annotation.define<boolean>();

export function SourceEditor({path, text, sceneId}: {path: string; text: string; sceneId: string | null}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const written = useRef(text);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const diagnostics = useFileDiagnostics(path);
  const reveal = useEditor((state) => state.sourceReveal);

  useEffect(() => {
    if (!host.current) return;
    const flush = (value: string) => {
      clearTimeout(timer.current);
      if (value === written.current) return;
      written.current = value;
      writeText(value, "source");
    };
    const instance = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: text,
        extensions: [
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
          pxstoryLanguage,
          pxstoryHighlight,
          studioTheme,
          EditorView.lineWrapping,
          keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((transaction) => transaction.annotation(external))) {
              const value = update.state.doc.toString();
              clearTimeout(timer.current);
              timer.current = setTimeout(() => flush(value), 250);
            }
            if (update.selectionSet || update.docChanged) {
              const line = update.state.doc.lineAt(update.state.selection.main.head).number;
              useStoryCursor.getState().set(sceneId, sceneId ? line : null);
              if (doc) {
                const index = blockAtLine(doc.starts, line - 1);
                if (index >= 0 && useEditor.getState().focus !== index) useEditor.setState({focus: index, anchor: index});
              }
            }
          }),
          EditorView.domEventHandlers({
            blur: (_, editor) => {
              flush(editor.state.doc.toString());
              return false;
            },
          }),
        ],
      }),
    });
    view.current = instance;
    // Typing waits 250 ms before it reaches the store; saves and disk changes flush it first.
    const unregisterFlush = registerFlush(() => flush(instance.state.doc.toString()));
    setSourceSearch(() => {
      instance.focus();
      openSearchPanel(instance);
    });
    return () => {
      unregisterFlush();
      flush(instance.state.doc.toString());
      setSourceSearch(null);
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
    if (text === current || text === written.current) return;
    written.current = text;
    let start = 0;
    while (start < current.length && start < text.length && current[start] === text[start]) start += 1;
    let endCurrent = current.length;
    let endText = text.length;
    while (endCurrent > start && endText > start && current[endCurrent - 1] === text[endText - 1]) {
      endCurrent -= 1;
      endText -= 1;
    }
    instance.dispatch({changes: {from: start, to: endCurrent, insert: text.slice(start, endText)}, annotations: external.of(true)});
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

  useEffect(() => {
    const instance = view.current;
    if (!instance || !reveal) return;
    const number = Math.max(1, Math.min(reveal.line, instance.state.doc.lines));
    const line = instance.state.doc.line(number);
    instance.dispatch({selection: {anchor: line.from}, effects: EditorView.scrollIntoView(line.from, {y: "center"})});
    instance.focus();
  }, [reveal]);

  return <div ref={host} data-tour="story-editor" className="min-h-0 flex-1 overflow-hidden" />;
}
