// Engine 923dc056: automatic direction ([direction], @name[direction=off],
// player.direction) and the stage dressing ([particles], [tone], [mask],
// [letterbox], [curtain], [caption]). Each command round-trips between the
// block editor's fields and the source as the author wrote it; the stage
// simulation follows the dressing and the focus line by line; the words the
// editor shows fall back to the engine catalog's labels; source mode offers
// the commands, arguments and values; and every problem the engine reports
// for them (PXSTORY1430-1441, 1142) reads in the four interface languages
// without syntax, its corrected line a one-step fix named by what it changes.
// The compiler parts run the snapshot's SDK (PRISMATIX_ENGINE_ROOT).
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {translate, useLocale, type Locale} from "../../src/lib/i18n/index.ts";
import {commandLabel, paramLabel, story, valueLabel, type StoryKey} from "../../src/lib/i18n/messages/story.ts";
import {changedParam, readParam, unknownArgs, writeParam} from "../../src/lib/story/edit.ts";
import {readOption, withOption} from "../../src/lib/story/line-options.ts";
import type {CommandBlock} from "../../src/lib/story/model.ts";
import {parseStoryText, serializeStory, withChanges} from "../../src/lib/story/parse.ts";
import {effectiveDirection, simulateStage} from "../../src/lib/story/stage.ts";
import {storyCompletionsAt} from "../../src/lib/story/source-complete.ts";
import {directionParts, directionSetting} from "../../src/lib/project-settings/direction.ts";
import {wordDiagnostic, hintValue, type DiagnosticRecord} from "../../src/lib/project/diagnostic-wording.ts";
import {hintLine} from "../../src/lib/project/diagnostic-fixes.ts";
import {commandSpec, directionCommands} from "../../src/lib/story/catalog.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const sdkEntry = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src", "index.js") : "";
interface SdkDiagnostic extends DiagnosticRecord {code: string; message: string; severity: string; hint?: string}
const sdk = sdkEntry && existsSync(sdkEntry) ? await import(pathToFileURL(sdkEntry).href) as {
  parseStory(source: string, path: string): unknown;
  compileStory(document: unknown, options: object): {diagnostics: SdkDiagnostic[]};
} : undefined;
const skip = sdk ? false : "the engine's Authoring SDK is not built here";

function command(line: string): CommandBlock {
  const block = parseStoryText(`${line}\n`).blocks.find((item) => item.kind === "command");
  assert.ok(block && block.kind === "command", line);
  return block;
}
const write = (line: string, param: string, value: string | undefined) => {
  const block = command(line);
  return withChanges(block, {args: writeParam(block, param, value)}).lines[0];
};
const words = (locale: Locale): {t: (key: StoryKey, values?: Record<string, string | number>) => string} => ({
  t: (key, values) => translate(story, locale, key, values),
});

// Blocks and source -----------------------------------------------------------------------------

test("every line of the engine's reference reads into fields and back exactly as written", () => {
  const lines = [
    "[direction off]", "[direction camera=off]", "[direction on]", "[direction focus=off motion=off]",
    "[particles snow]", "[particles rain amount=heavy wind=-1 layer=back]", "[particles none]", "[particles petals 2s]",
    "[tone evening]", "[tone color=#FFB070 amount=0.5 2s]", "[tone none]", "[tone night duration=1s]",
    "[mask vignette]", "[mask image=heart]", "[mask none]", "[mask scope 1s]",
    "[letterbox on]", "[letterbox on size=0.1]", "[letterbox off 2s]", "[curtain on color=#FFFFFF]", "[curtain off]",
    "[caption 三年前 · 東京]", "[caption 遠い日の歌 style=subtitle]", "[caption none]", "[caption 歌詞 style=subtitle at=bottom]",
  ];
  const source = `*start\n${lines.join("\n")}\n`;
  const model = parseStoryText(source);
  assert.equal(serializeStory(model), source, "byte for byte");
  for (const line of lines) {
    const block = command(line);
    assert.ok(commandSpec(block.name), `[${block.name}] is in the catalog`);
    assert.deepEqual(unknownArgs(block), [], `${line}: every word is a field`);
    // Writing each field back as it reads leaves the line as written.
    for (const param of commandSpec(block.name)!.params) assert.equal(write(line, param.name, readParam(block, param.name)), line, `${line} ${param.name}`);
  }
  assert.equal(readParam(command("[tone color=#FFB070 amount=0.5 2s]"), "duration"), "2s");
  assert.equal(readParam(command("[tone color=#FFB070 amount=0.5 2s]"), "mode"), undefined, "a time is not a look");
  assert.equal(readParam(command("[mask scope 1s]"), "kind"), "scope");
  assert.equal(readParam(command("[particles rain amount=heavy wind=-1 layer=back]"), "wind"), "-1");
  assert.equal(readParam(command("[caption 三年前 · 東京]"), "text"), "三年前 · 東京");
  assert.equal(readParam(command("[direction camera=off]"), "camera"), "off");
});

test("picking in the fields writes the line an author would", () => {
  assert.equal(write("[tone evening]", "mode", "night"), "[tone night]");
  assert.equal(write("[tone evening]", "amount", "0.6"), "[tone evening amount=0.6]");
  assert.equal(write("[tone evening]", "duration", "2s"), "[tone evening duration=2s]", "a new time is written by name");
  assert.equal(write("[tone color=#FFB070 2s]", "duration", "1s"), "[tone color=#FFB070 1s]", "a time keeps its place");
  assert.equal(write("[tone]", "mode", "memory"), "[tone memory]");
  assert.equal(write("[particles snow]", "wind", "1.5"), "[particles snow wind=1.5]");
  assert.equal(write("[particles snow]", "kind", "petals"), "[particles petals]");
  assert.equal(write("[mask vignette]", "kind", "keyhole"), "[mask keyhole]");
  assert.equal(write("[caption 三年前 · 東京]", "style", "subtitle"), "[caption 三年前 · 東京 style=subtitle]");
  assert.equal(write("[caption 三年前 · 東京 style=subtitle]", "text", "遠い日の歌"), "[caption 遠い日の歌 style=subtitle]", "the words change, the style stays");
  assert.equal(write("[caption x style=subtitle]", "text", "a = b"), "[caption text=\"a = b\" style=subtitle]", "words a bare value cannot hold are named and quoted");
  assert.equal(readParam(command("[caption text=\"a = b\" style=subtitle]"), "text"), "a = b");
  assert.equal(write("[caption x]", "at", "bottom-right"), "[caption x at=bottom-right]");
  assert.equal(write("[direction off]", "mode", "on"), "[direction on]");
  assert.equal(write("[direction]", "camera", "off"), "[direction camera=off]");
  assert.equal(write("[letterbox on]", "size", "0.2"), "[letterbox on size=0.2]");
});

test("a dialogue line holds its focus with direction=off; the nine positions read as positions", () => {
  assert.deepEqual(withOption(null, "direction", "off"), [{name: "direction", raw: "off"}]);
  const options = withOption([{raw: "smile"}], "direction", "off")!;
  assert.equal(readOption(options, "direction"), "off");
  assert.equal(readOption(options, "expression"), "smile");
  assert.equal(withOption(options, "direction", undefined)!.length, 1);
  // [far-left] is a position, not an expression (the line's options as the engine reads them).
  assert.equal(readOption([{raw: "far-left"}], "position"), "far-left");
  assert.equal(readOption([{raw: "far-left"}], "expression"), undefined);
  const line = parseStoryText("@kei[smile direction=off] ……。\n").blocks[0]!;
  assert.equal(line.kind, "dialogue");
});

test("the insert menu's 演出 group holds the seven commands", () => {
  assert.deepEqual([...directionCommands].sort(), ["caption", "curtain", "direction", "letterbox", "mask", "particles", "tone"]);
  for (const name of directionCommands) assert.ok(commandSpec(name)?.params.length, name);
});

// Words ------------------------------------------------------------------------------------------

test("labels: the Studio's per-command words first, then the engine catalog's, in each language", () => {
  const previous = useLocale.getState().locale;
  try {
    for (const locale of ["zh-TW", "en", "ja", "zh-CN"] as const) {
      useLocale.setState({locale});
      const {t} = words(locale);
      for (const name of directionCommands) assert.notEqual(commandLabel(t, name), name, `${locale} ${name}`);
      // [tone amount=] is a strength, [add]'s amount an increase.
      assert.notEqual(paramLabel(t, "amount", "tone"), paramLabel(t, "amount"), locale);
      assert.notEqual(valueLabel(t, "back", "particles", "layer"), valueLabel(t, "back"), locale);
    }
    // The engine's word where the Studio has none (a dialogue line's direction=), in Traditional Chinese only.
    useLocale.setState({locale: "zh-TW"});
    assert.equal(paramLabel(words("zh-TW").t, "direction", "@"), "自動演出");
    useLocale.setState({locale: "en"});
    assert.equal(paramLabel(words("en").t, "direction", "@"), "direction", "no English word from the engine: the name");
  } finally {
    useLocale.setState({locale: previous});
  }
});

test("project setting: the shortest player.direction for each choice", () => {
  const all = directionParts(undefined);
  assert.deepEqual(all, {focus: true, camera: true, motion: true});
  assert.deepEqual(directionParts(false), {focus: false, camera: false, motion: false});
  assert.deepEqual(directionParts({camera: false}), {focus: true, camera: false, motion: true});
  assert.equal(directionSetting(all, "all", false), false);
  assert.equal(directionSetting(directionParts(false), "all", true), undefined);
  assert.deepEqual(directionSetting(all, "camera", false), {camera: false});
  assert.equal(directionSetting(directionParts({camera: false}), "camera", true), undefined);
  assert.equal(directionSetting({focus: false, camera: false, motion: true}, "motion", false), false);
});

// The stage at a line ------------------------------------------------------------------------------

test("the stage at a line carries the dressing, the direction and whom the focus is on", () => {
  const story = [
    "*start", "[bg room]", "[show kei left]", "[show aoi right]",
    "[particles snow amount=heavy wind=-1]", "[tone evening amount=0.5]", "[mask vignette]", "[letterbox on size=0.1]",
    "[caption 三年前 · 東京]", "@kei 一行目。", "@aoi 二行目。", "@kei[direction=off] 三行目。", "ナレーション。",
    "[direction camera=off]", "[particles none]", "[tone color=#336699]", "[mask none]", "[letterbox off]", "[curtain on color=#FFFFFF]",
    "[caption 歌 style=subtitle at=bottom]", "@aoi 四行目。", "[direction off]", "[direction on]",
  ].join("\n");
  const blocks = parseStoryText(`${story}\n`).blocks;
  const at = (text: string) => simulateStage(blocks, blocks.findIndex((block) => block.lines[0] === text));
  const first = at("@kei 一行目。");
  assert.deepEqual(first.dressing.particles.front, {kind: "snow", amount: 1.8, wind: -1});
  assert.deepEqual(first.dressing.tone, {look: "evening", amount: 0.5});
  assert.deepEqual(first.dressing.mask, {kind: "vignette", amount: 1});
  assert.deepEqual(first.dressing.letterbox, {size: 0.1, color: "000000"});
  assert.equal(first.dressing.caption?.text, "三年前 · 東京", "a place card is on its line and the next");
  assert.equal(first.focus, "kei");
  assert.equal(at("@aoi 二行目。").dressing.caption, undefined, "then it has left");
  assert.equal(at("@aoi 二行目。").focus, "aoi");
  assert.equal(at("@kei[direction=off] 三行目。").focus, "aoi", "direction=off keeps the focus");
  assert.equal(at("ナレーション。").focus, null, "narration lights everyone");
  const later = at("@aoi 四行目。");
  assert.deepEqual(later.dressing.particles, {});
  assert.deepEqual(later.dressing.tone, {color: "336699", amount: 1});
  assert.equal(later.dressing.mask, undefined);
  assert.equal(later.dressing.letterbox, undefined);
  assert.deepEqual(later.dressing.curtain, {color: "FFFFFF"});
  assert.deepEqual(later.dressing.caption, {text: "歌", style: "subtitle", at: "bottom", lines: 0}, "a subtitle stays");
  assert.deepEqual(later.direction, {camera: false});
  assert.deepEqual(effectiveDirection(later.direction, undefined), {focus: true, camera: false, motion: true});
  assert.deepEqual(effectiveDirection(at("[direction off]").direction, undefined), {focus: false, camera: false, motion: false});
  assert.deepEqual(effectiveDirection(at("[direction on]").direction, {motion: false}), {focus: true, camera: true, motion: false}, "on is the project's");
  assert.deepEqual(effectiveDirection({}, false), {focus: false, camera: false, motion: false});
});

// Source mode ------------------------------------------------------------------------------------

test("source mode offers the commands, the arguments not written yet and their values, with their words", () => {
  const labels = {command: (name: string) => `c:${name}`, param: (name: string, on: string) => `p:${on}.${name}`, value: (value: string, on: string, param: string) => `v:${on}.${param}.${value}`};
  const commands = storyCompletionsAt("[par", labels);
  assert.equal(commands?.from, 1);
  assert.deepEqual(commands?.options.map((item) => item.apply), ["particles"]);
  assert.equal(commands?.options[0]?.detail, "c:particles");
  const kinds = storyCompletionsAt("[particles sn", labels);
  assert.deepEqual(kinds?.options.map((item) => item.apply), ["snow"]);
  const names = storyCompletionsAt("[particles snow ", labels)!.options.map((item) => item.apply);
  assert.ok(names.includes("amount=") && names.includes("wind=") && names.includes("layer="));
  assert.ok(!names.includes("kind="), "the kind is written");
  assert.deepEqual(storyCompletionsAt("[particles snow layer=b", labels)?.options.map((item) => item.apply), ["back"]);
  assert.deepEqual(storyCompletionsAt("[tone ev", labels)?.options.map((item) => item.apply), ["evening"]);
  assert.deepEqual(storyCompletionsAt("[caption 三年前 at=top-", labels)?.options.map((item) => item.apply), ["top-left", "top-right"]);
  assert.deepEqual(storyCompletionsAt("[direction camera=", labels)?.options.map((item) => item.apply), ["on", "off"]);
  assert.deepEqual(storyCompletionsAt("@kei[smile dir", labels)?.options.map((item) => item.apply), ["direction="]);
  assert.deepEqual(storyCompletionsAt("@kei[direction=", labels)?.options.map((item) => item.apply), ["off"]);
  assert.equal(storyCompletionsAt("ただのテキスト", labels), null, "never in prose");
  assert.equal(storyCompletionsAt("[tone evening] ", labels), null, "after the command is closed");
});

// Problems ------------------------------------------------------------------------------------------

const syntax = /\[[a-z]|PXSTORY|=|#RRGGBB(?!.*#RRGGBB)/u;

function compile(source: string): SdkDiagnostic[] {
  const document = sdk!.parseStory(`*start\n${source}\n`, "Story/main.pxstory");
  return sdk!.compileStory(document, {documentId: "main"}).diagnostics;
}

test("every direction and dressing problem reads in the four languages, its hint in words", {skip}, () => {
  const cases: [string, string][] = [
    ["[direction]", "PXSTORY1430"], ["[direction maybe]", "PXSTORY1431"], ["[direction camera=sometimes]", "PXSTORY1432"],
    ["@kei[direction=on] x", "PXSTORY1433"], ["[particles sakura]", "PXSTORY1434"], ["[particles]", "PXSTORY1434"],
    ["[particles snow amount=lots]", "PXSTORY1435"], ["[particles snow wind=9]", "PXSTORY1435"], ["[particles snow layer=top]", "PXSTORY1435"],
    ["[particles none amount=heavy]", "PXSTORY1435"], ["[tone sunset]", "PXSTORY1142"], ["[tone]", "PXSTORY1142"],
    ["[tone evening color=#FFB070]", "PXSTORY1436"], ["[tone evening amount=2]", "PXSTORY1436"], ["[mask off]", "PXSTORY1437"],
    ["[mask]", "PXSTORY1437"], ["[mask vignette amount=3]", "PXSTORY1437"], ["[letterbox maybe]", "PXSTORY1438"],
    ["[letterbox on size=0.9]", "PXSTORY1438"], ["[caption]", "PXSTORY1439"], ["[caption x style=big]", "PXSTORY1439"],
    ["[caption x at=middle]", "PXSTORY1439"], ["[caption none style=place]", "PXSTORY1439"], ["[tone evening duration=90s]", "PXSTORY1440"],
    ["[curtain on color=red]", "PXSTORY1441"],
  ];
  const characters = "[show kei]\n";
  for (const [source, code] of cases) {
    const found = compile(`${characters}${source}`).filter((item) => item.code === code);
    assert.ok(found.length > 0, `${source} reports ${code}`);
    for (const record of found) {
      for (const locale of ["zh-TW", "en", "ja", "zh-CN"] as const) {
        const worded = wordDiagnostic(record, locale);
        assert.ok(worded, `${source}: ${record.message} worded in ${locale}`);
        assert.ok(!worded.engineHint, `${source}: the hint ${JSON.stringify(record.hint)} is worded in ${locale}`);
        assert.doesNotMatch(worded.message, /PXSTORY|\[[a-z]/u, `${locale}: ${worded.message}`);
        if (record.hint) {
          assert.ok(worded.hint, `${source}: a hint in ${locale}`);
          assert.doesNotMatch(worded.hint!, /\[[a-z]|[a-z]+=/u, `${locale} hint: ${worded.hint}`);
        }
      }
    }
  }
  assert.ok(syntax);
});

test("a corrected line from the engine is the fix, named by the value it puts in", {skip}, () => {
  const [tone] = compile("[tone evning]").filter((item) => item.code === "PXSTORY1142");
  assert.equal(hintLine(tone!, "[tone evning]"), "[tone evening]");
  assert.equal(hintValue(tone!.hint as string), "evening");
  assert.equal(wordDiagnostic(tone!, "ja")?.hint, "「夕暮れ」に変更します");
  // No close word: the looks, in words.
  const [far] = compile("[tone sunset]").filter((item) => item.code === "PXSTORY1142");
  assert.equal(hintLine(far!, "[tone sunset]"), null, "a list of examples is not a fix");
  assert.match(wordDiagnostic(far!, "zh-TW")?.hint ?? "", /黃昏/u);
  const [particles] = compile("[particles sakura]").filter((item) => item.code === "PXSTORY1434");
  assert.equal(hintLine(particles!, "[particles sakura]"), "[particles petals]");
  assert.equal(wordDiagnostic(particles!, "zh-TW")?.hint, "改成「花瓣」");
  const [mask] = compile("[mask off]").filter((item) => item.code === "PXSTORY1437");
  assert.equal(hintLine(mask!, "[mask off]"), "[mask none]");
  const [amount] = compile("[particles snow amount=lots]").filter((item) => item.code === "PXSTORY1435");
  const fixed = hintLine(amount!, "[particles snow amount=lots]")!;
  assert.equal(fixed, "[particles snow amount=heavy]");
  assert.equal(wordDiagnostic(amount!, "zh-TW")?.hint, "把數量改成「濃密」");
  assert.deepEqual(changedParam(command("[particles snow amount=lots]"), command(fixed)), {param: "amount", value: "heavy"});
  const [part] = compile("[direction camera=sometimes]").filter((item) => item.code === "PXSTORY1432");
  assert.equal(hintLine(part!, "[direction camera=sometimes]"), "[direction camera=off]");
  assert.equal(wordDiagnostic(part!, "en")?.hint, "Set Camera to “Off”");
  const [duration] = compile("[tone evening duration=90s]").filter((item) => item.code === "PXSTORY1440");
  assert.equal(hintLine(duration!, "[tone evening duration=90s]"), "[tone evening duration=1s]");
});
