// "移到存檔 ID 檔" (engine fdad6bc3): what `prismatix ids --write` did, read
// per line (lib/ship/id-moves.ts), the [id] lines removed through the edit
// guard (lib/story/id-lines.ts), and the wording of each line's problem in
// both languages without syntax. The records are the engine's own output
// (`ids --write --json` on a real project); tests/bridge/ids-move-real.test.ts
// runs the engine itself.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {choicesFor, idMoveOutcome, issueKey, planOf, type IdChoice, type IdsRecord} from "../../src/lib/ship/id-moves.ts";
import {removeIdLines} from "../../src/lib/story/id-lines.ts";
import {wordDiagnostic} from "../../src/lib/project/diagnostic-wording.ts";

const at = (line: number) => ({path: "Story/main.pxstory", start: {line, column: 1}});
const taken = (line: number, name: string, target: number): IdsRecord => ({severity: "error", code: "PXSTORY1422", path: "Story/main.pxstory", span: at(line),
  message: `Line ${line}: [id ${name}] names line ${target}, which the identity file already knows as source:story-6dc518d2f7b6385c`,
  hint: `Saves made by earlier builds find that line by source:story-6dc518d2f7b6385c. To keep it, delete the line [id ${name}]; to use ${name} instead (saves made at that line will not find it), rerun prismatix ids --write --replace-ids`});
const nameTaken = (line: number, name: string): IdsRecord => ({severity: "error", code: "PXSTORY1423", path: "Story/main.pxstory", span: at(line),
  message: `Line ${line}: the identity file already gives ${name} to operation 4`,
  hint: `Each name is one line's. Give this line another name in [id ${name}], or delete the line`});
const unplaced: IdsRecord = {severity: "error", code: "PXSTORY1424", path: "Story/main.pxstory", span: at(8),
  message: "The line [id late] names cannot be found in the identity file",
  hint: "The identity file is behind the Story (lines were added or removed since it was written) and line 4 stops it being brought in line: [choice] block is missing its [endchoice]. Fix that, then rerun prismatix ids --write"};

test("a write that moved lines says how many", () => {
  const value = {movedIds: [{path: "Story/main.pxstory", moves: [{line: 5, id: "fresh", result: "new"}, {line: 9, id: "b", result: "already"}]}, {path: "Story/b.pxstory", moves: []}]};
  assert.deepEqual(idMoveOutcome(0, value, []), {ok: true, moved: 2});
  assert.deepEqual(idMoveOutcome(0, {}, []), {ok: true, moved: 0});
});

test("each line that did not move is one entry, with its name, the line it names and the problem that stops it", () => {
  // The records come on stderr and again in the JSON.
  const records = [taken(3, "opening", 4), taken(6, "third", 7), unplaced];
  const outcome = idMoveOutcome(1, {movedIds: [{path: "Story/main.pxstory", moves: []}], diagnostics: records}, records);
  assert.equal(outcome.ok, false);
  if (outcome.ok) return;
  assert.deepEqual(outcome.issues.map(({kind, line, name, target, blocking}) => ({kind, line, name, target, blocking})), [
    {kind: "taken", line: 3, name: "opening", target: 4, blocking: undefined},
    {kind: "taken", line: 6, name: "third", target: 7, blocking: undefined},
    {kind: "unplaced", line: 8, name: "late", target: undefined, blocking: {line: 4, message: "[choice] block is missing its [endchoice]"}},
  ]);
  assert.deepEqual(outcome.others, []);
});

test("a line whose name another line has cannot take the name: only deleting the marker is offered", () => {
  const outcome = idMoveOutcome(1, {}, [taken(3, "fresh", 4), nameTaken(3, "fresh"), {severity: "error", code: "PXSTORY1418", message: "removals"}]);
  assert.ok(!outcome.ok);
  if (outcome.ok) return;
  assert.equal(outcome.issues.length, 1);
  assert.equal(outcome.issues[0]!.kind, "nameTaken");
  assert.equal(outcome.issues[0]!.name, "fresh");
  assert.deepEqual(choicesFor(outcome.issues[0]!), ["keep"]);
  assert.deepEqual(outcome.others.map((record) => record.code), ["PXSTORY1418"]);
});

test("the choices become the lines to delete and whether the name wins (--replace-ids)", () => {
  const outcome = idMoveOutcome(1, {}, [taken(3, "opening", 4), taken(6, "third", 7), unplaced]);
  assert.ok(!outcome.ok);
  if (outcome.ok) return;
  const [opening, third] = outcome.issues;
  const choices = new Map<string, IdChoice>([[issueKey(opening!), "keep"]]);
  assert.equal(planOf(outcome.issues, choices), null, "a line without a choice");
  choices.set(issueKey(third!), "use");
  const plan = planOf(outcome.issues, choices)!;
  assert.deepEqual([...plan.deletes], [["Story/main.pxstory", [3]]]);
  assert.equal(plan.replace, true);
});

test("the [id] lines go through the edit guard; every other line, its ending and the BOM stay", () => {
  const source = "﻿; @prismatix-ids\r\n*top\r\n@kei [id opening]\r\n";
  // An [id] line is a row of its own: a dialogue line that only mentions one is not removed.
  assert.deepEqual(removeIdLines(source, [3]), {refused: "notIdLine", line: 3});
  const story = ["﻿; @prismatix-ids", "*top", "[id opening]", "@kei 開場。", "第二行。", "[id third]", "第三行。", "[end]", ""].join("\r\n");
  const removed = removeIdLines(story, [3, 6]);
  assert.ok("text" in removed);
  if (!("text" in removed)) return;
  assert.equal(removed.text, ["﻿; @prismatix-ids", "*top", "@kei 開場。", "第二行。", "第三行。", "[end]", ""].join("\r\n"));
  assert.deepEqual(removeIdLines(story, [2]), {refused: "notIdLine", line: 2});
});

test("each line's problem reads in both languages without syntax or codes", () => {
  const syntax = /\[id|\.pxids|prismatix |--|PX[A-Z]+\d|source:/u;
  const expected: Record<string, {zh: RegExp; en: RegExp}> = {
    PXSTORY1422: {zh: /第 4 行已經有存檔位置/u, en: /Line 4 already has a save position/u},
    PXSTORY1423: {zh: /「fresh」已經是另一行的存檔位置/u, en: /“fresh” is already another line's/u},
    PXSTORY1424: {zh: /「late」還不能移/u, en: /“late” cannot move yet/u},
  };
  for (const record of [taken(3, "opening", 4), nameTaken(3, "fresh"), unplaced]) {
    for (const locale of ["zh-TW", "en"] as const) {
      const worded = wordDiagnostic(record, locale);
      assert.ok(worded?.hint, `${record.code} worded in ${locale}`);
      assert.match(worded.message, expected[record.code!]![locale === "en" ? "en" : "zh"]);
      assert.doesNotMatch(`${worded.message} ${worded.hint}`, syntax);
    }
  }
  assert.match(wordDiagnostic(unplaced, "zh-TW")!.hint!, /第 4 行/u);
  assert.match(wordDiagnostic(taken(3, "opening", 4), "en")!.hint!, /“opening”/u);
});

test("[hide] with a named character and a layer's hide with more than a time read in plain words", () => {
  const byName = {code: "PXSTORY1017", message: "Unknown hide argument: character", hint: "[hide yuki 1s transition=fade]"};
  const layer = {code: "PXSTORY1245", message: "hide image= takes only a duration; hide characters in a separate [hide]", hint: "Hide characters in a [hide] of their own: [hide yuki]"};
  for (const locale of ["zh-TW", "en"] as const) {
    for (const record of [byName, layer]) {
      const worded = wordDiagnostic(record, locale);
      assert.ok(worded?.hint, `${record.code} in ${locale}`);
      assert.doesNotMatch(`${worded.message} ${worded.hint}`, /\[|=|hide|image|yuki/u);
    }
  }
  assert.equal(wordDiagnostic(byName, "en")!.message, "The character to hide is written as a setting");
  assert.equal(wordDiagnostic(layer, "zh-TW")!.message, "隱藏圖層只能設定時間，不能加角色或轉場");
});
