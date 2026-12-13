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

test("a bridge error says what is wrong in the author's language, not the bridge's English", () => {
  // The retest met this one: 在瀏覽器預覽 before a Web export showed "發生問題" with English details.
  const preview = coded("not-exported", "This folder has no index.html; export the Web game first");
  assert.equal(errorLine(preview, "zh-TW"), "還沒有匯出網頁版，先匯出再預覽");
  assert.equal(errorLine(preview, "en"), "There's no Web export yet; export it first");
  assert.equal(rawText(preview), "This folder has no index.html; export the Web game first");
});

test("every error code the bridge throws has a line of its own, or is a call the page got wrong", async () => {
  const {readdirSync, readFileSync} = await import("node:fs");
  const path = await import("node:path");
  const bridge = path.resolve(import.meta.dirname, "../../bridge");
  const codes = new Set<string>();
  for (const file of readdirSync(bridge).filter((name) => name.endsWith(".ts"))) {
    const text = readFileSync(path.join(bridge, file), "utf8");
    for (const match of text.matchAll(/\bcode: "([a-z][a-z-]*)"/gu)) codes.add(match[1]!);
    for (const match of text.matchAll(/\bfail\(\d{3}, "([a-z][a-z-]*)"/gu)) codes.add(match[1]!);
  }
  // A page bug, not something an author does: the generic line, details for the report.
  const pageMistakes = new Set(["bad-path", "bad-params", "bad-type", "binary-route", "bad-contract", "too-many", "bad-argument", "unknown-method",
    // project.discardCreated: Home catches these and says what happened to the folder itself.
    "not-created", "existed-before", "bad-request",
    // The AI assistant's endpoint answers these to an MCP client, never to the page (bridge/mcp-server.ts).
    "origin", "token", "off", "disconnected", "timeout"]);
  const generic = errorLine("x", "zh-TW");
  const unworded = [...codes].filter((code) => !pageMistakes.has(code) && errorLine(coded(code, "English text"), "zh-TW") === generic);
  assert.deepEqual(unworded, []);
  assert.ok(codes.size > 20, "the scan found the bridge's codes");
});
