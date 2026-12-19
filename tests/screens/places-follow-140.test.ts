// Places at engine 140898e5: a meter in a row keeps its own height, an extension
// is named by its package, and a label template with no textKey imports.
import assert from "node:assert/strict";
import {test} from "node:test";
import {extensionName} from "../../src/lib/extensions/discover.ts";
import type {ExtensionManifest} from "../../src/lib/extensions/manifest.ts";
import type {CanonicalDocument, CanonicalNode} from "../../src/lib/screens/canonical.ts";
import {importCanonical} from "../../src/lib/screens/import.ts";
import {canonicalLayout} from "../../src/lib/screens/layout.ts";
import {placeControlNode} from "../../src/lib/screens/project.ts";
import {find} from "./helpers.ts";

test("a meter added to a place sits in the middle of a row and of a column at its own thickness", () => {
  const row = placeControlNode("meter", "zh-TW", 1, {numbers: ["學力"], ranged: []} as never);
  assert.deepEqual(row.props.size, [200, 18]);
  assert.deepEqual(row.props.runtimeProperties, {verticalSizeFlags: "ShrinkCenter"});
  const column = placeControlNode("meter", "zh-TW", 1, {numbers: ["學力"], ranged: []} as never, undefined, "column");
  assert.deepEqual(column.props.runtimeProperties, {horizontalSizeFlags: "ShrinkCenter"});
});

test("an extension is named by its package in the interface language, else its id", () => {
  const manifest = {id: "tips"} as ExtensionManifest;
  const pxext = JSON.stringify({displayName: "TIPS and character profiles", displayNames: {"zh-TW": "TIPS 與人物檔案", ja: "TIPS と人物ファイル"}});
  assert.equal(extensionName(manifest, pxext, "zh-TW"), "TIPS 與人物檔案");
  assert.equal(extensionName(manifest, pxext, "zh-CN"), "TIPS and character profiles");
  assert.equal(extensionName(manifest, null, "en"), "tips");
  assert.equal(extensionName({id: "x", displayName: "Phone"} as unknown as ExtensionManifest, "{not json", "en"), "Phone");
});

test("a label template with no textKey imports with its words", () => {
  const root: CanonicalNode = {
    id: "root", parentId: null, order: 0, kind: "group", runtimeType: "Control", name: "Root", visible: true, locked: false,
    layout: canonicalLayout({fill: true}, false, true, 1280, 720), runtimeProperties: {}, bindings: {},
  };
  const label: CanonicalNode = {
    id: "count", parentId: "root", order: 0, kind: "label", runtimeType: "Label", name: "Count", visible: true, locked: false, text: "",
    layout: canonicalLayout({position: [0, 0], size: [200, 40]}, false, false, 1280, 720), runtimeProperties: {},
    bindings: {text: {template: "{ext.tips.unlockedCount} 則"} as never},
  };
  const document: CanonicalDocument = {format: "PrismatiXUIScene", schemaRevision: 1, id: "slot", revision: 1, name: "Slot", width: 1280, height: 720, rootId: "root", nodes: [root, label], theme: []};
  const props = find(importCanonical(document).document, "Count").props;
  assert.equal(props.template, "{ext.tips.unlockedCount} 則");
  assert.equal(props.textKey, undefined);
});

test("a purpose's extension opens its screen card, the place it fills or its effect", async () => {
  const {createArgs, openAfterCreate, plannedFiles, choiceProblem} = await import("../../src/lib/extensions/new-extension.ts");
  const choice = {id: "ask", folder: "Content/Extensions/ask", language: "typescript" as const, template: "screen" as const, commands: null, actions: null, asset: null};
  assert.deepEqual(createArgs(choice, "C:/game"), ["extension", "create", "ask", "--template", "screen", "--dir", "Content/Extensions/ask", "--project", "C:/game", "--json"]);
  assert.equal(choiceProblem(choice, true), null);
  assert.equal(choiceProblem(choice, false), "templateNeedsCli");
  assert.equal(plannedFiles(choice)[0], "Content/Extensions/ask/ask.pxextension");
  assert.deepEqual(openAfterCreate("screen", ["x/ui/Ask.tsx"], {ui: {routes: {"ask.ask": "ui/Ask.tsx"}}}), {workspace: "screens", item: "home:pack-screen-ask.ask"});
  assert.deepEqual(openAfterCreate("hud", [], {slots: [{slot: "hud.corner"}]}), {workspace: "screens", item: "home:place-hud.corner"});
  assert.deepEqual(openAfterCreate("effect", ["x/main.ts", "x/effects/x-sepia.pxeffect"]), {workspace: "motion", rel: "x/effects/x-sepia.pxeffect"});
  assert.equal(openAfterCreate("command", ["x/main.ts"]), null);
});
