// Working on the Story stage directly (src/lib/story/stage-edit.ts): every
// gesture is one edit of the scene's text, written on the right line, one
// undo step, and it never changes who says a line, which choice branch or
// block a line is in, or a timed choice; a value the Story computes or a
// character a custom command placed is refused with the line to open; and
// no other file is written. The real store and history run against the
// fake bridge for the undo and the files written.
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {setupHarness, storyPath, useProject} from "../support/project-harness.ts";
import {undo, writeWithHistory} from "../../src/lib/project/history.ts";
import {setMacroCommands} from "../../src/lib/story/catalog.ts";
import {macroCommandSpecOf, macrosOfText} from "../../src/lib/story/macros.ts";
import type {StoryDocumentModel} from "../../src/lib/story/model.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";
import {simulateStage} from "../../src/lib/story/stage.ts";
import {
  cameraRow, frameCamera, keepsStory, placeCharacter, removeCharacter, resetCamera, setBackground, setExpression, showCharacter, type StageEdit,
} from "../../src/lib/story/stage-edit.ts";

const scene = [
  "*start",
  "[bg street]",
  "[show kei left]",
  "@aoi[smile right] おはよう。",
  "@kei",
  "一行目。",
  "二行目。",
  "",
  "[choice duration=5s default=2]",
  "- 行く",
  "  @kei 行こう。",
  "- 待つ",
  "  @aoi 待とう。",
  "[endchoice]",
  "ナレーション。",
  "[end]",
].join("\n") + "\n";

const model = (text = scene): StoryDocumentModel => parseStoryText(text);
const rowOf = (doc: StoryDocumentModel, line: string) => doc.blocks.findIndex((block) => block.lines.some((item) => item.trim() === line));
const ok = (edit: StageEdit) => {
  assert.ok(edit.ok, `refused: ${edit.ok ? "" : edit.reason}`);
  return edit as Extract<StageEdit, {ok: true}>;
};
/** The lines of the new text that are not in the old (and the old ones gone), to see exactly what an edit wrote. */
function diff(before: string, after: string) {
  const a = before.split("\n");
  const b = after.split("\n");
  return {added: b.filter((line) => !a.includes(line)), removed: a.filter((line) => !b.includes(line))};
}
/** The invariants every gesture keeps, checked independently of the library's own check. */
function kept(before: string, after: string) {
  assert.ok(keepsStory(parseStoryText(before).blocks, parseStoryText(after).blocks), "speaker, branch, block and timed choice kept");
  assert.ok(after.includes("[choice duration=5s default=2]"), "the timed choice is untouched");
}

describe("stage gestures write the line an author would", () => {
  test("dragging a character to a slot writes the position on the line that placed it", () => {
    const doc = model();
    const edit = ok(placeCharacter(doc, rowOf(doc, "一行目。"), "kei", "center-right", null));
    assert.deepEqual(diff(scene, edit.text), {added: ["[show kei center-right]"], removed: ["[show kei left]"]});
    kept(scene, edit.text);
    assert.equal(edit.line, 3, "the line it wrote, to show and to jump to");
  });

  test("Alt places freely: the nearest position and an offset", () => {
    const doc = model();
    const edit = ok(placeCharacter(doc, rowOf(doc, "一行目。"), "kei", "center", {x: 42, y: -8}));
    assert.deepEqual(diff(scene, edit.text).added, ["[show kei center x=42 y=-8]"]);
    // Snapping again takes the offset away.
    const again = ok(placeCharacter(model(edit.text), rowOf(model(edit.text), "一行目。"), "kei", "right", null));
    assert.deepEqual(diff(scene, again.text).added, ["[show kei right]"]);
  });

  test("a character a dialogue line brought on is moved on that line", () => {
    const doc = model();
    const edit = ok(placeCharacter(doc, rowOf(doc, "ナレーション。"), "aoi", "far-right", null));
    assert.deepEqual(diff(scene, edit.text), {added: ["@aoi[smile far-right] おはよう。"], removed: ["@aoi[smile right] おはよう。"]});
    kept(scene, edit.text);
    const refused = placeCharacter(doc, rowOf(doc, "ナレーション。"), "aoi", "far-right", {x: 10, y: 0});
    assert.deepEqual(refused, {ok: false, reason: "lineOffset", row: rowOf(doc, "@aoi[smile right] おはよう。"), line: 4}, "a line takes no offset: refused, with its line");
  });

  test("inside a branch only that branch's lines count, and the branch stays whole", () => {
    const text = scene.replace("  @kei 行こう。", "  [move kei far-left]\n  @kei 行こう。");
    const doc = model(text);
    // In the other branch, kei was last placed by the [show] above the choice.
    const other = ok(placeCharacter(doc, rowOf(doc, "@aoi 待とう。"), "kei", "center", null));
    assert.deepEqual(diff(text, other.text).added, ["[show kei center]"]);
    const same = ok(placeCharacter(doc, rowOf(doc, "@kei 行こう。"), "kei", "center", null));
    assert.deepEqual(diff(text, same.text).added, ["  [move kei center]"]);
    kept(text, same.text);
  });

  test("dragging off the edge writes [hide] where the selected line shows the character gone", () => {
    const doc = model();
    const edit = ok(removeCharacter(doc, rowOf(doc, "@aoi[smile right] おはよう。"), "kei"));
    assert.ok(edit.text.includes("[show kei left]\n[hide kei]\n@aoi[smile right] おはよう。"), "before the line of text, so that line shows it");
    kept(scene, edit.text);
    const at = model(edit.text);
    assert.deepEqual(simulateStage(at.blocks, rowOf(at, "@aoi[smile right] おはよう。")).characters.map((item) => item.alias), ["aoi"]);
    assert.equal(at.blocks[edit.row]?.lines[0], "@aoi[smile right] おはよう。", "the line the author was on stays selected");
    assert.equal(edit.line, 4, "the line it wrote");
    // Inside a speaker's lines the line keeps its speaker (a command does not end a speaker block).
    const inBlock = ok(removeCharacter(doc, rowOf(doc, "一行目。"), "kei"));
    kept(scene, inBlock.text);
  });

  test("in an option's lines it stays in that option; on the [choice] line it goes before the choice", () => {
    const doc = model();
    const inside = ok(removeCharacter(doc, rowOf(doc, "- 待つ"), "kei"));
    assert.ok(inside.text.includes("- 待つ\n  [hide kei]\n  @aoi 待とう。"));
    kept(scene, inside.text);
    const head = ok(removeCharacter(doc, rowOf(doc, "[choice duration=5s default=2]"), "kei"));
    assert.ok(head.text.includes("[hide kei]\n[choice duration=5s default=2]"));
    kept(scene, head.text);
  });

  test("dropping a character from the cast shows it at the slot; one on stage is moved instead", () => {
    const doc = model();
    const shown = ok(showCharacter(doc, rowOf(doc, "ナレーション。"), "mio", "center-left", false));
    assert.deepEqual(diff(scene, shown.text).added, ["[show mio center-left]"]);
    const arranged = ok(showCharacter(doc, rowOf(doc, "ナレーション。"), "mio", undefined, false));
    assert.deepEqual(diff(scene, arranged.text).added, ["[show mio]"]);
    const moved = ok(showCharacter(doc, rowOf(doc, "ナレーション。"), "kei", "far-left", true));
    assert.deepEqual(diff(scene, moved.text).added, ["[show kei far-left]"]);
  });

  test("another face: on the character's own line, else a [face] line where the selected line shows it", () => {
    const doc = model();
    const own = ok(setExpression(doc, rowOf(doc, "@aoi[smile right] おはよう。"), "aoi", "angry"));
    assert.deepEqual(diff(scene, own.text).added, ["@aoi[angry right] おはよう。"]);
    const other = ok(setExpression(doc, rowOf(doc, "@aoi[smile right] おはよう。"), "kei", "sad"));
    assert.ok(other.text.includes("[face kei sad]\n@aoi[smile right] おはよう。"));
    kept(scene, other.text);
    const show = ok(setExpression(doc, rowOf(doc, "[show kei left]"), "kei", "sad"));
    assert.deepEqual(diff(scene, show.text).added, ["[show kei left sad]"], "the expression and the position go in either order");
  });

  test("framing the camera writes one [camera] line and updates it; 回到自動 takes it away", () => {
    const doc = model();
    const row = rowOf(doc, "ナレーション。");
    const framed = ok(frameCamera(doc, row, {x: 120.4, y: -30, zoom: 1.2345}));
    assert.ok(framed.text.includes("[endchoice]\n[camera x=120 y=-30 zoom=1.23]\nナレーション。"));
    // Framing again from the same line changes that line, not another.
    const next = model(framed.text);
    const again = ok(frameCamera(next, rowOf(next, "ナレーション。"), {x: 0, y: 0, zoom: 1.5}));
    assert.deepEqual(diff(scene, again.text).added, ["[camera x=0 y=0 zoom=1.5]"]);
    const reset = ok(resetCamera(model(again.text), rowOf(model(again.text), "ナレーション。")));
    assert.equal(reset.text, scene, "back to the scene as it was, byte for byte");
    assert.deepEqual(resetCamera(doc, row), {ok: false, reason: "noRow"});
  });

  test("回到自動 takes away only a framed shot: a camera move, a preset or [camera reset] the author wrote stays", () => {
    for (const written of ["[camera reset]", "[camera rack-focus kei 1s]", "[camera push-in kei amount=0.4]", "[camera still]", "[camera reset duration=600ms]"]) {
      const text = scene.replace("ナレーション。", `${written}\nナレーション。`);
      const doc = model(text);
      assert.deepEqual(cameraRow(doc.blocks, rowOf(doc, "ナレーション。")), -1, written);
      assert.deepEqual(resetCamera(doc, rowOf(doc, "ナレーション。")), {ok: false, reason: "noRow"}, written);
    }
    // A move after a framed shot: the shot no longer frames what is shown, so nothing to take away either.
    const moved = model(scene.replace("ナレーション。", "[camera x=10 y=0 zoom=1.2]\n[camera reset]\nナレーション。"));
    assert.equal(cameraRow(moved.blocks, rowOf(moved, "ナレーション。")), -1);
    // A framed shot further back (a line of text between) is still the one framing the line.
    const shot = scene.replace("ナレーション。", "[camera x=10 y=0 zoom=1.2]\nナレーション。\n二度目。");
    const back = model(shot);
    const removed = ok(resetCamera(back, rowOf(back, "二度目。")));
    assert.equal(removed.text, scene.replace("ナレーション。", "ナレーション。\n二度目。"));
  });

  test("a background replaces the [bg] that shows it, or starts from the selected line", () => {
    const doc = model();
    const replaced = ok(setBackground(doc, rowOf(doc, "ナレーション。"), "night_street", "replace"));
    assert.deepEqual(diff(scene, replaced.text), {added: ["[bg night_street]"], removed: ["[bg street]"]});
    const here = ok(setBackground(doc, rowOf(doc, "ナレーション。"), "night_street", "here"));
    assert.ok(here.text.includes("[endchoice]\n[bg night_street]\nナレーション。") && here.text.includes("[bg street]"));
    kept(scene, here.text);
  });
});

describe("what cannot be expressed is refused, with the line to open", () => {
  test("a character a custom command placed, and a value the Story computes", () => {
    setMacroCommands(macrosOfText("[macro enter who]\n[show %who left]\n[endmacro]\n", "Story/_macros.pxstory", true).map(macroCommandSpecOf));
    try {
      const text = "*start\n[enter kei]\n@kei やあ。\n";
      const doc = model(text);
      assert.deepEqual(placeCharacter(doc, 2, "kei", "right", null), {ok: false, reason: "macro", row: 1, line: 2});
      assert.deepEqual(setBackground(model("*start\n[bg {place}]\nx\n"), 2, "room", "replace"), {ok: false, reason: "computed", row: 1, line: 2});
      assert.deepEqual(placeCharacter(model("*start\n[move kei {where}]\nx\n"), 2, "kei", "left", null), {ok: false, reason: "computed", row: 1, line: 2});
    } finally {
      setMacroCommands([]);
    }
  });

  test("a character not on stage has no line to move; an edit that would change a speaker is refused", () => {
    const doc = model();
    assert.deepEqual(placeCharacter(doc, 1, "kei", "left", null), {ok: false, reason: "noRow"});
    const before = parseStoryText("@kei\n一行目。\n二行目。\n").blocks;
    const after = parseStoryText("@kei\n一行目。\n\n二行目。\n").blocks;
    assert.equal(keepsStory(before, after), false, "a blank line would end kei's lines");
  });
});

describe("a gesture is one undo step and writes only its scene", () => {
  const h = setupHarness();

  test("the edit undoes in one step; the other files are never written", async () => {
    const crlf = `﻿${scene.replace(/\n/gu, "\r\n")}`;
    h.project({"Story/main.pxstory": crlf, "Story/other.pxstory": "*other\nほか。\n"});
    await h.open();
    await h.load(storyPath);
    h.bridge.writes.length = 0;
    const doc = parseStoryText(useProject.getState().documents[storyPath]!.text);
    const edit = ok(removeCharacter(doc, rowOf(doc, "ナレーション。"), "kei"));
    assert.ok(edit.text.startsWith("﻿"), "the byte order mark kept");
    assert.ok(edit.text.includes("[endchoice]\r\n[hide kei]\r\nナレーション。\r\n"), "the file's own line endings");
    assert.ok(writeWithHistory(storyPath, edit.text, {group: "stage:1"}));
    await h.clock.advance(1000);
    assert.deepEqual([...new Set(h.bridge.writes.map((write) => write.path))], [storyPath], "only the scene");
    assert.equal(undo(storyPath, edit.text)?.text, crlf, "one step back to the file as it was");
  });
});
