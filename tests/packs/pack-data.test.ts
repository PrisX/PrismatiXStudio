// The official packs' authoring (TIPS and character profiles, phone
// messages): what their data files offer the Story's pickers, the glossary
// helpers, where the Story unlocks what, and a phone conversation read from
// Story lines as the pack reads it.

import assert from "node:assert/strict";
import test from "node:test";
import {declarationOfCommand, packageIdOf, packDeclaration, packOptions, pickText} from "../../src/lib/packs/declarations.ts";
import {emptyTips, freshId, itemsOfCategory, readTips, unknownNames, unlockPlaces, withWords, wordsIn, type TipsDocument} from "../../src/lib/packs/tips.ts";
import {conversationAt, emptyPhone, membersOf, messageLine, readPhone, replyLines, speakersOf, type PhoneDocument} from "../../src/lib/packs/phone.ts";
import {extensionCommandSpec} from "../../src/lib/story/catalog.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";

const glossary: TipsDocument = {
  format: "PrismatiXTips",
  categories: [{id: "people", name: {"zh-TW": "人物", en: "People"}}, {id: "terms", name: {"zh-TW": "用語", en: "Terms"}}],
  entries: [{id: "蒼月", category: "terms", title: {"zh-TW": "蒼月", en: "Blue Moon"}, text: "…", picture: "aogetsu.jpg"}],
  profiles: [{id: "shirone", name: {"zh-TW": "白音", en: "Shirone"}, facts: [
    {id: "age", open: true, label: {"zh-TW": "年齡"}, text: "17"},
    {id: "secret", label: {"zh-TW": "秘密", en: "Secret"}, text: "…"},
  ]}],
};

test("an installed pack is known by its folder; its parameters name the items of its data file", () => {
  assert.equal(packageIdOf("Extensions/prisx/tips/tips.pxextension"), "prisx/tips");
  assert.equal(packageIdOf("Content/Extensions/mine/mine.pxextension"), null, "a project's own extension is no pack");
  const tips = packDeclaration("prisx/tips")!;
  assert.equal(tips.file, "Content/Tips/tips.json");
  assert.equal(declarationOfCommand("profile.reveal", ["prisx/tips"])?.id, "prisx/tips");
  assert.equal(declarationOfCommand("profile.reveal", []), undefined, "only installed packs");

  const unlock = tips.parameters["tips.unlock.entry"]!;
  assert.equal(unlock.kind, "options");
  if (unlock.kind !== "options") return;
  assert.deepEqual(packOptions(unlock.source, glossary, {}, "en"), [{value: "蒼月", label: "Blue Moon"}]);
  const open = tips.parameters["tips.open.entry"]!;
  if (open.kind !== "options") return assert.fail();
  assert.deepEqual(packOptions(open.source, glossary, {}, "zh-TW").map((item) => item.value), ["蒼月", "shirone"], "entries and profiles");
  // A profile's facts follow the character the command names.
  const fact = tips.parameters["profile.reveal.fact"]!;
  if (fact.kind !== "options") return assert.fail();
  assert.deepEqual(packOptions(fact.source, glossary, {character: "shirone"}, "en"), [{value: "age", label: "年齡"}, {value: "secret", label: "Secret"}]);
  assert.deepEqual(packOptions(fact.source, glossary, {character: "nobody"}, "en"), []);
  assert.deepEqual(packDeclaration("prisx/phone")!.parameters["phone.reply.var"], {kind: "variable"});
});

test("the Story editor's spec of a pack command takes the pack's pickers in place of plain fields", () => {
  const parameters = [{name: "character", type: "string", required: true}, {name: "fact", type: "string"}, {name: "notify", type: "boolean"}];
  const plain = extensionCommandSpec("profile.reveal", parameters);
  assert.equal(plain.params.find((param) => param.name === "character")?.kind.type, "text");
  const spec = extensionCommandSpec("profile.reveal", parameters, {}, packDeclaration("prisx/tips")!.parameters);
  const character = spec.params.find((param) => param.name === "character")!;
  assert.equal(character.kind.type, "options");
  assert.ok(character.kind.type === "options" && "data" in character.kind.source);
  assert.deepEqual(character.kind.type === "options" ? character.kind.siblings : [], ["fact", "notify"]);
  assert.equal(spec.params.find((param) => param.name === "notify")?.kind.type, "boolean", "the rest as the manifest says");
  const reply = extensionCommandSpec("phone.reply", [{name: "var", type: "string", required: true}], {}, packDeclaration("prisx/phone")!.parameters);
  assert.equal(reply.params[0]!.kind.type, "variable");
});

test("words per language: a pack's pick order, and one language's field edited alone", () => {
  assert.equal(pickText({"zh-TW": "白音", en: "Shirone"}, "ja"), "Shirone", "else English");
  assert.equal(pickText({"zh-TW": "白音"}, "zh-CN"), "白音", "Chinese falls back to Chinese");
  assert.equal(pickText("plain", "en"), "plain");
  assert.deepEqual(withWords("蒼月", "en", "Blue Moon", "zh-TW"), {"zh-TW": "蒼月", en: "Blue Moon"}, "a plain string becomes the default language's words");
  assert.deepEqual(withWords({"zh-TW": "a", en: "b"}, "en", "", "zh-TW"), {"zh-TW": "a"}, "emptied words go");
  assert.equal(wordsIn("蒼月", "en", "zh-TW"), "");
  assert.equal(wordsIn("蒼月", "zh-TW", "zh-TW"), "蒼月");
});

test("a new glossary, ids not taken, and a category's items in the screen's order", () => {
  const fresh = emptyTips(["zh-TW", "en"]);
  assert.deepEqual(fresh.categories.map((item) => [item.id, item.name]), [["people", {"zh-TW": "人物", en: "People"}], ["terms", {"zh-TW": "用語", en: "Terms"}]]);
  assert.ok(readTips(JSON.stringify(fresh)));
  assert.equal(readTips("{\"format\":\"Other\"}"), null);
  assert.equal(readTips("not json"), null);
  assert.equal(freshId("蒼月", ["蒼月", "蒼月2"]), "蒼月3");
  assert.equal(freshId("new entry", []), "new_entry", "an id is one Story word");
  assert.deepEqual(itemsOfCategory(glossary, "people").map((item) => item.kind), ["profile"]);
});

test("where the Story unlocks, reveals and opens what; names the glossary lacks are reported", () => {
  const text = "[tips.unlock entry=蒼月]\n; [tips.unlock entry=comment]\n@白音 line\n[profile.reveal character=shirone fact=secret notify=false]\n[tips.open entry=\"missing\"]\n[profile.reveal character=shirone fact=秘密]";
  const places = unlockPlaces("Story/main.pxstory", text);
  assert.deepEqual(places.map((place) => [place.command, place.id, place.fact ?? null, place.line]), [
    ["tips.unlock", "蒼月", null, 1], ["profile.reveal", "shirone", "secret", 4], ["tips.open", "missing", null, 5], ["profile.reveal", "shirone", "秘密", 6],
  ]);
  assert.deepEqual(unknownNames(glossary, places).map((place) => place.line), [5, 6], "a fact's label is not its id");
});

const phone: PhoneDocument = {
  format: "PrismatiXPhone", me: {speakers: ["我"]},
  contacts: [{id: "shirone", name: {"zh-TW": "白音", en: "Shirone"}}, {id: "koharu", name: "小春", speakers: ["小春", "Koharu"]}],
  groups: [{id: "club", name: "天文社", members: ["shirone", "koharu"]}],
};

test("a phone's contacts: who speaks for whom, a group's members", () => {
  assert.deepEqual(speakersOf(phone.contacts[0]!), ["白音", "Shirone"], "its name in every language");
  assert.deepEqual(membersOf(phone, "club").map((item) => item.id), ["shirone", "koharu"]);
  assert.deepEqual(membersOf(phone, "koharu").map((item) => item.id), ["koharu"]);
  assert.deepEqual(emptyPhone(["zh-TW", "ja", "en"]).me.speakers, ["我", "僕", "Me"]);
  assert.equal(readPhone("{\"format\":\"PrismatiXPhone\",\"contacts\":[]}"), null, "me.speakers is required");
});

test("a conversation is read from the Story as the pack plays it: messages, times, replies and their variable", () => {
  const scene = [
    "[phone.open thread=shirone time=21:40]", "@白音 還醒著嗎？", "@我 嗯。", "看著螢幕。", "@小春 （旁邊的人）",
    "[phone.time time=21:42]", "[phone.reply var=回覆]", "[choice]", "- 好啊", "- 改天", "[endchoice]", "@白音 那我等你！", "[phone.close]", "之後的旁白。",
  ].join("\n");
  const blocks = parseStoryText(scene).blocks;
  const chat = conversationAt(blocks, 0, phone)!;
  assert.equal(chat.thread, "shirone");
  assert.ok(chat.closed);
  assert.deepEqual(chat.items.map((item) => item.kind), ["in", "out", "aside", "aside", "time", "replies", "in"]);
  const replies = chat.items.find((item) => item.kind === "replies");
  assert.ok(replies?.kind === "replies" && replies.variable === "回覆" && replies.options.map((option) => option.text).join("|") === "好啊|改天");
  const last = chat.items.at(-1)!;
  assert.ok(last.kind === "in" && last.time === "21:42", "messages after [phone.time] carry its time");
  assert.equal(chat.insertAt, chat.end, "new messages go before [phone.close]");
  assert.equal(blocks[chat.end]?.kind === "command" && blocks[chat.end]!.lines[0], "[phone.close]");

  // Never put away: new messages go after the ones that follow [phone.open], before the first line that is no message.
  const open = parseStoryText("[phone.open thread=shirone]\n@白音 嗨\n[show 白音 normal]\n@白音 later").blocks;
  const unclosed = conversationAt(open, 0, phone)!;
  assert.equal(unclosed.closed, false);
  assert.equal(unclosed.insertAt, 2);
  assert.equal(conversationAt(open, 1, phone), null, "only at a [phone.open]");
});

test("the lines a chat writes", () => {
  assert.equal(messageLine("白音", "還醒著\n嗎？"), "@白音 還醒著 嗎？", "one line");
  assert.equal(messageLine(null, "旁白"), "旁白");
  assert.deepEqual(replyLines("回覆", ["好啊", "- 改天"]), ["[phone.reply var=回覆]", "[choice]", "- 好啊", "- 改天", "[endchoice]"]);
  assert.deepEqual(replyLines(null, ["a"]), ["[choice]", "- a", "[endchoice]"]);
});
