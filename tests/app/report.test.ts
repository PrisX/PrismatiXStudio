// "Report a problem" (src/lib/report.ts): the text the author reads before it
// leaves the computer, and the home folder hidden however a path writes it.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {bridgeLines, buildReport, redactHome} from "../../src/lib/report.ts";

test("the Windows home folder is hidden in every spelling, case ignored", () => {
  const home = "C:/Users/Ann";
  const text = [
    String.raw`C:\Users\Ann\Documents\Game`,
    "c:/users/ann/AppData/Local",
    String.raw`{"path":"C:\\Users\\Ann\\x"}`,
    String.raw`C:\Users\Anna\other`,
    String.raw`at C:\Users\Ann`,
  ].join("\n");
  assert.equal(redactHome(text, home), [
    String.raw`~\Documents\Game`,
    "~/AppData/Local",
    String.raw`{"path":"~\\x"}`,
    String.raw`C:\Users\Anna\other`,
    "at ~",
  ].join("\n"));
});

test("Windows short names, URL-encoded paths and bridge tokens are hidden too", () => {
  const home = "C:/Users/annsmith";
  assert.equal(redactHome(String.raw`C:\Users\ANNSMI~1\AppData\Local\Temp\x`, home), String.raw`~\AppData\Local\Temp\x`);
  assert.equal(redactHome("path=C%3A%2FUsers%2Fannsmith%2FGame%2Fa.png", home), "path=~%2FGame%2Fa.png");
  assert.equal(redactHome("C%3A%5CUsers%5Cannsmith%5Cx", home), "~%5Cx");
  assert.equal(
    redactHome("GET http://127.0.0.1:4000/bridge/file?token=abc123&path=x failed; x-bridge-token: abc123", home),
    "GET http://127.0.0.1:4000/bridge/file?token=[hidden]&path=x failed; x-bridge-token: [hidden]",
  );
  assert.equal(redactHome("Users/annsmith2 stays", home), "Users/annsmith2 stays");
});

test("a macOS or Linux home folder is hidden, with case kept", () => {
  assert.equal(redactHome("/Users/ann/Game and /users/ann/x and /Users/anne", "/Users/ann"), "~/Game and /users/ann/x and /Users/anne");
  assert.equal(redactHome("same", ""), "same");
});

test("the report names its parts, keeps the end of the log and the bridge's lines", () => {
  const log = Array.from({length: 300}, (_, index) => (index % 3 === 0 ? `2026-12-01 10:00:00Z [bridge] line ${index}` : `2026-12-01 10:00:00Z shell ${index}`)).join("\n");
  const text = buildReport({
    versions: "PrismatiX Studio 0.1.0", system: "windows", locale: "en (system en-US)", log, errors: ["boom"], project: null, at: new Date(0),
  }, {logLines: 10, bridgeLines: 5});
  assert.match(text, /== Versions ==\nPrismatiX Studio 0\.1\.0/u);
  assert.match(text, /== Recent errors in the window \(1\) ==\nboom/u);
  assert.match(text, /== Bridge \(last 5 lines\) ==/u);
  assert.match(text, /== studio\.log \(last 10 lines\) ==/u);
  assert.match(text, /shell 299/u);
  assert.doesNotMatch(text, /shell 100\b/u);
  assert.equal(bridgeLines(log).length, 100);
});

test("without a log (a browser session) the report says so", () => {
  const text = buildReport({versions: "v", system: "s", locale: "zh-TW", log: null, errors: [], project: "/p", at: new Date(0)});
  assert.match(text, /not available/u);
  assert.match(text, /Project: \/p/u);
});
