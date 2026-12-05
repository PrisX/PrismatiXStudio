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
