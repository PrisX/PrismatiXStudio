// An inventory or collection screen made in a project with no list variable
// declares one in the entry Story (its items need a list to compile): after
// the opening comments, or after the top-level [var] lines already there.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {withListDeclaration} from "../../src/lib/screens/project.ts";

test("a list is declared after the opening comments, named after the screen", () => {
  const story = "; @prismatix-ids\r\n; notes\r\n*start\r\n@a Hello\r\n";
  const {text, name} = withListDeclaration(story, "bag");
  assert.equal(name, "bag");
  assert.equal(text, "; @prismatix-ids\r\n; notes\r\n[var bag=[]]\r\n*start\r\n@a Hello\r\n");
});

test("it joins the [var] lines at the top, and a taken name gets a number", () => {
  const story = "; @prismatix-ids\n\n[var bag=0]\n[var gold=10]\n\n*start\n";
  const {text, name} = withListDeclaration(story, "bag");
  assert.equal(name, "bag2");
  assert.equal(text, "; @prismatix-ids\n\n[var bag=0]\n[var gold=10]\n[var bag2=[]]\n\n*start\n");
  assert.equal(withListDeclaration("*start\n", "my-items").name, "my_items");
});
