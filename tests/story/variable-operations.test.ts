// 設定變數 and conditions in words (src/lib/variables/operations.ts,
// conditions.ts): every operation and comparison writes Story the engine
// reads, and reads back to the same words; anything else stays a calculation.

import assert from "node:assert/strict";
import {test} from "node:test";
import {readSetOperation, writeListLine, writeSetOperation, writeValue, type SetOperation} from "../../src/lib/variables/operations.ts";
import {readCondition, writeCondition, type BuiltCondition} from "../../src/lib/variables/conditions.ts";
import type {StoryValueType} from "../../src/lib/variables/meta.ts";

test("each operation writes a calculation without spaces and reads back to itself", () => {
  const cases: [StoryValueType, SetOperation, string][] = [
    ["integer", {kind: "set", value: "5"}, "5"],
    ["integer", {kind: "add", amount: 1}, "學力+1"],
    ["integer", {kind: "subtract", amount: 1}, "學力-1"],
    ["integer", {kind: "multiply", amount: 1.5}, "round(學力*1.5)"],
    ["integer", {kind: "multiply", amount: 2}, "學力*2"],
    ["boolean", {kind: "toggle"}, "!學力"],
    ["boolean", {kind: "set", value: "true"}, "true"],
    ["string", {kind: "set", value: "4月12日 傍晚"}, "\"4月12日 傍晚\""],
    ["string", {kind: "set", value: "true"}, "\"true\""],
    ["number", {kind: "set", value: "2"}, "2.0"],
  ];
  for (const [type, operation, written] of cases) {
    const raw = writeSetOperation("學力", type, operation);
    assert.equal(raw, written, JSON.stringify(operation));
    assert.ok(!/\s/u.test(raw) || operation.kind === "set", "one argument");
    const back = readSetOperation("學力", raw);
    if (operation.kind === "set" && type === "number") assert.deepEqual(back, {kind: "set", value: "2.0"});
    else assert.deepEqual(back, operation, raw);
  }
  assert.deepEqual(readSetOperation("wit", "wit + 1"), {kind: "add", amount: 1}, "spaces as hand-written");
  // Lines Studios wrote before [var] had clamp still read in words.
  assert.deepEqual(readSetOperation("學力", "min(學力+2,100)"), {kind: "add", amount: 2});
  assert.deepEqual(readSetOperation("學力", "max(學力-1,0)"), {kind: "subtract", amount: 1});
  assert.deepEqual(readSetOperation("學力", "min(max(學力*2,0),100)"), {kind: "multiply", amount: 2});
  assert.deepEqual(readSetOperation("wit", "wit * 2 + 1"), {kind: "expression", expression: "wit * 2 + 1"});
  assert.deepEqual(readSetOperation("a", "b+1"), {kind: "expression", expression: "b+1"}, "another variable is a calculation");
  assert.equal(writeValue("integer", "3.6"), "4");
  assert.equal(writeListLine("add", "背包", "麵包屑"), "[list.add 背包 \"麵包屑\"]");
  assert.equal(writeListLine("remove", "背包", "3"), "[list.remove 背包 3]");
  assert.equal(writeListLine("clear", "背包"), "[list.clear 背包]");
});

test("conditions in words write the Story's condition language and read back", () => {
  const types: Record<string, StoryValueType> = {背包: "list", 學力: "integer", 找到: "boolean", 日期: "string"};
  const cases: [BuiltCondition, string][] = [
    [{join: "and", clauses: [{variable: "背包", comparison: "contains", value: "麵包屑"}]}, "has(背包, \"麵包屑\")"],
    [{join: "and", clauses: [{variable: "背包", comparison: "notContains", value: "發票"}]}, "!has(背包, \"發票\")"],
    [{join: "and", clauses: [{variable: "學力", comparison: "atLeast", value: "3"}, {variable: "找到", comparison: "isTrue", value: ""}]}, "學力 >= 3 && 找到"],
    [{join: "or", clauses: [{variable: "日期", comparison: "is", value: "4月13日"}, {variable: "找到", comparison: "isFalse", value: ""}]}, "日期 == \"4月13日\" || !找到"],
  ];
  for (const [condition, text] of cases) {
    assert.equal(writeCondition(condition, (name) => types[name]), text);
    assert.deepEqual(readCondition(text), condition, text);
  }
  assert.deepEqual(readCondition("!found_crumbs"), {join: "and", clauses: [{variable: "found_crumbs", comparison: "isFalse", value: ""}]});
  assert.deepEqual(readCondition("found == true"), {join: "and", clauses: [{variable: "found", comparison: "isTrue", value: ""}]});
  assert.deepEqual(readCondition(""), {join: "and", clauses: []});
  assert.equal(readCondition("a && b || c"), null, "both joins: a calculation");
  assert.equal(readCondition("(a || b) && c"), null);
  assert.equal(readCondition("count(背包) > 2"), null);
});
