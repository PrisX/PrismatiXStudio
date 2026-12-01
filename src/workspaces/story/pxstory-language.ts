import {HighlightStyle, StreamLanguage, syntaxHighlighting, type StringStream} from "@codemirror/language";
import {Tag, tags} from "@lezer/highlight";
import {EditorView} from "@codemirror/view";
import {commandSpec, type CommandCategory} from "@/lib/story/catalog";

// A small .pxstory highlighter for source mode: labels, speakers, comments,
// commands coloured by family, arguments, choice options and inline tags.

const family: Record<CommandCategory, Tag> = {
  text: Tag.define(),
  stage: Tag.define(),
  audio: Tag.define(),
  flow: Tag.define(),
  effect: Tag.define(),
  system: Tag.define(),
};

interface State {
  mode: "start" | "command" | "args" | "prose" | "options" | "option" | "target" | "condition" | "body";
  choice: boolean;
  body: "macro" | "credits" | null;
}

const inlineTag = /^\[(?:\/?(?:b|i|br|nowait|speed|size|color|font|ruby)(?:[= ][^\]\n]*)?|w [^\]\n]*)\]/u;

function proseToken(stream: StringStream): string | null {
  if (stream.match(inlineTag)) return "tagName";
  if (stream.match(/^\[[^\]\n]*\]/u)) return "invalid";
  if (stream.match(/^\{[A-Za-z_][\w.-]*\}/u)) return "variableName";
  if (stream.match(/^\\+$/u)) return "escape";
  stream.next();
  stream.eatWhile(/[^[{\\]/u);
  return null;
}

function argToken(stream: StringStream, state: State): string | null {
  if (stream.eatSpace()) return null;
  if (stream.peek() === "]") {
    stream.next();
    state.mode = "prose";
    return "bracket";
  }
  if (stream.match(/^"(?:[^"\\]|\\.)*"?/u) || stream.match(/^'(?:[^'\\]|\\.)*'?/u)) return "string";
  if (stream.match(/^[A-Za-z_][\w.-]*(?==)/u)) return "propertyName";
  if (stream.eat("=")) return "operator";
  if (stream.match(/^-?\d+(?:\.\d+)?(?:ms|s|%|px)?(?=[\s\]]|$)/u)) return "number";
  if (stream.match(/^(?:==|!=|>=|<=|&&|\|\||[<>!])/u)) return "operator";
  stream.eatWhile(/[^\s\]"'=]/u);
  return "atom";
}

export const pxstoryLanguage = StreamLanguage.define<State>({
  name: "pxstory",
  startState: () => ({mode: "start", choice: false, body: null}),
  copyState: (state) => ({...state}),
  token(stream, state) {
    if (stream.sol()) state.mode = state.body ? "body" : "start";
    if (state.mode === "body") {
      const close = `[end${state.body}]`;
      if (stream.string.trim() === close) {
        stream.skipToEnd();
        state.body = null;
        return "keyword";
      }
      if (state.body === "credits") {
        if (stream.string.trimStart().startsWith("#")) {
          stream.skipToEnd();
          return "heading";
        }
        if (stream.string.trimStart().startsWith(";")) {
          stream.skipToEnd();
          return "comment";
        }
        stream.skipToEnd();
        return null;
      }
      state.mode = "start";
    }
    if (state.mode === "start") {
      if (stream.eatSpace()) return null;
      const rest = stream.string.slice(stream.pos);
      const character = stream.peek();
      if (character === ";") {
        stream.skipToEnd();
        return "comment";
      }
      if (character === "*") {
        stream.skipToEnd();
        return "labelName";
      }
      if (character === "@") {
        stream.next();
        if (stream.peek() === "\"") {
          stream.next();
          while (!stream.eol() && stream.next() !== "\"") {
            // read the quoted name
          }
        } else stream.eatWhile(/[^\s[「『（(“]/u);
        state.mode = stream.peek() === "[" ? "options" : "prose";
        return "typeName";
      }
      if (character === "-" && state.choice) {
        stream.next();
        state.mode = "option";
        return "punctuation";
      }
      if (character === "[" && !inlineTag.test(rest)) {
        stream.next();
        state.mode = "command";
        return "bracket";
      }
      state.mode = "prose";
    }
    if (state.mode === "command") {
      const name = stream.match(/^[^\s\]]+/u) as RegExpMatchArray | null;
      const command = name?.[0] ?? "";
      if (command === "choice" && /^\s*\]\s*$/u.test(stream.string.slice(stream.pos))) state.choice = true;
      if (command === "endchoice") state.choice = false;
      if (command === "macro" || command === "credits") state.body = command;
      state.mode = "args";
      const spec = commandSpec(command);
      return spec ? `family-${spec.category}` : command.startsWith("end") ? "keyword" : "macroName";
    }
    if (state.mode === "args") return argToken(stream, state);
    if (state.mode === "options") {
      if (stream.eat("[")) return "bracket";
      const token = argToken(stream, state);
      return token;
    }
    if (state.mode === "option") {
      if (stream.match(/^\s*->/u)) {
        state.mode = "target";
        return "operator";
      }
      if (stream.match(/^\s*"(?:[^"\\]|\\.)*"/u)) return "string";
      stream.next();
      while (!stream.eol() && !stream.match(/^\s*->/u, false)) stream.next();
      return null;
    }
    if (state.mode === "target") {
      if (stream.eatSpace()) return null;
      if (stream.match(/^if(?=\s)/u)) {
        state.mode = "condition";
        return "keyword";
      }
      if (stream.match(/^scene(?==)/u)) return "propertyName";
      if (stream.eat("=")) return "operator";
      stream.eatWhile(/\S/u);
      return "labelName";
    }
    if (state.mode === "condition") return argToken(stream, state);
    return proseToken(stream);
  },
  tokenTable: {
    "family-text": family.text,
    "family-stage": family.stage,
    "family-audio": family.audio,
    "family-flow": family.flow,
    "family-effect": family.effect,
    "family-system": family.system,
  },
  languageData: {commentTokens: {line: ";"}},
});

export const pxstoryHighlight = syntaxHighlighting(HighlightStyle.define([
  {tag: tags.comment, color: "var(--faint-foreground)", fontStyle: "italic"},
  {tag: tags.labelName, color: "var(--cat-flow)"},
  {tag: tags.typeName, color: "var(--foreground)", fontWeight: "600"},
  {tag: tags.bracket, color: "oklch(1 0 0 / 0.38)"},
  {tag: tags.keyword, color: "var(--cat-flow)"},
  {tag: tags.macroName, color: "var(--cat-system)"},
  {tag: tags.propertyName, color: "oklch(0.78 0.04 285)"},
  {tag: tags.operator, color: "oklch(1 0 0 / 0.45)"},
  {tag: tags.string, color: "var(--cat-audio)"},
  {tag: tags.number, color: "oklch(0.83 0.09 60)"},
  {tag: tags.atom, color: "oklch(0.9 0.01 285)"},
  {tag: tags.tagName, color: "var(--blue)"},
  {tag: tags.invalid, color: "var(--danger)", textDecoration: "underline dashed"},
  {tag: tags.variableName, color: "var(--cat-system)"},
  {tag: tags.escape, color: "var(--cat-flow)"},
  {tag: tags.heading, color: "var(--foreground)", fontWeight: "600"},
  {tag: tags.punctuation, color: "var(--cat-flow)"},
  {tag: family.text, color: "var(--cat-text)"},
  {tag: family.stage, color: "var(--cat-stage)"},
  {tag: family.audio, color: "var(--cat-audio)"},
  {tag: family.flow, color: "var(--cat-flow)"},
  {tag: family.effect, color: "var(--cat-effect)"},
  {tag: family.system, color: "var(--cat-system)"},
]));

export const studioTheme = EditorView.theme({
  "&": {height: "100%", backgroundColor: "transparent", color: "var(--foreground)", fontSize: "var(--text-prose)"},
  "&.cm-focused": {outline: "none"},
  ".cm-scroller": {fontFamily: "var(--font-mono)", lineHeight: "1.7"},
  ".cm-content": {caretColor: "var(--foreground)", padding: "12px 0 160px"},
  ".cm-cursor, .cm-dropCursor": {borderLeftColor: "var(--foreground)"},
  ".cm-gutters": {backgroundColor: "transparent", color: "var(--faint-foreground)", border: "none", paddingLeft: "6px", fontSize: "var(--text-xs)"},
  ".cm-activeLineGutter": {backgroundColor: "transparent", color: "var(--blue)"},
  ".cm-activeLine": {backgroundColor: "oklch(1 0 0 / 0.03)"},
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection": {backgroundColor: "rgb(82 168 255 / 0.3) !important"},
  ".cm-selectionMatch": {backgroundColor: "oklch(1 0 0 / 0.08)"},
  ".cm-searchMatch": {backgroundColor: "oklch(0.83 0.13 80 / 0.25)", outline: "1px solid oklch(0.83 0.13 80 / 0.4)"},
  ".cm-searchMatch.cm-searchMatch-selected": {backgroundColor: "oklch(0.83 0.13 80 / 0.45)"},
  ".cm-panels": {backgroundColor: "var(--glass-strong)", color: "var(--foreground)", backdropFilter: "blur(28px)"},
  ".cm-panels.cm-panels-top": {borderBottom: "1px solid var(--border)"},
  ".cm-panel.cm-search": {padding: "6px 10px", fontFamily: "var(--font-sans)", fontSize: "var(--text-sm)"},
  ".cm-panel.cm-search input, .cm-panel.cm-search button": {fontFamily: "var(--font-sans)", fontSize: "var(--text-sm)"},
  ".cm-textfield": {backgroundColor: "var(--well)", border: "1px solid oklch(1 0 0 / 0.08)", borderRadius: "6px", color: "var(--foreground)", padding: "3px 6px"},
  ".cm-button": {backgroundImage: "none", backgroundColor: "oklch(1 0 0 / 0.07)", border: "none", borderRadius: "6px", color: "var(--foreground)", padding: "3px 8px"},
  ".cm-panel.cm-search label": {color: "var(--muted-foreground)"},
  ".cm-tooltip": {backgroundColor: "var(--popover)", border: "1px solid var(--glass-border)", borderRadius: "8px", color: "var(--foreground)", backdropFilter: "blur(28px)"},
  ".cm-diagnostic": {fontFamily: "var(--font-sans)", fontSize: "var(--text-sm)", padding: "4px 8px"},
  ".cm-diagnostic-error": {borderLeftColor: "var(--danger)"},
  ".cm-diagnostic-warning": {borderLeftColor: "var(--warning)"},
  ".cm-lintRange-error": {backgroundImage: "none", textDecoration: "underline wavy var(--danger)", textUnderlineOffset: "4px"},
  ".cm-lintRange-warning": {backgroundImage: "none", textDecoration: "underline wavy var(--warning)", textUnderlineOffset: "4px"},
  ".cm-lint-marker": {width: "0.8em", height: "0.8em"},
  ".cm-foldPlaceholder": {backgroundColor: "oklch(1 0 0 / 0.08)", border: "none", color: "var(--muted-foreground)"},
}, {dark: true});
