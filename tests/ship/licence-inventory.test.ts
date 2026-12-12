// Ship → 授權 (src/lib/ship/licence-inventory.ts): what a project ships with
// licence terms and whether the game's Licenses screen covers it, by the
// engine's own rules; and the page's headline facts, held to the documents
// they come from. With PRISMATIX_ENGINE_ROOT the font rule is compared with
// the engine's (packages/cli project-licenses).
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {test} from "node:test";
import {
  codecsIn, fontLicenceWarning, licenceInventory, readFontNames, type InventoryIo, type InventoryItem,
} from "../../src/lib/ship/licence-inventory.ts";
import {licenceTarget} from "../../src/lib/ship/licence-files.ts";
import {wordDiagnostic} from "../../src/lib/project/diagnostic-wording.ts";
import {licences} from "../../src/lib/i18n/messages/licences.ts";

const repo = join(import.meta.dirname, "..", "..");
const serif = readFileSync(join(repo, "src/lib/library/assets/fonts/NotoSerifTC-Bold.ttf"));
const ofl = readFileSync(join(repo, "src/lib/library/assets/fonts/OFL-1.1.txt"), "utf8");

/** A project in memory: path -> text or bytes. */
function io(files: Record<string, string | Uint8Array>): InventoryIo {
  return {
    files: Object.keys(files),
    text: async (path) => (typeof files[path] === "string" ? files[path] as string : null),
    bytes: async (path) => {
      const value = files[path];
      if (value === undefined) return null;
      return [typeof value === "string" ? new TextEncoder().encode(value) : value];
    },
  };
}

const ascii = (text: string) => Uint8Array.from(text, (character) => character.charCodeAt(0));
const of = <K extends InventoryItem["kind"]>(items: InventoryItem[], kind: K) => items.filter((item) => item.kind === kind) as (InventoryItem & {kind: K})[];

test("a font's name table: the Studio's serif says it is Noto Serif TC under the OFL", () => {
  const names = readFontNames(new Uint8Array(serif));
  assert.equal(names?.family, "Noto Serif TC");
  assert.match(names?.licence ?? "", /Open Font License/u);
  assert.equal(readFontNames(ascii("wOF2 not an sfnt")), undefined);
});

test("a font without a licence beside it is missing, worded as release words it, with the add-licence fix", async () => {
  const manifest = {assets: [{id: "f", kind: "font", source: "Content/Fonts/Serif.ttf"}]};
  const inventory = await licenceInventory(manifest, [], io({"Content/Fonts/Serif.ttf": new Uint8Array(serif)}));
  const [font] = of(inventory.items, "font");
  assert.equal(font?.coverage, "missing");
  assert.equal(font?.record?.code, "PXCLI1233");
  assert.match(String(font?.record?.message), /^Warning: Content\/Fonts\/Serif\.ttf ships without its licence: its name table says it is under the SIL Open Font License 1\.1\./u);
  // The Studio words it and offers to add the licence file next to the font.
  assert.ok(wordDiagnostic(font!.record!, "zh-TW"));
  assert.deepEqual(licenceTarget(font!.record!), {kind: "font", font: "Content/Fonts/Serif.ttf"});
  assert.equal(inventory.attention, 1);
});

test("a licence asset beside the font covers it: named after it, or naming its family", async () => {
  for (const licence of ["Content/Fonts/Serif-OFL.txt", "Content/Fonts/OFL.txt"]) {
    const text = licence.endsWith("Serif-OFL.txt") ? "SIL OPEN FONT LICENSE" : `Copyright the Noto Serif TC authors\n${ofl}`;
    const manifest = {assets: [{id: "f", kind: "font", source: "Content/Fonts/Serif.ttf"}, {id: "l", kind: "license", source: licence}]};
    const inventory = await licenceInventory(manifest, [], io({"Content/Fonts/Serif.ttf": new Uint8Array(serif), [licence]: text}));
    const [font] = of(inventory.items, "font");
    assert.equal(font?.coverage, "shown", licence);
    assert.equal(font?.licence, licence);
    // Claimed by the font, so not listed again as a loose licence file.
    assert.equal(of(inventory.items, "licence").length, 0);
  }
  // In another folder it does not count (the engine looks beside the font).
  const manifest = {assets: [{id: "f", kind: "font", source: "Content/Fonts/Serif.ttf"}, {id: "l", kind: "license", source: "Licences/Serif-OFL.txt"}]};
  const inventory = await licenceInventory(manifest, [], io({"Content/Fonts/Serif.ttf": new Uint8Array(serif), "Licences/Serif-OFL.txt": "x"}));
  assert.equal(of(inventory.items, "font")[0]?.coverage, "missing");
  assert.equal(of(inventory.items, "licence")[0]?.path, "Licences/Serif-OFL.txt");
});

test("movies and sounds: codecs read from the file; H.264 and AAC are the author's to check, WebM and Ogg need nothing", async () => {
  assert.deepEqual(codecsIn([ascii("....ftypisom....moov....stsd....avc1........mp4a....")]).map((codec) => [codec.name, codec.patents]),
    [["H.264", true], ["AAC", true]]);
  assert.deepEqual(codecsIn([ascii("\u001aEß£webm....V_VP9....A_OPUS")]).map((codec) => codec.name), ["VP9", "Opus"]);
  const inventory = await licenceInventory({}, [], io({
    "Assets/Movies/op.mp4": ascii("ftypisom moov stsd avc1 mp4a"),
    "Assets/Movies/ed.webm": ascii("webm V_VP9 A_OPUS"),
    "Assets/BGM/theme.ogg": "OggS",
    "dist/web/Assets/old.mp4": ascii("avc1"),
  }));
  const [movies] = of(inventory.items, "movies");
  const [sounds] = of(inventory.items, "sounds");
  assert.equal(movies?.coverage, "author");
  assert.deepEqual(movies?.paths, ["Assets/Movies/op.mp4"], "only the H.264 movie is to check; builds in dist/ are not the project's");
  assert.equal(sounds?.coverage, "free");
  // Patents are the author's to check, not a licence missing from the screen.
  assert.equal(inventory.attention, 0);
});

test("extensions: a native one needs a licence file beside it; a script one's licence shows only when listed", async () => {
  const extensions = [
    {id: "fx", manifest: "Content/Extensions/fx/fx.pxextension", native: false},
    {id: "live2d", manifest: "Content/Extensions/live2d/live2d.pxextension", native: true},
    {id: "mine", manifest: "Content/Extensions/mine/mine.pxextension", native: false},
  ];
  const files = {
    "Content/Extensions/fx/fx.pxextension": "{}", "Content/Extensions/fx/LICENSE.txt": "MIT",
    "Content/Extensions/live2d/live2d.pxextension": "{}",
    "Content/Extensions/mine/mine.pxextension": "{}",
  };
  const inventory = await licenceInventory({}, extensions, io(files));
  const byId = new Map(of(inventory.items, "extension").map((item) => [item.id, item]));
  assert.equal(byId.get("fx")?.coverage, "missing");
  assert.deepEqual(byId.get("fx")?.licenceFiles, ["Content/Extensions/fx/LICENSE.txt"]);
  assert.equal(byId.get("live2d")?.coverage, "missing");
  assert.equal(byId.get("live2d")?.record?.code, "PXCLI1234");
  assert.deepEqual(licenceTarget(byId.get("live2d")!.record!), {kind: "extension", id: "live2d", manifestPath: "Content/Extensions/live2d/live2d.pxextension"});
  assert.equal(byId.get("mine")?.coverage, "free");
  assert.equal(inventory.attention, 2);

  const listed = await licenceInventory({assets: [{kind: "license", source: "Content/Extensions/fx/LICENSE.txt"}]}, extensions, io(files));
  assert.equal(of(listed.items, "extension").find((item) => item.id === "fx")?.coverage, "shown");
});

test("the Licenses screen: the stock title or settings opens it; replacing both needs a screen that does", async () => {
  assert.deepEqual((await licenceInventory({uiEntryPoints: {title: "Content/UI/Title.tsx"}}, [], io({}))).screen, {reachable: true, via: "stock"});
  const own = {uiEntryPoints: {title: "Content/UI/Title.tsx", settings: "Content/UI/Settings.tsx"}};
  const none = await licenceInventory(own, [], io({"Content/UI/Title.tsx": "export default () => null", "Content/UI/Settings.tsx": ""}));
  assert.equal(none.screen.reachable, false);
  assert.equal(none.screen.record?.code, "PXCLI1229");
  assert.ok(wordDiagnostic(none.screen.record!, "en"));
  assert.equal(none.attention, 1);
  const layout = await licenceInventory(own, [], io({"Content/UI/Title.studio.json": "{\"action\":{\"id\":\"licenses.open\"}}"}));
  assert.deepEqual(layout.screen, {reachable: true, via: "own"});
});

test("the Studio's own art is CC0 starter art; the PrismatiX logo is listed apart", async () => {
  const inventory = await licenceInventory({}, [], io({
    "Assets/Backgrounds/street.jpg": "x", "Assets/Characters/shirone/normal.png": "x", "Content/UI/Library/Washi/panel.png": "x",
    "Content/UI/PrismatiX/PrismatiXEngine_Logo.png": "x", "Assets/Backgrounds/mine.png": "x",
  }));
  assert.deepEqual(of(inventory.items, "starterArt")[0]?.paths.sort(), ["Assets/Backgrounds/street.jpg", "Assets/Characters/shirone/normal.png", "Content/UI/Library/Washi/panel.png"]);
  assert.equal(of(inventory.items, "logo").length, 1);
});

test("the headline facts say what the repository's licence documents say", () => {
  const read = (name: string) => readFileSync(join(repo, name), "utf8");
  assert.match(read("LICENSE"), /^MIT License/u);
  assert.match(read("package.json"), /"license": "MIT"/u);
  assert.match(read("LICENSE-CONTENT"), /CC0 1\.0 Universal/u);
  assert.match(read("LICENSE-CONTENT"), /commercially or not, without asking and without\s+giving notice/u);
  assert.match(read("LICENSE-CONTENT"), /NotoSerifTC|Noto Serif TC/u);
  assert.match(read("TRADEMARKS.md"), /This is optional and never\s+required; you may remove or replace the startup logo/u);
  assert.match(read("THIRD_PARTY_NOTICES.md"), /This page is an inventory, not legal advice\./u);
  for (const column of [licences.zh, licences.en, licences.ja, licences.zhCN]) {
    assert.equal(column["fact.code.value"], "MIT");
    assert.equal(column["fact.art.value"], "CC0");
  }
});

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const engineLicences = engineRoot ? join(engineRoot, "packages", "cli", "dist", "src", "project-licenses.js") : "";

test("the font rule and its warning are the engine's", {skip: !engineRoot || !existsSync(engineLicences) ? "no engine (PRISMATIX_ENGINE_ROOT with a built CLI)" : false}, async () => {
  const engine = await import(pathToFileURL(engineLicences).href) as {
    readFontNames(data: Uint8Array): unknown;
    fontLicenceWarning(font: string, names: unknown): string;
  };
  assert.deepEqual(readFontNames(new Uint8Array(serif)), engine.readFontNames(new Uint8Array(serif)));
  for (const names of [undefined, {licence: "Proprietary"}, {licence: "SIL Open Font License, Version 1.1", copyright: "(c) X"}])
    assert.equal(fontLicenceWarning("Content/Fonts/A.ttf", names), engine.fontLicenceWarning("Content/Fonts/A.ttf", names));
});
