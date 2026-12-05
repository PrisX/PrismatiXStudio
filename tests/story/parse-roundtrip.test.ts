// parseStoryText/serializeStory give every Story file back byte for byte, read
// the blocks the editor shows, and rewrite one block without touching another
// line, over the corpus in tests/story/fixtures (see corpus.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {readParam, writeParam} from "../../src/lib/story/edit.ts";
import type {CommandBlock, StoryBlock, StoryBlockKind, StoryDocumentModel} from "../../src/lib/story/model.ts";
import {parseStoryText, renderBlock, serializeStory, storySpeakerScopes, withChanges} from "../../src/lib/story/parse.ts";
import {parseStoryCst} from "../../src/lib/story/sdk/story-syntax.js";
import {corpus, folder, snippets, variants, withBom, withCrlf, withoutFinalNewline, type Fixture} from "./corpus.ts";

const roundTrip = (source: string): string => serializeStory(parseStoryText(source));
// The block structure is the SDK's (a choice is one block holding its options and their lines);
// the Studio lays choices out flat (flat.ts, tested in choice-edit.test.ts).
const nested = (source: string) => parseStoryCst(source);
const kinds = (source: string): (StoryBlockKind | "choice")[] => nested(source).blocks.map((block) => block.kind);
const fixture = (name: string): string => {
  const found = [...folder("engine"), ...folder("edge")].find((item) => item.name.endsWith(`/${name}.pxstory`));
  assert.ok(found, name);
  return found.source;
};
const preview = (source: string): string => JSON.stringify(source.length > 80 ? `${source.slice(0, 80)}…` : source);

/** The fixtures whose bytes do not come back, one line each. */
function roundTripFailures(fixtures: readonly Fixture[]): string[] {
  const failed: string[] = [];
  for (const item of fixtures) {
    const back = roundTrip(item.source);
    if (back !== item.source) failed.push(`${item.name}: ${preview(item.source)} came back as ${preview(back)}`);
  }
  return failed;
}

// Round trip ------------------------------------------------------------------

test("the corpus is there", () => {
  assert.ok(folder("engine").length >= 10, "engine fixtures");
  assert.ok(folder("reference").length >= 20, "reference fixtures");
  assert.ok(folder("edge").length >= 80, "edge fixtures");
  assert.ok(snippets().length >= 600, "SDK test snippets");
});

for (const group of ["engine", "reference", "edge"]) {
  test(`${group} fixtures: serializeStory(parseStoryText(x)) === x`, () => {
    assert.deepEqual(roundTripFailures(folder(group)), []);
  });
}

test("the SDK's own test sources round-trip", () => {
  assert.deepEqual(roundTripFailures(snippets()), []);
});

test("every fixture keeps its bytes with CRLF, a BOM or no final newline", () => {
  assert.deepEqual(roundTripFailures(corpus().flatMap(variants)), []);
});

test("every fixture keeps its bytes when written twice", () => {
  for (const item of corpus()) {
    const once = roundTrip(item.source);
    assert.equal(roundTrip(once), once, item.name);
  }
});

test("random soup of the corpus' own lines, damaged here and there, round-trips", () => {
  // A fixed seed: the same few thousand inputs every run.
  let seed = 20241028;
  const random = (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const lines = [...new Set(corpus().flatMap((item) => item.source.replace(/\r/gu, "").split("\n")).filter((line) => line.length < 100))];
  const glyphs = ["[", "]", "\"", "'", "\\", "@", "*", ";", "-", ">", " ", "{", "}", "=", "\t", "「", "(", "　", "if ", "->", "﻿"];
  const damage = (line: string): string => {
    let result = line;
    for (let count = 1 + Math.floor(random() * 3); count > 0; count -= 1) {
      const at = Math.floor(random() * (result.length + 1));
      result = random() < 0.6 ? result.slice(0, at) + pick(glyphs) + result.slice(at) : result.slice(0, at) + result.slice(at + 1);
    }
    return result;
  };
  const failed: string[] = [];
  for (let round = 0; round < 4000; round += 1) {
    const eol = random() < 0.3 ? "\r\n" : "\n";
    const body = Array.from({length: 1 + Math.floor(random() * 6)}, () => (random() < 0.6 ? damage(pick(lines)) : pick(lines))).join(eol);
    const source = (random() < 0.1 ? "﻿" : "") + body + (random() < 0.7 ? eol : "");
    if (roundTrip(source) !== source) failed.push(preview(source));
  }
  assert.deepEqual(failed, []);
});

test("the model remembers the file's shape", () => {
  const model = (source: string): Pick<StoryDocumentModel, "eol" | "bom" | "finalNewline"> => {
    const {eol, bom, finalNewline} = parseStoryText(source);
    return {eol, bom, finalNewline};
  };
  assert.deepEqual(model("a\nb\n"), {eol: "\n", bom: false, finalNewline: true});
  assert.deepEqual(model("a\r\nb"), {eol: "\r\n", bom: false, finalNewline: false});
  assert.deepEqual(model("﻿a\r\n"), {eol: "\r\n", bom: true, finalNewline: true});
  assert.deepEqual(model(""), {eol: "\n", bom: false, finalNewline: false});
  assert.deepEqual(model("﻿"), {eol: "\n", bom: true, finalNewline: false});
  assert.deepEqual(model("\n"), {eol: "\n", bom: false, finalNewline: true});
});

test("an empty file and a lone line break are one blank line each; n line breaks are n blank lines", () => {
  assert.deepEqual(kinds(""), ["blank"]);
  assert.deepEqual(kinds("\n"), ["blank"]);
  assert.deepEqual(kinds("\r\n"), ["blank"]);
  assert.deepEqual(kinds("\n\n"), ["blank", "blank"]);
});

const mixedEndings = ["mixed-eol-final-lf-only", "mixed-eol-mostly-crlf", "mixed-eol-mostly-lf"];

test("a file with mixed line endings comes back with every line's own ending", () => {
  for (const name of mixedEndings) assert.equal(roundTrip(fixture(name)), fixture(name), name);
});

test("editing one block of a file with mixed line endings leaves the other lines' endings alone", () => {
  for (const name of mixedEndings) {
    const source = fixture(name);
    const model = parseStoryText(source);
    const target = model.blocks.find((block) => block.kind === "narration" || block.kind === "dialogue" || block.kind === "command");
    assert.ok(target, name);
    const next = edit(target)!;
    const text = edited(model, target, next);
    const endings = (value: string) => value.match(/\r?\n/gu) ?? [];
    const start = model.blocks.slice(0, model.blocks.indexOf(target)).reduce((sum, block) => sum + block.lines.length, 0);
    const before = endings(source);
    const after = endings(text);
    assert.equal(after.length, before.length - target.lines.length + next.lines.length, name);
    assert.deepEqual(after.slice(0, start), before.slice(0, start), `${name}: endings before the block`);
    assert.deepEqual(after.slice(start + next.lines.length), before.slice(start + target.lines.length), `${name}: endings after it`);
  }
  const model = parseStoryText("[bg a]\r\n[bg b]\n[bg c]\r\n");
  const middle = model.blocks[1] as CommandBlock;
  assert.equal(edited(model, middle, withChanges(middle, {args: writeParam(middle, "duration", "2s")})),
    "[bg a]\r\n[bg b duration=2s]\n[bg c]\r\n");
});

// Blocks -----------------------------------------------------------------------------

test("a scene reads as the blocks the editor shows", () => {
  const scene = fixture("scene-lf");
  assert.deepEqual(kinds(scene), [
    "comment", "label", "command", "command", "dialogue", "narration", "blank", "speaker", "blank", "choice", "label", "command",
  ]);
  const blocks = nested(scene).blocks;
  type Sdk = (typeof blocks)[number];
  const find = <K extends Sdk["kind"]>(kind: K): Extract<Sdk, {kind: K}> =>
    blocks.find((block): block is Extract<Sdk, {kind: K}> => block.kind === kind)!;
  assert.equal(find("comment").text, "A small scene used to compare line endings.");
  assert.equal(find("label").name, "start");
  const dialogue = find("dialogue");
  assert.deepEqual([dialogue.speaker, dialogue.text, dialogue.options], ["mira", "Good morning!", null]);
  assert.deepEqual(find("speaker").texts, ["Did you finish it?", "I stayed up all night."]);
  assert.deepEqual(find("choice").items.map((item) => item.option), [
    {text: "Yes", target: "done", condition: null},
    {text: "Not yet", target: "later", condition: null},
  ]);
});

test("the same scene with CRLF, a BOM or no final newline has the same blocks", () => {
  const scene = fixture("scene-lf");
  const shape = (source: string): unknown[] => parseStoryText(source).blocks.map(({id: _id, ...rest}) => rest);
  assert.deepEqual(shape(withCrlf(scene)), shape(scene));
  assert.deepEqual(shape(withBom(scene)), shape(scene));
  assert.deepEqual(shape(withoutFinalNewline(scene)), shape(scene));
});

test("the engine's starter story: commands, speakers and narration", () => {
  const blocks = parseStoryText(fixture("starter-main")).blocks;
  assert.deepEqual(blocks.map((block) => block.kind), [
    "comment", "comment", "label", "command", "command", "dialogue", "command", "dialogue", "narration", "command",
  ]);
  const commands = blocks.filter((block): block is CommandBlock => block.kind === "command");
  assert.deepEqual(commands.map((block) => block.name), ["bg", "show", "show", "end"]);
  assert.equal(readParam(commands[0]!, "duration"), "1s");
});

test("every speaker terminator ends the name", () => {
  const blocks = parseStoryText(fixture("speaker-terminators")).blocks;
  assert.ok(blocks.every((block) => block.kind === "dialogue"));
  const dialogue = blocks.map((block) => (block.kind === "dialogue" ? [block.speaker, block.options?.length ?? null, block.text] : []));
  assert.deepEqual(dialogue, [
    ["mira", 1, "options then text"],
    ["mira", null, "「quote corner」"],
    ["mira", null, "『white corner』"],
    ["mira", null, "（fullwidth paren）"],
    ["mira", null, "(ascii paren)"],
    ["mira", null, "“curly quote”"],
    ["mira", null, "plain text"],
    ["mira", null, "spaced text"],
    ["mira", null, "tab text"],
    ["mira", null, "ideographic space text"],
  ]);
});

test("a quoted speaker name keeps its quotes and its spaces", () => {
  const dialogue = parseStoryText("@\"Old Man\" Hello.\n@\"a\\\"b\"「x」\n").blocks;
  assert.deepEqual(dialogue.map((block) => block.kind === "dialogue" && block.speaker), ["\"Old Man\"", "\"a\\\"b\""]);
});

test("a speaker line alone opens a block of the prose lines under it", () => {
  const [speaker, blank, narration] = parseStoryText("@mira\nOne.\nTwo.\n\nThree.\n").blocks;
  assert.equal(speaker!.kind, "speaker");
  assert.equal(speaker!.kind === "speaker" && speaker!.texts.join("|"), "One.|Two.");
  assert.equal(blank!.kind, "blank");
  assert.equal(narration!.kind, "narration");
});

test("a backslash continues a prose line only when the run of backslashes is odd", () => {
  const blocks = parseStoryText(fixture("continuation-odd-even")).blocks;
  const texts = blocks.map((block) => (block.kind === "narration" ? block.text : ""));
  assert.deepEqual(texts, [
    "One backslash\ncontinues.",
    "Two backslashes\\\\",
    "end here.",
    "Three backslashes\\\\\ncontinue again.",
    "Four\\\\\\\\",
    "stop.",
    "Five\\\\\\\\\nrun on.",
  ]);
  assert.deepEqual(blocks.map((block) => block.lines.length), [2, 1, 1, 2, 1, 1, 2]);
});

test("a continuation stops at a blank line and at the end of the file", () => {
  assert.deepEqual(kinds(fixture("continuation-blank-stops")), ["narration", "blank", "narration"]);
  assert.deepEqual(kinds(fixture("continuation-eof")), ["narration"]);
  assert.deepEqual(kinds(fixture("continuation-eof-newline")), ["narration"]);
});

test("a command, comment or label never continues onto the next line", () => {
  assert.deepEqual(kinds(fixture("continuation-on-commands-and-comments")), [
    "command", "narration", "comment", "narration", "label", "narration",
  ]);
});

test("a line that opens with an inline text tag is prose, any other bracket is a command", () => {
  const blocks = parseStoryText(fixture("inline-tags-edge")).blocks;
  assert.deepEqual(blocks.map((block) => block.kind), [
    // `[w]` opens a line as an inline click wait (revision 4): prose.
    "command", "command", "command", "narration", "command", "command", "command", "narration", "command", "command",
  ]);
  const tags = parseStoryText(fixture("inline-tags")).blocks;
  assert.equal(tags.filter((block) => block.kind === "narration").length, 13);
  assert.equal(tags.filter((block) => block.kind === "dialogue").length, 2);
  assert.ok(tags.every((block) => block.kind !== "command"));
});

test("a choice block holds its options, conditions and quoted texts", () => {
  const [choice] = nested(fixture("choice-conditions-and-targets")).blocks;
  assert.equal(choice!.kind, "choice");
  assert.deepEqual(choice!.kind === "choice" && choice!.items.map((item) => item.option), [
    {text: "Always", target: "a", condition: null},
    {text: "Only when rich", target: "b", condition: "coins >= 10"},
    {text: "Other scene", target: "scene=day2", condition: null},
    {text: "Other scene label", target: "target=start scene=day2", condition: "flag && !done"},
    {text: "条件付き", target: "c", condition: "好感度 > 3"},
  ]);
  const [quoted] = nested(fixture("choice-quoted-text")).blocks;
  assert.deepEqual(quoted!.kind === "choice" && quoted!.items.map((item) => item.option?.text), ["arrow -> inside", "quoted", "with \"escapes\""]);
});

test("a choice block keeps lines it cannot read as options, as raw items; other lines are an option's lines", () => {
  // Revision 4: `- text` without an arrow goes on after the choice, and a line after an option is its body.
  const [choice] = nested(fixture("choice-malformed-options")).blocks;
  assert.equal(choice!.kind, "choice");
  const items = choice!.kind === "choice" ? choice!.items : [];
  // Engine e3233a78: words after an option's label (`- text -> a b c`) are PXSTORY1240, so that line is raw too.
  assert.deepEqual(items.map((item) => (item.option ? "option" : "raw")), ["option", "raw", "raw", "raw", "option"]);
  assert.deepEqual(items.map((item) => item.raw), [undefined, "-> missing text", "- text ->", "- text -> a b c", undefined]);
  assert.deepEqual(items[3]!.body?.map((block) => block.lines.join("\n")), ["not an option line"]);
  // Laid out flat, the stray lines are option rows the check reports, and the body line a row of its own.
  assert.deepEqual(parseStoryText(fixture("choice-malformed-options")).blocks.map((block) => block.kind),
    ["choiceHead", "option", "option", "option", "option", "narration", "option", "choiceEnd"]);
});

test("a choice block runs to [endchoice]; without one it takes the rest of the file", () => {
  assert.deepEqual(kinds(fixture("choice-back-to-back")), ["choice", "choice"]);
  assert.deepEqual(kinds(fixture("choice-unclosed")), ["choice"]);
  assert.deepEqual(kinds(fixture("choice-not-a-block")), ["command", "narration", "command", "command"]);
  assert.deepEqual(kinds(fixture("choice-comments-before-first-option")), ["choice"]);
});

test("a macro and a credits block keep their body as raw lines", () => {
  const [macro, call1, call2] = parseStoryText(fixture("macro-basic")).blocks;
  assert.equal(macro!.kind, "macro");
  assert.deepEqual(macro!.kind === "macro" && macro!.body, ["@{who} [speed 2]{line}[/speed]", "[se shout volume={volume}]"]);
  assert.equal(macro!.kind === "macro" && macro!.closed, true);
  assert.deepEqual([call1!.kind, call2!.kind], ["command", "command"]);
  const credits = parseStoryText(fixture("credits-block")).blocks;
  assert.deepEqual(credits.map((block) => block.kind), ["credits", "command"]);
  assert.equal(credits[0]!.kind === "credits" && credits[0]!.body.length, 5);
  const unclosed = parseStoryText(fixture("macro-unclosed")).blocks[0]!;
  assert.equal(unclosed.kind, "macro");
  assert.equal(unclosed.kind === "macro" && unclosed.closed, false);
});

test("[if], [elseif], [else] and [endif] are commands; the expression keeps its spelling", () => {
  const blocks = parseStoryText(fixture("if-elseif-else")).blocks;
  const names = blocks.filter((block): block is CommandBlock => block.kind === "command").map((block) => block.name);
  assert.deepEqual(names.slice(0, 5), ["var", "if", "elseif", "elseif", "else"]);
  const conditions = blocks
    .filter((block): block is CommandBlock => block.kind === "command" && (block.name === "if" || block.name === "elseif"))
    .map((block) => readParam(block, "condition"));
  assert.deepEqual(conditions, ["score > 5", "score > 2", "score == 2 && flag", "name == \"a = b\"", "(a || b) && !c", "x>=1"]);
});

test("unicode text stays whole: CJK, emoji, right-to-left, combining marks", () => {
  const cjk = parseStoryText(fixture("unicode-cjk")).blocks;
  assert.equal(cjk.find((block) => block.kind === "label" && block.name === "序章")?.kind, "label");
  const spoken = cjk.find((block) => block.kind === "dialogue");
  assert.equal(spoken?.kind === "dialogue" && spoken.speaker, "美咲");
  const emoji = parseStoryText(fixture("unicode-emoji")).blocks;
  assert.equal(emoji.find((block) => block.kind === "dialogue" && block.speaker === "🙂")?.kind, "dialogue");
  const rtl = parseStoryText(fixture("unicode-rtl")).blocks;
  assert.deepEqual(rtl.filter((block) => block.kind === "speaker").map((block) => block.kind === "speaker" && block.speaker), ["דוד"]);
  assert.equal(rtl.find((block) => block.kind === "dialogue")?.kind, "dialogue");
});

test("U+2028, U+0085 and other separators do not split a line", () => {
  const blocks = parseStoryText(fixture("unicode-combining-and-zero-width")).blocks;
  assert.equal(blocks.length, 6);
  assert.ok(blocks.every((block) => block.lines.length === 1));
});

test("a very long line is one block", () => {
  for (const name of ["long-line-narration", "long-line-dialogue", "long-line-command"]) {
    const blocks = parseStoryText(fixture(name)).blocks;
    assert.equal(blocks.length, 1, name);
    assert.ok(blocks[0]!.lines[0]!.length > 10_000, name);
  }
  const chain = parseStoryText(fixture("long-continuation-chain")).blocks;
  assert.equal(chain.length, 1);
  assert.equal(chain[0]!.lines.length, 2001);
});

test("a stray closer, a dash line and an arrow line are not special outside their block", () => {
  assert.deepEqual(kinds(fixture("stray-closers")), ["command", "command", "command", "command"]);
  assert.deepEqual(kinds(fixture("dash-and-arrow-outside-choice")), ["narration", "narration", "narration"]);
});

test("after @alias, prose stays the speaker's up to a blank line, past [id] lines, commands, comments and labels", () => {
  const scopes = (source: string) => storySpeakerScopes(parseStoryText(source).blocks);
  assert.deepEqual(scopes("@mira\n[id auto.1]\nHello.\n[wait 1s]\nStill mira.\n; note\n*mid\nAnd mira.\n\nNarrator.\n"),
    [null, "mira", "mira", "mira", "mira", "mira", "mira", "mira", "mira", null]);
  const model = parseStoryText(fixture("sdk-generated-id-before-dialogue"));
  const hello = model.blocks.findIndex((block) => block.kind === "narration" && block.text === "Hello.");
  assert.equal(storySpeakerScopes(model.blocks)[hello], "hero");
});

test("a speaker line that names no speaker stays editable text and ends the speaker", () => {
  for (const source of ["@\"Mira\nHello.\n", "@\"\"\nAnd this?\n", "@mira\u0001x\nWhose line is this?\n"]) {
    const model = parseStoryText(source);
    assert.deepEqual(model.blocks.map((block) => block.kind), ["narration", "narration"], JSON.stringify(source));
    assert.deepEqual(storySpeakerScopes(model.blocks), [null, null]);
    assert.equal(serializeStory(model), source);
  }
  // Within a speaker's lines, a malformed one ends them.
  assert.deepEqual(storySpeakerScopes(parseStoryText("@mira\nOne.\n@\"bad\nTwo.\n").blocks), [null, "mira", null]);
});

test("@alias[options] without text is a line of dialogue to finish, and the lines under it are the speaker's", () => {
  const model = parseStoryText(fixture("speaker-options-without-text"));
  assert.deepEqual(model.blocks.map((block) => block.kind), ["dialogue", "narration"]);
  const [dialogue] = model.blocks;
  assert.deepEqual(dialogue!.kind === "dialogue" && [dialogue!.text, dialogue!.options], ["", [{name: "face", raw: "smile"}]]);
  assert.deepEqual(storySpeakerScopes(model.blocks), [null, "mira"]);
});

test("a [macro], [credits] or [choice] header that does not parse opens no block and swallows nothing", () => {
  assert.deepEqual(kinds(fixture("macro-malformed-header")), ["command", "narration", "command"]);
  assert.deepEqual(kinds("[macro pair']\nText.\n[endmacro]\n[bg room]\n"), ["command", "narration", "command", "command"]);
  assert.deepEqual(kinds("[credits size='1]\nAlice\n"), ["command", "narration"]);
  assert.deepEqual(kinds("[choice\n- a -> b\n[endchoice]\n"), ["command", "narration", "command"]);
  // The broken header stays a command to fix, written back as it was.
  const [header] = parseStoryText("[macro pair']\n").blocks;
  assert.equal(header!.kind === "command" && header!.name, "macro");
  assert.equal(roundTrip("[macro pair']\nText.\n"), "[macro pair']\nText.\n");
});

// Editing ------------------------------------------------------------------------------

/** The blocks of `model` with `target` replaced by `next`, written out. */
function edited(model: StoryDocumentModel, target: StoryBlock, next: StoryBlock): string {
  return serializeStory({...model, blocks: model.blocks.map((block) => (block === target ? next : block))});
}

function splitLines(text: string): string[] {
  const body = text.startsWith("﻿") ? text.slice(1) : text;
  const lines = body.split(/\r?\n/u);
  if (body.endsWith("\n")) lines.pop();
  return lines;
}

/** One edit through the public helpers for a block of `kind`, or undefined when it has none. */
function edit(block: StoryBlock): StoryBlock | undefined {
  switch (block.kind) {
    case "comment":
      return withChanges(block, {text: `${block.text} (edited)`});
    case "label":
      return withChanges(block, {name: `${block.name}_edited`});
    case "narration":
      return withChanges(block, {text: `${block.text} (edited)`});
    case "dialogue":
      return withChanges(block, {text: `${block.text} (edited)`});
    case "command":
      return withChanges(block, {args: writeParam(block, "duration", "2s")});
    default:
      return undefined;
  }
}

/** Edits one block of each kind and checks that no other line, and no line ending, moved. */
function checkEditsOnlyTouchTheBlock(item: Fixture): void {
  const model = parseStoryText(item.source);
  const original = splitLines(item.source);
  const seen = new Set<StoryBlockKind>();
  let line = 0;
  for (const block of model.blocks) {
    const start = line;
    line += block.lines.length;
    if (seen.has(block.kind)) continue;
    const next = edit(block);
    if (!next) continue;
    seen.add(block.kind);
    const text = edited(model, block, next);
    const lines = splitLines(text);
    const label = `${item.name}, ${block.kind} at line ${start + 1}`;
    assert.deepEqual(lines.slice(0, start), original.slice(0, start), `${label}: lines before`);
    assert.deepEqual(lines.slice(start, start + next.lines.length), next.lines, `${label}: the block`);
    assert.deepEqual(lines.slice(start + next.lines.length), original.slice(start + block.lines.length), `${label}: lines after`);
    assert.equal(text.startsWith("﻿"), item.source.startsWith("﻿"), `${label}: BOM`);
    assert.equal(text.endsWith("\n"), item.source.endsWith("\n"), `${label}: final newline`);
    assert.equal(text.includes("\r\n"), item.source.includes("\r\n"), `${label}: line endings`);
    assert.equal(roundTrip(text), text, `${label}: the edited file round-trips`);
  }
}

test("editing one block rewrites that block's lines and nothing else", () => {
  for (const item of [...folder("engine"), ...folder("edge")]) checkEditsOnlyTouchTheBlock(item);
});

test("editing one block keeps the file's line endings, BOM and final newline", () => {
  const scene = fixture("scene-lf");
  for (const source of [withCrlf(scene), withBom(scene), withoutFinalNewline(scene), withBom(withCrlf(withoutFinalNewline(scene)))])
    checkEditsOnlyTouchTheBlock({name: "scene", source});
});

test("editing through writeParam changes one argument and leaves the others as written", () => {
  const source = "[show mira smile left x=-120 y=40]\n[bg classroom  duration=1s]\n";
  const model = parseStoryText(source);
  const [show, background] = model.blocks as [CommandBlock, CommandBlock];
  assert.equal(readParam(show, "expression"), "smile");
  const moved = withChanges(show, {args: writeParam(show, "x", "-80")});
  assert.equal(edited(model, show, moved), "[show mira smile left x=-80 y=40]\n[bg classroom  duration=1s]\n");
  const longer = withChanges(background, {args: writeParam(background, "duration", "2s")});
  assert.equal(edited(model, background, longer), "[show mira smile left x=-120 y=40]\n[bg classroom duration=2s]\n");
  const cleared = withChanges(show, {args: writeParam(show, "y", undefined)});
  assert.equal(edited(model, show, cleared), "[show mira smile left x=-120]\n[bg classroom  duration=1s]\n");
});

test("editing keeps a block's indentation and its authored spelling", () => {
  const source = "\t[show mira smile left]\n\t  @mira Hello there.\n  *start\n";
  const model = parseStoryText(source);
  const [show, dialogue, label] = model.blocks as [CommandBlock, StoryBlock, StoryBlock];
  assert.equal(edited(model, show, withChanges(show, {args: writeParam(show, "position", "right")})),
    "\t[show mira smile right]\n\t  @mira Hello there.\n  *start\n");
  assert.equal(dialogue.kind === "dialogue" && edited(model, dialogue, withChanges(dialogue, {text: "Goodbye."})),
    "\t[show mira smile left]\n\t  @mira Goodbye.\n  *start\n");
  assert.equal(label.kind === "label" && edited(model, label, withChanges(label, {name: "end"})),
    "\t[show mira smile left]\n\t  @mira Hello there.\n  *end\n");
});

test("a dialogue keeps its gap before an opening bracket; a continuation's line count follows the text", () => {
  const source = "@mira 「tight」\n@mira「tighter」\nOne\\\ntwo\n";
  const model = parseStoryText(source);
  const [spaced, tight, narration] = model.blocks as [StoryBlock, StoryBlock, StoryBlock];
  assert.equal(renderBlock(spaced)[0], "@mira 「tight」");
  assert.equal(renderBlock(tight)[0], "@mira「tighter」");
  assert.deepEqual(renderBlock(narration), ["One\\", "two"]);
  assert.equal(narration.kind === "narration" && edited(model, narration, withChanges(narration, {text: "One\nTwo\nThree"})),
    "@mira 「tight」\n@mira「tighter」\nOne\\\nTwo\\\nThree\n");
});

test("writing every block back unchanged reproduces the engine's own files", () => {
  for (const item of folder("engine")) {
    const model = parseStoryText(item.source);
    const rendered = serializeStory({...model, blocks: model.blocks.map((block) => ({...block, lines: renderBlock(block)}))});
    assert.equal(rendered, item.source, item.name);
  }
});
