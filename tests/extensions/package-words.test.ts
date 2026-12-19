// What the install dialog and package pages say about a package comes from
// `extension inspect`: its own name and line per language, whether this
// engine loads its API line, and the record pickers of its data files.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {apiRefused, packageWords} from "../../src/lib/extensions/packages.ts";
import {dataFieldOptions} from "../../src/lib/story/sdk/extension-data-options.js";

test("a package's own words per language win over its single name and line", () => {
  const value = {
    displayName: "Map select",
    description: "A choice shown as places on a map.",
    displayNames: {"zh-TW": "地圖選擇", "zh-CN": "地图选择"},
    descriptions: {"zh-TW": "把選項畫成地圖上的地點。"},
  };
  assert.deepEqual(packageWords(value, "zh-TW"), {name: "地圖選擇", description: "把選項畫成地圖上的地點。"});
  assert.deepEqual(packageWords(value, "zh-CN"), {name: "地图选择", description: "A choice shown as places on a map."});
  assert.deepEqual(packageWords(value, "ja"), {name: "Map select", description: "A choice shown as places on a map."});
  assert.deepEqual(packageWords({id: "x/y"}, "en"), {});
});

test("an API line the engine does not run, or cannot read, blocks the install", () => {
  const api = (status: "accepted" | "tooNew" | "tooOld" | "invalid" | "unspecified") =>
    ({status, oldest: "0.1", newest: "0.1", engineVersion: "0.1.0"});
  assert.equal(apiRefused(api("tooNew")), true);
  assert.equal(apiRefused(api("tooOld")), true);
  assert.equal(apiRefused(api("invalid")), true);
  assert.equal(apiRefused(api("accepted")), false);
  // The engine still loads an extension that names no line.
  assert.equal(apiRefused(api("unspecified")), false);
  assert.equal(apiRefused(undefined), false);
});

test("a field that names a record offers the records by their names", () => {
  const roster = {
    members: [{id: "aki", name: "Aki"}, {id: "ren", name: {en: "Ren", "zh-TW": "蓮"}}, {id: "mio", name: "Mio"}],
    leader: "ren",
    team: ["ren"],
  };
  const options = dataFieldOptions({pointer: "/members", key: "id", label: "name"}, roster);
  assert.deepEqual(options.map((option) => option.value), ["aki", "ren", "mio"]);
  assert.equal(options[0]!.label, "Aki");
  assert.deepEqual(options[1]!.label, {en: "Ren", "zh-TW": "蓮"});
  // Records in an object: the key is the record's own key.
  const keyed = dataFieldOptions({pointer: "/places", label: "title"}, {places: {park: {title: "Park"}, shop: {title: "Shop"}}});
  assert.deepEqual(keyed.map((option) => [option.value, option.label]), [["park", "Park"], ["shop", "Shop"]]);
});
