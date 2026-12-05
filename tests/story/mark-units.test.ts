// A click wait ([w]), a no-wait ([nw]) and an extend ([extend]) are one unit
// while a line is written (lib/story/mark-units.ts, wired in LineEditor.tsx):
// the caret never stops inside one, Left/Right step over it, Delete and
// Backspace take it whole, a selection that cuts into one takes it all (so
// copy, cut and paste move whole marks), and an input method's composition,
// event by event, types beside a mark and never into it.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {compositionStart, markKey, markSpans, snapCaret, snapSelection} from "../../src/lib/story/mark-units.ts";
import {deleteMarkBefore, tokenizeMarkup} from "../../src/lib/story/markup.ts";

const line = "好[w]啊[nw]";

test("the marks of a line, and nothing else", () => {
  assert.deepEqual(markSpans(line), [{start: 1, end: 4, name: "w"}, {start: 5, end: 9, name: "nw"}]);
  assert.deepEqual(markSpans("[extend]再見[w 500ms]"), [{start: 0, end: 8, name: "extend"}, {start: 10, end: 19, name: "w"}]);
  assert.deepEqual(markSpans("[b]粗[/b] [[w]] {好感度}"), [], "styles, an escaped bracket and a value are not these marks");
});

test("the caret never stops inside a mark", () => {
  assert.equal(snapCaret(line, 2), 1, "nearer the start");
  assert.equal(snapCaret(line, 3), 4, "nearer the end");
  assert.equal(snapCaret(line, 2, 1), 4, "moving right: after it");
  assert.equal(snapCaret(line, 3, -1), 1, "moving left: before it");
  assert.equal(snapCaret(line, 4), 4, "an edge stays");
  // A selection that cuts into a mark takes all of it: what is copied or cut is whole marks.
  assert.deepEqual(snapSelection(line, 0, 2), [0, 4]);
  assert.deepEqual(snapSelection(line, 3, 7), [1, 9]);
  const [start, end] = snapSelection(line, 3, 7);
  const copied = line.slice(start, end);
  assert.deepEqual(tokenizeMarkup(copied).filter((token) => token.type === "tag").map((token) => token.raw), ["[w]", "[nw]"]);
});

test("Left and Right step over a mark; Shift extends over it whole; Delete and Backspace remove it whole", () => {
  assert.deepEqual(markKey(line, 4, 4, {key: "ArrowLeft"}, false), {kind: "select", start: 1, end: 1});
  assert.deepEqual(markKey(line, 1, 1, {key: "ArrowRight"}, false), {kind: "select", start: 4, end: 4});
  assert.equal(markKey(line, 0, 0, {key: "ArrowRight"}, false), null, "plain text: the textarea's own step");
  assert.deepEqual(markKey(line, 0, 1, {key: "ArrowRight", shift: true}, false), {kind: "select", start: 0, end: 4});
  assert.deepEqual(markKey(line, 5, 5, {key: "Delete"}, false), {kind: "edit", text: "好[w]啊", caret: 5});
  assert.deepEqual(deleteMarkBefore(line, 4), {text: "好啊[nw]", caret: 1});
  assert.equal(markKey(line, 4, 4, {key: "ArrowLeft", mod: true}, false), null, "word moves are the textarea's");
});

/** A textarea as the line editor drives it: every caret move snapped (onSelect), keys through markKey, compositions as the browser sends them. */
class Line {
  value: string;
  start: number;
  end: number;
  composing = false;
  private composeAt = 0;
  constructor(value: string, caret: number) {
    this.value = value;
    this.start = this.end = caret;
  }
  select(start: number, end = start, direction?: -1 | 1) {
    [this.start, this.end] = this.composing ? [start, end] : snapSelection(this.value, start, end, direction);
  }
  key(key: string, extra: {shift?: boolean} = {}): boolean {
    const result = markKey(this.value, this.start, this.end, {key, ...extra}, this.composing);
    if (!result) return false;
    if (result.kind === "select") [this.start, this.end] = [result.start, result.end];
    else {
      this.value = result.text;
      this.start = this.end = result.caret;
    }
    return true;
  }
  compositionStart() {
    [this.start, this.end] = compositionStart(this.value, this.start, this.end);
    this.composing = true;
    this.composeAt = this.start;
    this.value = this.value.slice(0, this.start) + this.value.slice(this.end);
    this.end = this.start;
  }
  /** compositionupdate + input: the composition's text so far replaces what it showed before. */
  compositionUpdate(previous: string, next: string) {
    this.value = this.value.slice(0, this.composeAt) + next + this.value.slice(this.composeAt + previous.length);
    this.start = this.end = this.composeAt + next.length;
  }
  compositionEnd() {
    this.composing = false;
    this.select(this.start, this.end);
  }
}

test("a composition (注音) started with the caret inside a click wait types after it, and the mark stays whole", () => {
  const editor = new Line("好[w]啊", 1);
  // A click put the caret between "[" and "w" (the browser's own hit test); onSelect snaps it.
  editor.select(2);
  assert.equal(editor.start, 1);
  editor.start = editor.end = 2; // as if snapping had been missed: compositionstart still moves it
  editor.compositionStart();
  assert.equal(editor.start, 4, "after the mark");
  editor.compositionUpdate("", "ㄋ");
  editor.compositionUpdate("ㄋ", "ㄋㄧ");
  // Keys inside the composition are the input method's own: an arrow or Backspace does not touch the mark.
  assert.equal(editor.key("ArrowLeft"), false);
  assert.equal(editor.key("Delete"), false);
  editor.compositionUpdate("ㄋㄧ", "你");
  editor.compositionEnd();
  assert.equal(editor.value, "好[w]你啊");
  assert.deepEqual(markSpans(editor.value), [{start: 1, end: 4, name: "w"}]);
  assert.equal(editor.start, 5);
});

test("a composition over a selection that cuts into a mark replaces the whole mark, never half", () => {
  const editor = new Line("[extend]今天[nw]", 0);
  editor.select(3, 9);
  assert.deepEqual([editor.start, editor.end], [0, 9], "the selection took the whole [extend]");
  editor.compositionStart();
  editor.compositionUpdate("", "きょう");
  editor.compositionUpdate("きょう", "今日");
  editor.compositionEnd();
  assert.equal(editor.value, "今日天[nw]");
  assert.deepEqual(tokenizeMarkup(editor.value).filter((token) => token.type === "unknown"), [], "no half tag is left");
});

test("after a composition, the arrows step over a mark again", () => {
  const editor = new Line("你[w]好", 1);
  editor.compositionStart();
  editor.compositionUpdate("", "嗯");
  editor.compositionEnd();
  assert.equal(editor.value, "你嗯[w]好");
  assert.equal(editor.key("ArrowRight"), true);
  assert.equal(editor.start, 5);
  assert.equal(editor.key("ArrowLeft"), true);
  assert.equal(editor.start, 2);
});
