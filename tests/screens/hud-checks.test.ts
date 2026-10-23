// The click checks (src/lib/screens/hud-checks.ts). Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {makeCtx} from "../../src/lib/library/kit.ts";
import {hudNocturneCinema, hudNocturneFrame, hudPastelBalloon, hudPastelCard, hudWashiBand, hudWashiLetter} from "../../src/lib/library/hud.ts";
import {hudChecks, type HudIssue} from "../../src/lib/screens/hud-checks.ts";
import {defaultMock} from "../../src/lib/screens/mock.ts";
import type {StudioDocument} from "../../src/lib/screens/model.ts";
import {setProps} from "../../src/lib/screens/ops.ts";
import {find, n, screen} from "./helpers.ts";

const check = (doc: StudioDocument, route: string | undefined = "hud") => hudChecks(doc, {route, base: defaultMock("en"), locale: "en"});
const summary = (issues: HudIssue[]) => issues.map((issue) => `${issue.kind} ${issue.names.join(",")}${issue.cover ? ` under ${issue.cover.name}` : ""}`);
const states = (issue: HudIssue) => issue.states.map((state) => [state.mode, ...state.overlays].join("+"));

test("every library HUD passes", () => {
  for (const build of [hudWashiLetter, hudWashiBand, hudPastelCard, hudPastelBalloon, hudNocturneFrame, hudNocturneCinema]) {
    for (const locale of ["en", "zh-TW"]) assert.deepEqual(summary(check(build(makeCtx(1920, 1080, locale, "Test")))), [], `${build.name} ${locale}`);
  }
});

test("a ChoiceList that stops the mouse blocks the dialogue, and the fix lets clicks through", () => {
  let doc = hudPastelCard(makeCtx(1920, 1080, "en", "Test"));
  const list = find(doc, "ChoiceList");
  doc = setProps(doc, [list.id], {mouseFilter: "Stop"});
  const issues = check(doc);
  const swallow = issues.find((issue) => issue.kind === "swallow");
  assert.ok(swallow);
  assert.equal(swallow.nodeId, list.id);
  assert.equal(swallow.severity, "error");
  // Not while the dialog is open (it owns input) or the prompt is (its panel does).
  assert.deepEqual(states(swallow), ["adv", "nvl", "adv+choices", "adv+auto", "adv+skip"]);
  // The quick menu under it is reported too, with the same fix.
  const covered = issues.find((issue) => issue.kind === "covered");
  assert.equal(covered?.cover?.nodeId, list.id);
  assert.deepEqual(covered?.names, ["QuickAuto", "QuickSkip", "QuickLog", "QuickSave", "QuickLoad", "QuickConfig", "QuickHide"]);
  doc = setProps(doc, [swallow.fix!.nodeId], swallow.fix!.props);
  assert.deepEqual(summary(check(doc)), []);
});

test("a passing full-screen layer hides the buttons under it", () => {
  let doc = hudPastelCard(makeCtx(1920, 1080, "en", "Test"));
  doc = setProps(doc, [find(doc, "ChoiceList").id], {mouseFilter: "Pass"});
  const issues = check(doc);
  assert.deepEqual(summary(issues), ["covered QuickAuto,QuickSkip,QuickLog,QuickSave,QuickLoad,QuickConfig,QuickHide under ChoiceList"]);
  assert.deepEqual(issues[0]!.fix?.props, {mouseFilter: "Ignore"});
});

test("small or modal layers are not reported as swallowing", () => {
  const doc = screen([
    n("Group", {name: "Badge", position: [0, 0], size: [400, 400], mouseFilter: "Stop"}),
    n("Modal", {name: "Sheet", fill: true, visibleWhen: "dialog.visible", backdropAction: {id: "dialog.cancel"}, panel: {x: 0, y: 0, width: 1920, height: 1080}}),
  ]);
  assert.deepEqual(summary(check(doc)), []);
  // Off the HUD a click on nothing does nothing anyway.
  assert.deepEqual(summary(check(screen([n("Group", {name: "Blocker", fill: true, mouseFilter: "Stop"})]), "settings")), []);
});

test("a modal with no way out", () => {
  const trapped = screen([n("Modal", {name: "Notice", fill: true, panel: {x: 600, y: 300, width: 700, height: 400}}, [
    n("Text", {name: "Body", position: [20, 20], size: [600, 100], text: "Hello"}),
    n("Button", {name: "DontAsk", position: [20, 300], size: [200, 60], action: {id: "dialog.toggleSkip"}}),
  ])]);
  assert.deepEqual(summary(check(trapped)), ["trap Notice"]);
  // A closing button, a backdrop action, an extension action, or the Player's own confirmation are ways out.
  const notice = find(trapped, "Notice");
  assert.deepEqual(summary(check(setProps(trapped, [notice.id], {backdropAction: {id: "overlay.close"}}))), []);
  assert.deepEqual(summary(check(setProps(trapped, [find(trapped, "DontAsk").id], {action: {id: "phone.hangUp"}}))), []);
  assert.deepEqual(summary(check(setProps(trapped, [notice.id], {visibleWhen: "dialog.visible"}))), []);
  // Menu routes close on Escape and a right click.
  assert.deepEqual(summary(check(trapped, "save")), []);
  // A capturing group counts as a modal too.
  const group = screen([n("Group", {name: "Panel", position: [600, 300], size: [700, 400], modalCapture: true})]);
  assert.deepEqual(summary(check(group)), ["trap Panel"]);
});

test("an [input] panel needs a button that accepts", () => {
  const doc = screen([n("Group", {name: "NamePanel", fill: true, visible: false, bind: {visible: "input.visible"}, modalCapture: true}, [
    n("TextField", {name: "TextInput", position: [600, 400], size: [700, 80]}),
    n("Button", {name: "Cancel", position: [600, 520], size: [200, 60], action: {id: "input.cancel"}}),
  ])]);
  const issues = check(doc);
  assert.deepEqual(summary(issues), ["noAccept NamePanel"]);
  assert.deepEqual(states(issues[0]!), ["adv+input"]);
  const fixed = setProps(doc, [find(doc, "Cancel").id], {action: {id: "input.accept"}});
  assert.deepEqual(summary(check(fixed)), []);
});
