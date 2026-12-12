// What the engine says of a screen it draws (sample data, UI language,
// version, words a screen binds) is worded in all four interface languages,
// with every value filled in (lib/preview/wording.ts, messages/preview.ts); and
// so are the three outcomes of the version rule.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {translate, type Locale} from "../../src/lib/i18n/index.ts";
import {preview} from "../../src/lib/i18n/messages/preview.ts";
import {engineNotes, noticeLine, notedCodes, unavailableLine, type PreviewKey} from "../../src/lib/preview/wording.ts";
import type {PreviewDiagnostic} from "../../src/lib/preview/protocol.ts";

const locales: Locale[] = ["zh-TW", "zh-CN", "ja", "en"];
const tIn = (locale: Locale) => (key: PreviewKey, values?: Record<string, string | number>) => translate(preview, locale, key, values);

// As the engine sends them (Engine/Preview/UiSampleData.cpp, PreviewProtocol.cpp, WasmPreview.cpp, UiApplication.cpp).
const said: PreviewDiagnostic[] = [
  {severity: "error", code: "PXPREVIEW-SAMPLE-001", message: "uiSampleData is not PrismatiX UI sample data", source: {property: "uiSampleData"}},
  {severity: "info", code: "PXPREVIEW-SAMPLE-002", message: "uiSampleData version 2 is newer than this preview reads (1): fields it does not know are left out", source: {property: "version"}},
  {severity: "warning", code: "PXPREVIEW-SAMPLE-003", message: "saves.slots[2].date must read like 2026-04-03T21:14.", source: {property: "saves.slots[2].date"}},
  {severity: "warning", code: "PXPREVIEW-SAMPLE-004", message: "Sample picture is not in the project: Assets/missing.png", source: {property: "saves.slots[0].image"}},
  {severity: "info", code: "PXWASM-LOCALE-002", message: "The project has no ja strings: screens show the engine's own words in that language.",
    source: {path: "Content/Localization/ja.json"}},
  {severity: "error", code: "PXWASM-PROTOCOL-011", message: "Preview uiScreen must name a screen: title, hud, ..."},
  {severity: "error", code: "PXWASM-PROTOCOL-012", message: "Preview uiSampleData must be an object (format PrismatiXUiSampleData) or null."},
  {severity: "error", code: "PXWASM-PROTOCOL-013", message: "Preview uiLocale must be a language tag"},
  {severity: "error", code: "PXWASM-PROTOCOL-014", message: "Preview projectEngineVersion must be the project's CLI version text."},
  {severity: "error", code: "PXPREVIEW-VERSION-001", message: "The preview is engine 0.1.4, older than this project's 0.2.0: it cannot draw the project.",
    details: JSON.stringify({previewEngineVersion: "0.1.4", projectEngineVersion: "0.2.0", older: "preview"})},
  {severity: "info", code: "PXPREVIEW-VERSION-002", message: "The preview is engine 0.1.3 and this project 0.1.0: the same 0.1 line, so it is shown; the project is older.",
    details: JSON.stringify({previewEngineVersion: "0.1.3", projectEngineVersion: "0.1.0", older: "project"})},
  {severity: "warning", code: "PXPREVIEW-VERSION-003", message: "The engine version of the project cannot be read (latest): the project is shown, but the preview may differ from the Player.",
    details: JSON.stringify({previewEngineVersion: "0.1.0", projectEngineVersion: "latest", older: "none"})},
  {severity: "warning", code: "PXUI2124", message: "This engine has no words for stockText.newWord: StartButton keeps its own text", details: "stockText.newWord"},
  // HudStatePreview.cpp (engine b9676d33).
  {severity: "info", code: "PXPREVIEW-HUD-001", message: "This HUD has no LineEdit named TextInput: [input] stores its default without asking"},
  {severity: "info", code: "PXPREVIEW-HUD-002", message: "This HUD asks nothing before exit: the Player does it at once"},
];

test("every code the Screens editor notes is worded in all four languages, values filled in", () => {
  const notes = engineNotes(said);
  assert.deepEqual([...new Set(notes.map((note) => note.code))].sort(), [...notedCodes].sort());
  for (const note of notes) {
    assert.ok(note.key, `${note.code} has the Studio's words`);
    for (const locale of locales) {
      const t = tIn(locale);
      const text = t(note.key!, note.values);
      const hint = note.hint ? t(note.hint.key, note.hint.values) : "";
      assert.ok(text.trim() !== "" && !/\{\w+\}/u.test(text), `${locale} ${note.code}: ${text}`);
      assert.ok(!/\{\w+\}/u.test(hint), `${locale} ${note.code} hint: ${hint}`);
      assert.notEqual(text, note.detail, `${locale} ${note.code} is not the engine's English`);
    }
  }
  const byCode = (code: string) => notes.find((note) => note.code === code)!;
  assert.deepEqual(byCode("PXPREVIEW-SAMPLE-003").values, {field: "saves.slots[2].date"});
  assert.deepEqual(byCode("PXPREVIEW-SAMPLE-004").values, {path: "Assets/missing.png"});
  assert.deepEqual(byCode("PXWASM-LOCALE-002").values, {locale: "ja"});
  assert.deepEqual(byCode("PXUI2124").values, {key: "stockText.newWord"});
  assert.equal(byCode("PXPREVIEW-VERSION-001").key, "problem.version.previewOlder");
  assert.equal(byCode("PXPREVIEW-VERSION-003").key, "notice.unread.project");
  // Errors first; the same thing said twice is one note.
  assert.equal(notes[0]!.severity, "error");
  assert.equal(engineNotes([said[3]!, said[3]!]).length, 1);
});

test("a code the Studio does not word keeps the engine's own message", () => {
  const [note] = engineNotes([{severity: "warning", code: "PXUI9999", message: "Something new"}]);
  assert.equal(note!.key, null);
  assert.equal(note!.detail, "Something new");
});

test("the version rule's outcomes are worded with what to update, in all four languages", () => {
  for (const locale of locales) {
    const t = tIn(locale);
    const lines = [
      unavailableLine(t, {kind: "version", preview: "0.1.4", project: "0.2.0", dir: "", older: "preview"}),
      unavailableLine(t, {kind: "version", preview: "0.2.0", project: "0.1.9", dir: "", older: "project"}),
      noticeLine(t, {code: "PXPREVIEW-VERSION-002", preview: "0.1.3", project: "0.1.0", older: "project"}),
      noticeLine(t, {code: "PXPREVIEW-VERSION-002", preview: "0.1.0-rc.2", project: "0.1.0", older: "preview"}),
      noticeLine(t, {code: "PXPREVIEW-VERSION-003", preview: "", project: "0.1.0", side: "preview"}),
      noticeLine(t, {code: "PXPREVIEW-VERSION-003", preview: "0.1.0", project: "latest", side: "project"}),
      noticeLine(t, {code: "PXPREVIEW-VERSION-004"}),
      unavailableLine(t, {kind: "unknownBuild", dir: ""}, false),
    ];
    for (const line of lines) assert.ok(!/\{\w+\}/u.test(line) && line.length > 10, `${locale}: ${line}`);
    assert.match(lines[0]!, /0\.2/u, "names the line to update to");
    assert.match(lines[1]!, /0\.2\.x/u);
    // Not the version: one plain line outside a development build.
    assert.equal(unavailableLine(t, {kind: "missing", searched: []}, false), t("unavailable.plain"));
    // An older or unknown build (PXPREVIEW-VERSION-004) is its own message, with what to rebuild, in any build.
    assert.equal(lines[7], `${t("problem.unknownBuild")}\n${t("problem.unknownBuild.hint")}`);
  }
});

test("an engine failure says what it is about: a binding's data path", async () => {
  const {failureLine} = await import("../../src/lib/preview/wording.ts");
  assert.equal(failureLine({severity: "error", code: "PXUI2116", message: "Binding path does not exist on the ViewModel", details: "", source: {property: "saveLoad.page1"}}, "x"),
    "Binding path does not exist on the ViewModel (saveLoad.page1)");
  assert.equal(failureLine({severity: "error", code: "PX", message: "Broken"}, "x"), "Broken");
  assert.equal(failureLine(undefined, "build"), "build");
});
