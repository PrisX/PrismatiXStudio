// Selecting a line never changes the Story (the `[camera reset]` that
// vanished while lines were clicked through): every kind of line is
// selected, opened for editing and left again, the stage it shows is worked
// out, and the file on disk, the text in the store and the undo history stay
// exactly as they were. The stage's 回到自動 tool is available only where a
// framed shot is what it would take away: never for a move, a preset or
// `[camera reset]` the author wrote. The real store, history and save timers
// run against the fake bridge.
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {setupHarness, storyPath, useProject} from "../support/project-harness.ts";
import {canUndoEdit} from "../../src/lib/project/history.ts";
import {canUndo} from "../../src/lib/story/history.ts";
import {simulateStage} from "../../src/lib/story/stage.ts";
import {backgroundRow, cameraRow} from "../../src/lib/story/stage-edit.ts";
import {bindDoc, blocks, defaultTarget, flushEdits, select, startEdit, stopEdit, useEditor} from "../../src/workspaces/story/controller.ts";

const h = setupHarness();

// Every kind of line a scene has: label, staging, depth, caption, notice,
// dialogue, a speaker's block, narration, camera moves and a framed shot,
// performances, a variable, a condition, a comment, a choice and a jump.
const scene = [
  "*開始",
  "[bg street]",
  "[show 白音 normal left]",
  "[show 小春 normal right]",
  "[depth bg far]",
  "[depth 白音 back]",
  "[caption 三年前 · 東京]",
  "[notice 獲得了鑰匙]",
  "@白音 這條街，你還記得嗎？",
  "[camera rack-focus 小春 1s]",
  "@小春",
  "……記得。",
  "還記得。",
  "",
  "[perform impact 小春]",
  "旁白一行。",
  "[camera reset]",
  "@白音 結束。",
  "[camera still]",
  "[camera push-in 白音 amount=0.4]",
  "[camera x=10 y=0 zoom=1.2]",
  "@白音 特寫。",
  "[set 金錢=20]",
  "[if 金錢 >= 10]",
  "  有錢。",
  "[else]",
  "  沒錢。",
  "[endif]",
  "# 註解",
  "[choice]",
  "- 走",
  "  @白音 走吧。",
  "- 留",
  "  [jump 結尾]",
  "[endchoice]",
  "",
  "*結尾",
  "[end]",
].join("\n") + "\n";

async function openScene(text: string) {
  h.project({"Story/main.pxstory": text});
  await h.open();
  await h.load(storyPath);
  useEditor.setState({path: storyPath});
  bindDoc(storyPath, useProject.getState().documents[storyPath]!.text);
  h.bridge.writes.length = 0;
}

describe("selecting a line never changes the Story", () => {
  test("every line kind: selected, opened and left, the stage worked out: the file stays byte for byte", async (t) => {
    await openScene(scene);
    // A variable line moves the focus to its fields on the next frame: no frames here.
    const frame = (globalThis as {requestAnimationFrame?: unknown}).requestAnimationFrame;
    Object.assign(globalThis, {requestAnimationFrame: () => 0});
    t.after(() => Object.assign(globalThis, {requestAnimationFrame: frame}));
    const count = blocks().length;
    assert.ok(count > 25, `every kind of line is a row (${count})`);
    const kinds = new Set<string>();
    for (let index = 0; index < count; index += 1) {
      const block = blocks()[index]!;
      kinds.add(block.kind === "command" ? `[${block.name}]` : block.kind);
      select(index);
      // What the inspector and the stage read for the selected line.
      simulateStage(blocks(), index);
      cameraRow(blocks(), index);
      backgroundRow(blocks(), index);
      // Opening its fields (a click into the panel) and leaving them.
      if (defaultTarget(block)) startEdit(index);
      flushEdits();
      stopEdit({focus: false});
      await h.clock.advance(50);
      assert.equal(useProject.getState().documents[storyPath]?.text, scene, `after line ${index + 1} (${block.lines[0] ?? ""})`);
    }
    for (const kind of ["label", "[bg]", "[show]", "[depth]", "[caption]", "[notice]", "[camera]", "[perform]", "[set]", "[jump]", "choiceHead", "option"]) {
      assert.ok([...kinds].some((seen) => seen === kind), `a ${kind} line was selected (saw ${[...kinds].join(" ")})`);
    }
    await useProject.getState().saveAll();
    await h.clock.advance(2000);
    assert.deepEqual(h.bridge.writes, [], "nothing written to disk");
    assert.equal(useProject.getState().documents[storyPath]?.text, scene);
    assert.equal(canUndo(storyPath), false, "no undo step");
    assert.equal(canUndoEdit(storyPath), false);
  });

  test("回到自動 is offered only where a framed shot frames the line, never for a move or [camera reset]", async () => {
    await openScene(scene);
    const rowOf = (line: string) => blocks().findIndex((block) => block.lines.some((item) => item.trim() === line));
    // After a rack focus, a reset, a still or a push-in: nothing to take away.
    for (const line of ["@小春", "旁白一行。", "[camera reset]", "@白音 結束。", "[camera still]", "[camera push-in 白音 amount=0.4]"]) {
      assert.equal(cameraRow(blocks(), rowOf(line)), -1, line);
    }
    // The framed shot (and the line it frames) can go back to automatic.
    const shot = rowOf("[camera x=10 y=0 zoom=1.2]");
    assert.equal(cameraRow(blocks(), shot), shot);
    assert.equal(cameraRow(blocks(), rowOf("@白音 特寫。")), shot);
  });
});
