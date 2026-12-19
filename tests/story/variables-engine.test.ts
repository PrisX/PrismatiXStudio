// Story variables on the engine's own features (lib/variables): the
// vars.<name> paths, a [var] line's range, clamp and catalogue, the game
// catalog's catalogues, number formats and templates drawn as the engine
// draws them (Engine/UI/TextTemplate.cpp), and the move of a project made
// with the Studio's old story-data extension (migrate.ts).

import assert from "node:assert/strict";
import {test} from "node:test";
import {formatForChoice, formatNumber, parseNumberSpec, parseTemplate, renderTemplate, specOf, templateVariables} from "../../src/lib/variables/format.ts";
import {declarationMeta, lineMeta, readCatalogues, readNotices, withCatalogueIn, withDeclarationMeta, withNotice} from "../../src/lib/variables/meta.ts";
import {parseVariablePath, variablePath} from "../../src/lib/variables/paths.ts";
import {migrateProject, migrateScreen, migrateStory, needsMigration, noticeFrom, legacyManifest} from "../../src/lib/variables/migrate.ts";
import {planVariable} from "../../src/lib/story/create-in-picker.ts";
import {parseArgs, tokenize} from "../../src/lib/story/args.ts";
import type {StudioDocument} from "../../src/lib/screens/model.ts";

test("a variable's screen paths are the engine's vars.<name>, in any language; the old ext.vars ones still read", () => {
  assert.equal(variablePath("學力", "value"), "vars.學力");
  assert.equal(variablePath("學力", "percent"), "vars.學力.percent");
  assert.equal(variablePath("ｇｏｌｄ", "text"), "vars.gold.text", "names are NFKC as the compiler reads them");
  assert.deepEqual(parseVariablePath("vars.背包.items"), {name: "背包", field: "items"});
  assert.deepEqual(parseVariablePath("!vars.背包.empty"), {name: "背包", field: "empty"});
  assert.deepEqual(parseVariablePath("vars.學力"), {name: "學力", field: "value"});
  assert.equal(parseVariablePath("vars.學力.value"), null, "the value is vars.<name> itself");
  assert.deepEqual(parseVariablePath("ext.vars.v_5b78_529b.percent"), {name: "學力", field: "percent", legacy: true});
  assert.equal(parseVariablePath("dialogue.text"), null);
});

test("numbers are formatted as the engine formats them, with each language's separators", () => {
  assert.equal(formatNumber(1234.5, {}, "zh-TW"), "1234.5");
  assert.equal(formatNumber(1234567, {grouping: true}, "en"), "1,234,567");
  assert.equal(formatNumber(1234567.891, {grouping: true, decimals: 2}, "de"), "1.234.567,89");
  assert.equal(formatNumber(1234, {grouping: true}, "fr"), "1\u202f234");
  assert.equal(formatNumber(1234, {grouping: true}, "ru"), "1\u00a0234");
  assert.equal(formatNumber(0.75, {scale: 100, decimals: 0, suffix: "%"}, "ja"), "75%");
  assert.equal(formatNumber(-0.001, {decimals: 1}, "en"), "0.0", "no -0");
  assert.equal(formatNumber(12, {decimals: 2, prefix: "$"}, "en"), "$12.00");
  assert.deepEqual(parseNumberSpec(",.2"), {grouping: true, decimals: 2});
  assert.deepEqual(parseNumberSpec(".0%"), {decimals: 0, scale: 100, suffix: "%"});
  assert.equal(parseNumberSpec("x"), null);
  assert.equal(specOf(formatForChoice("grouped")!), ",");
  assert.equal(specOf(formatForChoice("percent")!), ".0%");
  assert.equal(specOf({prefix: "$"}), null, "a prefix has no template spec");
});

test("a template's placeholders are variables or data paths, and fill in as the Player shows them", () => {
  const template = "{日期}　學力 {學力:,} · {vars.體力.percent:.0%} · {{literal}} · {ui.locale}";
  assert.deepEqual(templateVariables(template), ["日期", "學力", "體力"]);
  const parts = parseTemplate(template).filter((part) => part.path);
  assert.deepEqual(parts.map((part) => part.path), ["vars.日期.text", "vars.學力", "vars.體力.percent", "ui.locale"]);
  const values: Record<string, unknown> = {"vars.日期.text": "4月7日", "vars.學力": 12345, "vars.體力.percent": 0.5, "ui.locale": "en"};
  assert.equal(renderTemplate(template, (path) => values[path], "en"), "4月7日　學力 12,345 · 50% · {literal} · en");
  assert.equal(renderTemplate("{天氣}", () => undefined, "en"), "{天氣}", "a placeholder with no value stays as written");
  assert.equal(renderTemplate("{a b}", () => "x", "en"), "{a b}", "not a path: literal text");
});

test("a [var] line carries its range, clamp and catalogue, and they are rewritten in place", () => {
  const args = (text: string) => parseArgs(tokenize(text).tokens);
  assert.deepEqual(declarationMeta(args("學力=3 min=0 max=10 clamp")), {min: 0, max: 10, clamp: true});
  assert.deepEqual(declarationMeta(args("背包=[] catalog=items scope=profile")), {catalog: "items"});
  assert.deepEqual(lineMeta("  [var 體力=5 max=8]"), {max: 8});
  assert.equal(withDeclarationMeta("[var 學力=3 type=integer]", {min: 0, max: 10, clamp: true}), "[var 學力=3 type=integer min=0 max=10 clamp]");
  assert.equal(withDeclarationMeta("[var 學力=3 min=0 max=10 clamp]", {min: 0, max: 2, clamp: true}), "[var 學力=3 min=0 max=2]", "no clamp when the start is outside (PXSTORY1250)");
  assert.equal(withDeclarationMeta("\t[var 背包=[] catalog=items]", {}), "\t[var 背包=[]]");
  const blocks = [{kind: "comment"}, {kind: "command", name: "var"}, {kind: "text"}] as never;
  assert.equal(planVariable(blocks, 2, {name: "金錢", type: "integer", value: "50", min: 0, max: 999}).line, "[var 金錢=50 min=0 max=999 clamp]");
  assert.equal(planVariable(blocks, 2, {name: "收藏", type: "list", catalog: "items"}).line, "[var 收藏=[] catalog=items]");
});

test("notices live in player.variableNotices and catalogues in the game catalog", () => {
  const settings = withNotice({"player.variableNotices": {體力: "體力 {change}"}}, "學力", "學力 {change}");
  assert.deepEqual(readNotices(settings), {體力: "體力 {change}", 學力: "學力 {change}"});
  assert.deepEqual(readNotices(withNotice(settings, "學力力", "x", "學力")), {體力: "體力 {change}", 學力力: "x"}, "a renamed variable keeps its notice");
  const game = withCatalogueIn({format: "PrismatiXGame", schemaRevision: 1, gallery: []}, "items", [{id: "筆記本", name: {"zh-TW": "筆記本"}, picture: "Assets/a.png"}]);
  assert.deepEqual(readCatalogues(game), {items: [{id: "筆記本", name: {"zh-TW": "筆記本"}, picture: "Assets/a.png"}]});
  assert.deepEqual((game as {gallery: unknown}).gallery, [], "the rest of the catalog stays");
  assert.equal("catalogs" in withCatalogueIn(game, "items", []), false, "an empty catalogue is taken out");
});

test("a project made with the story-data extension moves onto the engine's own features", () => {
  assert.equal(noticeFrom("text=\"得到了幸運符\" seconds=4"), "[notice 得到了幸運符 duration=4s]");
  assert.equal(noticeFrom("text=\"a = b\""), "[notice \"a = b\"]");
  const story = ["[var 學力=3]", "[var 體力=12]", "[var 背包=[]]", "[set 學力=min(學力+2,10)]", "  [notice.show text=\"Got it\"]", "[list.add 背包 \"筆記本\"]"].join("\n");
  const moved = migrateStory(story, {學力: {min: 0, max: 10}, 體力: {min: 0, max: 10}}, new Set(["背包"]));
  assert.deepEqual(moved.text.split("\n"), ["[var 學力=3 min=0 max=10 clamp]", "[var 體力=12 min=0 max=10]", "[var 背包=[] catalog=items]", "[set 學力=min(學力+2,10)]", "  [notice Got it]", "[list.add 背包 \"筆記本\"]"]);
  assert.equal(moved.ranges, 2);
  assert.equal(moved.notices, 1);

  const screen: StudioDocument = {format: "PrismatiXStudioLayout", schemaRevision: 1, scene: {kind: "scene", name: "HUD", width: 1920, height: 1080}, nodes: [
    {id: "m", type: "Control", props: {name: "Meter", runtimeType: "ProgressBar", bind: {value: "ext.vars.v_5b78_529b.percent"}}, children: [], editor: {meter: "學力"}},
    {id: "t", type: "Text", props: {name: "Date", bind: {text: "ext.vars.tpl.abc123.text"}}, children: [], editor: {template: "日期：{日期}"}},
    {id: "p", type: "Text", props: {name: "Pct", bind: {text: "ext.vars.v_5b78_529b.percent"}}, children: []},
    {id: "l", type: "ItemsList", props: {name: "Bag", items: {path: "ext.vars.v_80cc_5305.items", key: "key"}}, children: [
      {id: "e", type: "Text", props: {name: "Empty", visibleWhen: "ext.vars.v_80cc_5305.empty", text: "-"}, children: []},
    ], editor: {list: "背包"}},
    {id: "x", type: "Text", props: {name: "Speaker", bind: {text: "dialogue.speaker"}}, children: []},
    {id: "g", type: "Control", props: {name: "Gold", runtimeType: "ProgressBar", bind: {value: "ext.vars.v_91d1_9322.percent"}}, children: []},
  ]};
  const next = migrateScreen(screen)!;
  const byId = new Map(next.nodes.map((node) => [node.id, node]));
  assert.deepEqual(byId.get("m")!.props.bind, {value: "vars.學力", minimum: "vars.學力.minimum", maximum: "vars.學力.maximum"}, "the value across its range's ends");
  assert.equal(byId.get("m")!.props.runtimeProperties, undefined);
  assert.equal(byId.get("t")!.props.template, "日期：{日期}");
  assert.equal(byId.get("t")!.props.bind, undefined);
  assert.equal(byId.get("t")!.editor, undefined);
  assert.deepEqual(byId.get("p")!.props.bind, {text: {path: "vars.學力.percent", format: {decimals: 0, scale: 100}}});
  assert.deepEqual(byId.get("l")!.props.items, {path: "vars.背包.items", key: "key"});
  assert.equal(byId.get("l")!.children[0]!.props.visibleWhen, "vars.背包.empty");
  assert.equal(byId.get("x"), screen.nodes[4], "what is not the extension's is untouched");
  assert.equal(migrateScreen(next), null, "a moved screen has nothing more to move");

  const manifest = {name: "g", extensions: [legacyManifest], settings: {"studio.variables": {學力: {min: 0, max: 10}}, "studio.items": [{id: "筆記本", name: {"zh-TW": "筆記本"}, picture: "Assets/n.png"}], "player.variableNotices": {學力: "學力 {change}"}}};
  assert.equal(needsMigration(manifest, []), true);
  assert.equal(needsMigration({name: "g"}, []), false);
  const result = migrateProject({
    manifest: `${JSON.stringify(manifest, null, 2)}\n`,
    stories: [{path: "Story/main.pxstory", text: "[var 學力=3]\n[var 背包=[]]\n[list.add 背包 \"筆記本\"]\n[var 金錢=500]\n"}],
    screens: [{path: "Content/UI/HUD.studio.json", text: JSON.stringify(screen)}],
    game: {path: "Content/game.pxgame", text: JSON.stringify({format: "PrismatiXGame", schemaRevision: 1, gallery: [{id: "cg1"}]})},
    legacy: [legacyManifest, "Extensions/studio/story-data/main.ts"],
  });
  const files = new Map(result.files.map((file) => [file.path, file.text]));
  assert.equal(files.get("Story/main.pxstory"), "[var 學力=3 min=0 max=10 clamp]\n[var 背包=[] catalog=items]\n[list.add 背包 \"筆記本\"]\n[var 金錢=500 min=0 max=100]\n",
    "a meter's number without a range gets the old 0 to 100, not kept inside it");
  assert.ok(files.get("Content/UI/HUD.tsx")?.includes("template={\"日期：{日期}\"}"), "the screen's TSX is written again");
  const game = JSON.parse(files.get("Content/game.pxgame")!) as {gallery: unknown; catalogs: unknown};
  assert.deepEqual(game.gallery, [{id: "cg1"}]);
  assert.deepEqual(readCatalogues(game).items!.map((item) => item.id), ["筆記本"]);
  const nextManifest = JSON.parse(files.get("prismatix.json")!) as {extensions?: unknown; gameCatalog?: string; settings: Record<string, unknown>};
  assert.equal(nextManifest.extensions, undefined);
  assert.equal(nextManifest.gameCatalog, "Content/game.pxgame");
  assert.deepEqual(Object.keys(nextManifest.settings), ["player.variableNotices"]);
  assert.equal(files.get(legacyManifest), null, "the extension's files go");
  assert.equal(files.get("Extensions/studio/story-data/main.ts"), null);
  assert.deepEqual(result.counts, {ranges: 2, items: 1, notices: 0, screens: 1});
});

test("sample values for a screen's variables: only of each variable's kind, sent to the engine view by name with ext. data", async () => {
  const {sampleOfKind, variableSampleValues} = await import("../../src/lib/variables/sample-values.ts");
  const {screenVariables} = await import("../../src/lib/screens/binding-checks.ts");
  const {engineSampleData} = await import("../../src/lib/screens/engine-sample.ts");
  const {defaultMock} = await import("../../src/lib/screens/mock.ts");
  assert.equal(sampleOfKind({type: "integer"}, 7.6), 8, "a whole-number variable keeps whole numbers");
  assert.equal(sampleOfKind({type: "number"}, "7"), undefined);
  assert.equal(sampleOfKind({type: "boolean"}, true), true);
  assert.deepEqual(sampleOfKind({type: "list"}, ["筆記本"]), ["筆記本"]);
  assert.equal(sampleOfKind({type: "list"}, [{}]), undefined);
  const declared = [{name: "學力", type: "integer"}, {name: "日期", type: "string"}, {name: "背包", type: "list"}] as const;
  assert.deepEqual(variableSampleValues(declared, {學力: 9, 日期: 3, 背包: ["幸運符"], 刪掉的: 1}), {學力: 9, 背包: ["幸運符"]},
    "a sample of another kind, or for a variable no longer declared, is left out");
  const doc = {format: "PrismatiXStudioLayout", nodes: [
    {id: "a", type: "Text", props: {template: "日期：{日期}　{學力:.0%}"}, children: []},
    {id: "b", type: "Control", props: {runtimeType: "ProgressBar", bind: {value: "vars.體力.percent"}, visibleWhen: "!vars.背包.empty"}, children: []},
  ]} as unknown as StudioDocument;
  assert.deepEqual(screenVariables(doc), ["日期", "學力", "體力", "背包"]);
  const mock = defaultMock("zh-TW", {"ext.tips.unread": 3});
  const sample = engineSampleData(mock, {locale: "zh-TW", languages: ["zh-TW"], variables: {學力: 9}});
  assert.deepEqual(sample.variables, {學力: 9});
  assert.deepEqual(sample.data, {"ext.tips.unread": 3}, "extension data paths only");
  assert.equal(engineSampleData(mock, {locale: "zh-TW", languages: ["zh-TW"]}).variables, undefined, "no samples: the declared defaults");
});

test("the stats template's notice panel goes in its layer band on every library look's HUD", async () => {
  const {statsHud} = await import("../../src/lib/library/stats-template.ts");
  const {hudChecks} = await import("../../src/lib/screens/hud-checks.ts");
  const {defaultMock} = await import("../../src/lib/screens/mock.ts");
  const {makeCtx} = await import("../../src/lib/library/kit.ts");
  const looks = await import("../../src/lib/library/hud.ts");
  for (const build of [looks.hudWashiLetter, looks.hudWashiBand, looks.hudPastelCard, looks.hudPastelBalloon, looks.hudNocturneFrame, looks.hudNocturneCinema]) {
    const doc = statsHud(build(makeCtx(1920, 1080, "zh-TW", "Test")), "zh");
    const issues = hudChecks(doc, {route: "hud", base: defaultMock("zh-TW"), locale: "zh-TW"}).map((issue) => `${issue.kind} ${issue.names.join(",")}`);
    assert.deepEqual(issues, [], build.name);
  }
});

test("a template's field shows words and variable chips, never the placeholder syntax, and puts back what it read", async () => {
  const {templateTokens, joinTemplateTokens, placeholderFor, escapeTemplateText} = await import("../../src/lib/variables/format.ts");
  const template = "學力 {vars.學力.percent:.0%}　{金錢:,} G {{原樣}} {日期}{ext.tips.unread}";
  const tokens = templateTokens(template);
  assert.deepEqual(tokens.filter((token) => token.written !== undefined).map((token) => [token.variable, token.choice]), [
    ["學力", "percent"], ["金錢", "grouped"], ["日期", "plain"], [undefined, null],
  ], "the share of a range is the 學力 chip with the percent format, not its path");
  assert.equal(tokens.find((token) => token.text?.includes("原樣"))?.text, " G {原樣} ", "doubled braces are one brace in the words");
  assert.equal(joinTemplateTokens(tokens), template, "read and put back unchanged: an untouched field writes nothing new");
  assert.equal(escapeTemplateText("{a}"), "{{a}}");
  assert.equal(placeholderFor("學力", "percent", true), "{vars.學力.percent:.0%}");
  assert.equal(placeholderFor("學力", "percent", false), "{學力}", "a number without a range has no share");
  assert.equal(placeholderFor("金錢", "grouped", false), "{金錢:,}");
  assert.equal(placeholderFor("金錢", "decimals2", false), "{金錢:.2}");
  assert.equal(placeholderFor("金錢", "plain", true), "{金錢}");
});
