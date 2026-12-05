// Values typed into a calculation field are quoted for the author when they
// are text (src/lib/story/value.ts), so nobody types quotes; the Studio's own
// list of calculation functions matches the SDK's command schema; the
// compiler's generated labels (pxchoice.*, pxloop.*, pxfor.*) never show as
// the author's labels.
// Run: pnpm test

import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {calculationFunctionNames, formulaValue, shownValue} from "../../src/lib/story/value.ts";
import {analyzeStory, isGeneratedLabel} from "../../src/lib/story/analyze.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";

const variables = new Set(["gold", "名前", "bag", "hp"]);

test("text is quoted, values and calculations stay as typed", () => {
  assert.equal(formulaValue("Aoi", variables), "\"Aoi\"");
  assert.equal(formulaValue("鑰匙", variables), "\"鑰匙\"");
  assert.equal(formulaValue("hello world", variables), "\"hello world\"");
  assert.equal(formulaValue("say \"hi\"", variables), "\"say \\\"hi\\\"\"");
  assert.equal(formulaValue("12", variables), "12");
  assert.equal(formulaValue("-3.5", variables), "-3.5");
  assert.equal(formulaValue("true", variables), "true");
  assert.equal(formulaValue("\"already\"", variables), "\"already\"");
  assert.equal(formulaValue("gold", variables), "gold", "a variable");
  assert.equal(formulaValue("名前", variables), "名前", "a variable named in Chinese");
  assert.equal(formulaValue("gold * 2 + 1", variables), "gold * 2 + 1");
  assert.equal(formulaValue("count(bag)", variables), "count(bag)");
  assert.equal(formulaValue("has(bag, \"key\")", variables), "has(bag, \"key\")");
  assert.equal(formulaValue("[]", variables), "[]");
  assert.equal(formulaValue("{}", variables), "{}");
  assert.equal(formulaValue("gold * price", variables), "\"gold * price\"", "an unknown name: text");
  assert.equal(formulaValue("", variables), "\"\"");
  assert.equal(shownValue("\"Aoi\""), "Aoi");
  assert.equal(shownValue("gold * 2"), "gold * 2");
});

test("the calculation functions are the SDK's", () => {
  const schema = JSON.parse(readFileSync(path.join(import.meta.dirname, "..", "..", "src", "lib", "story", "sdk-schema.generated.json"), "utf8")) as {
    commands: {name: string; parameters: {kind: {type: string; functions?: string[]}}[]}[];
  };
  const formula = schema.commands.flatMap((command) => command.parameters).find((parameter) => parameter.kind.type === "formula");
  assert.deepEqual([...calculationFunctionNames].sort(), [...(formula?.kind.functions ?? [])].sort());
});

test("the compiler's labels are never the author's", () => {
  for (const name of ["pxchoice.op-1a2b", "pxloop.3", "pxfor.x"]) assert.ok(isGeneratedLabel(name));
  for (const name of ["start", "撐傘", "px", "pxchoices"]) assert.ok(!isGeneratedLabel(name));
  const facts = analyzeStory(parseStoryText("*start\n[choice]\n- A\n  a\n[endchoice]\n*pxchoice.x\n*撐傘\n"));
  assert.deepEqual(facts.labels.map((label) => label.name), ["start", "撐傘"]);
});

// Review finding 11: forms never change a typed value silently.
test("full-width digits and digit groups are numbers; digits with a leading 0 stay text, and the field can say so", async () => {
  const {itemKind, itemOf, writeList} = await import("../../src/lib/story/collections.ts");
  const {flipValueKind, numberOrText, typedNumber, valueKind} = await import("../../src/lib/story/value.ts");
  assert.equal(formulaValue("１０", variables), "10", "an input method's digits");
  assert.equal(formulaValue("－３．５", variables), "-3.5");
  assert.equal(formulaValue("1,000", variables), "1000");
  assert.equal(formulaValue("007", variables), "\"007\"", "an ID keeps its zeros");
  assert.equal(formulaValue("0", variables), "0");
  assert.equal(formulaValue("0.25", variables), "0.25");
  assert.equal(formulaValue("１０個", variables), "\"１０個\"", "not a number: text as typed");
  assert.equal(typedNumber("1,00"), null);
  assert.equal(valueKind("007", variables), "text");
  assert.equal(valueKind("１０", variables), "number");
  assert.equal(valueKind("gold", variables), "other");
  assert.ok(numberOrText("\"007\"") && numberOrText("10") && !numberOrText("\"Aoi\""));
  assert.equal(flipValueKind("\"007\""), "7");
  assert.equal(flipValueKind("10"), "\"10\"");
  // List items: the same decisions, and the 文字 / 數字 switch overrides them.
  assert.equal(writeList(["薬草", itemOf("007"), itemOf("１０"), itemOf("1,000")]), "[\"薬草\", \"007\", 10, 1000]");
  assert.equal(itemKind("007"), "text");
  assert.equal(itemKind("007", "number"), "number");
  assert.equal(itemOf("007", "number"), 7);
  assert.equal(itemOf("10", "text"), "10");
  assert.equal(itemKind("薬草"), null, "plain text needs no switch");
});
