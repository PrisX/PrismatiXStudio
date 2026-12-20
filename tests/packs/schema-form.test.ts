// An extension's data file as a form, from its manifest's JSON Schema: the
// field each part takes, what a new item starts as, an item's name in a list.

import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import {test} from "node:test";
import {packDeclaration} from "../../src/lib/packs/declarations.ts";
import {blankValue, fieldHint, fieldKind, fieldTitle, itemName, shownProperties} from "../../src/lib/packs/schema-form.ts";

const phone = {
  type: "object", required: ["format", "me", "contacts"],
  properties: {
    format: {const: "PrismatiXPhone"},
    me: {type: "object", required: ["speakers"], properties: {speakers: {type: "array", items: {type: "string"}}}},
    contacts: {type: "array", items: {type: "object", required: ["id", "name"], properties: {id: {type: "string"}, name: {$ref: "#/$defs/localized"}, unread: {type: "integer", minimum: 0}}}},
    mood: {enum: ["calm", "busy"]},
  },
  $defs: {localized: {oneOf: [{type: "string"}, {type: "object", additionalProperties: {type: "string"}}]}},
};

test("each part of a schema is a field: words per language, lists, numbers, choices; the format is kept, not shown", () => {
  const properties = Object.fromEntries(shownProperties(phone, phone));
  assert.deepEqual(Object.keys(properties), ["me", "contacts", "mood"]);
  assert.equal(fieldKind(phone.properties.contacts.items.properties.name, phone), "localized");
  assert.equal(fieldKind(phone.properties.contacts, phone), "array");
  assert.equal(fieldKind(phone.properties.contacts.items.properties.unread, phone), "integer");
  assert.equal(fieldKind(phone.properties.mood, phone), "enum");
  assert.equal(fieldKind({oneOf: [{type: "string"}, {type: "number"}]}, phone), "unknown", "left to the source");
  assert.equal(fieldTitle("speakerNames", {}, phone), "Speaker names");
  assert.equal(fieldTitle("me", {title: "Who the player is"}, phone), "Who the player is");
  // A field's words in the editor language (engine 325c4258), before its title.
  const worded = {title: "Who the player is", labels: {"zh-TW": "玩家是誰", en: "Player"}, description: "The phone's owner", descriptions: {ja: "電話の持ち主"}};
  assert.equal(fieldTitle("me", worded, phone, "zh-TW"), "玩家是誰");
  assert.equal(fieldTitle("me", worded, phone, "en"), "Player");
  assert.equal(fieldHint(worded, phone, "ja"), "電話の持ち主");
  assert.equal(fieldHint({description: "The phone's owner"}, phone, "ja"), "The phone's owner");
  assert.equal(fieldHint({}, phone, "ja"), undefined);
});

test("a new item starts valid, and a list names its items by their words", () => {
  assert.deepEqual(blankValue(phone.properties.contacts.items, phone), {id: "", name: ""});
  assert.deepEqual(blankValue(phone, phone), {format: "PrismatiXPhone", me: {speakers: []}, contacts: []});
  assert.equal(blankValue({type: "integer", minimum: 1}, phone), 1);
  assert.equal(itemName({id: "kei", name: {"zh-TW": "慧", en: "Kei"}}, 0, "en"), "Kei");
  assert.equal(itemName({id: "kei", name: {"zh-TW": "慧", en: "Kei"}}, 0, "ja"), "Kei", "no Japanese: English, as the packs read it");
  assert.equal(itemName({}, 2, "en"), "#3");
});

// The manifests of a release folder of PrisX/prismatix-extensions (its dist/: packs/<name>/<name>.pxextension).
const official = process.env.PRISMATIX_OFFICIAL_PACKS;
test("the official packs' files and folders here are the ones their manifests declare", {skip: !official}, () => {
  for (const [id, name] of [["prisx/tips", "tips"], ["prisx/phone", "phone"]] as const) {
    const path = `${official}/packs/${name}/${name}.pxextension`;
    if (!existsSync(path)) continue;
    const [data] = (JSON.parse(readFileSync(path, "utf8")) as {data: {path: string; include: string}[]}).data;
    assert.equal(packDeclaration(id)?.file, data!.path);
    assert.equal(packDeclaration(id)?.include, data!.include);
  }
});
