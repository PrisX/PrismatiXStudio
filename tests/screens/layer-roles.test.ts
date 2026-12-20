// Layer roles, sections and bands (src/lib/screens/layer-roles.ts), the
// ready-made HUD layers (hud-layers.ts) and the checks that read roles. Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {makeCtx} from "../../src/lib/library/kit.ts";
import {hudNocturneCinema, hudNocturneFrame, hudPastelBalloon, hudPastelCard, hudWashiBand, hudWashiLetter} from "../../src/lib/library/hud.ts";
import {generateTsx} from "../../src/lib/screens/generate.ts";
import {hudChecks} from "../../src/lib/screens/hud-checks.ts";
import {addHudLayer, buildHudLayer, existingHudLayer, hudLayerKinds, hudLayerRoles, screenStyle} from "../../src/lib/screens/hud-layers.ts";
import {
  applyRole, bandInsertIndex, bandIssues, derivedRole, layerBand, layerRole, layerSection, putInBand, roleDrift, roleProps, swapPartner, topLayers,
} from "../../src/lib/screens/layer-roles.ts";
import {defaultMock} from "../../src/lib/screens/mock.ts";
import {removeNodes, type StudioDocument} from "../../src/lib/screens/model.ts";
import {setProps} from "../../src/lib/screens/ops.ts";
import {find, n, screen} from "./helpers.ts";

const pastel = () => hudPastelCard(makeCtx(1920, 1080, "en", "Test"));
const names = (doc: StudioDocument) => topLayers(doc).map((node) => String(node.props.name));
const check = (doc: StudioDocument) => hudChecks(doc, {route: "hud", base: defaultMock("en"), locale: "en"});

test("a library HUD's layers get the role and section their conditions say", () => {
  const doc = pastel();
  const table = Object.fromEntries(topLayers(doc).map((node) => [node.props.name, `${derivedRole(node, doc)} ${layerSection(node, doc)}`]));
  assert.deepEqual(table, {
    NVLPanel: "swap nvl",
    ADVPanel: "swap adv",
    ChoiceList: "overlay choices",
    ModeState: "overlay mode",
    NoticePanel: "overlay notice",
    TextInputPanel: "modal input",
    ConfirmDialog: "modal confirm",
  });
  assert.equal(swapPartner(find(doc, "NVLPanel"), doc)?.props.name, "ADVPanel");
});

test("roles from props: modalCapture, a condition, a pair of opposite conditions, nothing", () => {
  const doc = screen([
    n("Group", {name: "Plain"}),
    n("Group", {name: "Blocker", modalCapture: true}),
    n("Group", {name: "Plate", visibleWhen: "dialogue.hasSpeaker"}),
    n("Group", {name: "Day", visibleWhen: "flags.day"}),
    n("Group", {name: "Night", visibleWhen: "!flags.day"}),
    n("Text", {name: "Badge", visibleWhen: "vars.met"}),
    n("Text", {name: "Coins", visibleWhen: "vars.coins"}),
  ]);
  const roles = topLayers(doc).map((node) => derivedRole(node, doc));
  assert.deepEqual(roles, ["base", "modal", "overlay", "swap", "swap", "base", "base"], "a Story variable's condition is part of the HUD");
  assert.deepEqual(topLayers(doc).map((node) => layerSection(node, doc)), ["always", "always", "adv", "other", "other", "other", "other"]);
  assert.equal(check(doc).filter((issue) => issue.kind === "order" && issue.names.some((name) => name === "Badge" || name === "Coins")).length, 0);
});

test("an explicit role wins and round-trips through the layout, never the TSX", () => {
  let doc = pastel();
  const list = find(doc, "ChoiceList");
  doc = applyRole(doc, list.id, "base");
  const saved = JSON.parse(JSON.stringify(doc)) as StudioDocument;
  assert.deepEqual(layerRole(find(saved, "ChoiceList"), saved), {role: "base", explicit: true});
  assert.ok(!generateTsx(saved, "HUD.studio.json").text.includes("base"));
  doc = applyRole(saved, list.id, null);
  assert.deepEqual(layerRole(find(doc, "ChoiceList"), doc), {role: "overlay", explicit: false});
  assert.equal(find(doc, "ChoiceList").editor, undefined);
});

test("a role applies the props it implies", () => {
  const group = n("Group", {name: "Panel", fill: true, mouseFilter: "Stop"});
  const control = n("Control", {name: "Raw"});
  assert.deepEqual(roleProps(group, "overlay"), {name: "Panel", fill: true, mouseFilter: "Ignore"});
  // A Group passes by default; a plain Control stops, so it is told to pass.
  assert.deepEqual(roleProps(group, "base"), {name: "Panel", fill: true});
  assert.deepEqual(roleProps(control, "base"), {name: "Raw", mouseFilter: "Pass"});
  assert.deepEqual(roleProps({...group, props: {...group.props, mouseFilter: "Ignore"}}, "modal"), {name: "Panel", fill: true, modalCapture: true});
  assert.deepEqual(roleProps(n("Group", {modalCapture: true}), "swap"), {});

  // Choosing a modal role on a full-screen group gives it the SDK's dim backdrop; it stays the author's after that.
  let doc = screen([group]);
  doc = applyRole(doc, group.id, "modal");
  assert.deepEqual(find(doc, "Panel").props, {name: "Panel", fill: true, mouseFilter: "Stop", modalCapture: true, style: {backgroundColor: "#00000099"}});
  // Leaving the modal role takes its backdrop back.
  assert.deepEqual(find(applyRole(doc, group.id, "overlay"), "Panel").props, {name: "Panel", fill: true, mouseFilter: "Ignore"});
  doc = setProps(doc, [group.id], {style: undefined});
  assert.deepEqual(roleDrift(find(doc, "Panel"), "modal"), []);
  doc = setProps(doc, [group.id], {modalCapture: undefined});
  assert.deepEqual(roleDrift(find(doc, "Panel"), "modal"), ["modalCapture"]);
});

test("the checks report a role's props drifting, with a fix that restores them", () => {
  let doc = pastel();
  const list = find(doc, "ChoiceList");
  doc = applyRole(doc, list.id, "overlay");
  assert.deepEqual(check(doc).map((issue) => issue.kind), []);
  doc = setProps(doc, [list.id], {mouseFilter: "Pass"});
  const issue = check(doc).find((item) => item.kind === "role");
  assert.ok(issue);
  assert.deepEqual(issue.keys, ["mouseFilter"]);
  assert.deepEqual(issue.fix?.props, {mouseFilter: "Ignore"});
  doc = setProps(doc, [list.id], issue.fix!.props);
  assert.deepEqual(check(doc).map((item) => item.kind), []);
});

test("a layer set as a modal may block clicks, but needs a way out", () => {
  const doc = screen([
    n("Group", {name: "Window"}, [n("Button", {name: "Next", position: [0, 0], size: [100, 40], action: {id: "mode.auto", arguments: {}}})]),
    n("Control", {name: "Shade", fill: true, visibleWhen: "flags.shade"}),
  ]);
  const shade = find(doc, "Shade");
  assert.ok(check(doc).some((issue) => issue.kind === "swallow" && issue.nodeId === shade.id));
  const marked = {...doc, nodes: doc.nodes.map((root) => ({...root, children: root.children.map((child) => (child.id === shade.id ? {...child, editor: {role: "modal" as const}} : child))}))};
  const kinds = check(marked).filter((issue) => issue.nodeId === shade.id).map((issue) => issue.kind);
  // Not swallowing any more; a trap (nothing closes it) and the role's missing modalCapture instead.
  assert.deepEqual(kinds.sort(), ["role", "trap"]);
});

test("bands order the stack, and a layer out of its band is put back", () => {
  const doc = pastel();
  assert.deepEqual(topLayers(doc).map((node) => layerBand(node, doc)), [0, 0, 1, 1, 1, 2, 3]);
  assert.deepEqual(bandIssues(doc), []);
  // The confirmation dragged under the message window.
  const confirm = find(doc, "ConfirmDialog");
  const root = doc.nodes[0]!;
  const moved: StudioDocument = {...doc, nodes: [{...root, children: [root.children[0]!, confirm, ...root.children.slice(1, 6)]}]};
  const issues = bandIssues(moved);
  assert.deepEqual(issues.map((issue) => issue.name), ["ConfirmDialog"]);
  assert.deepEqual(issues[0]!.over.map((item) => item.name), ["ADVPanel", "ChoiceList", "ModeState", "NoticePanel", "TextInputPanel"]);
  assert.deepEqual(names(putInBand(moved, confirm.id)), names(doc));
  // A window dragged over everything is the one out of place.
  const adv = find(doc, "ADVPanel");
  const raised: StudioDocument = {...doc, nodes: [{...root, children: [...root.children.filter((node) => node.id !== adv.id), adv]}]};
  assert.deepEqual(bandIssues(raised).map((issue) => issue.name), ["ADVPanel"]);
  assert.deepEqual(names(putInBand(raised, adv.id)), ["NVLPanel", "ADVPanel", "ChoiceList", "ModeState", "NoticePanel", "TextInputPanel", "ConfirmDialog"]);
  assert.equal(putInBand(doc, adv.id), doc);
  // The checks offer the same move.
  const order = check(moved).find((issue) => issue.kind === "order");
  assert.equal(order?.fix?.kind, "band");
  assert.equal(order?.nodeId, confirm.id);
});

test("new layers go to the top of their band", () => {
  const doc = pastel();
  assert.equal(bandInsertIndex(doc, 0), 2);
  assert.equal(bandInsertIndex(doc, 1), 5);
  assert.equal(bandInsertIndex(doc, 2), 6);
  assert.equal(bandInsertIndex(doc, 3), 7);
});

test("ready-made layers come wired, in the screen's style, and pass the checks", () => {
  for (const build of [hudWashiLetter, hudWashiBand, hudPastelCard, hudPastelBalloon, hudNocturneFrame, hudNocturneCinema]) {
    const full = build(makeCtx(1920, 1080, "zh-TW", "Test"));
    const style = screenStyle(full);
    assert.ok(style, build.name);
    // Take each layer out and add it back from the Insert panel.
    for (const kind of hudLayerKinds) {
      const existing = existingHudLayer(full, kind);
      const bare = existing ? {...full, nodes: removeNodes(full.nodes, new Set([existing.id]))} : full;
      assert.equal(existingHudLayer(bare, kind), null);
      const layer = buildHudLayer(kind, bare, "zh-TW");
      assert.equal(derivedRole(layer, bare), hudLayerRoles[kind], `${build.name} ${kind}`);
      const {document, id} = addHudLayer(bare, layer);
      assert.equal(existingHudLayer(document, kind)?.id, id);
      assert.deepEqual(bandIssues(document), [], `${build.name} ${kind}`);
      assert.deepEqual(check(document).map((issue) => `${issue.kind} ${issue.names.join(",")}`), [], `${build.name} ${kind}`);
      if (kind !== "notice") assert.ok(JSON.stringify(layer).includes(`Library/${style === "washi" ? "Washi" : style === "pastel" ? "Pastel" : "Nocturne"}/`), `${build.name} ${kind}`);
    }
  }
});

test("ready-made layers on a screen without library art use the plain look", () => {
  const doc = screen([n("Group", {name: "MessageWindow", position: [160, 780], size: [1600, 260]})]);
  assert.equal(screenStyle(doc), null);
  let current = doc;
  for (const kind of hudLayerKinds) current = addHudLayer(current, buildHudLayer(kind, current, "en")).document;
  assert.deepEqual(names(current), ["MessageWindow", "ChoiceList", "NoticePanel", "TextInputPanel", "ConfirmDialog"]);
  assert.deepEqual(check(current).map((issue) => `${issue.kind} ${issue.names.join(",")}`), []);
  const input = find(current, "TextInputPanel");
  assert.equal(input.props.modalCapture, true);
  assert.ok(JSON.stringify(input).includes("input.accept") && JSON.stringify(input).includes("input.cancel"));
  assert.equal(find(current, "TextInput").type, "TextField");
  assert.deepEqual(find(current, "ConfirmDialog").props.backdropAction, {id: "dialog.cancel", arguments: {}});
  assert.equal(find(current, "ChoiceList").props.mouseFilter, "Ignore");
});
