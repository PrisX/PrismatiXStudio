// Text tools in the line editor (src/lib/story/inline-tools.ts) and the
// inline markup they write (src/lib/story/markup.ts): underline, strike,
// links, conditional text, click waits, `{…}` values and the escapes; a
// mark is deleted whole with Backspace, a pair with its partner. The stage
// and the storyboard read the same marks (components/stage/markup.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {canWaitAt, deleteMarkBefore, lineFlow, plainText, setExtend, setNoWait, styledRuns, tokenizeMarkup} from "../../src/lib/story/markup.ts";
import {
  conditionOps, conditionText, insertClickWait, insertMark, linkTarget, literalText, readLinkTarget, valueMark, wrapCondition, wrapLink,
} from "../../src/lib/story/inline-tools.ts";
import {applySelectionStyle, selectionStyle} from "../../src/lib/story/text-style.ts";
import {clickParts, inlineWaitMs, interpolate, lineClicks, stripMarkup} from "../../src/components/stage/markup.ts";
import {evaluateValue} from "../../src/lib/play/expression.ts";

test("the tokenizer reads every new mark and never drops a character", () => {
  const line = "[[注意]] {{x} [u]底[/u][s]刪[/s][link=tips:蒼月]蒼月[/link]待って[w]……[if 好感度 > 3]好き[else]またね[/if]{好感度}{gold * 2}[nw]";
  const tokens = tokenizeMarkup(line);
  assert.equal(tokens.map((token) => token.raw).join(""), line);
  assert.deepEqual(tokens.filter((token) => token.type === "escape").map((token) => token.type === "escape" && token.char), ["[", "{"]);
  assert.deepEqual(tokens.filter((token) => token.type === "var").map((token) => token.type === "var" && token.name), ["好感度", "gold * 2"]);
  const tags = tokens.filter((token) => token.type === "tag").map((token) => token.type === "tag" && `${token.close ? "/" : ""}${token.name}${token.value ? `=${token.value}` : ""}`);
  assert.deepEqual(tags, ["u", "/u", "s", "/s", "link=tips:蒼月", "/link", "w", "if=好感度 > 3", "else", "/if", "nw"]);
  assert.equal(tokens.some((token) => token.type === "unknown"), false);
  assert.equal(plainText("[[a]] {{b}"), "[a]] {b}");
});

test("the stage and storyboard show what the Player shows", () => {
  const line = "[extend]待って[w]……[u]やっぱり[/u][if met]、また[else]、はじめまして[/if]。[nw]";
  assert.equal(stripMarkup(line), "待って……やっぱり、また。");
  assert.equal(stripMarkup(line, () => false), "待って……やっぱり、はじめまして。");
  assert.deepEqual(clickParts(line), ["待って", "……やっぱり、また。"]);
  assert.deepEqual(lineClicks(line), {waits: 1, noWait: true, extend: true});
  assert.equal(inlineWaitMs("a[w 500ms]b[w 1.5s]c[w]"), 2000);
  const vars = new Map<string, string | number | boolean | null>([["好感度", 4], ["gold", 120]]);
  const lookup = (expression: string) => {
    const result = evaluateValue(expression, vars);
    return "value" in result ? String(result.value) : undefined;
  };
  assert.equal(interpolate("{好感度}点、倍なら{gold * 2}、{count(所持品)}個", lookup), "4点、倍なら240、{count(所持品)}個");
});

test("underline and strikethrough are styles like bold: toggled, never nested", () => {
  const first = applySelectionStyle("ab", 0, 2, "u", true);
  assert.equal(first.text, "[u]ab[/u]");
  assert.equal(selectionStyle(first.text, first.start, first.end).u, true);
  assert.equal(applySelectionStyle(first.text, first.start, first.end, "u", false).text, "ab");
  assert.equal(applySelectionStyle("ab", 0, 2, "s", true).text, "[s]ab[/s]");
});

test("links: what the author picks becomes a target, or says why not", () => {
  assert.deepEqual(linkTarget("tips", "蒼月"), {target: "tips:蒼月"});
  assert.deepEqual(linkTarget("action", "backlog.open"), {target: "action:backlog.open"});
  assert.deepEqual(linkTarget("web", "https://example.com/a"), {target: "https://example.com/a"});
  assert.deepEqual(linkTarget("web", "example.com"), {problem: "web"});
  assert.deepEqual(linkTarget("tips", "two words"), {problem: "space"});
  assert.deepEqual(linkTarget("name", ""), {problem: "empty"});
  assert.deepEqual(readLinkTarget("tips:蒼月"), {kind: "tips", value: "蒼月"});
  const wrapped = wrapLink("蒼月のこと", 0, 2, "tips:蒼月");
  assert.equal(wrapped.text, "[link=tips:蒼月]蒼月[/link]のこと");
  assert.equal(wrapped.text.slice(wrapped.start, wrapped.end), "蒼月");
});

test("tools never wrap across a tag already there", () => {
  // The selection ends inside a bold pair: the new link stops before it.
  const text = "a[b]bc[/b]d";
  const wrapped = wrapLink(text, 0, 5, "x");
  assert.equal(wrapped.text, "[link=x]a[/link][b]bc[/b]d");
});

test("conditional text from a variable, an operator and a value; text is quoted for the author", () => {
  const known = new Set(["好感度", "met", "名前", "所持品"]);
  assert.deepEqual(conditionOps("boolean"), ["true", "false"]);
  assert.equal(conditionText("好感度", ">=", "3", known), "好感度 >= 3");
  assert.equal(conditionText("名前", "==", "湊", known), "名前 == \"湊\"");
  assert.equal(conditionText("met", "false", "", known), "!met");
  assert.equal(conditionText("所持品", "has", "古い鍵", known), "has(所持品, \"古い鍵\")");
  const wrapped = wrapCondition("「ずっと一緒」", 1, 6, "好感度 >= 3", "[またね]");
  assert.equal(wrapped!.text, "「[if 好感度 >= 3]ずっと一緒[else][[またね][/if]」");
  assert.equal(wrapCondition("ab", 0, 2, "met")!.text, "[if met]ab[/if]");
  // Review finding 10: an outer [else] is a boundary, and a value with a bracket is refused.
  assert.equal(wrapCondition("[if met]a[else]bc[/if]", 8, 18, "好感度 >= 3")!.text, "[if met][if 好感度 >= 3]a[/if][else]bc[/if]");
  assert.equal(wrapCondition("x", 0, 1, "名前 == \"a]b\""), null);
  assert.equal(literalText("{x}[y]"), "{{x}[[y]");
});

test("values in text: a variable, count() of a list, one calculation; never .count", () => {
  const known = new Set(["gold", "所持品", "price"]);
  assert.equal(valueMark({kind: "variable", name: "gold"}, known), "{gold}");
  assert.equal(valueMark({kind: "count", name: "所持品"}, known), "{count(所持品)}");
  assert.equal(valueMark({kind: "calc", left: "gold", op: "*", right: "2"}, known), "{gold * 2}");
  assert.equal(valueMark({kind: "calc", left: "gold", op: "-", right: "price * 2"}, known), "{gold - (price * 2)}");
  for (const mark of [valueMark({kind: "count", name: "所持品"}, known)]) assert.doesNotMatch(mark, /\.count/u);
  // Inside a tag the mark goes after it.
  assert.deepEqual(insertMark("a[b]c", 2, "{gold}"), {text: "a[b]{gold}c", caret: 10});
});

test("click waits: inside the line, never at its start; the line's own flow marks toggle", () => {
  assert.equal(canWaitAt("待って", 0), false);
  assert.deepEqual(insertClickWait("待って……", 3), {text: "待って[w]……", caret: 6});
  assert.equal(insertClickWait("[b]x[/b]", 1), null);
  assert.equal(setNoWait("行こう。", true), "行こう。[nw]");
  assert.equal(setNoWait("行こう。[nw]", false), "行こう。");
  assert.equal(setExtend("と言いかけた。", true), "[extend]と言いかけた。");
  assert.deepEqual(lineFlow("[extend]x[nw]"), {extend: true, noWait: true});
  assert.equal(setExtend("[extend]x", false), "x");
});

test("Backspace takes a whole mark, and a pair with its partner (and an [if]'s [else])", () => {
  assert.deepEqual(deleteMarkBefore("待って[w]……", 6), {text: "待って……", caret: 3});
  assert.deepEqual(deleteMarkBefore("a{gold * 2}", 11), {text: "a", caret: 1});
  assert.deepEqual(deleteMarkBefore("[u]底[/u]x", 3), {text: "底x", caret: 0});
  assert.deepEqual(deleteMarkBefore("[u]底[/u]x", 8), {text: "底x", caret: 1});
  assert.deepEqual(deleteMarkBefore("[if a]x[else]y[/if]!", 19), {text: "xy!", caret: 2});
  assert.deepEqual(deleteMarkBefore("[[x", 2), {text: "x", caret: 0});
  assert.equal(deleteMarkBefore("plain", 3), null);
  // The runs the reading view draws.
  assert.deepEqual(styledRuns("a[w]b[nw]").map((run) => run.kind), ["text", "click", "text", "flow"]);
});
