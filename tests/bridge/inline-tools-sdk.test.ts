// What the line editor's text tools write is clean Story for the engine's
// own check: no unclosed tag (PXSTORY1188, PXSTORY1189), no bad link
// target (PXSTORY1187), no misplaced click wait (PXSTORY1179, PXSTORY1186,
// PXSTORY1197), and `{…}` values the compiler reads without a warning.
// Needs the engine's Authoring SDK (PRISMATIX_ENGINE_ROOT or a sibling
// PrismatiXEngine checkout); skipped without it.
// Run: pnpm test

import "../support/bridge-settings.ts";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {checkStory, resetStoryCaches} from "../../bridge/story-check.ts";
import {conditionText, insertClickWait, linkTarget, valueMark, wrapCondition, wrapLink} from "../../src/lib/story/inline-tools.ts";
import {deleteMarkBefore, setExtend, setNoWait} from "../../src/lib/story/markup.ts";
import {applySelectionStyle} from "../../src/lib/story/text-style.ts";
import {itemOf, writeList, writeTable} from "../../src/lib/story/collections.ts";

const studio = path.resolve(import.meta.dirname, "..", "..");
const sdkPath = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(studio, "..", "PrismatiXEngine")]
  .filter((root): root is string => !!root)
  .map((root) => path.join(root, "packages", "authoring-sdk", "dist", "src", "index.js"))
  .find((file) => existsSync(file));

const watched = /^PXSTORY(1179|1186|1187|1188|1189|1197|1253|1257)$/u;

test("every text tool writes Story the engine accepts", {skip: !sdkPath && "no Authoring SDK"}, async () => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-inline-tools-"));
  try {
    await mkdir(path.join(root, "Story"), {recursive: true});
    await writeFile(path.join(root, "prismatix.json"), JSON.stringify({name: "T", id: "t", defaultLocale: "ja", resolution: {width: 1280, height: 720}}));
    const known = new Set(["好感度", "名前", "所持品", "gold", "met"]);
    const target = linkTarget("tips", "蒼月");
    assert.ok("target" in target);
    const lines = [
      applySelectionStyle("下線と取り消し", 0, 2, "u", true).text,
      applySelectionStyle("下線と取り消し", 3, 7, "s", true).text,
      wrapLink("蒼月のことは知らない。", 0, 2, target.target).text,
      wrapLink("[b]ログ[/b]を開く", 0, 8, "action:backlog.open").text,
      `@湊「${wrapCondition("ずっと一緒にいたい", 0, 9, conditionText("好感度", ">=", "3", known), "……またね")!.text}」`,
      wrapCondition("鍵がある", 0, 4, conditionText("所持品", "has", "古い鍵", known))!.text,
      wrapCondition("名前を呼んだ", 0, 6, conditionText("名前", "==", "湊", known))!.text,
      wrapCondition("初めまして", 0, 5, conditionText("met", "false", "", known))!.text,
      insertClickWait("待って……やっぱり、なんでもない。", 3)!.text,
      setNoWait("行こうか。", true),
      setExtend("と言いかけて、彼は黙った。", true),
      `所持金${valueMark({kind: "variable", name: "gold"}, known)}、倍なら${valueMark({kind: "calc", left: "gold", op: "*", right: "2"}, known)}。`,
      `持ち物は${valueMark({kind: "count", name: "所持品"}, known)}個。`,
      // Backspace after a tool's mark leaves no half of it.
      deleteMarkBefore("[u]底[/u]です", 3)!.text,
      deleteMarkBefore("[if met]a[else]b[/if]", 21)!.text,
      // Conditional text over a line that already has one: the outer [else] is a boundary (review finding 10).
      wrapCondition("[if met]a[else]bc[/if]", 8, 18, conditionText("好感度", ">=", "3", known))!.text,
      wrapCondition("[if met]ab[else]c[/if]", 0, 22, conditionText("好感度", ">=", "3", known))!.text,
    ];
    // A value with a bracket cannot go inside a line's [if …]: the tool refuses it.
    assert.equal(wrapCondition("名前を呼んだ", 0, 6, conditionText("名前", "==", "a]b", known)), null);
    const text = ["[var 好感度=0]", "[var 名前=\"\"]", "[var 所持品=[]]", "[var gold=100]", "[var met=false]",
      // What the list and table editors write (lib/story/collections.ts).
      `[var 持ち物=${writeList([itemOf("薬草"), itemOf("2")])}]`, `[var 回数=${writeTable([["会話", itemOf("1")]])}]`,
      "*start", ...lines, "{持ち物}{count(回数)}", "[set 好感度 = 1]", "[set 名前 = \"湊\"]", "[set gold = 1]", "[set met = true]", "[list.add 所持品 \"古い鍵\"]", "[end]", ""].join("\n");
    const file = path.join(root, "Story", "main.pxstory");
    await writeFile(file, text);
    const result = await checkStory({projectRoot: root, path: file, text, revision: 1}, sdkPath!);
    const problems = result.diagnostics.filter((item) => item.severity === "error" || watched.test(item.code));
    assert.deepEqual(problems.map((item) => `${item.code} ${item.message}`), []);
  } finally {
    resetStoryCaches();
    await rm(root, {recursive: true, force: true});
  }
});
