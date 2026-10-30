// How often the Story views render again for live diagnostics while the
// author types (src/workspaces/story/live-check.ts, src/lib/project/diagnostics.ts,
// src/lib/story/block-problems.ts). Without a DOM, a view's renders are
// counted where they start: a component subscribed with `useProject(selector)`
// renders again exactly when its selector's result is a new value (by
// Object.is; `useShallow` hands back the previous one when it is shallowly
// equal). The selectors here are the ones the views use.
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {shallow} from "zustand/shallow";
import {setupHarness, useProject} from "../support/project-harness.ts";
import type {StoryCheckDiagnostic} from "../../src/lib/host/bridge.ts";
import {fileDiagnosticsOf, problemCountsOf, replaceFileDiagnostics, sameDiagnostic} from "../../src/lib/project/diagnostics.ts";
import type {Diagnostic, ProjectState} from "../../src/lib/project/store.ts";
import {problemsByBlock} from "../../src/lib/story/block-problems.ts";
import {applyLiveCheck} from "../../src/workspaces/story/live-check.ts";

const h = setupHarness();

/** Counts the renders a `useProject(select)` subscription causes (with `useShallow` when `shallowly`). */
function renders<T>(select: (state: ProjectState) => T, shallowly = false) {
  let last = select(useProject.getState());
  const counter = {count: 0, stop: () => {}};
  counter.stop = useProject.subscribe((state) => {
    const next = select(state);
    if (Object.is(next, last) || (shallowly && shallow(next, last))) return;
    last = next;
    counter.count += 1;
  });
  return counter;
}

/** The update the live check made before: the scene's problems always replaced by new objects. */
function applyLiveCheckBefore(root: string, path: string, found: readonly StoryCheckDiagnostic[]) {
  const rel = path.slice(root.length + 1);
  const live: Diagnostic[] = found.filter((item) => item.severity !== "information").map((item) => ({
    severity: item.severity, code: item.code, message: item.message, path: rel,
    span: {path: rel, start: {line: item.line, column: item.column}, end: {line: item.endLine, column: item.endColumn}},
    file: path, line: item.line, column: item.column,
  }));
  const lower = path.toLowerCase();
  useProject.setState((state) => ({diagnostics: [...state.diagnostics.filter((item) => item.file?.toLowerCase() !== lower), ...live]}));
}

const problem = (line: number, code = "PXSTORY1199", message = "Unknown command"): StoryCheckDiagnostic =>
  ({severity: "error", code, message, line, column: 1, endLine: line, endColumn: 0});

/** Every subscription the Story workspace and status bar hold on the problem list, before and after. */
function storyViews(path: string, narrow: boolean) {
  const all = (state: ProjectState) => state.diagnostics;
  return narrow
    ? {
      blockEditor: renders(fileDiagnosticsOf(path), true),
      inspector: renders(fileDiagnosticsOf(path), true),
      sourceEditor: renders(fileDiagnosticsOf(path), true),
      navigator: renders(problemCountsOf, true),
      statusBar: renders(all),
    }
    : {blockEditor: renders(all), inspector: renders(all), sourceEditor: renders(all), navigator: renders(all), statusBar: renders(all)};
}

const total = (views: Record<string, {count: number; stop(): void}>) => {
  const sum = Object.values(views).reduce((count, view) => count + view.count, 0);
  for (const view of Object.values(views)) view.stop();
  return sum;
};

async function openScenes() {
  h.project({"Story/a.pxstory": "*start\nhello\n", "Story/b.pxstory": "*start\nbye\n"});
  await h.open();
  return {a: h.abs("Story/a.pxstory"), b: h.abs("Story/b.pxstory")};
}

describe("live diagnostics while typing", () => {
  test("pauses that find the same problems render nothing again", async () => {
    const {a} = await openScenes();
    applyLiveCheck(h.root, a, [problem(2), problem(5, "PXSTORY1201", "Missing label")]);
    const before = storyViews(a, false);
    for (let pause = 0; pause < 20; pause += 1) applyLiveCheckBefore(h.root, a, [problem(2), problem(5, "PXSTORY1201", "Missing label")]);
    const renderedBefore = total(before);
    applyLiveCheck(h.root, a, [problem(2), problem(5, "PXSTORY1201", "Missing label")]);
    const after = storyViews(a, true);
    const list = useProject.getState().diagnostics;
    for (let pause = 0; pause < 20; pause += 1) applyLiveCheck(h.root, a, [problem(2), problem(5, "PXSTORY1201", "Missing label")]);
    assert.equal(renderedBefore, 100, "before: five views, twenty pauses");
    assert.equal(total(after), 0, "after: nothing changed, nothing renders");
    assert.equal(useProject.getState().diagnostics, list, "the list itself is kept");
  });

  test("a clean scene staying clean renders nothing", async () => {
    const {a} = await openScenes();
    const views = storyViews(a, true);
    for (let pause = 0; pause < 10; pause += 1) applyLiveCheck(h.root, a, []);
    assert.equal(total(views), 0);
  });

  test("another scene's problems leave this scene's views alone", async () => {
    const {a, b} = await openScenes();
    applyLiveCheck(h.root, a, [problem(2)]);
    applyLiveCheck(h.root, b, [problem(3)]);
    const editor = renders(fileDiagnosticsOf(a), true);
    const navigator = renders(problemCountsOf, true);
    applyLiveCheck(h.root, b, [problem(4)]);
    assert.equal(editor.count, 0, "the editor of a does not render");
    assert.equal(navigator.count, 0, "b still has one problem: the counts are the same");
    applyLiveCheck(h.root, b, [problem(4), problem(6)]);
    assert.equal(editor.count, 0);
    assert.equal(navigator.count, 1, "b's count went up");
    editor.stop();
    navigator.stop();
  });

  test("a real change renders the scene's views once, and keeps the problems that did not change", async () => {
    const {a} = await openScenes();
    applyLiveCheck(h.root, a, [problem(2), problem(5)]);
    const [first, second] = useProject.getState().diagnostics;
    const views = storyViews(a, true);
    applyLiveCheck(h.root, a, [problem(2), problem(7)]);
    assert.equal(views.blockEditor.count, 1);
    assert.equal(views.navigator.count, 0, "still two problems");
    total(views);
    const [kept, added] = useProject.getState().diagnostics;
    assert.equal(kept, first, "the problem on line 2 is the same object");
    assert.notEqual(added, second);
    assert.equal(added!.line, 7);
  });

  test("a validation's list is replaced as before; a check for another project changes nothing", async () => {
    const {a, b} = await openScenes();
    // A validation put a's problems before b's.
    const fromValidation: Diagnostic[] = [
      {severity: "error", code: "X", message: "m", file: a, line: 2},
      {severity: "warning", code: "Y", message: "n", file: b, line: 1},
    ];
    useProject.setState({diagnostics: fromValidation});
    applyLiveCheck(h.root, a, []);
    assert.deepEqual(useProject.getState().diagnostics.map((item) => item.code), ["Y"]);
    const list = useProject.getState().diagnostics;
    applyLiveCheck("/elsewhere", a, [problem(1)]);
    assert.equal(useProject.getState().diagnostics, list);
  });
});

describe("replacing one file's problems", () => {
  const item = (file: string, line: number, code = "C"): Diagnostic => ({severity: "error", code, message: "m", file, line, span: {path: file, start: {line, column: 1}, end: {line, column: 0}}});

  test("nothing changes when the file already ends the list with the same problems", () => {
    const list = [item("/p/b", 1), item("/p/a", 2), item("/p/a", 3)];
    assert.equal(replaceFileDiagnostics(list, "/P/A", [item("/p/a", 2), item("/p/a", 3)]), null);
  });

  test("the same problems elsewhere in the list move to its end, as the live check always did", () => {
    const list = [item("/p/a", 2), item("/p/b", 1)];
    const next = replaceFileDiagnostics(list, "/p/a", [item("/p/a", 2)])!;
    assert.deepEqual(next.map((entry) => entry.file), ["/p/b", "/p/a"]);
    assert.equal(next[1], list[0], "the object is kept");
  });

  test("changed problems are new, unchanged ones kept, others untouched", () => {
    const list = [item("/p/b", 1), item("/p/a", 2), item("/p/a", 3)];
    const next = replaceFileDiagnostics(list, "/p/a", [item("/p/a", 3), item("/p/a", 9)])!;
    assert.equal(next[0], list[0]);
    assert.equal(next[1], list[2]);
    assert.equal(next[2]!.line, 9);
    assert.equal(sameDiagnostic(item("/p/a", 1), item("/p/a", 1, "D")), false);
    assert.equal(sameDiagnostic(item("/p/a", 1), {...item("/p/a", 1), span: {path: "/p/a", start: {line: 1, column: 2}, end: {line: 1, column: 0}}}), false);
  });
});

describe("problems by block", () => {
  const path = "/p/a.pxstory";
  const at = (line: number): Diagnostic => ({severity: "error", code: "C", message: `line ${line}`, file: path, line});
  // Blocks start at lines 0, 2, 5 and 9 (0-based); the text has 12 lines.
  const starts = [0, 2, 5, 9, 12];

  test("groups a file's problems by the block they fall in, ignoring other files and lineless ones", () => {
    const list = [at(1), at(3), at(4), at(10), {...at(4), file: "/p/b.pxstory"}, {...at(1), line: undefined}];
    const map = problemsByBlock(list, path.toUpperCase(), starts);
    assert.deepEqual([...map].map(([index, items]) => [index, items.map((item) => item.line)]), [[0, [1]], [1, [3, 4]], [3, [10]]]);
  });

  test("rows keep their lists, and the toolbar its map, while the problems are the same", () => {
    const list = [at(1), at(3), at(4)];
    const first = problemsByBlock(list, path, starts);
    assert.equal(problemsByBlock([...list], path, starts, first), first, "the same problems: the same map");
    const changed = problemsByBlock([list[0]!, list[1]!, list[2]!, at(10)], path, starts, first);
    assert.notEqual(changed, first);
    assert.equal(changed.get(0), first.get(0), "block 0's row keeps its array");
    assert.equal(changed.get(1), first.get(1));
    assert.deepEqual(changed.get(3)!.map((item) => item.line), [10]);
    // A line typed above moves the problems one block down: those rows change.
    const shifted = problemsByBlock(list, path, [0, 1, 2, 5, 9, 12], first);
    assert.notEqual(shifted.get(1), first.get(1));
  });
});
