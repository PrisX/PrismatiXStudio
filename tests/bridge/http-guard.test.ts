// The bridge's request checks (bridge/http-guard.ts) and which files
// /bridge/file may serve (bridge/access.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {FileAccess, isInside} from "../../bridge/access.ts";
import {devOriginsFrom, hostAllowed, originAllowedForChange, parseRange, studioOriginAllowed, tokensEqual} from "../../bridge/http-guard.ts";

test("byte ranges follow RFC 7233: suffix, open end, clamping and 416", () => {
  const size = 1000;
  assert.deepEqual(parseRange(undefined, size), {kind: "full"});
  assert.deepEqual(parseRange("bytes=0-499", size), {kind: "partial", start: 0, end: 499});
  assert.deepEqual(parseRange("bytes=500-", size), {kind: "partial", start: 500, end: 999});
  assert.deepEqual(parseRange("bytes=-500", size), {kind: "partial", start: 500, end: 999}, "the last 500 bytes, not 0-500");
  assert.deepEqual(parseRange("bytes=-5000", size), {kind: "partial", start: 0, end: 999});
  assert.deepEqual(parseRange("bytes=900-5000", size), {kind: "partial", start: 900, end: 999}, "the end is clamped");
  assert.deepEqual(parseRange("bytes=0-99999999999999999999999", size), {kind: "partial", start: 0, end: 999});
  assert.deepEqual(parseRange("bytes=999-999", size), {kind: "partial", start: 999, end: 999});
  assert.deepEqual(parseRange("bytes=1000-", size), {kind: "unsatisfiable"}, "start at the size");
  assert.deepEqual(parseRange("bytes=2000-3000", size), {kind: "unsatisfiable"});
  assert.deepEqual(parseRange("bytes=500-100", size), {kind: "unsatisfiable"}, "start after end");
  assert.deepEqual(parseRange("bytes=-0", size), {kind: "unsatisfiable"});
  assert.deepEqual(parseRange("bytes=0-", 0), {kind: "unsatisfiable"}, "nothing to send from an empty file");
  assert.deepEqual(parseRange("bytes=-10", 0), {kind: "unsatisfiable"});
  // Not a single byte range: ignored, the whole file is sent.
  assert.deepEqual(parseRange("bytes=0-1,5-6", size), {kind: "full"});
  assert.deepEqual(parseRange("items=0-5", size), {kind: "full"});
  assert.deepEqual(parseRange("bytes=-", size), {kind: "full"});
  assert.deepEqual(parseRange("bytes=a-b", size), {kind: "full"});
});

test("requests must be addressed to the bridge on loopback (no DNS rebinding)", () => {
  assert.ok(hostAllowed("127.0.0.1:5000", 5000, false));
  assert.ok(hostAllowed("localhost:5000", 5000, false));
  assert.ok(hostAllowed("LOCALHOST:5000", 5000, false));
  assert.ok(hostAllowed("[::1]:5000", 5000, false));
  assert.ok(!hostAllowed("127.0.0.1:5001", 5000, false), "another port");
  assert.ok(!hostAllowed("127.0.0.1", 5000, false), "no port");
  assert.ok(!hostAllowed("evil.example:5000", 5000, false));
  assert.ok(!hostAllowed("127.0.0.1.evil.example:5000", 5000, false));
  assert.ok(!hostAllowed("localhost.:5000", 5000, false));
  assert.ok(!hostAllowed(undefined, 5000, false));
  assert.ok(!hostAllowed("", 5000, false));
  // Development: Vite proxies with its own Host.
  assert.ok(hostAllowed("localhost:1420", 47621, true));
  assert.ok(!hostAllowed("rebind.example:47621", 47621, true));
});

const released = {dev: false, extra: [] as string[], servedPorts: () => [] as number[]};
const development = {dev: true, extra: [] as string[], servedPorts: () => [] as number[]};

test("changes come from the Studio's page or from no page", () => {
  for (const origin of [undefined, "http://tauri.localhost", "https://tauri.localhost", "tauri://localhost", "http://localhost:1420", "http://127.0.0.1:1420"])
    assert.ok(originAllowedForChange(origin, development), String(origin));
  for (const origin of ["null", "https://evil.example", "http://localhost", "http://localhost.evil.example:80", "file://", "http://tauri.localhost.evil.example"])
    assert.ok(!originAllowedForChange(origin, development), origin);
});

test("a released bridge takes only the app's own page, and the development origins it is told", () => {
  for (const origin of ["http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"]) assert.ok(studioOriginAllowed(origin, released), origin);
  for (const origin of ["http://localhost:1420", "http://127.0.0.1:5173", "http://localhost:8080"]) assert.ok(!studioOriginAllowed(origin, released), origin);
  const told = {...released, extra: devOriginsFrom("http://localhost:1420, http://127.0.0.1:1420/")};
  assert.ok(studioOriginAllowed("http://localhost:1420", told));
  assert.ok(studioOriginAllowed("http://127.0.0.1:1420", told));
  assert.ok(!studioOriginAllowed("http://localhost:1421", told));
});

test("a page from a port the bridge serves a game on is never the Studio", () => {
  const serving = {dev: true, extra: ["http://127.0.0.1:4500"], servedPorts: () => [4500]};
  assert.ok(!studioOriginAllowed("http://127.0.0.1:4500", serving), "even when listed");
  assert.ok(!studioOriginAllowed("http://localhost:4500", serving));
  assert.ok(!originAllowedForChange("http://127.0.0.1:4500", serving));
  assert.ok(studioOriginAllowed("http://127.0.0.1:5257", serving), "other loopback pages in development");
});

test("tokens compare equal only when identical", () => {
  assert.ok(tokensEqual("abc123", "abc123"));
  assert.ok(!tokensEqual("abc124", "abc123"));
  assert.ok(!tokensEqual("abc12", "abc123"));
  assert.ok(!tokensEqual("", "abc123"));
  assert.ok(!tokensEqual(undefined, "abc123"));
  assert.ok(!tokensEqual(["abc123"], "abc123"));
});

test("files are served only inside allowed folders", () => {
  assert.ok(isInside("C:\\Games\\first-light\\Assets\\bg.png", "C:\\Games\\first-light", "win32"));
  assert.ok(isInside("c:/games/FIRST-LIGHT/a.png", "C:\\Games\\first-light\\", "win32"), "case and separators do not matter on Windows");
  assert.ok(!isInside("C:\\Games\\first-light-2\\a.png", "C:\\Games\\first-light", "win32"), "a sibling with the same prefix");
  assert.ok(!isInside("C:\\Games\\first-light\\..\\secrets.txt", "C:\\Games\\first-light", "win32"), "no escaping with ..");
  assert.ok(isInside("D:\\x\\y.png", "D:\\", "win32"));
  assert.ok(!isInside("relative\\a.png", "C:\\", "win32"));
  assert.ok(isInside("/home/me/game/a.png", "/home/me/game", "linux"));
  assert.ok(!isInside("/home/me/Game/a.png", "/home/me/game", "linux"), "case matters on Linux");

  const access = new FileAccess("win32");
  access.allow("C:/Projects/first-light", "relative/ignored", null, "C:\\Users\\Me\\Pictures\\picked.png");
  assert.equal(access.size, 2);
  assert.ok(access.allows("C:\\Projects\\first-light\\Story\\main.pxstory"));
  assert.ok(access.allows("C:\\Users\\Me\\Pictures\\picked.png"));
  assert.ok(!access.allows("C:\\Users\\Me\\Pictures\\other.png"));
  assert.ok(!access.allows("C:\\Windows\\win.ini"));
  assert.ok(access.allows("C:\\Engine\\docs\\a.md", ["C:\\Engine"]));
});
