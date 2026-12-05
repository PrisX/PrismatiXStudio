// The block editor's operations on random Stories (fuzz-gen.ts): move a
// selection up or down, delete it, duplicate it, cut it and paste it
// somewhere else, the way the editor does them (lib/story/choice-edit.ts for
// the rows, lib/story/edit-guard.ts for what gets written). Every result the
// editor would write must keep the author's story:
//
// - no line gained or lost (blank lines aside: a blank line may be added to
//   end a speaker's lines);
// - every line keeps its speaker, unless the edit dropped it between two of a
//   speaker's lines and said so;
// - every line the edit did not write keeps its choice branch and its
//   [if]/loop branch (read with the SDK's own nested syntax tree);
// - a timed choice's default= names the same option;
// - no label lands inside an option's lines or an [if]/loop, and every
//   [if]/[else]/loop keeps its start and end in the same option's lines;
// - the scene's blocks are not changed in place (Undo restores the bytes);
// - with the engine's SDK (PRISMATIX_ENGINE_ROOT), no new error diagnostic,
//   except, for a delete, a reference to what was deleted.
//
// The normal suite runs a few hundred stories from seed 1. A longer run:
//   STORY_FUZZ=5000 STORY_FUZZ_SEED=1 pnpm test -- tests/story/fuzz.test.ts
// STORY_FUZZ_LEGACY=1 writes edits the way the editor did before the guard
// (rows re-read, choice shape checked), to see what it caught.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {generate, rng} from "./fuzz-gen.ts";
import {storyCapabilities} from "../../bridge/story-capabilities.ts";
import {adjacentChoicesMerge, setAdjacentChoicesProbe} from "../../src/lib/story/sdk-version.ts";
import {deleteUnits, duplicateUnits, keepsChoices, moveUnits, pasteRows, reread, widenToUnits, type RowsEdit} from "../../src/lib/story/choice-edit.ts";
import {settleRowsEdit, storyShape, type EditKind} from "../../src/lib/story/edit-guard.ts";
import type {StoryDocumentModel} from "../../src/lib/story/model.ts";
import {parseStoryText, serializeStory} from "../../src/lib/story/parse.ts";
import {parseStoryCst, type StoryBlock as SdkBlock} from "../../src/lib/story/sdk/story-syntax.js";

const COUNT = Number(process.env.STORY_FUZZ ?? "") || 240;
const FIRST = Number(process.env.STORY_FUZZ_SEED ?? "") || 1;
const LEGACY = process.env.STORY_FUZZ_LEGACY === "1";
const TRIALS = 8;
const PATH = "story/main.pxstory";

interface Engine {
  errors(text: string): string[];
  messages(text: string): string[];
}

async function loadEngine(): Promise<Engine | undefined> {
  const roots = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(import.meta.dirname, "..", "..", "..", "PrismatiXEngine")].filter(Boolean) as string[];
  for (const root of roots) {
    const entry = path.join(root, "packages", "authoring-sdk", "dist", "src", "index.js");
    if (!existsSync(entry)) continue;
    const sdk = await import(pathToFileURL(entry).href) as {
      parseStory(text: string, path: string): unknown;
      compileStory(document: unknown, options: {documentId: string}): {diagnostics: {severity: string; code: string}[]};
    };
    const errors = (text: string) => sdk.compileStory(sdk.parseStory(text, PATH), {documentId: "main"}).diagnostics.filter((d) => d.severity === "error");
    // The guards follow what this engine does with two choices in a row, as the Studio asks it (bridge/story-capabilities.ts).
    setAdjacentChoicesProbe((await storyCapabilities(entry)).adjacentChoices);
    return {
      errors: (text) => errors(text).map((d) => d.code),
      messages: (text) => errors(text).map((d) => `${d.code} ${(d as {message?: string}).message ?? ""}`),
    };
  }
  return undefined;
}

const engine = await loadEngine();

// What a line says, whatever its spelling: indentation, the "-- " escape and an `@name ` written before it aside.
function shown(line: string): string {
  let text = line.replace(/^﻿/u, "").trim();
  const said = /^@(?:"[^"]*"|[^\s[「『（(“]+)(?:\[[^\]]*\])?\s*(.*)$/u.exec(text);
  if (said && said[1]) text = said[1];
  // A timed choice's default= follows its option (checked on its own).
  if (/^\[choice\b/u.test(text)) text = text.replace(/\sdefault=\d+(?=[\s\]])/u, "");
  return /^-{2,}(?:[ \t　>]|$)/u.test(text) ? text.slice(1) : text;
}
const contentLines = (text: string) => text.replace(/^﻿/u, "").split(/\r?\n/u).map(shown).filter((line) => line !== "");

function multiset(list: readonly string[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of list) map.set(item, (map.get(item) ?? 0) + 1);
  return map;
}
function difference(a: readonly string[], b: readonly string[]): string[] {
  const rest = multiset(b);
  const out: string[] = [];
  for (const item of a) {
    const count = rest.get(item) ?? 0;
    if (count > 0) rest.set(item, count - 1);
    else out.push(item);
  }
  return out;
}

/** Who says each marked line (one with a number), by what it shows. */
function speakers(text: string): Map<string, string | null> {
  const model = parseStoryText(text);
  const facts = storyShape(model.blocks).lines;
  const out = new Map<string, string | null>();
  const seen = new Set<string>();
  let line = 0;
  for (const block of model.blocks) {
    for (const source of block.lines) {
      const speaker = facts[line]?.speaker;
      const key = shown(source);
      line += 1;
      if (speaker === undefined || !/\d/u.test(key)) continue;
      if (seen.has(key)) out.delete(key);
      else out.set(key, speaker === null ? null : speaker.replace(/^"|"$/gu, ""));
      seen.add(key);
    }
  }
  return out;
}

/** The branch (option texts) and the [if]/loop lines around every marked line, from the SDK's nested syntax tree. */
function places(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const seen = new Set<string>();
  const open: string[] = [];
  const walk = (blocks: readonly SdkBlock[], branch: string) => {
    for (const block of blocks) {
      if (block.kind === "choice") {
        block.items.forEach((item) => {
          const option = item.option ? item.option.text : (item.raw ?? "").trim();
          if (item.body) walk(item.body, `${branch}/${option}`);
        });
        continue;
      }
      if (block.kind === "command") {
        const name = block.name;
        if (name === "else" || name === "elseif") open.splice(-1, 1, shown(block.lines[0] ?? ""));
        else if (name === "endif" || name === "endfor" || name === "endwhile") open.pop();
      }
      for (const source of block.lines) {
        const key = shown(source);
        if (!/\d/u.test(key)) continue;
        if (seen.has(key)) out.delete(key);
        else out.set(key, `${branch}|${open.join(">")}`);
        seen.add(key);
      }
      if (block.kind === "command" && (block.name === "if" || block.name === "for" || block.name === "while")) open.push(shown(block.lines[0] ?? ""));
    }
  };
  walk(parseStoryCst(text).blocks, "");
  return out;
}

/**
 * Structural mistakes, read with the SDK's nested tree (no engine needed): a
 * label inside an option's lines or an [if]/loop, an [else] or end line with
 * no block of its own in the same option's lines, a block left open there.
 */
function structureFaults(text: string): number {
  let faults = 0;
  const walk = (blocks: readonly SdkBlock[], inBranch: boolean) => {
    const open: string[] = [];
    for (const block of blocks) {
      if (block.kind === "choice") {
        for (const item of block.items) if (item.body) walk(item.body, true);
        continue;
      }
      if (block.kind === "label" && (inBranch || open.length > 0)) faults += 1;
      if (block.kind !== "command") continue;
      const name = block.name;
      if (name === "if" || name === "for" || name === "while") open.push(name);
      else if (name === "else" || name === "elseif") {
        if (open.at(-1) !== "if") faults += 1;
      } else if (name === "endif" || name === "endfor" || name === "endwhile") {
        if (open.at(-1) === name.slice(3)) open.pop();
        else faults += 1;
      }
    }
    faults += open.length;
  };
  walk(parseStoryCst(text).blocks, false);
  return faults;
}

/** For each timed choice: the text of the option `default=` names. */
function defaults(text: string): string[] {
  const out: string[] = [];
  const walk = (blocks: readonly SdkBlock[]) => {
    for (const block of blocks) {
      if (block.kind !== "choice") continue;
      const position = /\sdefault=(\d+)/u.exec(block.lines[0] ?? "")?.[1];
      const options = block.items.filter((item) => item.option);
      if (position) out.push(options[Number(position) - 1]?.option?.text ?? "(none)");
      for (const item of block.items) if (item.body) walk(item.body);
    }
  };
  walk(parseStoryCst(text).blocks);
  return out;
}

interface Applied {
  text: string;
  joined: boolean;
}

function apply(model: StoryDocumentModel, edit: RowsEdit | null, kind: EditKind, pastedSpeakers?: (string | null | undefined)[]): Applied | null {
  if (!edit) return null;
  if (LEGACY) {
    const after = reread(model, edit.blocks);
    return keepsChoices(model.blocks, after) ? {text: serializeStory(after), joined: false} : null;
  }
  const settled = settleRowsEdit(model, edit, kind, pastedSpeakers ? {pastedSpeakers} : {});
  return "refused" in settled ? null : {text: settled.text, joined: !!settled.joined};
}

// A reference to something the author deleted is what deleting it means.
// (1117/1118/1119 a label or subroutine, 1122/1133/1188/1320 a variable or a [return] value, 1247 a timed choice's default option).
const deleteMayReport = new Set(["PXSTORY1117", "PXSTORY1118", "PXSTORY1119", "PXSTORY1122", "PXSTORY1133", "PXSTORY1188", "PXSTORY1320", "PXSTORY1247", "PXSTORY1123"]);

test(`block-mode edits keep the story (${COUNT} random stories from seed ${FIRST}${engine ? ", checked by the engine" : ""})`, {timeout: 30 * 60_000}, () => {
  const failures: string[] = [];
  const counts: Record<string, number> = {};
  const bump = (key: string) => (counts[key] = (counts[key] ?? 0) + 1);
  const fail = (kind: string, seed: number, detail: Record<string, unknown>) => {
    bump(`FAIL ${kind}`);
    if (failures.length < 12) failures.push(`${kind} (seed ${seed}): ${JSON.stringify(detail)}`);
  };

  for (let seed = FIRST; seed < FIRST + COUNT; seed += 1) {
    const r = rng(seed * 7919);
    const text = generate(seed, {unclosed: seed % 17 === 0, error: seed % 13 === 0});
    const model = parseStoryText(text);
    if (serializeStory(model) !== text) fail("roundtrip", seed, {});
    const baseErrors = engine?.errors(text) ?? [];
    const baseSpeakers = speakers(text);
    const basePlaces = places(text);
    const baseDefaults = defaults(text);
    const baseFaults = structureFaults(text);
    const blocks = model.blocks;

    const check = (name: string, result: Applied | null, expect: {lines: string[]; unit: Set<string>; allow?: Set<string>}, args: Record<string, unknown>) => {
      bump(`${name} ${result ? "written" : "refused"}`);
      if (serializeStory(model) !== text) fail(`${name}-changed-the-scene-in-place`, seed, args);
      if (!result) return;
      const out = result.text;
      // Option lines pasted outside a choice come with a [choice] and [endchoice] of their own.
      const extra = difference(contentLines(out), expect.lines).filter((line) => !(name === "cutpaste" && (line === "[choice]" || line === "[endchoice]")));
      const missing = difference(expect.lines, contentLines(out));
      if (extra.length || missing.length) fail(`${name}-lines-changed`, seed, {...args, extra: extra.slice(0, 3), missing: missing.slice(0, 3)});
      if (!result.joined) {
        const now = speakers(out);
        for (const [key, speaker] of baseSpeakers) {
          if (now.has(key) && now.get(key) !== speaker) {
            fail(`${name}-changed-speaker`, seed, {...args, line: key, before: speaker, after: now.get(key), text, out});
            break;
          }
        }
      }
      const now = places(out);
      for (const [key, place] of basePlaces) {
        if (expect.unit.has(key) || !now.has(key)) continue;
        if (now.get(key) !== place) {
          fail(`${name}-moved-another-line`, seed, {...args, line: key, before: place, after: now.get(key), text, out});
          break;
        }
      }
      if (structureFaults(out) > baseFaults) fail(`${name}-broke-a-block`, seed, {...args, text, out});
      if (name === "move") {
        const after = defaults(out);
        if (after.slice().sort().join() !== baseDefaults.slice().sort().join()) fail(`${name}-default-changed`, seed, {...args, before: baseDefaults, after, text, out});
      }
      if (engine) {
        // A copy of a line with a mistake has the same mistake.
        const added = difference(engine.errors(out), baseErrors).filter((code) => !expect.allow?.has(code) && !(name === "duplicate" && baseErrors.includes(code)));
        if (added.length) fail(`${name}-new-errors`, seed, {...args, added, messages: engine.messages(out).filter((m) => added.includes(m.split(" ")[0]!)), text, out});
      }
    };

    for (let trial = 0; trial < TRIALS; trial += 1) {
      const first = r.int(blocks.length);
      const last = Math.min(blocks.length - 1, first + (r.chance(0.6) ? 0 : r.int(4)));
      const delta: -1 | 1 = r.chance(0.5) ? -1 : 1;
      const units = widenToUnits(blocks, first, last);
      if (!units) continue;
      const unitLines = blocks.slice(units.first, units.last + 1).flatMap((block) => block.lines).map(shown).filter((line) => line !== "");
      const unit = new Set(unitLines);
      const all = contentLines(text);
      check("move", apply(model, moveUnits(blocks, first, last, delta), "move"), {lines: all, unit}, {first, last, delta});
      check("delete", apply(model, deleteUnits(blocks, first, last), "delete"), {lines: difference(all, unitLines), unit, allow: deleteMayReport}, {first, last});
      check("duplicate", apply(model, duplicateUnits(blocks, first, last), "duplicate"), {lines: [...all, ...unitLines], unit}, {first, last});
      // Cut, then paste somewhere else (the copied lines carry their speakers, as the editor's clipboard does).
      const cut = apply(model, deleteUnits(blocks, first, last), "delete");
      if (cut) {
        const afterCut = parseStoryText(cut.text);
        const copied = blocks.slice(units.first, units.last + 1).flatMap((block) => block.lines);
        const lines = copied.slice();
        const starts: number[] = [];
        let at = 0;
        for (const block of blocks) {
          starts.push(at);
          at += block.lines.length;
        }
        const said = LEGACY ? undefined : storyShape(blocks).lines.slice(starts[units.first], starts[units.first]! + copied.length).map((line) => line.speaker);
        const where = r.int(afterCut.blocks.length + 1);
        const pasted = apply(afterCut, pasteRows(afterCut.blocks, where, lines), "paste", said);
        check("cutpaste", pasted, {lines: all, unit, allow: new Set(["PXSTORY1247"])}, {first, last, at: where});
      }
    }
  }
  console.log(`story fuzz (${adjacentChoicesMerge() ? "two choices in a row merge" : "two choices in a row are two menus"}): ${JSON.stringify(counts)}`);
  assert.deepEqual(failures, [], `${failures.length} failures; counts: ${JSON.stringify(counts)}`);
});
