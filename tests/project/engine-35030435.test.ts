// Engine 35030435: two extensions that bring one screen are PXBUILD1143
// (PXBUILD1058 is a from/to pair listed twice again); a control's condition
// or value of another type, or an unknown formatter, is left out with a
// warning (PXUI2117–2119) that Screens shows as a problem; and the extension
// script API (ctx.state.defineGlobal, ctx.ui.notify, ctx.ui.defineOverlay,
// the state.restored event) is offered in the script editor's completions
// and snippets, read from the engine's runtime-sdk by sync:sdk.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {wordDiagnostic} from "../../src/lib/project/diagnostic-wording.ts";
import {runtimeApi} from "../../src/lib/story/sdk/runtime-api.js";
import {apiMember, apiMembers, availableSnippets, snippetDoc} from "../../src/lib/extensions/runtime-help.ts";

const word = (code: string, message: string, hint?: string, locale: "zh-TW" | "en" | "ja" | "zh-CN" = "en") =>
  wordDiagnostic({code, message, ...(hint ? {hint} : {})}, locale);

test("PXBUILD1143 is two extensions with one screen; PXBUILD1058 a transition pair listed twice", () => {
  const clash = word("PXBUILD1143", "Two extensions bring the screen \"map\" (Extensions/a/a.pxextension and Extensions/b/b.pxextension)",
    "Name your own \"map\" in uiEntryPoints, or remove one of the extensions");
  assert.equal(clash?.message, "Two extensions bring the screen “map”");
  assert.match(clash?.hint ?? "", /remove one of the extensions/u);
  for (const locale of ["zh-TW", "ja", "zh-CN"] as const) {
    const worded = word("PXBUILD1143", "Two extensions bring the screen \"map\" (a and b)", undefined, locale);
    assert.ok(worded?.message.includes("map") && !worded.message.includes("Two extensions"), `${locale}: ${worded?.message}`);
  }
  assert.equal(word("PXBUILD1058", "Two extensions bring the screen \"map\" (a and b)"), null, "1058 no longer means the screens");
  const pair = word("PXBUILD1058", "Duplicate Player route transition pair", "List each from/to pair once in routeOverrides");
  assert.equal(pair?.message, "A from/to pair is listed twice in the screen transitions");
  assert.equal(pair?.hint, "List each from/to pair once in routeOverrides");
});

test("a control's binding of another type is worded with the control, what it binds and what to do", () => {
  const condition = word("PXUI2118", "Formatter input type does not match binding path (test.word); Tag.visible is left unbound");
  assert.equal(condition?.message, "“Tag” has a condition on test.word, which is not true or false, so it is left out");
  assert.match(condition?.hint ?? "", /true-or-false/u);
  const value = word("PXUI2119", "Binding output type does not match target Label.visible (test.word); Tag.visible is left unbound", undefined, "zh-TW");
  assert.equal(value?.message, "「Tag」的 visible 綁定了 test.word，值的型別不符，這個綁定沒有作用");
  const formatter = word("PXUI2117", "Unknown formatter: shout (dialogue.text); Line.text is left unbound", undefined, "ja");
  assert.match(formatter?.message ?? "", /shout/u);
});

test("the script API comes from the engine: groups, members with signatures, the restore event", () => {
  assert.ok(runtimeApi.members.length > 50, "every ctx member");
  assert.ok(apiMembers("ctx").some((member) => member.path === "ctx.ui" && member.kind === "group"));
  const global = apiMember("ctx.state.defineGlobal");
  assert.ok(global && /defineGlobal<T extends JsonValue>\(id: string, options: StateOptions<T>\): StateStore<T>/u.test(global.signature), global?.signature ?? "");
  assert.match(global!.doc, /player-global/iu);
  assert.ok(apiMember("ctx.ui.notify") && apiMember("ctx.ui.defineOverlay"));
  assert.ok(runtimeApi.events.some((event) => event.name === "state.restored" && event.payload.includes("rollback")));
  assert.ok(!apiMembers("ctx.ui").some((member) => member.path.split(".").length !== 3), "one level at a time");
});

test("the script snippets: each with the engine's documentation and the capability it needs", () => {
  const snippets = availableSnippets();
  assert.deepEqual(snippets.map((snippet) => snippet.id), ["state", "global", "notify", "overlay", "restored"]);
  for (const snippet of snippets) assert.ok(snippetDoc(snippet).doc.length > 20, `${snippet.id} has its documentation`);
  assert.equal(snippets.find((snippet) => snippet.id === "global")?.capability, "persistence");
  assert.equal(snippets.find((snippet) => snippet.id === "overlay")?.capability, "ui");
  assert.match(snippets.find((snippet) => snippet.id === "restored")!.code, /ctx\.events\.on\("state\.restored"/u);
});
