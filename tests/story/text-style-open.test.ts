// The Details panel's Text style section (src/lib/story/text-style.ts textStyleOpen):
// closed for a plain dialogue line, open while text is selected, when the line
// already has a style, or when the author opened it.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {hasLineStyle, textStyleOpen} from "../../src/lib/story/text-style.ts";

test("a plain line keeps Text style closed", () => {
  assert.equal(hasLineStyle("啊，你來了。"), false);
  assert.equal(textStyleOpen({expanded: false, selection: false, styled: hasLineStyle("啊，你來了。")}), false);
});

test("a styled line, a selection or the author's own choice opens it", () => {
  assert.equal(hasLineStyle("[b]啊，你來了。[/b]"), true);
  assert.equal(hasLineStyle("啊，[color=#f00]你[/color]來了。"), true, "a style on part of the line counts");
  assert.equal(textStyleOpen({expanded: false, selection: false, styled: true}), true);
  assert.equal(textStyleOpen({expanded: false, selection: true, styled: false}), true);
  assert.equal(textStyleOpen({expanded: true, selection: false, styled: false}), true);
});
