// Engine 3072e160: depth, the 2.5D camera and performances (演出). Their
// diagnostics (PXSTORY1444–1454, PXBUILD1122/1123 and the Player's
// PXSTAGE7510) read in the four languages with what to do: moves, distances
// and performances by the engine's labels, a file by its base name, and no
// Story syntax ([camera push-in amount=0.5]) in what to do. The engine's own
// messages are checked when its SDK is built (PRISMATIX_ENGINE_ROOT).
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {cataloguedCodes, wordDiagnostic, wordingNames, type DiagnosticRecord} from "../../src/lib/project/diagnostic-wording.ts";

const locales = ["zh-TW", "en", "ja", "zh-CN"] as const;
type Case = [code: string, message: string, hint?: string, details?: string];

// The engine's messages as written (story.ts, story-performances.ts, project-normalization.ts, project.ts, StageCamera.cpp, StageState.cpp).
const cases: Case[] = [
  ["PXSTORY1444", "zoom-in is not a camera move", "Use one of push-in, pull-back, pan-left, pan-right, pan-up, pan-down, rack-focus, sway, still, reset: [camera push-in hero]"],
  ["PXSTORY1445", "camera amount must be a number from 0 to 4 (1 is the stock size)", "Write amount= as a number from 0 to 4; 1 is the stock size: [camera push-in amount=0.5]"],
  ["PXSTORY1446", "[camera] takes who it is about or image=, not both", "Keep one: [camera ... image=sign]"],
  ["PXSTORY1446", "[depth] takes who it is about or image=, not both", "Keep one: [depth ... image=sign]"],
  ["PXSTORY1446", "camera push-in takes one who and one how long", "[camera push-in hero 1s]"],
  ["PXSTORY1446", "rack-focus needs who to focus on", "Name a character, bg or image=<name>: [camera rack-focus bg]"],
  ["PXSTORY1446", "camera target= goes with a named move", "[camera push-in koharu], or focus=koharu to focus on them"],
  ["PXSTORY1446", "camera amount= goes with a named move", "[camera push-in amount=0.5]"],
  ["PXSTORY1446", "camera takes focus= or image=, not both", "Keep one: [camera focus=bg blur=0.6] or [camera image=sign blur=0.6]"],
  ["PXSTORY1447", "camera rotate must be degrees from -360 to 360"],
  ["PXSTORY1447", "camera blur and sway must be numbers from 0 to 1", "0 is off, 1 the most: [camera blur=0.6]"],
  ["PXSTORY1448", "depth needs who it places", "Name a character, bg, particles or image=<name>: [depth bg far]"],
  ["PXSTORY1449", "depth needs how far", "Write far, back, stage, near, or a number from -0.9 to 50: [depth bg far]"],
  ["PXSTORY1449", "farther is not a depth", "Write far, back, stage, near, or a number from -0.9 to 50: [depth bg far]"],
  ["PXSTORY1450", "This performance file is not valid JSON", "Check the commas and quotes, or start again from a stock performance in docs/story-reference.md"],
  ["PXSTORY1450", "A performance file holds one object", "{\"format\": \"PrismatiXPerformance\", …}"],
  ["PXSTORY1450", "A performance file starts with its format", "\"format\": \"PrismatiXPerformance\", \"schemaRevision\": 1"],
  ["PXSTORY1450", "A performance has no \"colour\"", "Write only format, schemaRevision, name, labels, description, parameters, length, steps"],
  ["PXSTORY1450", "A performance's name is lower-case letters, digits and hyphens", "\"name\": \"door-slam\""],
  ["PXSTORY1450", "door-slam: labels names it in four languages", "\"labels\": {\"zh-TW\": \"…\", \"zh-CN\": \"…\", \"ja\": \"…\", \"en\": \"…\"}"],
  ["PXSTORY1450", "door-slam: description is in the same four languages", "\"description\": {\"zh-TW\": \"…\"}"],
  ["PXSTORY1450", "door-slam: each parameter has a name (lower-case letters and digits), a kind and labels", "{\"name\": \"who\", \"kind\": \"who\"}"],
  ["PXSTORY1450", "door-slam: length is how long it lasts, up to 60s", "\"length\": \"1.5s\""],
  ["PXSTORY1450", "door-slam: steps lists 1 to 64 commands with their start times", "\"steps\": [{\"at\": \"0ms\", \"do\": \"[shake 300ms 8]\"}]"],
  ["PXSTORY1450", "door-slam: each step has a start time within the length and one command", "{\"at\": \"400ms\", \"do\": \"[camera pull-back 500ms]\"}"],
  ["PXSTORY1450", "door-slam is also defined in Story/effects/door-slam.pxperform", "Give one of them another name"],
  ["PXSTORY1451", "perform needs which performance", "Write one of impact, heartbeat, reveal, flashback-in, flashback-out, tension: [perform impact]"],
  ["PXSTORY1451", "slam is not a performance", "Write one of impact, heartbeat, reveal, flashback-in, flashback-out, tension"],
  ["PXSTORY1452", "perform wait must be true or false", "[perform impact wait=false]"],
  ["PXSTORY1453", "reveal needs who (who=)", "[perform reveal who=koharu]"],
  ["PXSTORY1453", "impact has no colour", "[perform impact who=]"],
  ["PXSTORY1453", "heartbeat takes 0 value(s); koharu is one too many", "[perform heartbeat]"],
  ["PXSTORY1453", "reveal has no colour; reveal needs who (who=)", "[perform reveal who=koharu]"],
  ["PXSTORY1454", "in performance door-slam (Story/door-slam.pxperform), step at 300ms is not one stage command",
    "A step is one of [camera], [depth], [shake], [flash], [act], [move], [tone], [mask], [letterbox], [particles], [se]", "hello"],
  ["PXSTORY1454", "in performance impact, step at 0ms: a step never waits; the performance keeps the time",
    "Take wait= out of the step; give the next step a later start", "[shake 300ms 8 wait=true]"],
  ["PXBUILD1122", "storyPerformances must be a list of project files"],
  ["PXBUILD1122", "storyPerformances lists at most 64 files"],
  ["PXBUILD1122", "storyPerformances lists .pxperform files inside the project, like \"Story/impact.pxperform\""],
  ["PXBUILD1122", "storyPerformances lists a file twice"],
  ["PXBUILD1123", "storyPerformances file is missing", "Create the performance file, or remove it from storyPerformances in prismatix.json", "Story/door-slam.pxperform"],
  ["PXSTAGE7510", "Saved camera contains invalid numbers"],
  ["PXSTAGE7510", "Saved stage state contains invalid numbers"],
  ["PXSTAGE7510", "Saved background framing contains invalid numbers"],
  ["PXSTAGE7510", "Saved custom effect parameters contain invalid numbers"],
];

const record = ([code, message, hint, details]: Case): DiagnosticRecord => ({code, message, ...(hint ? {hint} : {}), ...(details ? {details} : {})});
const word = (item: Case, locale: (typeof locales)[number] = "en") => wordDiagnostic(record(item), locale);
const find = (code: string, message: string) => cases.find((item) => item[0] === code && item[1] === message)!;

test("every new diagnostic says what is wrong and what to do in all four languages", () => {
  for (const item of cases)
    for (const locale of locales) {
      const worded = word(item, locale);
      assert.ok(worded, `${locale} ${item[0]}: ${item[1]}`);
      assert.ok(worded.message.trim() && worded.hint?.trim(), `${locale} ${item[0]}: ${item[1]} has a message and a hint`);
      assert.ok(!worded.engineHint, `${locale} ${item[0]}: the hint is the Studio's`);
      const shown = `${worded.message}\n${worded.hint}`;
      assert.doesNotMatch(shown, /PX[A-Z]+\d{4}/u);
      // No paths, no Story syntax, no prismatix.json field names.
      assert.doesNotMatch(shown, /Story\/|docs\/|\\|\[camera|\[depth|\[perform|\w=|storyPerformances|prismatix\.json/u, `${locale} ${item[0]}: ${shown}`);
      // The engine's move and distance ids stay out (a word the author wrote, like zoom-in, is quoted back as written).
      if (item[0] !== "PXSTORY1444") assert.doesNotMatch(shown, /push-in|rack-focus|\bfar\b/u, `${locale} ${item[0]}: ${shown}`);
    }
});

test("the catalogue hint of every new SDK code is worded", () => {
  for (const code of ["PXSTORY1444", "PXSTORY1445", "PXSTORY1446", "PXSTORY1447", "PXSTORY1448", "PXSTORY1449", "PXSTORY1450",
    "PXSTORY1451", "PXSTORY1452", "PXSTORY1453", "PXSTORY1454", "PXBUILD1122", "PXBUILD1123"]) assert.ok(cataloguedCodes.includes(code), code);
});

test("exact words: camera moves and performances by their labels, files by base name", () => {
  const en = (code: string, message: string) => word(find(code, message), "en")!;
  const zh = (code: string, message: string) => word(find(code, message), "zh-TW")!;
  assert.deepEqual(en("PXSTORY1444", "zoom-in is not a camera move"), {message: "“zoom-in” is not a camera move", hint: "Pick a camera move from the list"});
  assert.equal(zh("PXSTORY1446", "camera push-in takes one who and one how long").message, "「推近」只能有一個對象和一個時間");
  assert.equal(en("PXSTORY1446", "rack-focus needs who to focus on").message, "“Rack focus” needs a subject to focus on");
  assert.equal(en("PXSTORY1446", "[camera] takes who it is about or image=, not both").message, "Camera: set Subject or Layer, not both");
  assert.equal(zh("PXSTORY1446", "camera amount= goes with a named move").message, "幅度要搭配鏡頭動作使用");
  assert.equal(zh("PXSTORY1449", "depth needs how far").hint, "選遠景、稍遠、角色平面或近景，或填 -0.9 到 50 的數字");
  assert.equal(en("PXSTORY1449", "farther is not a depth").message, "“farther” is not a distance");
  assert.equal(zh("PXSTORY1453", "reveal needs who (who=)").message, "「揭示」少了對象");
  assert.equal(en("PXSTORY1453", "impact has no colour").message, "“Impact” takes no “colour”");
  assert.equal(en("PXSTORY1450", "door-slam is also defined in Story/effects/door-slam.pxperform").message, "“door-slam” is also defined in door-slam.pxperform");
  const step = en("PXSTORY1454", "in performance door-slam (Story/door-slam.pxperform), step at 300ms is not one stage command");
  assert.equal(step.message, "In “door-slam” (door-slam.pxperform), the step at 300 ms is not one stage command");
  assert.match(step.hint!, /^Make each step one of: Camera, Depth, /u);
  assert.equal(zh("PXSTORY1454", "in performance impact, step at 0ms: a step never waits; the performance keeps the time").message, "演出「衝擊」在 0 毫秒的步驟設了等待");
  assert.deepEqual(en("PXBUILD1123", "storyPerformances file is missing"),
    {message: "A performance file the project lists is missing: door-slam.pxperform", hint: "Create the file, or remove it from the project's performance files"});
  assert.equal(zh("PXSTAGE7510", "Saved camera contains invalid numbers").message, "這個存檔無法讀取：裡面的舞台數值已損壞");
  assert.equal(en("PXSTAGE7510", "Saved custom effect parameters contain invalid numbers").hint, "Load another save, or play again from an earlier point");
});

test("the camera's and depth's words in hints are the engine's labels", () => {
  for (const locale of locales) {
    const names = wordingNames(locale, (n) => ({
      amount: n.dressingParam("amount", "camera"), rotate: n.dressingParam("rotate", "camera"), blur: n.dressingParam("blur", "camera"),
      sway: n.dressingParam("sway", "camera"), focus: n.dressingParam("focus", "camera"), who: n.dressingParam("target", "camera"),
      wait: n.dressingParam("wait", "perform"),
      depths: ["far", "back", "stage", "near"].map((value) => n.dressingValue(value, "depth", "value")),
    }));
    const said = (code: string, message: string) => word(find(code, message), locale)!;
    const amount = said("PXSTORY1445", "camera amount must be a number from 0 to 4 (1 is the stock size)");
    assert.ok(amount.message.includes(names.amount) && amount.hint!.includes(names.amount), `${locale} ${names.amount}`);
    assert.ok(said("PXSTORY1447", "camera rotate must be degrees from -360 to 360").hint!.includes(names.rotate), `${locale} ${names.rotate}`);
    const blur = said("PXSTORY1447", "camera blur and sway must be numbers from 0 to 1").message;
    assert.ok(blur.includes(names.blur) && blur.includes(names.sway), `${locale} ${blur}`);
    assert.ok(said("PXSTORY1446", "camera target= goes with a named move").hint!.includes(names.focus), `${locale} ${names.focus}`);
    assert.ok(said("PXSTORY1446", "rack-focus needs who to focus on").hint!.includes(names.who), `${locale} ${names.who}`);
    assert.ok(said("PXSTORY1452", "perform wait must be true or false").hint!.includes(names.wait), `${locale} ${names.wait}`);
    const depth = said("PXSTORY1449", "depth needs how far").hint!;
    for (const value of names.depths) assert.ok(depth.includes(value), `${locale} ${value} in ${depth}`);
  }
});

// The engine's own records, when its SDK is built.
const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const sdkEntry = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src", "index.js") : "";
interface SdkDiagnostic extends DiagnosticRecord {code: string; message: string}
interface SdkDocument {nodes: unknown[]; diagnostics: SdkDiagnostic[]}
const sdk = sdkEntry && existsSync(sdkEntry) ? await import(pathToFileURL(sdkEntry).href) as {
  parseStory(source: string, path: string): SdkDocument;
  compileStory(document: SdkDocument, options: object): {diagnostics: SdkDiagnostic[]};
  createStoryPerformanceLibrary(files: {path: string; source: string}[]): {library: unknown; diagnostics: SdkDiagnostic[]};
  expandStoryPerformances(nodes: unknown[], options: object): {diagnostics: SdkDiagnostic[]};
  storyPerformanceFilesError(value: unknown): string | undefined;
} : undefined;
const skip = sdk ? false : "the engine's Authoring SDK is not built here";
const game = {format: "PrismatiXGame", schemaRevision: 1, variables: [], gallery: [], unlockables: []};

test("the engine's own camera, depth and performance records are worded", {skip}, () => {
  const found: SdkDiagnostic[] = [];
  for (const line of ["[camera move=zoom-in]", "[camera push-in amount=9]", "[camera rack-focus]", "[camera amount=0.5]",
    "[camera rotate=999]", "[camera blur=2]", "[depth]", "[depth bg]", "[depth bg farther]"]) {
    const document = sdk!.parseStory(`${line}\n`, "Story/main.pxstory");
    found.push(...document.diagnostics, ...sdk!.compileStory(document, {documentId: "main", game}).diagnostics);
  }
  const performance = (fields: object) => JSON.stringify({format: "PrismatiXPerformance", schemaRevision: 1, name: "door-slam",
    labels: {"zh-TW": "甩門", "zh-CN": "甩门", ja: "ドアを閉める", en: "Door slam"}, length: "1s", steps: [{at: "0ms", do: "[shake 300ms 8]"}], ...fields});
  found.push(...sdk!.createStoryPerformanceLibrary([
    {path: "Story/a.pxperform", source: "{"},
    {path: "Story/b.pxperform", source: performance({colour: 1})},
    {path: "Story/c.pxperform", source: performance({length: "2min"})},
    {path: "Story/d.pxperform", source: performance({})},
    {path: "Story/e.pxperform", source: performance({})},
  ]).diagnostics);
  const {library} = sdk!.createStoryPerformanceLibrary([{path: "Story/odd.pxperform",
    source: performance({name: "odd", steps: [{at: "0ms", do: "hello"}]})}]);
  const parse = (text: string, file: string) => sdk!.parseStory(text, file);
  const calls = parse("[perform]\n[perform slam]\n[perform impact wait=maybe]\n[perform reveal]\n[perform impact colour=red]\n[perform odd]\n", "Story/main.pxstory");
  found.push(...calls.diagnostics, ...sdk!.expandStoryPerformances(calls.nodes, {library, parse}).diagnostics);
  for (const value of [{}, ["a.json"], ["Story/a.pxperform", "Story/a.pxperform"]])
    found.push({code: "PXBUILD1122", message: sdk!.storyPerformanceFilesError(value)!});

  const ours = /^(?:PXSTORY14(?:4[4-9]|5[0-4])|PXBUILD112[23])$/u;
  const records = found.filter((item) => ours.test(item.code));
  const codes = new Set(records.map((item) => item.code));
  for (const code of ["PXSTORY1444", "PXSTORY1445", "PXSTORY1446", "PXSTORY1447", "PXSTORY1448", "PXSTORY1449", "PXSTORY1450",
    "PXSTORY1451", "PXSTORY1452", "PXSTORY1453", "PXSTORY1454", "PXBUILD1122"]) assert.ok(codes.has(code), `${code} was reported`);
  for (const item of records)
    for (const locale of locales) {
      const worded = wordDiagnostic(item, locale);
      assert.ok(worded?.message && worded.hint, `${locale} ${item.code}: ${item.message}`);
      assert.doesNotMatch(`${worded.message}\n${worded.hint}`, /Story\/|\[camera|\[depth|\[perform/u, `${locale} ${item.code}`);
    }
});
