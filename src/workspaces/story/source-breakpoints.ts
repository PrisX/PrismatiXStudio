import {StateEffect, StateField, type Extension} from "@codemirror/state";
import {Decoration, EditorView, GutterMarker, gutter, type DecorationSet} from "@codemirror/view";

// The source view's breakpoints: the same dots as the block view's gutter
// (components/debug/breakpoints.tsx), in a narrow CodeMirror gutter left of
// the line numbers, and the line the story is paused at. A click sets or
// removes one; a right-click asks for its condition.

export type DotKind = "set" | "condition" | "pending" | "unverified";

export interface DebugMarks {
  /** By 1-based line: how it shows, and what hovering it says (why it waits or cannot stop). */
  breakpoints: ReadonlyMap<number, DotKind | {kind: DotKind; title: string}>;
  /** The line the story is paused at in this file, if it is. */
  stopped: number | null;
}

export const setDebugMarks = StateEffect.define<DebugMarks>();

const empty: DebugMarks = {breakpoints: new Map(), stopped: null};

const marksField = StateField.define<DebugMarks>({
  create: () => empty,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setDebugMarks)) return effect.value;
    return value;
  },
});

class Dot extends GutterMarker {
  readonly kind: DotKind | "none" | "stopped";
  readonly title: string;

  constructor(kind: DotKind | "none" | "stopped", title = "") {
    super();
    this.kind = kind;
    this.title = title;
  }

  eq(other: GutterMarker): boolean {
    return other instanceof Dot && other.kind === this.kind && other.title === this.title;
  }

  toDOM(): Node {
    const dot = document.createElement("span");
    dot.className = `cm-px-dot cm-px-dot-${this.kind}`;
    if (this.title) dot.title = this.title;
    return dot;
  }
}

const dots = {
  none: new Dot("none"),
  set: new Dot("set"),
  condition: new Dot("condition"),
  pending: new Dot("pending"),
  unverified: new Dot("unverified"),
  stopped: new Dot("stopped"),
};

const stoppedLine = Decoration.line({class: "cm-px-stopped"});

const stoppedDecorations = EditorView.decorations.compute([marksField], (state): DecorationSet => {
  const line = state.field(marksField).stopped;
  if (line === null || line < 1 || line > state.doc.lines) return Decoration.none;
  return Decoration.set([stoppedLine.range(state.doc.line(line).from)]);
});

const theme = EditorView.baseTheme({
  ".cm-px-breakpoints .cm-gutterElement": {cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", width: "14px"},
  ".cm-px-dot": {display: "block", width: "9px", height: "9px", borderRadius: "999px"},
  ".cm-px-dot-none": {background: "var(--color-danger, #e5484d)", opacity: "0"},
  ".cm-px-breakpoints .cm-gutterElement:hover .cm-px-dot-none": {opacity: "0.45"},
  ".cm-px-dot-set": {background: "var(--color-danger, #e5484d)"},
  ".cm-px-dot-condition": {background: "var(--color-danger, #e5484d)", boxShadow: "0 0 0 2px color-mix(in oklab, var(--color-danger, #e5484d) 35%, transparent)"},
  ".cm-px-dot-unverified": {border: "1.5px solid var(--color-danger, #e5484d)", background: "transparent"},
  ".cm-px-dot-pending": {border: "1.5px dashed var(--color-danger, #e5484d)", background: "color-mix(in oklab, var(--color-danger, #e5484d) 20%, transparent)"},
  ".cm-px-dot-stopped": {width: "0", height: "0", borderRadius: "0", borderTop: "5px solid transparent", borderBottom: "5px solid transparent",
    borderLeft: "7px solid var(--color-warning, #f5a524)"},
  ".cm-px-stopped": {background: "color-mix(in oklab, var(--color-warning, #f5a524) 14%, transparent)"},
});

/** The gutter, the paused line and their look; `toggle` and `condition` get the 1-based line. */
export function breakpointGutter(handlers: {toggle(line: number): void; condition(line: number, x: number, y: number): void}): Extension {
  return [
    marksField,
    stoppedDecorations,
    theme,
    gutter({
      class: "cm-px-breakpoints",
      lineMarker(view, line) {
        const number = view.state.doc.lineAt(line.from).number;
        const marks = view.state.field(marksField);
        if (marks.stopped === number) return dots.stopped;
        const mark = marks.breakpoints.get(number);
        return mark === undefined ? dots.none : typeof mark === "string" ? dots[mark] : new Dot(mark.kind, mark.title);
      },
      lineMarkerChange: (update) => update.transactions.some((transaction) => transaction.effects.some((effect) => effect.is(setDebugMarks))),
      initialSpacer: () => dots.none,
      domEventHandlers: {
        mousedown(view, line, event) {
          if ((event as MouseEvent).button !== 0) return false;
          handlers.toggle(view.state.doc.lineAt(line.from).number);
          return true;
        },
        contextmenu(view, line, event) {
          event.preventDefault();
          handlers.condition(view.state.doc.lineAt(line.from).number, (event as MouseEvent).clientX, (event as MouseEvent).clientY);
          return true;
        },
      },
    }),
  ];
}
