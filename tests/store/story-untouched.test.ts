// A Story nobody edited is never rewritten (review finding 5): opening it in
// text mode and leaving it, or focusing and blurring the text editor, writes
// nothing; a file keeps its line endings and byte order mark through an
// edit; format on save lays out only the files the author edited in this
// session; a new line in block mode takes the file's prevailing ending. The
// real store, history and save timers run against the fake bridge.
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {setupHarness, storyPath, useProject} from "../support/project-harness.ts";
import {writeWithHistory} from "../../src/lib/project/history.ts";
import {noteStoryEdited, storyEditedHere} from "../../src/lib/story/format.ts";
import {prevailingEnding, prevailingEndingOf, restoreEndings, withEnding} from "../../src/lib/story/line-endings.ts";
import {settleRowsEdit} from "../../src/lib/story/edit-guard.ts";
import {moveUnits, pasteRows} from "../../src/lib/story/choice-edit.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";

const h = setupHarness();
const state = () => useProject.getState();

// Unformatted on purpose (an option's line not indented), CRLF, with a BOM.
const crlf = "﻿*start\r\n[choice]\r\n- 傘\r\n一緒に。\r\n[endchoice]\r\n[end]\r\n";

async function openScene(text: string) {
  h.project({"Story/main.pxstory": text});
  await h.open();
  await h.load(storyPath);
  h.bridge.writes.length = 0;
}

/** What the text editor holds: CodeMirror joins lines with "\n". */
const editorText = (text: string) => text.replace(/\r\n|\r/gu, "\n");

describe("text mode never rewrites a file nobody edited", () => {
  test("leaving text mode (or blurring it) with nothing typed writes nothing, whatever the line endings", async () => {
    await openScene(crlf);
    // The editor flushes what it holds when it closes or loses focus.
    const flushed = restoreEndings(crlf, editorText(crlf));
    assert.equal(flushed, crlf, "the file's own text, byte for byte");
    assert.equal(writeWithHistory(storyPath, flushed), false, "an unchanged text is no write");
    await state().saveAll();
    await h.clock.advance(1000);
    assert.deepEqual(h.bridge.writes, []);
    assert.equal(storyEditedHere(storyPath), false);
  });

  test("a line typed in text mode keeps every other line's ending and the BOM", async () => {
    const mixed = "﻿*start\r\n一行目。\n二行目。\r\n[end]\r\n";
    await openScene(mixed);
    const typed = editorText(mixed).replace("一行目。", "一行目を書き直した。");
    const next = restoreEndings(mixed, typed);
    assert.equal(next, "﻿*start\r\n一行目を書き直した。\r\n二行目。\r\n[end]\r\n"); // the changed line takes the prevailing ending (CRLF)
    assert.ok(next.startsWith("﻿"));
    assert.equal(next.split("\n").length, mixed.split("\n").length);
    // Lines after the edit keep theirs exactly.
    assert.ok(next.endsWith("二行目。\r\n[end]\r\n"));
    // A new line takes the prevailing ending (CRLF here).
    assert.equal(restoreEndings(crlf, editorText(crlf).replace("[end]", "新しい行。\n[end]")), crlf.replace("[end]", "新しい行。\r\n[end]"));
  });

  test("format on save lays out only a Story the author edited in this session", async () => {
    await openScene(crlf);
    // Another tool rewrites the scene (a rename of a label elsewhere, say): saved as it is, not formatted.
    const renamed = crlf.replace("[end]", "[end] ");
    state().setText(storyPath, renamed);
    await h.clock.advance(1000);
    assert.equal(h.bridge.writes.at(-1)?.text, renamed, "not laid out: the author did not edit it here");
    // The author edits it in the Story editor: now its layout is fixed on save.
    h.bridge.writes.length = 0;
    noteStoryEdited(storyPath);
    const edited = renamed.replace("一緒に。", "一緒に行こう。");
    state().setText(storyPath, edited);
    await h.clock.advance(1000);
    const saved = h.bridge.writes.at(-1)?.text ?? "";
    assert.ok(saved.includes("\r\n  一緒に行こう。\r\n"), "the option's line indented under it, CRLF kept");
    assert.ok(saved.startsWith("﻿"));
  });
});

describe("block mode keeps the file's endings", () => {
  test("a moved line keeps its ending; a pasted one takes the file's prevailing one", () => {
    const mixed = "*s\r\nA\nB\r\nC\r\n[end]\r\n";
    const model = parseStoryText(mixed);
    const moved = settleRowsEdit(model, moveUnits(model.blocks, 1, 1, 1)!, "move");
    assert.ok(!("refused" in moved));
    assert.equal(moved.text, "*s\r\nB\r\nA\nC\r\n[end]\r\n");
    const pasted = settleRowsEdit(model, pasteRows(model.blocks, 2, ["新しい行。"]), "paste");
    assert.ok(!("refused" in pasted));
    assert.equal(pasted.text, "*s\r\nA\n新しい行。\r\nB\r\nC\r\n[end]\r\n");
  });

  test("a new scene takes the ending most of the project's scenes use", () => {
    assert.equal(prevailingEnding("a\r\nb\r\nc\n"), "\r\n");
    assert.equal(prevailingEndingOf(["a\r\nb\r\n", "c\n"]), "\r\n");
    assert.equal(prevailingEndingOf([]), "\n");
    assert.equal(withEnding("*top\n[jump scene=next]\n", "\r\n"), "*top\r\n[jump scene=next]\r\n");
  });
});
