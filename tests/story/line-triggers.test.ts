// "@" opens the speaker list and "/" the command list on an empty line, also
// when a Chinese or Japanese input method types them: the full-width ＠ and
// ／, typed through a composition (src/lib/story/line-triggers.ts). The
// sequences below are the input events a Bopomofo, Pinyin and Japanese IME
// send in Chrome, replayed against the same rule LineEditor applies on
// `input` and `compositionend`.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {keyTrigger, typedTrigger, type LineTrigger} from "../../src/lib/story/line-triggers.ts";

type Event =
  | {type: "keydown"; key: string}
  | {type: "input"; value: string; isComposing: boolean}
  | {type: "compositionend"; value: string};

/** Replays events the way LineEditor handles them; returns the trigger that opened a list, if any. */
function replay(events: Event[]): LineTrigger | null {
  let text = "";
  for (const event of events) {
    if (event.type === "keydown") {
      // IMEs report "Process" (keyCode 229): the key path sees nothing.
      const trigger = keyTrigger(event.key);
      if (trigger && text === "") return trigger;
      continue;
    }
    if (event.type === "input") {
      const trigger = typedTrigger(text, event.value, event.isComposing);
      if (trigger) return trigger;
      text = event.value;
      continue;
    }
    // compositionend: the committed text is already in the field; look again from an empty line.
    const before = event.value === text ? "" : text;
    const trigger = event.value.length === 1 ? typedTrigger(before, event.value) : null;
    if (trigger) return trigger;
  }
  return null;
}

test("the plain keys open their lists", () => {
  assert.equal(replay([{type: "keydown", key: "@"}]), "@");
  assert.equal(replay([{type: "keydown", key: "/"}]), "/");
  assert.equal(keyTrigger("＠"), "@");
  assert.equal(keyTrigger("／"), "/");
  assert.equal(keyTrigger("a"), null);
});

test("Bopomofo: Shift+2 commits a full-width ＠ through a composition", () => {
  assert.equal(replay([
    {type: "keydown", key: "Process"},
    {type: "input", value: "＠", isComposing: true},
    {type: "compositionend", value: "＠"},
  ]), "@");
});

test("Pinyin: ／ committed without a composition", () => {
  assert.equal(replay([
    {type: "keydown", key: "Process"},
    {type: "input", value: "／", isComposing: false},
  ]), "/");
});

test("Japanese: ＠ shown in the composition, committed with Enter", () => {
  assert.equal(replay([
    {type: "keydown", key: "Process"},
    {type: "input", value: "＠", isComposing: true},
    {type: "keydown", key: "Process"},
    {type: "compositionend", value: "＠"},
  ]), "@");
});

test("nothing opens while a composition is open, on a line with text, or for other text", () => {
  assert.equal(typedTrigger("", "＠", true), null);
  assert.equal(typedTrigger("啊", "啊＠"), null);
  assert.equal(replay([{type: "input", value: "你", isComposing: true}, {type: "compositionend", value: "你"}]), null);
  assert.equal(replay([{type: "input", value: "@白音", isComposing: false}]), null);
});
