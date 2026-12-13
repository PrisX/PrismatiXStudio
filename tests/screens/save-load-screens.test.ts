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
import {saveLoad, slotTags} from "../../src/lib/library/menus.ts";
import {makeCtx} from "../../src/lib/library/kit.ts";
import {playerItemFields} from "../../src/lib/story/sdk/player-item-fields.js";
import {routeConfirmations} from "../../src/lib/library/pieces.ts";
import type {StudioNode} from "../../src/lib/screens/model.ts";

test("sample slots carry what the Player fills them with", () => {
  const slots = defaultMock("zh-TW").lists["saveLoad.slots"]!;
  const [quick, second, , , empty] = slots;
  assert.equal(quick!.group, "quick");
  assert.match(String(quick!.date), /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/u);
  assert.ok(quick!.chapter && quick!.line);
  assert.equal(second!.group, "auto");
  // The tags and the true-or-false fields a condition takes (engine 84843b8b).
  assert.deepEqual([quick!.isQuick, quick!.isAuto, quick!.groupLabel], [true, false, "快速"]);
  assert.deepEqual([second!.isQuick, second!.isAuto, second!.groupLabel], [false, true, "自動"]);
  assert.deepEqual([empty!.isQuick, empty!.isAuto, empty!.groupLabel], [false, false, ""]);
  assert.equal(defaultMock("en").lists["saveLoad.slots"]![0]!.groupLabel, "QUICK");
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
    // Conditions only over true-or-false data: one over text is left out with a warning (PXUISTUDIO2146).
    for (const condition of conditions)
      assert.match(condition, /^!?(?:item\.(?:occupied|enabled|pending|isQuick|isAuto)|saveLoad\.(?:deleteMode|page\d|confirm\.(?:overwrite|delete)))$/u, condition);
    // The quick and auto saves wear their tag (item.groupLabel) where the number goes, and the number hides for both;
    // only with an engine whose build takes those fields (PXBUILD1102 otherwise), else no binding names them.
    if (slotTags) {
      for (const [tag, when] of [["QuickTag", "item.isQuick"], ["AutoTag", "item.isAuto"]] as const) {
        assert.equal(byName.get(tag)?.props.visibleWhen, when, tag);
        assert.deepEqual(byName.get(`${tag}Label`)?.props.bind, {text: "item.groupLabel"}, tag);
      }
      assert.equal(byName.get("NumberUnlessQuick")?.props.visibleWhen, "!item.isQuick");
      assert.equal(byName.get("NumberUnlessAuto")?.props.visibleWhen, "!item.isAuto");
    } else {
      assert.ok(!JSON.stringify(doc).match(/item\.(?:isQuick|isAuto|groupLabel)/u), "no field the build refuses");
      assert.ok(byName.has("SlotNumber"));
    }
    // Every item binding is a field the engine's build takes.
    walk(doc.nodes, (node) => {
      for (const value of [...Object.values((node.props.bind ?? {}) as Record<string, string>), node.props.visibleWhen, node.props.enabledWhen])
        if (typeof value === "string" && value.replace(/^!/u, "").startsWith("item."))
          assert.ok(playerItemFields["saveLoad.slots"]!.includes(value.replace(/^!/u, "").slice(5)), value);
    });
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
