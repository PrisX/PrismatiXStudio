// The Screens editor's engine view asks the engine's WASM Preview for one
// screen of the Player on the author's sample data (lib/screens/engine-sample.ts):
// which screen, and the sample data as PrismatiXUiSampleData version 1, the
// same speaker, line, options, saves, backlog and gallery the sketch draws.
// The envelope carries them only when there is a screen (lib/preview/protocol.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {defaultMock, mockText} from "../../src/lib/screens/mock.ts";
import {applyHudState, type HudState} from "../../src/lib/screens/hud-states.ts";
import {engineSampleData, engineScreenFallback, engineScreenOf, saveDate, uiSampleDataFormat} from "../../src/lib/screens/engine-sample.ts";
import {applyEnvelope} from "../../src/lib/preview/protocol.ts";

test("a route is the screen asked for; the HUD in the state being previewed", () => {
  assert.equal(engineScreenOf("title", null), "title");
  assert.equal(engineScreenOf("save", null), "save");
  assert.equal(engineScreenOf("my-map", null), "my-map", "a project route");
  assert.equal(engineScreenOf("hud", null), "hud");
  assert.equal(engineScreenOf("hud", {mode: "adv", overlays: []}), "dialogue");
  assert.equal(engineScreenOf("hud", {mode: "nvl", overlays: []}), "nvl");
  assert.equal(engineScreenOf("hud", {mode: "adv", overlays: ["choices"]}), "choice");
  // A HUD under a project route of its own.
  assert.equal(engineScreenOf("story-hud", {mode: "nvl", overlays: []}), "nvl");
  // No route (a component, a scene not registered yet): the engine shows it as before.
  assert.equal(engineScreenOf(undefined, null), undefined);
  assert.equal(engineScreenOf("a b", null), undefined, "not a name the engine takes");
});

test("the HUD's states go to the engine by name, and to the nearest screen on an engine without them", () => {
  const state = (overlays: HudState["overlays"], mode: HudState["mode"] = "adv"): HudState => ({mode, overlays});
  assert.equal(engineScreenOf("hud", state(["input"])), "input");
  assert.equal(engineScreenOf("hud", state(["confirm", "choices"])), "confirm", "a confirmation shows over everything but hiding");
  assert.equal(engineScreenOf("hud", state(["auto"])), "auto");
  assert.equal(engineScreenOf("hud", state(["skip", "auto"])), "skip");
  assert.equal(engineScreenOf("hud", state(["hidden", "choices"])), "hidden");
  assert.equal(engineScreenOf("hud", state(["choices", "auto"])), "choice");
  assert.equal(engineScreenFallback("hud", state(["auto"], "nvl")), "nvl");
  assert.equal(engineScreenFallback("hud", state(["confirm", "choices"])), "choice");
  assert.equal(engineScreenFallback("title", null), "title");
  const sample = engineSampleData(applyHudState(defaultMock("ja"), state(["input"]), "ja"), {locale: "ja", languages: ["ja"], confirm: "returnToTitle"});
  assert.ok(sample.input?.prompt, "the name input's prompt");
  assert.deepEqual(sample.confirm, {operation: "returnToTitle"});
});

test("save times read as the Player shows them", () => {
  assert.equal(saveDate("2026/10/17 21:10"), "2026-10-17T21:10");
  assert.equal(saveDate("2026-4-3 9:05"), "2026-04-03T09:05");
  assert.equal(saveDate("yesterday"), null);
});

test("the sample data is the sketch's, in the sample language", () => {
  const options = {language: "ja", names: "long" as const, choices: 4 as const, pictures: ["Assets/bg/street.png"]};
  const mock = defaultMock("ja", {}, options);
  const data = engineSampleData(mock, {locale: "ja", languages: ["zh-TW", "ja"]});
  assert.equal(data.format, uiSampleDataFormat);
  assert.equal(data.version, 1);
  assert.equal(data.locale, "ja");
  assert.equal(data.dialogue?.speaker, mockText.ja.longSpeaker);
  assert.equal(data.dialogue?.text, mockText.ja.line);
  assert.deepEqual(data.choices, {options: mockText.ja.longChoices.slice(0, 4), timed: false});
  const [first, , , , fifth] = data.saves!.slots;
  // The line on screen, who said it and the quick save's group go too (engine 186c9cba).
  assert.deepEqual(first, {slot: 0, chapter: mockText.ja.longChapter, date: "2026-10-17T21:10", comment: "丘に行く前", image: "Assets/bg/street.png",
    line: mock.lists["saveLoad.slots"]![0]!.line, speaker: mock.lists["saveLoad.slots"]![0]!.speaker, group: "quick"});
  assert.equal((data.saves!.slots[1] as {group?: string}).group, "auto");
  assert.deepEqual(fifth, {slot: 4, empty: true});
  assert.equal(data.backlog!.length, mockText.ja.backlog.length);
  assert.ok(data.backlog!.some((line) => line.voice === true));
  assert.deepEqual(data.settings, {language: "ja", languages: ["zh-TW", "ja"], master: 100, bgm: 80, se: 100, voice: 100, textSpeed: 60});
  assert.equal(data.gallery!.length, 8);
  assert.deepEqual(data.gallery![7], {title: "CG 8", image: "", locked: true});
});

test("without sample pictures the slots have none (the engine would pick one when left out)", () => {
  const data = engineSampleData(defaultMock("en", {}, {language: "en", pictures: []}), {locale: "en", languages: []});
  assert.equal(data.saves!.slots[0] && "image" in data.saves!.slots[0] ? data.saves!.slots[0].image : null, "");
  assert.deepEqual(data.settings?.languages, ["en"]);
});

test("the HUD's state is the dialogue's: NVL lines, a speaker only in ADV", () => {
  const base = defaultMock("zh-TW", {}, {language: "zh-TW"});
  const nvl = engineSampleData(applyHudState(base, {mode: "nvl", overlays: []}, "zh-TW"), {locale: "zh-TW", languages: ["zh-TW"], nvl: true});
  assert.equal(nvl.dialogue?.nvl, true);
  assert.equal(nvl.dialogue?.speaker, "");
  assert.deepEqual(nvl.dialogue?.nvlLines?.map((line) => line.text), mockText["zh-TW"].nvl.split("\n"));
  const adv = engineSampleData(base, {locale: "zh-TW", languages: ["zh-TW"], nvl: false});
  assert.equal(adv.dialogue?.speaker, mockText["zh-TW"].speaker);
});

test("the author's own values (範例資料 > 進階) reach the engine", () => {
  const mock = defaultMock("en", {}, {language: "en"});
  mock.values["dialogue.speaker"] = "Mira";
  mock.values["settings.bgmValue"] = 140;
  const data = engineSampleData(mock, {locale: "en", languages: ["en"]});
  assert.equal(data.dialogue?.speaker, "Mira");
  assert.equal(data.settings?.bgm, 100, "volumes are percent");
});

test("the apply carries the screen, its sample data, the language and the project's engine only when given", () => {
  const identity = {sessionId: "s", documentId: "d", revision: 1};
  const plain = applyEnvelope(identity, {runtimeIr: ""});
  assert.deepEqual(Object.keys(plain.payload), ["runtimeIr"]);
  // Sample data without a screen means nothing to the engine: not sent.
  assert.deepEqual(Object.keys(applyEnvelope(identity, {runtimeIr: "", uiSampleData: {}}).payload), ["runtimeIr"]);
  const screen = applyEnvelope(identity, {runtimeIr: "", uiScene: {id: "x"}, uiScreen: "save", uiSampleData: {format: uiSampleDataFormat, version: 1}, uiLocale: "ja",
    projectEngineVersion: "0.1.0"}).payload;
  assert.equal(screen.uiScreen, "save");
  assert.deepEqual(screen.uiSampleData, {format: uiSampleDataFormat, version: 1});
  assert.equal(screen.uiLocale, "ja");
  assert.equal(screen.projectEngineVersion, "0.1.0");
  assert.deepEqual(screen.uiComponents, []);
});
