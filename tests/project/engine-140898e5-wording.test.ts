// The validate errors engine 140898e5 added read in the author's words: a
// control whose action nothing has (PXBUILD1079, with the nearest known
// action as "did you mean") and a uiSlots entry switching off a place an
// extension does not fill (PXBUILD1147). The messages are the engine's own
// (authoring-sdk project-actions.ts, cli project/load.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {wordDiagnostic} from "../../src/lib/project/diagnostic-wording.ts";

test("an unknown screen action names the control and suggests the nearest action", () => {
  const record = {code: "PXBUILD1079", message: "\"Back\" runs the action route.bak, which neither the Player nor an extension nor the project has; did you mean route.back?", hint: "Use route.back"};
  const zh = wordDiagnostic(record, "zh-TW");
  const en = wordDiagnostic(record, "en");
  assert.equal(zh?.message, "「Back」按下時要執行「route.bak」，但沒有這個動作");
  assert.equal(zh?.hint, "你是不是要寫 route.back？");
  assert.equal(en?.message, "“Back” runs route.bak, but there is no such action");
  const unnamed = wordDiagnostic({code: "PXBUILD1079", message: "A control runs the action x.y, which neither the Player nor an extension nor the project has"}, "en");
  assert.equal(unnamed?.message, "A control runs x.y, but there is no such action");
  assert.equal(unnamed?.hint, undefined);
});

test("switching off a place an extension does not fill reads as such, without the engine's list of ids", () => {
  const nothing = wordDiagnostic({code: "PXBUILD1147", message: "uiSlots[0] switches off \"hud.corner\", but prisx.tips puts nothing in that slot", hint: "prisx.tips's slots: hud.quick-menu"}, "zh-TW");
  assert.equal(nothing?.message, "「prisx.tips」沒有在這個位置放任何東西");
  assert.equal(nothing?.hint, undefined);
  const notListed = wordDiagnostic({code: "PXBUILD1147", message: "uiSlots[1] switches off a slot of \"prisx.phone\", which is not one of the project's extensions", hint: "The project lists no extensions"}, "en");
  assert.equal(notListed?.message, "This switches off what prisx.phone adds to a place, but the project does not use that extension");
});

test("what a new extension from a template reports reads in the author's words", () => {
  const experimental = wordDiagnostic({code: "PXCLIEXT2005", message: "ctx.ui.prompt is experimental: it may change in any release line"}, "ja");
  assert.equal(experimental?.message, "ctx.ui.prompt は実験的な機能で、今後のリリースで変わる可能性があります");
  const tier = wordDiagnostic({code: "PXBUILD1020", message: "Custom effects require graphicsTier gpu-effects"}, "zh-TW");
  assert.equal(tier?.message, "自訂特效需要 gpu-effects 繪圖等級");
});
