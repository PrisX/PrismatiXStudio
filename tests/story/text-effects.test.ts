// Text effects ([wave], [shake], an extension's textTags): read as marks, not
// unknown brackets, and put on a line or a selection from Text style.

import assert from "node:assert/strict";
import {test} from "node:test";
import {deleteMarkBefore, plainText, setExtensionTextEffects, styledRuns, tokenizeMarkup} from "../../src/lib/story/markup.ts";
import {applyLineStyle, applySelectionStyle, lineStyle, selectionStyle} from "../../src/lib/story/text-style.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";

test("the engine's text effects are tags; an extension's once its manifest is registered", () => {
  assert.deepEqual(tokenizeMarkup("[wave amp=6]ふわ[/wave]").map((token) => token.type === "tag" ? `${token.name}:${token.close}:${token.value}` : token.type),
    ["fx:false:wave amp=6", "text", "fx:true:wave"]);
  assert.equal(plainText("The ground is [shake amp=3]shaking[/shake]!"), "The ground is shaking!");
  assert.equal(tokenizeMarkup("[bounce]hop[/bounce]")[0]!.type, "unknown", "no extension declares it yet");
  setExtensionTextEffects([{name: "bounce", label: "Bounce", extension: "Extensions/fx/fx.pxextension"}]);
  assert.equal(plainText("[bounce]hop[/bounce]!"), "hop!");
  assert.deepEqual(styledRuns("a[bounce]hop[/bounce]").map((run) => [run.text, run.effect]), [["a", undefined], ["hop", "bounce"]]);
  setExtensionTextEffects([]);
});

test("an effect goes on a line or a selection, is switched for another, and comes off whole", () => {
  assert.equal(applyLineStyle("「ふわふわしてる」", "fx", "wave"), "「[wave]ふわふわしてる[/wave]」");
  assert.equal(applyLineStyle("「[wave]ふわ[/wave]」", "fx", "shake"), "「[shake]ふわ[/shake]」", "one effect at a time");
  assert.equal(applyLineStyle("「[wave amp=6]ふわ[/wave]」", "fx", undefined), "「ふわ」");
  assert.equal(lineStyle("[b][wave amp=6]ふわ[/wave][/b]").style.fx, "wave amp=6");
  const text = "The ground is shaking!";
  const at = text.indexOf("shaking");
  const shaken = applySelectionStyle(text, at, at + "shaking".length, "fx", "shake amp=3");
  assert.equal(shaken.text, "The ground is [shake amp=3]shaking[/shake]!");
  assert.equal(selectionStyle(shaken.text, shaken.start, shaken.end).fx, "shake amp=3");
  // Backspace after the closing tag takes its partner too, keeping the text.
  assert.deepEqual(deleteMarkBefore(shaken.text, shaken.text.indexOf("[/shake]") + "[/shake]".length), {text, caret: at + "shaking".length});
  // Two different effects pair by name.
  assert.equal(applyLineStyle("「[wave]a[/wave][shake]b[/shake]」", "fx", "wave"), "「[wave][wave]a[/wave][shake]b[/shake][/wave]」");
});

test("any effect may open a line: it is written closed, so the line stays text", () => {
  for (const effect of ["wave", "shake", "bounce"]) {
    const line = applyLineStyle("Earthquake!", "fx", effect);
    assert.equal(line, `[${effect}]Earthquake![/${effect}]`);
    assert.equal(parseStoryText(`${line}\n`).blocks[0]!.kind, "narration", `${effect} at the start of a line`);
    const selected = applySelectionStyle("Earthquake! ok", 0, 5, "fx", effect).text;
    assert.equal(parseStoryText(`${selected}\n`).blocks[0]!.kind, "narration");
  }
  // Only the bare tag is the screen-shake command.
  assert.equal(parseStoryText("[shake]\n").blocks[0]!.kind, "command");
});
