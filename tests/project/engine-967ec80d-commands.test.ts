// "存成自訂指令…" against the engine's own Authoring SDK: the bridge asks
// extractStoryCommand for the selected lines, the dialog's finish (renamed,
// retyped, described fields; this file or the shared commands file) writes
// Story the compiler accepts with no new error, a refused selection is worded
// in the author's language with what to select, and the Studio reads a
// command's documentation lines as the SDK does (labels per language).
// Needs the engine's Authoring SDK (PRISMATIX_ENGINE_ROOT or a sibling
// PrismatiXEngine checkout); skipped without it.
// Run: pnpm test

import "../support/bridge-settings.ts";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {test} from "node:test";
import {checkStory, extractCommand, resetStoryCaches} from "../../bridge/story-check.ts";
import {finishExtraction, macrosOfText, withCommandInFile, type ExtractedField} from "../../src/lib/story/macros.ts";
import {wordDiagnostic} from "../../src/lib/project/diagnostic-wording.ts";

const studio = path.resolve(import.meta.dirname, "..", "..");
const sdkPath = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(studio, "..", "PrismatiXEngine")]
  .filter((root): root is string => !!root)
  .map((root) => path.join(root, "packages", "authoring-sdk", "dist", "src", "index.js"))
  .find((file) => existsSync(file));

const scene = [
  "*start",
  "[bg room]",
  "@kei 「おはよう」",
  "[show kei smile left]",
  "[se door]",
  "[if met]",
  "@kei 「また会ったね」",
  "[endif]",
  "",
].join("\n");

async function project(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "studio-command-extract-"));
  await mkdir(path.join(root, "Story"), {recursive: true});
  await writeFile(path.join(root, "prismatix.json"), JSON.stringify({name: "T", id: "t", defaultLocale: "ja", resolution: {width: 1280, height: 720}}));
  return root;
}

const errors = (diagnostics: {severity: string; code: string}[]) => diagnostics.filter((item) => item.severity === "error").map((item) => item.code).sort();

test("selected lines become a command the author shaped, in this file, with no new error", {skip: !sdkPath && "no Authoring SDK"}, async () => {
  const root = await project();
  try {
    const file = path.join(root, "Story", "main.pxstory");
    await writeFile(file, scene);
    const proposal = await extractCommand({projectRoot: root, path: file, text: scene, startLine: 2, endLine: 5, name: "studio_proposed_command", revision: 1}, sdkPath!);
    assert.equal(proposal.status, "ok");
    const kinds = proposal.extraction!.parameters.map((parameter) => [parameter.type, parameter.value, parameter.required]);
    assert.deepEqual(kinds, [["bg", "room", false], ["character", "kei", true], ["position", "left", false], ["se", "door", false]]);
    const fields: ExtractedField[] = proposal.extraction!.parameters.map((parameter) => ({from: parameter.name, ...parameter}));
    // Renamed, the position asked for at every use, the sound described.
    fields[1] = {...fields[1]!, name: "誰", description: "登場的角色"};
    fields[2] = {...fields[2]!, name: "位置", required: true};
    fields[3] = {...fields[3]!, description: "開門的聲音"};
    const final = await extractCommand({projectRoot: root, path: file, text: scene, startLine: 2, endLine: 5, name: "登場", description: "角色走進房間", revision: 1}, sdkPath!);
    const made = finishExtraction({name: "登場", description: "角色走進房間", definition: final.extraction!.definition, fields});
    assert.equal(made.call, "[登場 誰=kei 位置=left]");
    assert.match(made.definition, /^; 角色走進房間\n; 誰: 登場的角色\n; sound: 開門的聲音\n\[macro 登場 bg:bg=room 誰:character 位置:position sound:se=door\]\n/u);
    assert.match(made.definition, /@%誰 /u);
    const next = withCommandInFile(scene, 2, 5, made.call, made.definition);
    const before = await checkStory({projectRoot: root, path: file, text: scene, revision: 2}, sdkPath!);
    const after = await checkStory({projectRoot: root, path: file, text: next, revision: 3}, sdkPath!);
    assert.deepEqual(errors(after.diagnostics), errors(before.diagnostics));
    // The Studio reads the new command as the SDK documents it.
    const [command] = macrosOfText(next, "Story/main.pxstory", false);
    assert.equal(command!.description, "角色走進房間");
    assert.deepEqual(command!.params.map((param) => [param.name, param.description ?? null]), [["bg", null], ["誰", "登場的角色"], ["位置", null], ["sound", "開門的聲音"]]);
  } finally {
    resetStoryCaches();
    await rm(root, {recursive: true, force: true});
  }
});

test("a selection that cuts a block is refused, worded with what to select", {skip: !sdkPath && "no Authoring SDK"}, async () => {
  const root = await project();
  try {
    const file = path.join(root, "Story", "main.pxstory");
    await writeFile(file, scene);
    const refused = await extractCommand({projectRoot: root, path: file, text: scene, startLine: 5, endLine: 7, name: "studio_proposed_command", revision: 1}, sdkPath!);
    assert.equal(refused.status, "refused");
    const [problem] = refused.diagnostics;
    assert.equal(problem!.code, "PXSTORY1442");
    const zh = wordDiagnostic(problem!, "zh-TW");
    assert.ok(zh && !/[A-Za-z]{4}/u.test(zh.message), JSON.stringify(zh));
    assert.ok(zh!.hint?.includes("[endif]"), JSON.stringify(zh));
    for (const locale of ["en", "ja", "zh-CN"] as const) assert.ok(wordDiagnostic(problem!, locale)?.hint, locale);
    const label = await extractCommand({projectRoot: root, path: file, text: scene, startLine: 1, endLine: 2, name: "x", revision: 1}, sdkPath!);
    assert.equal(label.diagnostics[0]!.code, "PXSTORY1193");
    assert.ok(wordDiagnostic(label.diagnostics[0]!, "zh-TW")?.hint);
    const taken = await extractCommand({projectRoot: root, path: file, text: scene, startLine: 2, endLine: 2, name: "bg", revision: 1}, sdkPath!);
    assert.equal(taken.diagnostics[0]!.code, "PXSTORY1191");
    assert.match(wordDiagnostic(taken.diagnostics[0]!, "zh-TW")?.hint ?? "", /bg2/u);
  } finally {
    resetStoryCaches();
    await rm(root, {recursive: true, force: true});
  }
});

test("a command's documentation lines read as the SDK reads them", {skip: !sdkPath && "no Authoring SDK"}, async () => {
  const sdk = await import(pathToFileURL(sdkPath!).href) as {
    parseStory(text: string, path: string): unknown;
    collectStoryMacros(document: unknown, options?: object): {name: string; description?: string; labels?: object; parameters: {name: string; description?: string; labels?: object}[]}[];
  };
  const text = [
    "; 角色登場：角色從左邊走進來，站好",
    "; 播放音效",
    "; 誰：登場的角色",
    "; 誰@en: Who enters",
    "; 音效@ja: 効果音",
    "; @en: Character enters",
    "; @ja: キャラ登場",
    "[macro 角色登場 誰:character 位置:position=center 音效:se=door]",
    "[show %誰 smile %位置]",
    "[se %音效]",
    "[endmacro]",
    "",
  ].join("\n");
  const [theirs] = sdk.collectStoryMacros(sdk.parseStory(text, "Story/main.pxstory"));
  const [ours] = macrosOfText(text, "Story/main.pxstory", false);
  assert.equal(ours!.description, theirs!.description);
  assert.deepEqual(ours!.labels, theirs!.labels);
  for (const parameter of theirs!.parameters) {
    const mine = ours!.params.find((param) => param.name === parameter.name)!;
    assert.equal(mine.description, parameter.description, parameter.name);
    assert.deepEqual(mine.labels, parameter.labels, parameter.name);
  }
  assert.equal(ours!.docLines, 7);
});

test("the shared commands file, checked while it is edited, is not read as defining its commands twice", {skip: !sdkPath && "no Authoring SDK"}, async () => {
  const root = await project();
  try {
    await writeFile(path.join(root, "prismatix.json"), JSON.stringify({name: "T", id: "t", defaultLocale: "ja", resolution: {width: 1280, height: 720},
      storyMacros: ["Story/_commands.pxstory"]}));
    const shared = "; 登場：角色走進來\n[macro 登場 誰:character]\n@%誰 我來了。\n[endmacro]\n";
    await writeFile(path.join(root, "Story", "_commands.pxstory"), shared);
    await writeFile(path.join(root, "Story", "main.pxstory"), "*start\n[登場 kei]\n");
    const checked = await checkStory({projectRoot: root, path: path.join(root, "Story", "_commands.pxstory"), text: shared, revision: 1}, sdkPath!);
    assert.deepEqual(checked.diagnostics.filter((item) => item.code === "PXSTORY1191"), []);
    // A scene still sees the shared command.
    const scene = await checkStory({projectRoot: root, path: path.join(root, "Story", "main.pxstory"), text: "*start\n[登場 kei]\n", revision: 2}, sdkPath!);
    assert.deepEqual(scene.diagnostics.filter((item) => item.code === "PXSTORY1199"), []);
  } finally {
    resetStoryCaches();
    await rm(root, {recursive: true, force: true});
  }
});

test("a character's name and alias become one field when the engine knows the characters (engine 24f85387)", {skip: !sdkPath && "no Authoring SDK"}, async () => {
  const root = await project();
  try {
    await mkdir(path.join(root, "Characters"), {recursive: true});
    await writeFile(path.join(root, "Characters", "koharu.pxcharacter"), JSON.stringify({
      format: "PrismatiXCharacter", schemaRevision: 1, revision: 1, displayName: "小春", aliases: ["koharu"], expressions: [],
    }));
    await writeFile(path.join(root, "prismatix.json"), JSON.stringify({name: "T", id: "t", defaultLocale: "zh-TW", resolution: {width: 1280, height: 720},
      characters: [{alias: "koharu", displayName: "小春", source: "Characters/koharu.pxcharacter"}]}));
    const text = "*start\n@小春 「早安」\n[hide koharu]\n";
    const file = path.join(root, "Story", "main.pxstory");
    await writeFile(file, text);
    const proposal = await extractCommand({projectRoot: root, path: file, text, startLine: 2, endLine: 3, name: "studio_proposed_command", revision: 1}, sdkPath!);
    assert.equal(proposal.status, "ok", JSON.stringify(proposal.diagnostics));
    const characters = proposal.extraction!.parameters.filter((parameter) => parameter.type === "character");
    assert.deepEqual(characters.map((parameter) => parameter.value), ["koharu"]);
  } finally {
    resetStoryCaches();
    await rm(root, {recursive: true, force: true});
  }
});
