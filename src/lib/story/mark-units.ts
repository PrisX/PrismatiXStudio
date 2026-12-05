// While a line is being written, a click wait (`[w]`, `[w 500ms]`), a
// no-wait (`[nw]`), an extend (`[extend]`) and a value (`{好感度}`,
// `{count(清單)}`, `{a + 1}`) are marks, never raw tags or braces: the
// line editor (a transparent textarea over the drawn line, LineEditor.tsx)
// draws each as one mark, and these rules make it behave as one unit. The
// caret never stops inside a mark (it snaps to the nearer edge, or the edge
// in the direction it moved); Left and Right step over a mark whole; a
// selection that cuts into a mark takes all of it (so a copy, a cut or typing
// over it never leaves half a tag); Backspace after a mark and Delete before
// one remove it whole; an input method's composition starts at a mark's edge,
// and its keys (the composition's own Backspace, arrows, Enter) are left to
// it. No React: node tests run it.

import {tokenizeMarkup} from "./markup.ts";

export interface MarkSpan {
  start: number;
  end: number;
  name: "w" | "nw" | "extend" | "value";
}

const unitNames = new Set(["w", "nw", "extend"]);

/** The marks of `text` that are one unit while it is written. */
export function markSpans(text: string): MarkSpan[] {
  return tokenizeMarkup(text).flatMap((token): MarkSpan[] =>
    token.type === "tag" && !token.close && unitNames.has(token.name)
      ? [{start: token.start, end: token.end, name: token.name as MarkSpan["name"]}]
      : token.type === "var" ? [{start: token.start, end: token.end, name: "value"}] : []);
}

/** The mark `position` is strictly inside, if any. */
export function markAround(text: string, position: number, spans = markSpans(text)): MarkSpan | undefined {
  return spans.find((span) => position > span.start && position < span.end);
}

/**
 * The caret out of any mark: towards `direction` (-1 before it, 1 after it),
 * or without one to the nearer edge (after it on a tie).
 */
export function snapCaret(text: string, position: number, direction?: -1 | 1, spans = markSpans(text)): number {
  const span = markAround(text, position, spans);
  if (!span) return position;
  if (direction === -1) return span.start;
  if (direction === 1) return span.end;
  return position - span.start < span.end - position ? span.start : span.end;
}

/**
 * A selection out of marks. Collapsed: the caret snapped (`direction` as
 * above). Otherwise each end that cuts into a mark widens to take all of it.
 */
export function snapSelection(text: string, start: number, end: number, direction?: -1 | 1): [number, number] {
  const spans = markSpans(text);
  if (start === end) {
    const caret = snapCaret(text, start, direction, spans);
    return [caret, caret];
  }
  const from = markAround(text, start, spans)?.start ?? start;
  const to = markAround(text, end, spans)?.end ?? end;
  return [from, to];
}

export type MarkKeyResult =
  | {kind: "select"; start: number; end: number}
  | {kind: "edit"; text: string; caret: number};

/**
 * What a key does at a mark while the line is written, or null for the
 * textarea's own behaviour. `composing`: an input method's composition is
 * open, whose keys are its own.
 */
export function markKey(text: string, start: number, end: number,
  key: {key: string; shift?: boolean; mod?: boolean; alt?: boolean}, composing: boolean): MarkKeyResult | null {
  if (composing || key.alt) return null;
  const spans = markSpans(text);
  if (spans.length === 0) return null;
  // The end the arrow moves (Shift extends the selection from its anchor at `start`).
  if ((key.key === "ArrowLeft" || key.key === "ArrowRight") && !key.mod) {
    const step = key.key === "ArrowLeft" ? -1 : 1;
    if (key.shift) {
      const head = end;
      const over = spans.find((span) => (step === -1 ? span.end === head : span.start === head));
      return over ? {kind: "select", start, end: step === -1 ? over.start : over.end} : null;
    }
    if (start !== end) return null;
    const over = spans.find((span) => (step === -1 ? span.end === start : span.start === start));
    return over ? {kind: "select", start: step === -1 ? over.start : over.end, end: step === -1 ? over.start : over.end} : null;
  }
  if (key.key === "Delete" && !key.mod && !key.shift && start === end) {
    const over = spans.find((span) => span.start === start);
    return over ? {kind: "edit", text: text.slice(0, over.start) + text.slice(over.end), caret: over.start} : null;
  }
  return null;
}

/**
 * The selection a composition starts from: an input method types where the
 * caret is, so a caret inside a mark (which snapping should have prevented)
 * moves to the mark's end first, and a selection that cuts into one takes it.
 */
export function compositionStart(text: string, start: number, end: number): [number, number] {
  return snapSelection(text, start, end, 1);
}
