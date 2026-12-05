// The import report in words (review finding 14): every item says what
// happened in one line in both languages, never the importer's own key, and
// "Go there" lands on the line once the new project's scene opens.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
// Review finding 14: every report item says what happened in one line, never the importer's key.
test("every report key has a one-line explanation in both languages", async () => {
  const {reportReason} = await import("../../src/lib/project/import-flow.ts");
  const {common} = await import("../../src/lib/i18n/messages/common.ts");
  const {translate} = await import("../../src/lib/i18n/index.ts");
  const keys: [string, string][] = [
    ["approximated", "translation.ja-JP.missing"], ["approximated", "translation.en.structure"], ["approximated", "translation.language"],
    ["approximated", "jump.subroutine"], ["approximated", "text.nw"], ["approximated", "text.ruby"], ["approximated", "show.at"], ["approximated", "trans.scroll"],
    ["approximated", "say.unknownSpeaker"], ["unsupported", "dynamic.renpy"], ["unsupported", "jump.unknownLabel"], ["unsupported", "graph"],
    ["unsupported", "fgact.unmapped"], ["unsupported", "bg.unresolved"], ["unsupported", "select.condition"], ["unsupported", "something.new"],
    ["untranslated", "python"], ["missingAssets", "images/bg/park.png"],
  ];
  for (const [group, what] of keys) {
    const {reason, name} = reportReason({group: group as "approximated", what});
    for (const locale of ["zh-TW", "en"] as const) {
      const line = translate(common, locale, `import.why.${reason}`, {name: name ?? ""});
      assert.ok(line && !line.startsWith("import.why"), `${what}: ${line}`);
      assert.ok(!line.includes(what) || group === "missingAssets", `${what} is not shown as its key: ${line}`);
    }
  }
  assert.equal(reportReason({group: "approximated", what: "translation.ja-JP.missing"}).name, "ja-JP");
});

test("Go there lands on the line once the scene opens, after the project's question", async () => {
  const {revealWhenOpened, takeRevealOnOpen} = await import("../../src/lib/story/reveal-on-open.ts");
  revealWhenOpened("C:/games/new/Story/ja/main.pxstory", 42, 1000);
  assert.equal(takeRevealOnOpen("C:/games/new/Story/ja/other.pxstory", 2000), null, "another scene opening first");
  assert.equal(takeRevealOnOpen(String.raw`c:\games\new\Story\ja\main.pxstory`, 3000), 42);
  assert.equal(takeRevealOnOpen("C:/games/new/Story/ja/main.pxstory", 4000), null, "once");
  revealWhenOpened("C:/a.pxstory", 3, 0);
  assert.equal(takeRevealOnOpen("C:/a.pxstory", 120_000), null, "a stale request is dropped");
});
