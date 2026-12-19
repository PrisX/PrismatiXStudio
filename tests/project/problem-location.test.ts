// A problem says where it is in the author's words, and finds the element it names (engine 140898e5).
import assert from "node:assert/strict";
import {test} from "node:test";
import {diagnosticLocation, type LocationContext} from "../../src/lib/project/diagnostic-location.ts";
import {diagnosticElement, nodeForElement} from "../../src/lib/screens/diagnostic-element.ts";
import type {StudioNode} from "../../src/lib/screens/model.ts";

const root = "C:/game";
const context: LocationContext = {
  root,
  manifest: {
    uiEntryPoints: {backlog: "Content/UI/Backlog.tsx", shop: "Content/UI/Shop.tsx"},
    uiSlots: [{slot: "hud.corner", screen: "Content/UI/Slots/HudCorner.tsx"}, {slot: "hud.quick-menu", extension: "tips", off: true}],
  } as never,
  scenes: [{id: "main", title: "main.pxstory", path: `${root}/Story/main.pxstory`}, {id: "day2", title: "第二天", path: `${root}/Story/day2.pxstory`, sources: {ja: `${root}/Story/ja/day2.pxstory`}}],
  characters: [{path: `${root}/Characters/koharu.pxcharacter`, displayName: "小春"}],
  locale: "zh-TW",
  stockScreen: (route) => (route === "backlog" ? "對話履歷" : undefined),
  words: {line: (line) => `第 ${line} 行`, project: "專案設定"},
};

test("a problem's place reads as its scene, screen, place or character and line, never a path", () => {
  const at = (file: string, line?: number) => diagnosticLocation({file: `${root}/${file}`, line}, context);
  assert.equal(at("Story/main.pxstory", 12), "main · 第 12 行");
  assert.equal(at("Story/ja/day2.pxstory", 3), "第二天 · 第 3 行");
  assert.equal(at("Content/UI/Backlog.tsx", 40), "對話履歷 · 第 40 行");
  assert.equal(at("Content/UI/Backlog.pxui"), "對話履歷");
  assert.equal(at("Content/UI/Shop.tsx"), "shop");
  assert.equal(at("Content/UI/Slots/HudCorner.tsx", 25), "畫面右上角 · 第 25 行");
  assert.equal(at("Characters/koharu.pxcharacter"), "小春");
  assert.equal(at("prismatix.json"), "專案設定");
  assert.equal(at("Content/UI/Other.tsx", 2), "Other · 第 2 行");
  assert.equal(diagnosticLocation({}, context), null);
});

const node = (id: string, type: string, name: string, children: StudioNode[] = []): StudioNode => ({id, type, props: {name}, children} as StudioNode);

test("the element a finding carries selects its node on a Studio-made screen", () => {
  const finding = {message: "\"Button\" runs the action nosuch.other, which …", details: "nodes[5].onClick: nosuch.other", element: {id: "4ef71ba7-0c14-5a62-8ba7-9c6d2ae1bbbc", name: "Button"}};
  const element = diagnosticElement(finding);
  assert.deepEqual(element, {name: "Button", index: 5});
  // Several top-level nodes: the compiled document puts them in an implicit root (index 0).
  const nodes = [node("a", "Text", "Text"), node("b", "Button", "Button"), node("c", "Image", "Picture"), node("d", "Control", "Meter"), node("e", "Button", "Button")];
  assert.equal(nodeForElement(nodes, element), "e");
  // One structural root is the compiled root itself.
  const one = [node("r", "Group", "Root", [node("x", "Button", "Button"), node("y", "Button", "Button")])];
  assert.equal(nodeForElement(one, {name: "Button", index: 2}), "y");
  // An index that no longer fits (the layout changed since): the first node with the name.
  assert.equal(nodeForElement(nodes, {name: "Picture", index: 9}), "c");
  assert.equal(nodeForElement(nodes, {name: "Gone"}), undefined);
});
