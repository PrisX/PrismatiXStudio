// The Save and Load screens after engine bd2abc4d: the sample slots carry
// what the Player fills them with (date, chapter, line, speaker, group), the
// stock slot card's line reads as the Player writes it, the new actions have
// their `actions.*` builders, conditions offer only true-or-false item
// fields, and the preset looks' screens hold the delete mode and the
// question the Player asks in (SlotConfirm).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {defaultMock, falseByDefault} from "../../src/lib/screens/mock.ts";
import {slotLine} from "../../src/lib/screens/slot-card.ts";
import {actionBuilder} from "../../src/lib/screens/actions.ts";
import {saveLoad} from "../../src/lib/library/menus.ts";
import {makeCtx} from "../../src/lib/library/kit.ts";
import {routeConfirmations} from "../../src/lib/library/pieces.ts";
import type {StudioNode} from "../../src/lib/screens/model.ts";

test("sample slots carry what the Player fills them with", () => {
  const slots = defaultMock("zh-TW").lists["saveLoad.slots"]!;
  const [quick, second, , , empty] = slots;
  assert.equal(quick!.group, "quick");
  assert.match(String(quick!.date), /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/u);
  assert.ok(quick!.chapter && quick!.line);
  assert.equal(second!.group, "");
  assert.equal(empty!.occupied, false);
  assert.equal(empty!.line, "");
  assert.equal(String(quick!.number), String(quick!.argument), "item.number is the slot, as the Player writes it");
  assert.ok(falseByDefault.includes("saveLoad.deleteMode"));
  assert.equal(defaultMock("en").values["saveLoad.pageText"], "1 / 6");
});

test("the slot card's line: speaker「line」 in Chinese and Japanese, speaker: line otherwise, else the comment", () => {
  assert.equal(slotLine({speaker: "白音", line: "早安。"}), "白音「早安。」");
  assert.equal(slotLine({speaker: "Hikari", line: "Look."}), "Hikari: Look.");
  assert.equal(slotLine({speaker: "白音", line: "OK"}), "白音：OK");
  assert.equal(slotLine({speaker: "", line: "風很大。"}), "風很大。");
  assert.equal(slotLine({line: "", comment: "上山前"}), "上山前");
});

test("delete mode and the next / previous page have their actions builders", () => {
  assert.equal(actionBuilder({id: "saveLoad.deleteMode"}), "actions.saveLoad.deleteMode");
  assert.equal(actionBuilder({id: "saveLoad.page", arguments: {argument: "next"}}), 'actions.save.page("next")');
  assert.equal(actionBuilder({id: "saveLoad.page", arguments: {argument: "previous"}}), 'actions.save.page("previous")');
  assert.equal(actionBuilder({id: "saveLoad.page", arguments: {argument: "3"}}), "actions.save.page(3)");
  assert.equal(actionBuilder({id: "saveLoad.page", arguments: {argument: "later"}}), null);
});

const walk = (nodes: readonly StudioNode[], visit: (node: StudioNode) => void) => {
  for (const node of nodes) {
    visit(node);
    walk(node.children, visit);
  }
};

for (const style of ["washi", "pastel", "nocturne"] as const) {
  test(`the ${style} save screen: picture, time, chapter, line; delete mode; the Player's question before deleting or saving over`, () => {
    const doc = saveLoad(makeCtx(1920, 1080, "zh-TW", "Game"), style, "save");
    const byName = new Map<string, StudioNode>();
    const conditions: string[] = [];
    walk(doc.nodes, (node) => {
      byName.set(String(node.props.name), node);
      for (const key of ["visibleWhen", "enabledWhen"]) if (typeof node.props[key] === "string") conditions.push(node.props[key] as string);
    });
    for (const [name, path] of [["Thumbnail", "item.image"], ["SlotDate", "item.subtitle"], ["SlotTitle", "item.title"], ["SlotSpeaker", "item.speaker"], ["SlotLine", "item.line"]] as const)
      assert.deepEqual(Object.values(byName.get(name)?.props.bind as Record<string, string>), [path], name);
    assert.deepEqual(byName.get("DeleteMode")?.props.action, {id: "saveLoad.deleteMode", arguments: {}});
    // The Player asks in SlotConfirm (its Cancel takes the focus) only when the screen has no SaveLoadConfirm.
    assert.ok(byName.has("SlotConfirm") && byName.has("SlotConfirmCancel") && !byName.has("SaveLoadConfirm"));
    assert.deepEqual(byName.get("SlotConfirm")?.props.bind, {visible: "saveLoad.confirm.visible"});
    assert.ok(!byName.has("ConfirmDialog"), "saving asks nothing else");
    // Conditions only over true-or-false data: one over text stops the Player (PXUISTUDIO2146).
    for (const condition of conditions)
      assert.match(condition, /^!?(?:item\.(?:occupied|enabled|pending)|saveLoad\.(?:deleteMode|page\d|confirm\.(?:overwrite|delete)))$/u, condition);
  });
}

test("saving over and deleting are asked in SlotConfirm, loading still through the Player's confirmations", () => {
  assert.equal(routeConfirmations.save, undefined);
  assert.deepEqual(routeConfirmations.load, {load: {}});
  const load = saveLoad(makeCtx(1920, 1080, "en-US", "Game"), "pastel", "load");
  const names: string[] = [];
  walk(load.nodes, (node) => names.push(String(node.props.name)));
  assert.ok(names.includes("ConfirmDialog") && names.includes("SlotConfirm"));
});
