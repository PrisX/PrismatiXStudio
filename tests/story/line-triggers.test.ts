// "@" opens the speaker list and "/" the command list on an empty line, also
// when a Chinese or Japanese input method types them: the full-width ＠ and
// ／, typed through a composition (src/lib/story/line-triggers.ts). The
// sequences below are the input events a Bopomofo, Pinyin and Japanese IME
// send in Chrome, replayed against the same rule LineEditor applies on
// `input` and `compositionend`.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {bareTrigger, collapseTrigger, composedTrigger, keyTrigger, shortcutTrigger, triggerShortcuts, typedTrigger, type LineTrigger} from "../../src/lib/story/line-triggers.ts";

type Event =
  | {type: "keydown"; key: string; code?: string; mod?: boolean; shiftKey?: boolean}
  | {type: "compositionstart"}
  | {type: "input"; value: string; isComposing: boolean}
  | {type: "compositionend"; value: string};

/** Replays events the way LineEditor handles them; the list that opened (and its search), if any. */
function replayQuery(events: Event[], start = ""): {trigger: LineTrigger; query: string} | null {
  let text = start;
  let composeFrom: string | null = null;
  for (const event of events) {
    if (event.type === "keydown") {
      // The input-method-independent shortcuts (by event.code, so an IME's "Process" key code does not matter).
      const shortcut = shortcutTrigger({code: event.code ?? "", mod: event.mod === true, shiftKey: event.shiftKey === true, altKey: false});
      if (shortcut) return {trigger: shortcut, query: ""};
      // IMEs report "Process" (keyCode 229): the key path sees nothing.
      const trigger = keyTrigger(event.key);
      if (trigger && text === "") return {trigger, query: ""};
      continue;
    }
    if (event.type === "compositionstart") {
      composeFrom = text;
      continue;
    }
    if (event.type === "input") {
      const trigger = typedTrigger(text, event.value, event.isComposing);
      if (trigger) return {trigger, query: ""};
      text = event.value;
      continue;
    }
    // compositionend: the committed text is already in the field; the line as it was when the composition began decides.
    const found = composedTrigger(composeFrom ?? (event.value === text ? "" : text), event.value);
    composeFrom = null;
    if (found) return found;
  }
  return null;
}

function replay(events: Event[], start = ""): LineTrigger | null {
  return replayQuery(events, start)?.trigger ?? null;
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

test("Bopomofo holds ＠ and the name in one composition: the speaker list opens searching the name", () => {
  assert.deepEqual(replayQuery([
    {type: "keydown", key: "Process"},
    {type: "compositionstart"},
    {type: "input", value: "＠", isComposing: true},
    {type: "keydown", key: "Process"},
    {type: "input", value: "＠ㄒㄧㄠˇ", isComposing: true},
    {type: "keydown", key: "Process"},
    {type: "input", value: "＠小", isComposing: true},
    {type: "compositionend", value: "＠小"},
  ]), {trigger: "@", query: "小"});
  // ／ with more after it in one composition: the command list, searching the rest.
  assert.deepEqual(replayQuery([{type: "compositionstart"}, {type: "input", value: "／背景", isComposing: true}, {type: "compositionend", value: "／背景"}]), {trigger: "/", query: "背景"});
});

test("a composition on a line that already had text never opens a list", () => {
  assert.equal(replay([
    {type: "compositionstart"},
    {type: "input", value: "啊＠", isComposing: true},
    {type: "compositionend", value: "啊＠"},
  ], "啊"), null);
  // Even when the committed text equals what the field held (Chrome sends input before compositionend).
  assert.equal(composedTrigger("啊", "＠"), null);
});

test("Bopomofo's ㄥ and a Japanese IME's ・ for the / key are text, not triggers", () => {
  assert.equal(replay([{type: "keydown", key: "Process"}, {type: "compositionstart"}, {type: "input", value: "ㄥ", isComposing: true}, {type: "compositionend", value: "ㄥ"}]), null);
  assert.equal(replay([{type: "keydown", key: "Process"}, {type: "compositionstart"}, {type: "input", value: "・", isComposing: true}, {type: "compositionend", value: "・"}]), null);
  assert.equal(replay([{type: "input", value: "・", isComposing: false}]), null);
  assert.equal(composedTrigger("", "＠白音 你好"), null, "a name and a space: a line of dialogue, not a search");
});

test("Ctrl+Shift+Space and Ctrl+Shift+2 open the lists whatever the input method types", () => {
  assert.equal(triggerShortcuts["/"], "mod+shift+space");
  assert.equal(triggerShortcuts["@"], "mod+shift+2");
  // With Bopomofo on, the key may report "Process"; the physical key still names the list (LineEditor
  // lets these two through its input-method guard while no composition is open).
  assert.equal(replay([{type: "keydown", key: "Process", code: "Space", mod: true, shiftKey: true}]), "/");
  assert.equal(replay([{type: "keydown", key: "Process", code: "Digit2", mod: true, shiftKey: true}]), "@");
  assert.equal(replay([{type: "keydown", key: "@", code: "Digit2", mod: false, shiftKey: true}]), "@", "plain Shift+2 is the @ key itself");
  assert.equal(shortcutTrigger({code: "Digit2", mod: true, shiftKey: false, altKey: false}), null);
  assert.equal(shortcutTrigger({code: "Space", mod: true, shiftKey: true, altKey: true}), null);
});

test("the speaker list keeps searching after @ and a space (@ 湊), and closes once the name is followed by text", async () => {
  const {speakerQuery} = await import("../../src/lib/story/line-triggers.ts");
  assert.equal(speakerQuery("@"), "");
  assert.equal(speakerQuery("@ "), "", "a space right after @: still the list");
  assert.equal(speakerQuery("@ 湊"), "湊");
  assert.equal(speakerQuery("@　湊"), "湊", "a full-width space too");
  assert.equal(speakerQuery("@湊"), "湊");
  assert.equal(speakerQuery("@湊 "), null, "after the name: the line's text");
  assert.equal(speakerQuery("@ 湊 こんにちは"), null);
  assert.equal(speakerQuery("湊"), null);
});

// The + button (and Ctrl+Space, the menus' Insert) opens a line with its "/"
// already typed; an author who then types "/地圖" must get one "/", not
// "//地圖" that matches no command (LineEditor's onChange and compositionend).
test("a trigger typed again after the pre-typed one is not doubled", () => {
  assert.deepEqual(collapseTrigger("/", "//"), {text: "/", caret: 1});
  assert.deepEqual(collapseTrigger("/", "/／"), {text: "/", caret: 1});
  assert.deepEqual(collapseTrigger("/", "//地圖"), {text: "/地圖", caret: 3});
  // A Bopomofo composition commits ／ and the search at once.
  assert.deepEqual(collapseTrigger("/", "/／地圖"), {text: "/地圖", caret: 3});
  // The caret at the start: "/" typed before the pre-typed one.
  assert.deepEqual(collapseTrigger("/", "//", 1), {text: "/", caret: 1});
  assert.deepEqual(collapseTrigger("@", "@@"), {text: "@", caret: 1});
  assert.deepEqual(collapseTrigger("@", "@＠小"), {text: "@小", caret: 2});
});

test("anything else is left as typed", () => {
  // Not a trigger line, or the search already going on.
  assert.equal(collapseTrigger("", "//"), null);
  assert.equal(collapseTrigger("/bg", "/bg/"), null);
  assert.equal(collapseTrigger("/", "/b"), null);
  // A line that held two already (pasted on purpose) is not touched again.
  assert.equal(collapseTrigger("//", "///"), null);
  // "/" and "@" are different lists.
  assert.equal(collapseTrigger("/", "/@"), null);
  assert.equal(collapseTrigger("text", "text/"), null);
});

test("a bare trigger is a line holding only the list's key", () => {
  for (const text of ["/", "／", "@", "＠"]) assert.equal(bareTrigger(text), true);
  for (const text of ["", "/b", "@小", "a", "//"]) assert.equal(bareTrigger(text), false);
});
