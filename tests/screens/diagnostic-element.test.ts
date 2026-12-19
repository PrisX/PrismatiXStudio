// An engine finding about one element of a screen opens that element in the
// screen editor: by its TSX line, else by the name the CLI or the Player
// puts in the message, else by its index in the compiled document.

import assert from "node:assert/strict";
import {test} from "node:test";
import {diagnosticElement, isScreenFile, nodeNamed} from "../../src/lib/screens/diagnostic-element.ts";
import type {StudioNode} from "../../src/lib/screens/model.ts";

test("the element a finding names: the CLI's name, the Player's screen and element, the compiled index", () => {
  // validate/build (engine d61c9a7b): the message gains the element's name; the id stays in details.
  assert.deepEqual(diagnosticElement({message: "UI property bogus is not writable (\"Heading\")", details: "0b6a1c1e-0000-4000-8000-000000000001.bogus"}),
    {name: "Heading"});
  // The Player: a binding it cannot make names its screen and element.
  assert.deepEqual(diagnosticElement({message: "No UI data at vars.coins (Content/UI/Status.pxui, CoinMeter.percent)"}), {name: "CoinMeter"});
  // Only the compiled document's index.
  assert.deepEqual(diagnosticElement({message: "The Player publishes no UI data at vars.nosuch", details: "nodes[2].bindings.visible:vars.nosuch"}), {index: 2});
  assert.deepEqual(diagnosticElement({message: "Something else (see the docs)"}), {});
});

test("screens are their TSX or the document compiled from it", () => {
  assert.equal(isScreenFile("C:/p/Content/UI/Items.tsx"), true);
  assert.equal(isScreenFile("C:/p/Content/UI/Items.pxui"), true);
  assert.equal(isScreenFile("C:/p/Story/main.pxstory"), false);
});

test("a name finds the first element so named, at any depth", () => {
  const node = (id: string, name: string, children: StudioNode[] = []): StudioNode => ({id, type: "Group", props: {name}, children});
  const nodes = [node("root", "Root", [node("a", "Panel", [node("b", "Heading")]), node("c", "Heading")])];
  assert.equal(nodeNamed(nodes, "Heading"), "b");
  assert.equal(nodeNamed(nodes, "Missing"), undefined);
});
