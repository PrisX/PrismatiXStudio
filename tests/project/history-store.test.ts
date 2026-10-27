// Edit history stores older texts as splices (src/lib/project/history-store.ts).
// Whatever the sequence of records, merges, undos, redos and dropped steps,
// every text that comes back must be exactly the one recorded: checked
// against a plain model that keeps every text whole. Undo refuses a step whose
// files changed since by comparing these texts, so they must be exact.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {applySplice, spliceBetween, StepStack, TextStack, type TextChange} from "../../src/lib/project/history-store.ts";

function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** A small edit of `text`: insert, delete or replace a few characters somewhere. */
function edit(next: () => number, text: string): string {
  const at = Math.floor(next() * (text.length + 1));
  const kind = next();
  const piece = ["字", "ab", "\n", "「」", ""][Math.floor(next() * 5)]!;
  if (kind < 0.4) return text.slice(0, at) + piece + text.slice(at);
  if (kind < 0.7) return text.slice(0, at) + text.slice(at + 1 + Math.floor(next() * 4));
  return text.slice(0, at) + piece + text.slice(at + 2);
}

test("a splice turns the newer text into the older one", () => {
  for (const [newer, older] of [["abc", "abc"], ["", "x"], ["x", ""], ["hello world", "hello brave world"], ["aaaa", "aa"], ["字字", "字a字"]]) {
    assert.equal(applySplice(newer!, spliceBetween(newer!, older!)), older);
  }
});

test("a document's text history gives back every recorded text", () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const next = random(seed);
    const limit = 25;
    const undo = new TextStack<{text: string; at: number}>();
    const redo = new TextStack<{text: string; at: number}>();
    const plainUndo: string[] = [];
    const plainRedo: string[] = [];
    let current = "第一行\n第二行\n".repeat(1 + Math.floor(next() * 20));
    for (let step = 0; step < 400; step += 1) {
      const choice = next();
      if (choice < 0.55) {
        // A change: record the text before it (sometimes merged into the last entry).
        const changed = edit(next, current);
        if (next() < 0.3 && undo.length > 0) undo.last()!.at = step;
        else {
          undo.push({text: current, at: step});
          plainUndo.push(current);
          if (undo.length > limit) {
            undo.shift();
            plainUndo.shift();
          }
        }
        redo.clear();
        plainRedo.length = 0;
        current = changed;
      } else if (choice < 0.8) {
        const entry = undo.pop();
        assert.equal(entry?.text, plainUndo.pop(), `undo, seed ${seed} step ${step}`);
        if (entry) {
          redo.push({text: current, at: step});
          plainRedo.push(current);
          current = entry.text;
        }
      } else {
        const entry = redo.pop();
        assert.equal(entry?.text, plainRedo.pop(), `redo, seed ${seed} step ${step}`);
        if (entry) {
          undo.push({text: current, at: step});
          plainUndo.push(current);
          current = entry.text;
        }
      }
      assert.equal(undo.length, plainUndo.length);
      assert.equal(undo.last()?.text, plainUndo.at(-1));
    }
  }
});

interface Step {
  label: string;
  texts: Map<string, TextChange>;
  open: boolean;
}

const copy = (step: Step) => new Map([...step.texts].map(([path, change]) => [path, {...change}]));

test("multi-document steps give back every recorded text through undo and redo", () => {
  const paths = ["a.pxstory", "b.pxstory", "c.json", "d.txt"];
  for (let seed = 1; seed <= 60; seed += 1) {
    const next = random(seed * 7);
    const limit = 20;
    const undo = new StepStack<Step>();
    const redo = new StepStack<Step>();
    const plainUndo: Map<string, TextChange>[] = [];
    const plainRedo: Map<string, TextChange>[] = [];
    const files = new Map<string, string | null>(paths.map((path) => [path, next() < 0.2 ? null : `${path}\n`.repeat(30)]));
    const apply = (texts: Map<string, TextChange>, side: "before" | "after") => {
      for (const [path, change] of texts) files.set(path, change[side]);
    };
    for (let round = 0; round < 300; round += 1) {
      const choice = next();
      const top = undo.last();
      if (choice < 0.15 && top?.open && top.texts.size === 1) {
        // Typing on: the open step's one change takes the newer text.
        const [path, change] = [...top.texts][0]!;
        const after = edit(next, change.after ?? "");
        change.after = after;
        plainUndo.at(-1)!.get(path)!.after = after;
        files.set(path, after);
        redo.clear();
        plainRedo.length = 0;
      } else if (choice < 0.55) {
        // A new step over one to three documents: creations, edits and removals.
        if (top) top.open = false;
        const texts = new Map<string, TextChange>();
        for (const path of paths) {
          if (texts.size > 0 && next() < 0.6) continue;
          const before = files.get(path) ?? null;
          const roll = next();
          const after = roll < 0.1 ? null : before === null ? `new ${path}\n` : edit(next, roll < 0.2 ? edit(next, before) : before);
          if (after !== before) texts.set(path, {before, after});
        }
        if (texts.size === 0) continue;
        const step: Step = {label: `r${round}`, texts, open: texts.size === 1};
        plainUndo.push(copy(step));
        undo.push(step);
        if (undo.length > limit) {
          undo.shift();
          plainUndo.shift();
        }
        redo.clear();
        plainRedo.length = 0;
        apply(texts, "after");
      } else if (choice < 0.8) {
        const step = undo.pop();
        const expected = plainUndo.pop();
        assert.deepEqual(step && copy(step), expected, `undo, seed ${seed} round ${round}`);
        if (!step) continue;
        // History refuses a step whose files changed since: here they never do.
        for (const [path, change] of step.texts) assert.equal(files.get(path), change.after);
        apply(step.texts, "before");
        redo.push(step);
        plainRedo.push(expected!);
      } else {
        const step = redo.pop();
        const expected = plainRedo.pop();
        assert.deepEqual(step && copy(step), expected, `redo, seed ${seed} round ${round}`);
        if (!step) continue;
        for (const [path, change] of step.texts) assert.equal(files.get(path), change.before);
        apply(step.texts, "after");
        undo.push(step);
        plainUndo.push(expected!);
      }
      assert.equal(undo.length, plainUndo.length);
      if (undo.last()) assert.deepEqual(copy(undo.last()!), plainUndo.at(-1));
    }
  }
});

test("300 small edits of a large text keep about one copy of it", () => {
  const next = random(42);
  const stack = new TextStack<{text: string}>();
  let text = "一行文字，寫給測試。\n".repeat(25_000);
  for (let step = 0; step < 300; step += 1) {
    stack.push({text});
    text = edit(next, text);
  }
  const whole = 300 * text.length;
  assert.ok(stack.footprint() < 1.1 * text.length, `${stack.footprint()} characters held (whole texts: ${whole})`);

  const steps = new StepStack<Step>();
  let a = text;
  for (let step = 0; step < 300; step += 1) {
    const after = edit(next, a);
    steps.push({label: "", texts: new Map([["a", {before: a, after}]]), open: false});
    a = after;
  }
  // The newest step keeps its before and after whole.
  assert.ok(steps.footprint() < 2.1 * text.length, `${steps.footprint()} characters held by steps`);
});
