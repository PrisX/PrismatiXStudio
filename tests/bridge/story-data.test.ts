// Story variables on screens without code (src/lib/variables, bridge/story-data.ts):
// names in any language get an ASCII id for screens, binding paths read back
// to the author's name, the meta and catalogue round-trip through
// prismatix.json, and the runtime extension is written only for a project
// that uses it, again whenever the Story changes.

import assert from "node:assert/strict";
import {mkdir, mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {aliasName, variableAlias, variableNameProblem} from "../../src/lib/variables/names.ts";
import {fillTemplate, parseVariablePath, templateNames, templatePath, variablePath} from "../../src/lib/variables/paths.ts";
import {noticeText, pickText, readCatalogue, readVariableMeta, withCatalogue, withRenamedMeta, withVariableMeta} from "../../src/lib/variables/meta.ts";
import {declaredVariables, storyDataManifest, storyDataPayload, storyDataScript, storyDataScriptPath} from "../../src/lib/variables/runtime.ts";
import {layoutTemplates, syncStoryData} from "../../bridge/story-data.ts";

const pattern = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/u; // Contracts/ui.schema.json binding paths

test("a name in any language gets an ASCII id for screens that reads back", () => {
  for (const name of ["學力", "好感度", "所持品", "hp", "Stamina_2", "v_trap", "ｶﾈ"]) {
    const alias = variableAlias(name);
    assert.match(alias, /^[A-Za-z_][A-Za-z0-9_]*$/u, name);
    assert.equal(aliasName(alias), name.normalize("NFKC"), name);
    assert.match(variablePath(name, "percent"), pattern, name);
  }
  assert.equal(variableAlias("wit"), "wit");
  assert.equal(variableAlias("學力"), "v_5b78_529b");
  assert.equal(aliasName("v_zz"), null);
});

test("a variable name the build would refuse is refused when it is made", () => {
  assert.equal(variableNameProblem("hp-max"), "signs");
  assert.equal(variableNameProblem("a.b"), "signs");
  assert.equal(variableNameProblem("2nd"), "digit");
  assert.equal(variableNameProblem("學 力"), "spaces");
  assert.equal(variableNameProblem("true"), "reserved");
  assert.equal(variableNameProblem("a‍b"), "invisible");
  assert.equal(variableNameProblem("學力", new Set(["學力"])), "taken");
  assert.equal(variableNameProblem("學力"), null);
  assert.equal(variableNameProblem("_好感度2"), null);
});

test("the engine's own paths for an ASCII name's value, text and count; the runtime's for the rest", () => {
  assert.equal(variablePath("gold", "value"), "vars.gold");
  assert.equal(variablePath("gold", "text"), "vars.gold.text");
  assert.equal(variablePath("bag", "count"), "vars.bag.count");
  assert.equal(variablePath("gold", "percent"), "ext.vars.gold.percent", "a meter's share of its range");
  assert.equal(variablePath("bag", "items"), "ext.vars.bag.items", "items with the catalogue's name, picture and description");
  assert.equal(variablePath("學力", "value"), "ext.vars.v_5b78_529b.value", "a binding path is ASCII only");
  assert.deepEqual(parseVariablePath("vars.gold"), {name: "gold", field: "value"});
  assert.deepEqual(parseVariablePath("!vars.found"), {name: "found", field: "value"});
  assert.deepEqual(parseVariablePath("vars.gold.text"), {name: "gold", field: "text"});
});

test("binding paths read back to the variable and field, the engine's own list paths too", () => {
  assert.deepEqual(parseVariablePath(variablePath("學力", "percent")), {name: "學力", field: "percent"});
  assert.deepEqual(parseVariablePath(`!${variablePath("背包", "empty")}`), {name: "背包", field: "empty"});
  assert.deepEqual(parseVariablePath("vars.bag.items"), {name: "bag", field: "items"});
  assert.equal(parseVariablePath("dialogue.text"), null);
  assert.equal(parseVariablePath("ext.vars.wit.nope"), null);
  assert.match(templatePath("日期：{日期}"), pattern);
  assert.equal(templatePath("a {x}"), templatePath("a {x}"));
  assert.notEqual(templatePath("a {x}"), templatePath("b {x}"));
  assert.deepEqual(templateNames("{日期}・{天氣} {{x}"), ["日期", "天氣"]);
  assert.equal(fillTemplate("日期：{日期} {{", (name) => (name === "日期" ? "4月12日" : "?")), "日期：4月12日 {");
});

test("meta and the item catalogue round-trip through the project's settings", () => {
  let settings: Record<string, unknown> = {"player.options": {}};
  settings = withVariableMeta(settings, "學力", {min: 0, max: 100, notify: "學力 {change}"});
  assert.deepEqual(readVariableMeta(settings), {學力: {min: 0, max: 100, notify: "學力 {change}"}});
  assert.deepEqual(settings["studio.variables"], {學力: {min: 0, max: 100}}, "the range is the Studio's");
  assert.deepEqual(settings["player.variableNotices"], {學力: "學力 {change}"}, "the notice is the engine's");
  settings = withRenamedMeta(settings, "學力", "知識");
  assert.deepEqual(Object.keys(readVariableMeta(settings)), ["知識"]);
  settings = withVariableMeta(settings, "知識", {});
  assert.equal(settings["studio.variables"], undefined, "empty meta leaves nothing behind");
  assert.equal(settings["player.variableNotices"], undefined);
  assert.ok("player.options" in settings);
  settings = withCatalogue(settings, [{id: "麵包屑", name: {"zh-TW": "麵包屑", "en-US": "Crumbs"}, picture: "Assets/Items/crumbs.png"}, {id: "麵包屑"}]);
  assert.equal(readCatalogue(settings).length, 1, "one id once");
  assert.equal(pickText({"zh-TW": "麵包屑", "en-US": "Crumbs"}, "en-GB"), "Crumbs");
  assert.equal(noticeText("學力 {change}", 3, 4), "學力 +1");
  assert.equal(noticeText("體力 {change}（{old} → {value}）", 4, 2), "體力 -2（4 → 2）");
  assert.equal(noticeText("日期：{value}", "a", "4月13日"), "日期：4月13日");
});

test("declarations are read as the Player holds them; the runtime carries ranges, notices and templates", () => {
  const vars = declaredVariables(["[var 學力=0]\n[var date=\"4月12日 放學後\" type=string]\n[var 背包=[]]\n[var ok=false scope=profile]\n[var 學力=3]"]);
  assert.deepEqual(vars.map((item) => [item.name, item.type, item.initial]), [["學力", "integer", 0], ["date", "string", "4月12日 放學後"], ["背包", "list", []], ["ok", "boolean", false]]);
  const payload = storyDataPayload({variables: vars, meta: {學力: {min: 0, max: 10, notify: "學力 {change}"}, date: {min: 1}}, items: [], templates: ["日期：{date}", "日期：{date}"]});
  assert.deepEqual(payload.vars[0], {name: "學力", alias: "v_5b78_529b", type: "integer", initial: 0, min: 0, max: 10}, "the notice is the engine's, not the runtime's");
  assert.equal(payload.vars[1]!.min, undefined, "a range only for numbers");
  assert.equal(payload.templates.length, 1);
  const script = storyDataScript({variables: vars, meta: {}, items: [], templates: []});
  assert.match(script, /defineCommand\("notice\.show"/u);
  assert.match(script, /ext\.vars/u);
});

test("templates are read from a layout's nodes", () => {
  assert.deepEqual(layoutTemplates({nodes: [{id: "a", editor: {template: "x {y}"}, children: [{id: "b", editor: {template: "z"}, children: []}]}]}), ["x {y}", "z"]);
  assert.deepEqual(layoutTemplates(null), []);
});

test("the runtime is written for a project that uses it, listed once, and only rewritten when it changes", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "px-story-data-"));
  try {
    await mkdir(path.join(root, "Story"), {recursive: true});
    await mkdir(path.join(root, "Content", "UI"), {recursive: true});
    await writeFile(path.join(root, "prismatix.json"), JSON.stringify({name: "g", extensions: []}, null, 2));
    await writeFile(path.join(root, "Story", "main.pxstory"), "[var 學力=0]\n*start\n[set 學力=學力+1]\n");
    assert.deepEqual(await syncStoryData(root), {used: false, written: []}, "nothing uses it yet");
    await writeFile(path.join(root, "Content", "UI", "HUD.studio.json"), JSON.stringify({format: "PrismatiXStudioLayout", nodes: [
      {id: "n", type: "Text", props: {bind: {text: "ext.vars.tpl.t00000000"}}, editor: {template: "學力 {學力}"}, children: []}]}));
    const first = await syncStoryData(root);
    assert.equal(first.used, true);
    assert.deepEqual(first.written.sort(), ["Extensions/studio/story-data/main.ts", "Extensions/studio/story-data/story-data.pxextension", "prismatix.json"]);
    const project = JSON.parse(await readFile(path.join(root, "prismatix.json"), "utf8")) as {extensions: string[]};
    assert.deepEqual(project.extensions, [storyDataManifest]);
    const script = await readFile(path.join(root, storyDataScriptPath), "utf8");
    assert.match(script, /"name": "學力"/u);
    assert.match(script, /學力 \{學力\}/u);
    assert.deepEqual((await syncStoryData(root)).written, [], "unchanged: nothing written");
    await writeFile(path.join(root, "Story", "main.pxstory"), "[var 學力=0]\n[var 體力=10]\n");
    assert.deepEqual((await syncStoryData(root)).written, [storyDataScriptPath]);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
