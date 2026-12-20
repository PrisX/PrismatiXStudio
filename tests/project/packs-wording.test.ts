// What a project with the official packs reports, in the author's words and
// without command lines or syntax: an extension's content file not made yet
// (PXBUILD1145, made from its editor) and a command's required field left out
// (PXSTORY1201, e.g. [map.open] without its map). The messages and hints are
// the engine's own (authoring-sdk project.ts, story.ts, diagnostic-hints.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {wordDiagnostic} from "../../src/lib/project/diagnostic-wording.ts";

test("a missing extension content file points to its editor, not to a command line", () => {
  const record = {code: "PXBUILD1145", message: "Content/Tips/tips.json is missing: tips reads it", hint: "Run prismatix extension data --init to write its default, then fill it in"};
  const zh = wordDiagnostic(record, "zh-TW");
  assert.equal(zh?.message, "擴充需要的內容檔還沒建立：Content/Tips/tips.json");
  assert.equal(zh?.hint, "到「擴充」開啟這個擴充的「編輯內容」，按「建立」");
  const en = wordDiagnostic(record, "en");
  assert.equal(en?.hint, "In Extensions, open its Edit content and press Create");
  for (const locale of ["zh-TW", "zh-CN", "ja", "en"] as const) {
    const worded = wordDiagnostic(record, locale);
    assert.ok(worded?.message && !/prismatix|--init/u.test(`${worded.message} ${worded.hint ?? ""}`), locale);
  }
  // The catalogue's hint (no hint of its own) reads the same.
  assert.equal(wordDiagnostic({...record, hint: "Run prismatix extension data --init to write the file's default, then fill it in"}, "ja")?.hint,
    "「拡張機能」でその拡張機能の「内容を編集」を開き、「作成」を押してください");
});

test("a command's required field left out is named, with no name=value", () => {
  const record = {code: "PXSTORY1201", message: "Command map.open requires argument map", hint: "Add the argument the command needs: name=value"};
  for (const locale of ["zh-TW", "zh-CN", "ja", "en"] as const) {
    const worded = wordDiagnostic(record, locale);
    assert.ok(worded?.message, locale);
    assert.ok(!/name=value|requires argument/u.test(`${worded.message} ${worded.hint ?? ""}`), `${locale}: ${worded.message} / ${worded.hint}`);
  }
  assert.equal(wordDiagnostic(record, "en")?.hint, "Fill it in on the fields panel");
});
