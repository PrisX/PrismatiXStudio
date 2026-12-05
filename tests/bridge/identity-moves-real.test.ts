// Save identities across moves, with the real engine: each kind of
// block-mode move (reordering a choice's options, moving lines, moving a
// whole choice, moving lines into the next option, cutting lines and pasting
// them elsewhere in the scene) is made the way the editor makes it
// (lib/story/choice-edit.ts, edit-guard.ts), tracked the way the store
// tracks it (lib/story/identity-moves.ts) and saved through the bridge's
// story.syncIds into a real project's sidecar. Every line the edit kept
// must keep its save identity, also in a scene whose two choices read alike
// line for line (a duplicated choice), where only the editor knows which
// copy a line is. Without the editor's moves (a text-mode edit) the engine
// matches on its own (options as units since e3233a78): every kept line keeps
// its identity except the documented limit, asserted below.
//
// Needs a built engine: PRISMATIX_ENGINE_ROOT pointing at a PrismatiXEngine
// checkout. Skipped otherwise.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, describe, test} from "node:test";
import {pathToFileURL} from "node:url";
import {deleteUnits, moveUnits, moveUnitsToOption, pasteRows, type RowsEdit} from "../../src/lib/story/choice-edit.ts";
import {settleRowsEdit, type EditKind} from "../../src/lib/story/edit-guard.ts";
import {noteCut, notePaste, noteRowsEdit, resetStoryMoves, takeStoryMoves, trackStoryWrite, type StoryMove} from "../../src/lib/story/identity-moves.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";
import {methods} from "../../bridge/methods-story.ts";
import {stopStoryWorkers} from "../../bridge/story-workers.ts";
import {storyCapabilities} from "../../bridge/story-capabilities.ts";
import {setAdjacentChoicesProbe} from "../../src/lib/story/sdk-version.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const sdkEntry = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src", "index.js") : "";
const skip = !engineRoot ? "PRISMATIX_ENGINE_ROOT is not set" : !existsSync(sdkEntry) ? "the engine's SDK is not built" : false;

interface Sdk {
  externalizeStoryIds(source: string, options: {path: string}): {valid: boolean; source?: string; map?: unknown; diagnostics: unknown[]};
  serializeStoryIdentityMap(map: unknown): string;
  parseStory(source: string, path: string): {nodes: {kind: string; name?: string; span: {start: {line: number}}}[]};
}

const option = (choice: string, index: number) => [`- 選項${index}`, `  ${choice}第${index}個選項的話。`, "  [add 好感度 1]"];
const choice = (name: string, order: number[]) => ["[choice]", ...order.flatMap((index) => option(name, index)), "[endchoice]"];

/** A scene with two choices; `twins` makes the second read exactly like the first (a duplicated choice). */
function scene(twins: boolean): string {
  return [
    "[var 好感度=0]",
    "*開始",
    "開場。",
    "旁白的一句。",
    ...choice("", [1, 2, 3]),
    "中間。",
    ...choice(twins ? "" : "後來", [1, 2, 3]),
    "結尾。",
    "",
  ].join("\n");
}

const rel = "Story/main.pxstory";

/** The first line of each row (lib/story/editor-ops.ts lineStarts). */
function lineStarts(blocks: readonly {lines: readonly string[]}[]): number[] {
  const starts: number[] = [];
  let line = 0;
  for (const block of blocks) {
    starts.push(line);
    line += block.lines.length;
  }
  return starts;
}

/** Each observable operation's identity, by its 1-based line. */
function identities(sdk: Sdk, source: string, mapText: string): Map<number, string> {
  const map = JSON.parse(mapText) as {entries: {id?: string; sourceId?: string}[]};
  const nodes = sdk.parseStory(source, rel).nodes.filter((node) => node.kind !== "comment" && node.kind !== "speaker" &&
    !(node.kind === "command" && ["id", "choice.wait", "macro", "var"].includes(node.name ?? "")));
  assert.equal(nodes.length, map.entries.length, "the sidecar lists every operation");
  return new Map(nodes.map((node, index) => [node.span.start.line, map.entries[index]!.id ?? map.entries[index]!.sourceId!]));
}

/** The row whose first line reads `text` (the nth such row). */
function rowOf(text: string, nth = 0): number {
  const model = parseStoryText(current);
  const starts = lineStarts(model.blocks);
  const lines = current.split("\n");
  let seen = 0;
  for (let row = 0; row < model.blocks.length; row += 1) {
    if (lines[starts[row]!]!.trim() === text && seen++ === nth) return row;
  }
  throw new Error(`no row ${text} #${nth}`);
}

let current = "";
/** For each line of `current` (0-based), the line of the saved text it is, or -1 (the test's own record of the edit). */
let truth: number[] = [];

/** One block-mode edit, as the controller writes it. */
function edit(make: (model: ReturnType<typeof parseStoryText>) => RowsEdit | null, kind: EditKind, pasted?: string) {
  const model = parseStoryText(current);
  const settled = settleRowsEdit(model, make(model)!, kind);
  assert.ok(!("refused" in settled), `the ${kind} is made (${"refused" in settled ? settled.refused : ""})`);
  if ("refused" in settled) return;
  trackStoryWrite(rel, current, settled.text, undefined);
  noteRowsEdit(rel, settled.origins!, settled.moved);
  if (pasted !== undefined) notePaste(rel, pasted, settled.origins!.flatMap((origin, line) => (origin < 0 ? [line] : [])));
  truth = settled.origins!.map((origin) => (origin < 0 ? -1 : truth[origin]!));
  current = settled.text;
}

describe("save identities across moves, with the real engine", {skip}, () => {
  let sdk: Sdk;
  let root = "";
  let storyPath = "";
  after(async () => {
    setAdjacentChoicesProbe(null);
    await stopStoryWorkers();
    if (root) await rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
  });

  /** Writes a fresh scene and its sidecar; returns the saved text. */
  async function start(twins: boolean): Promise<string> {
    sdk ??= await import(pathToFileURL(sdkEntry).href) as Sdk;
    // This engine makes two choices in a row two menus: moving a choice next to another is allowed.
    setAdjacentChoicesProbe((await storyCapabilities(sdkEntry)).adjacentChoices);
    if (!root) {
      root = await mkdtemp(path.join(tmpdir(), "studio-id-moves-"));
      await mkdir(path.join(root, "Story"), {recursive: true});
      await writeFile(path.join(root, "prismatix.json"), JSON.stringify({
        name: "moves", id: "44444444-4444-4444-8444-444444444444", defaultLocale: "zh-TW", resolution: {width: 1280, height: 720},
      }));
      storyPath = path.join(root, "Story", "main.pxstory").replaceAll("\\", "/");
    }
    const made = sdk.externalizeStoryIds(scene(twins), {path: rel});
    assert.equal(made.valid, true, JSON.stringify(made.diagnostics));
    await writeFile(storyPath, made.source!);
    await writeFile(`${storyPath}.pxids.json`, sdk.serializeStoryIdentityMap(made.map));
    current = made.source!;
    truth = current.split("\n").map((_, line) => line);
    resetStoryMoves(rel, current);
    return current;
  }

  /** Saves `current` through the bridge (with the editor's moves or without) and compares every kept line's identity. */
  async function save(saved: string, withMoves: boolean): Promise<{kept: number; lost: string[]; moves: StoryMove[]}> {
    const before = identities(sdk, saved, await readFile(`${storyPath}.pxids.json`, "utf8"));
    const moves = takeStoryMoves(rel, saved, current);
    await writeFile(storyPath, current);
    const result = await methods["story.syncIds"]({projectRoot: root, path: storyPath, ...(withMoves && moves.length > 0 ? {moves, previousSource: saved} : {})}, {emit: () => {}});
    assert.equal(result.status, "updated", JSON.stringify(result));
    const now = identities(sdk, current, await readFile(`${storyPath}.pxids.json`, "utf8"));
    const lines = current.split("\n");
    const lost: string[] = [];
    let kept = 0;
    truth.forEach((from, to) => {
      if (from < 0 || !now.has(to + 1)) return;
      if (before.get(from + 1) === now.get(to + 1)) kept += 1;
      else lost.push(`${from + 1}->${to + 1} ${lines[to]!.trim()}`);
    });
    return {kept, lost, moves};
  }

  const kinds: {name: string; make(): void}[] = [
    {name: "reordering the second choice's options", make: () => {
      edit((model) => moveUnits(model.blocks, rowOf("- 選項1", 1), rowOf("- 選項1", 1), 1), "move");
      edit((model) => moveUnits(model.blocks, rowOf("- 選項3", 1), rowOf("- 選項3", 1), -1), "move");
    }},
    {name: "reordering the first choice's options", make: () => {
      edit((model) => moveUnits(model.blocks, rowOf("- 選項2", 0), rowOf("- 選項2", 0), -1), "move");
    }},
    {name: "moving a line down past a choice", make: () => {
      edit((model) => moveUnits(model.blocks, rowOf("旁白的一句。"), rowOf("旁白的一句。"), 1), "move");
    }},
    {name: "moving a whole choice down", make: () => {
      edit((model) => moveUnits(model.blocks, rowOf("[choice]", 0), rowOf("[choice]", 0), 1), "move");
    }},
    {name: "moving an option's line into the next option", make: () => {
      edit((model) => moveUnitsToOption(model.blocks, rowOf("[add 好感度 1]", 3), rowOf("[add 好感度 1]", 3), 1), "move");
    }},
    {name: "cutting a line and pasting it further down", make: () => {
      const model = parseStoryText(current);
      const row = rowOf("開場。");
      const line = lineStarts(model.blocks)[row]!;
      const text = current.split("\n")[line]!;
      noteCut(rel, line, line, text);
      edit((m) => deleteUnits(m.blocks, row, row), "delete");
      edit((m) => pasteRows(m.blocks, rowOf("中間。") + 1, [text]), "paste", text);
    }},
  ];

  for (const twins of [false, true]) {
    for (const kind of kinds) {
      test(`${kind.name}${twins ? " (two choices that read alike)" : ""}: every kept line keeps its identity`, async () => {
        const saved = await start(twins);
        kind.make();
        const {kept, lost, moves} = await save(saved, true);
        assert.deepEqual(lost, [], `lines that lost their identity (moves ${JSON.stringify(moves)})`);
        assert.ok(kept > 10);
      });
    }
  }

  test("a block the editor moved goes to the engine as one entry with its line count", async () => {
    const saved = await start(false);
    edit((model) => moveUnits(model.blocks, rowOf("[choice]", 0), rowOf("[choice]", 0), 1), "move");
    const {lost, moves} = await save(saved, true);
    assert.deepEqual(lost, []);
    assert.ok(moves.some((move) => (move.lines ?? 1) >= 9), `a whole choice is one block entry: ${JSON.stringify(moves)}`);
    assert.ok(moves.length < 9, `not one entry per line: ${JSON.stringify(moves)}`);
  });

  // Without the editor's moves (an edit in the text view): the engine's own
  // matching. Since engine e3233a78 options are matched as units within their
  // choice and a line that occurs once is matched wherever it went, so every
  // kept line keeps its identity, also in a scene whose two choices read
  // alike. The one documented limit (docs/story-reference.md, "What --sync
  // guarantees"): a line whose text repeats, moved in the same edit as lines
  // that read the same (here an option's [add 好感度 1] moved next to the
  // next option's own [add 好感度 1]), cannot be told from its twin.
  const limit = "moving an option's line into the next option";
  const report: string[] = [];
  for (const twins of [false, true]) {
    for (const kind of kinds) {
      test(`without the editor's moves, ${kind.name}${twins ? " (two choices that read alike)" : ""}: ${kind.name === limit ? "only the moved twin line is renewed" : "every kept line keeps its identity"}`, async () => {
        const saved = await start(twins);
        // The line the limit case moves: the fourth [add 好感度 1] (1-based line of the saved text).
        const movedFrom = saved.split("\n").map((line, index) => [line.trim(), index + 1] as const)
          .filter(([text]) => text === "[add 好感度 1]")[3]![1];
        kind.make();
        const {lost} = await save(saved, false);
        if (kind.name === limit) {
          // Exactly the moved line, whose text repeats in the scene, and nothing else.
          assert.equal(lost.length, 1, lost.join("; "));
          assert.match(lost[0]!, new RegExp(`^${movedFrom}->\\d+ \\[add 好感度 1\\]$`, "u"));
          assert.ok(current.split("\n").filter((line) => line.trim() === "[add 好感度 1]").length > 1);
        } else assert.deepEqual(lost, []);
        report.push(`${twins ? "twins" : "plain"} / ${kind.name}: ${lost.length === 0 ? "all kept" : `${lost.length} lost: ${lost.join("; ")}`}`);
      });
    }
  }
  test("what the engine alone keeps (report)", () => {
    // Printed for the record: which lines that read alike change identity without the editor's moves.
    console.log(`identity sync without moves:\n  ${report.join("\n  ")}`);
  });
});
