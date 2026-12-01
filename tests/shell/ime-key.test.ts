// isImeKey (src/lib/utils.ts): the Enter that confirms a Chinese or Japanese
// input-method candidate must not pick or submit anything. WebKit (the macOS
// window) ends the composition first, so only keyCode 229 gives it away.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {isImeKey} from "../../src/lib/utils.ts";

const key = (isComposing: boolean, keyCode: number) => ({nativeEvent: {isComposing}, keyCode});

test("composing keys and WebKit's confirming Enter belong to the input method", () => {
  assert.equal(isImeKey(key(true, 13)), true);
  assert.equal(isImeKey(key(false, 229)), true);
  assert.equal(isImeKey({isComposing: true, keyCode: 13}), true);
});

test("a plain Enter is the page's", () => {
  assert.equal(isImeKey(key(false, 13)), false);
  assert.equal(isImeKey({keyCode: 40}), false);
});
