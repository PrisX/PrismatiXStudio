// The Preview's first build after a project opens (src/lib/preview/runtime.ts
// loadGame): a build that stopped without a word about the project (its CLI
// worker ran out of memory or crashed) is built once more before the stage
// says 「遊戲沒有編譯成功」; a build with the project's own problems is not.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {setupHarness} from "../support/project-harness.ts";
import {loadGame, stoppedWithoutProblems, type PreviewBuild} from "../../src/lib/preview/runtime.ts";

const h = setupHarness();

const failed = (code: string): PreviewBuild => ({ok: false, output: "", runtimeIr: "", sourceMap: "", files: [], generation: 1, elapsedMs: 1,
  diagnostics: [{severity: "error", code, message: "stopped"}]});
const built: PreviewBuild = {ok: true, output: "/out", runtimeIr: "story.pxir.json", sourceMap: "story.map.json", files: [], generation: 2, elapsedMs: 1, diagnostics: []};

function serve(answers: PreviewBuild[]) {
  let calls = 0;
  h.bridge.handle("preview.build", () => answers[Math.min(calls++, answers.length - 1)]!);
  return () => calls;
}

test("a build that stopped without a word about the project is built once more", async () => {
  const calls = serve([failed("PXSTUDIO-PREVIEW-BUILD"), built]);
  const game = await loadGame("/work/retry");
  assert.equal(game?.build.runtimeIr, "story.pxir.json");
  assert.equal(calls(), 2);
});

test("only once: two stopped builds show that the game did not compile", async () => {
  const calls = serve([failed("PXSTUDIO-PREVIEW-BUILD")]);
  assert.equal(await loadGame("/work/twice"), null);
  assert.equal(calls(), 2);
});

test("the project's own problems are not built again", async () => {
  const calls = serve([failed("PXSTORY1001"), built]);
  assert.equal(await loadGame("/work/problem"), null);
  assert.equal(calls(), 1);
});

test("a build that stopped without a word about the project is built once more; a project's own problems are not", () => {
  const build = (diagnostics: {code: string}[], ok = false) => ({ok, diagnostics: diagnostics.map((item) => ({severity: "error", message: "", ...item}))});
  assert.equal(stoppedWithoutProblems(build([{code: "PXSTUDIO-PREVIEW-BUILD"}])), true);
  assert.equal(stoppedWithoutProblems(build([{code: "PXSTORY1001"}])), false);
  assert.equal(stoppedWithoutProblems(build([{code: "PXSTUDIO-PREVIEW-BUILD"}, {code: "PXSTORY1001"}])), false);
  assert.equal(stoppedWithoutProblems(build([])), false);
  assert.equal(stoppedWithoutProblems(build([{code: "PXSTUDIO-PREVIEW-BUILD"}], true)), false);
});
