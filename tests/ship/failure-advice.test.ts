// A failed export says the one thing that fixes it, chosen from the engine's
// codes (src/lib/project/diagnostic-family.ts), and an untranslated problem in
// the list still reads as a sentence of its kind, never "something here".
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {diagnosticFamily, failureAdvice} from "../../src/lib/project/diagnostic-family.ts";
import {readFileSync} from "node:fs";
import path from "node:path";

const messages = path.resolve(import.meta.dirname, "../../src/lib/i18n/messages");

const error = (code: string, extra: Record<string, unknown> = {}) => ({severity: "error", code, message: code, ...extra});

describe("export failure families", () => {
  test("each engine code lands in its family", () => {
    const expected: Record<string, string | null> = {
      // Platform tools missing (cli pack.ts: Runtime tools, the platform's Player, the Web Player, Android/iOS).
      PXCLI1204: "platform", PXCLI1270: "platform", PXCLI1262: "platform", PXCLI1250: "platform", PXCLI1254: "platform", PXCLI0002: "platform",
      // Signing (Windows, macOS, Android keystore settings, update keys).
      PXCLI1290: "signing", PXCLI1291: "signing", PXCLI1221: "signing", PXPKG1521: "signing",
      // Files the game uses.
      PXBUILD1044: "assets", PXBUILD1043: "assets", PXSTORY1160: "assets", PXPKG1214: "assets", PXPKG1305: "assets", PXCLI1060: "assets",
      // The game's own files.
      PXSTORY1118: "story", PXSTORY1421: "story", PXBUILD1108: "story", PXSDKSEM1101: "story", PXLOC1001: "story", TS2304: "story", PXCLIJSX1002: "story",
      // The Packager and the CLI's own steps.
      PXPKG1260: "packaging", PXPKG1202: "packaging", PXCLI1202: "packaging", PXCLI1213: "packaging", PXCLI1231: "packaging",
      // Unknown.
      XYZ123: null, "": null,
    };
    for (const [code, family] of Object.entries(expected)) assert.equal(diagnosticFamily(code), family, code);
  });

  test("the reviewer's case: the Packager's five errors advise trying again, not fixing the story", () => {
    // What `prismatix release` reported for the review project's Pack step.
    const advice = failureAdvice(["PXPKG1260", "PXPKG1260", "PXPKG1223", "PXPKG1239", "PXSDKMAP1101"].map((code) => error(code)));
    assert.equal(advice.family, "packaging");
    assert.equal(diagnosticFamily("PXSDKIR1030"), "packaging");
    assert.equal(diagnosticFamily("PXSDKSEM1101"), "story");
    // A hand-written manifest or extension file that does not match its format is the author's to fix.
    assert.equal(diagnosticFamily("PXSDKJSON1004"), "story");
  });

  test("the most actionable family wins; warnings never choose; no known error falls back to the log", () => {
    assert.equal(failureAdvice([error("PXPKG1202"), error("PXSTORY1118"), error("PXCLI1270")]).family, "platform");
    assert.equal(failureAdvice([error("PXPKG1202"), error("PXSTORY1118")]).family, "story");
    assert.equal(failureAdvice([error("PXPKG1202"), error("PXBUILD1044", {path: "Story/a.pxstory"})]).record?.code, "PXBUILD1044");
    assert.equal(failureAdvice([{severity: "warning", code: "PXCLI1270"}]).family, null);
    assert.equal(failureAdvice([]).family, null);
  });

  test("every family has its advice, its button and a list sentence in every language", () => {
    const count = (file: string, key: string) => readFileSync(path.join(messages, file), "utf8").split(`"${key}":`).length - 1;
    for (const family of ["platform", "signing", "assets", "story", "packaging"] as const) {
      assert.equal(count("ship.ts", `failure.advice.${family}`), 4, `failure.advice.${family} in zh-TW, English, Japanese and zh-CN`);
      if (family !== "packaging") assert.equal(count("ship.ts", `failure.action.${family}`), 4, `failure.action.${family}`);
      assert.equal(count("common.ts", `diag.generic.${family}`), 4, `diag.generic.${family}`);
    }
  });
});
