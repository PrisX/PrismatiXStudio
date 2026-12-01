// Error toasts say what is wrong in the author's language
// (src/lib/error-wording.ts); the raw text stays behind "Details".
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {errorLine, rawText} from "../../src/lib/error-wording.ts";

const coded = (code: string, message: string) => Object.assign(new Error(message), {code});

test("system errors are named by their code, in either language", () => {
  assert.equal(errorLine(coded("ENOENT", "ENOENT: no such file or directory, open 'x'"), "en"), "A file or folder wasn't found");
  assert.equal(errorLine(coded("EPERM", "EPERM: operation not permitted"), "zh-TW"), "沒有權限，或檔案正被其他程式使用");
  assert.equal(errorLine(new Error("EBUSY: resource busy or locked, rename"), "en"), "No permission, or another program is using the file");
  assert.equal(errorLine(new Error("ENOSPC: no space left on device"), "en"), "The disk is full");
  assert.equal(errorLine(coded("bridge-down", "The Studio bridge stopped"), "en"), "The Studio's background process isn't responding");
  assert.equal(errorLine(new TypeError("Failed to fetch"), "en"), "Couldn't connect");
});

test("a code on the cause counts too", () => {
  const error = new Error("The Studio settings could not be read", {cause: coded("settings-unreadable", "bad json")});
  assert.equal(errorLine(error, "en"), "The Studio settings couldn't be read");
});

test("anything else is a plain line; Chinese text already in the author's language stays", () => {
  assert.equal(errorLine(new Error("Unexpected token < in JSON"), "en"), "Something went wrong");
  assert.equal(errorLine(new Error("檔案格式不正確"), "zh-TW"), "檔案格式不正確");
  assert.equal(errorLine("oops", "zh-TW"), "發生問題");
});

test("the raw text is kept for the details", () => {
  assert.equal(rawText(new Error("x happened")), "x happened");
  assert.equal(rawText("plain"), "plain");
  assert.equal(rawText({a: 1}), "{\"a\":1}");
});
