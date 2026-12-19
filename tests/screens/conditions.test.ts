// Screen conditions as the Studio builds them from menus (src/lib/screens/conditions.ts):
// the text form the engine reads (parseUiCondition, engine 81876838) and the sketch's
// verdict matching the Player's. Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {conditionPaths, evaluateCondition, parseCondition, writeCondition} from "../../src/lib/screens/conditions.ts";
import {bindingChecks, screenVariables} from "../../src/lib/screens/binding-checks.ts";
import {condition} from "../../src/lib/screens/mock.ts";
import {n, screen} from "./helpers.ts";

test("a condition reads and writes as the engine spells it", () => {
  assert.deepEqual(parseCondition("vars.coins > 0"), {path: "vars.coins", negate: false, compare: {op: ">", value: 0}});
  assert.deepEqual(parseCondition("vars.coins>=vars.price"), {path: "vars.coins", negate: false, compare: {op: ">=", path: "vars.price"}});
  assert.deepEqual(parseCondition("item.price ≥ 100"), {path: "item.price", negate: false, compare: {op: ">=", value: 100}});
  assert.deepEqual(parseCondition("!vars.met"), {path: "vars.met", negate: true});
  assert.equal(parseCondition("vars.coins > ~"), null);
  assert.equal(parseCondition(""), null);
  for (const text of ["vars.coins > 0", "vars.coins >= vars.price", "!vars.met", "vars.好感度 != -1.5", "item.value <= 3"])
    assert.equal(writeCondition(parseCondition(text)!), text);
  assert.deepEqual(conditionPaths("vars.coins >= vars.price"), ["vars.coins", "vars.price"]);
  assert.deepEqual(conditionPaths("!dialogue.nvl"), ["dialogue.nvl"]);
});

test("the sketch decides a condition as the Player does", () => {
  const values: Record<string, unknown> = {"vars.coins": 0, "vars.price": 10, "vars.met": false, "vars.name": "Ann", "item.value": 3, "dialogue.hasSpeaker": true};
  const read = (path: string) => values[path] as never;
  assert.equal(evaluateCondition("vars.coins > 0", read), false);
  values["vars.coins"] = 12;
  assert.equal(evaluateCondition("vars.coins > 0", read), true);
  assert.equal(evaluateCondition("vars.coins >= vars.price", read), true);
  assert.equal(evaluateCondition("vars.coins == 12", read), true);
  assert.equal(evaluateCondition("vars.name > 0", read), false, "a side that is not a number: false (PXUI2125)");
  assert.equal(evaluateCondition("vars.met", read), false);
  assert.equal(evaluateCondition("!vars.met", read), true);
  assert.equal(evaluateCondition("vars.coins", read), true, "a number alone is left out by the Player: the control shows");
  assert.equal(evaluateCondition("item.value < 5", read), true);
  // An item's catalogue field (item.fields.price), as the Player gives each item of a list with a catalogue.
  const state = {values: {}} as never;
  assert.equal(condition(state, "item.fields.price >= 100", {key: 1, fields: {price: 80}}), false);
  assert.equal(condition(state, "item.fields.price >= 100", {key: 2, fields: {price: 300}}), true);
  assert.equal(evaluateCondition("vars.unknown > 3", read), true, "no sample: shown");
});

test("a comparison's variables are checked and listed, both sides", () => {
  const doc = screen([n("Text", {name: "Rich", visibleWhen: "vars.coins >= vars.price"}), n("Button", {name: "Buy", enabledWhen: "vars.coins > 0"})]);
  assert.deepEqual(screenVariables(doc), ["coins", "price"]);
  const issues = bindingChecks(doc, new Map([["coins", "integer"]]));
  assert.deepEqual(issues.map((issue) => [issue.kind, issue.variable, issue.fix]), [["missingVariable", "price", undefined]]);
});
