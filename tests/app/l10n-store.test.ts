// The Languages workspace's lines (src/lib/l10n/store.ts) from the engine's
// `l10n units` list, and a line the author empties: saved with --clear-empty
// on the bridge, it shows as untranslated again instead of "translated" with
// nothing in it.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {setupHarness} from "../support/project-harness.ts";
import {useL10n} from "../../src/lib/l10n/store.ts";
import {unitsFromList} from "../../src/lib/l10n/engine.ts";

const h = setupHarness();

test("units listed by the engine: translation, stale source, character limit", () => {
  const [line, ui] = unitsFromList([
    {id: "story-1", kind: "dialogue", file: "Story/main.pxstory", line: 3, speaker: "Aoi", source: "Hi, {name}", state: "stale", translation: "やあ", previousSource: "Hi", changedSinceExport: true},
    {id: "ui-title", kind: "ui", file: "Content/UI/Title.tsx", line: 4, source: "Start", maxCharacters: 12, state: "missing", changedSinceExport: false},
  ]);
  assert.deepEqual([line!.target, line!.state, line!.previousSource, line!.changed, line!.line], ["やあ", "stale", "Hi", true, 3]);
  assert.deepEqual([ui!.target, ui!.state, ui!.maxCharacters, ui!.speaker], ["", "missing", 12, ""]);
});

test("an emptied line is saved and then shows as untranslated", async () => {
  h.project({"Story/main.pxstory": "*s\n@aoi Hi.\n"}, {name: "Game", defaultLocale: "en", supportedLocales: ["en", "ja"]});
  const saves: {rows: {id: string; target: string}[]}[] = [];
  h.bridge.handle("l10n.units", () => ({code: 0, units: [{id: "story-1", kind: "dialogue", file: "Story/main.pxstory", line: 2, source: "Hi.", state: "translated", translation: "やあ。", changedSinceExport: false}], records: []}));
  h.bridge.handle("l10n.save", (params) => {
    saves.push(params as never);
    return {code: 0, result: {imported: 0, cleared: 1, unchanged: 0, empty: 0, moved: 0, rejected: 0, errors: 0, warnings: 0, locale: "ja", file: "x.csv", written: []}, records: []};
  });
  h.bridge.handle("l10n.exec", () => ({code: 0, stdout: "", stderr: "", records: [{sourceLocale: "en", units: 1, provisionalIds: 0, locales: [{locale: "ja", total: 1, translated: 1, stale: 0, missing: 0, orphaned: 0, files: []}]}]}));
  await h.open();
  useL10n.setState({root: h.root, locale: "ja", units: {state: "idle"}, edits: {}});
  await useL10n.getState().loadUnits(true);
  const units = () => {
    const state = useL10n.getState().units;
    return state.state === "ready" ? state.value : [];
  };
  assert.equal(units()[0]?.state, "translated");
  useL10n.getState().save("story-1", "");
  await h.clock.advance(600);
  await h.clock.advance(50);
  assert.deepEqual(saves.at(-1)?.rows, [{id: "story-1", source: "Hi.", target: ""}]);
  assert.deepEqual([units()[0]?.target, units()[0]?.state], ["", "missing"]);
});

test("with an engine before --clear-empty, an emptied line keeps its translation on screen as on disk", async () => {
  h.project({"Story/main.pxstory": "*s\n@aoi Hi.\n"}, {name: "Game", defaultLocale: "en", supportedLocales: ["en", "ja"]});
  h.bridge.handle("l10n.units", () => ({code: 0, units: [{id: "story-1", kind: "dialogue", file: "Story/main.pxstory", line: 2, source: "Hi.", state: "translated", translation: "やあ。"}], records: []}));
  h.bridge.handle("l10n.save", () => ({code: 0, result: {imported: 0, unchanged: 0, empty: 1, moved: 0, rejected: 0, errors: 0, warnings: 0, locale: "ja", file: "x.csv", written: []}, records: []}));
  h.bridge.handle("l10n.exec", () => ({code: 0, stdout: "", stderr: "", records: []}));
  await h.open();
  useL10n.setState({root: h.root, locale: "ja", units: {state: "idle"}, edits: {}});
  await useL10n.getState().loadUnits(true);
  useL10n.getState().save("story-1", "");
  await h.clock.advance(600);
  await h.clock.advance(50);
  const state = useL10n.getState().units;
  assert.deepEqual(state.state === "ready" ? [state.value[0]?.target, state.value[0]?.state] : [], ["やあ。", "translated"]);
});
