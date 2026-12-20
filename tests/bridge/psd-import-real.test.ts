// Import from PSD (bridge/methods-psd.ts) with a real engine's reader: the
// official sample's layered PSD shows its faces and outfits, each option
// with a picture; an option renamed or left out changes the portraits; the
// import writes what `prismatix import psd` writes (pictures, one
// .pxportrait per combination, the character registered), and the choices
// are applied to the PSD's own tree.
//
// Needs a built engine with the PSD sample in extensions/samples/psd-sprites
// (engine c9f726da or newer) at PRISMATIX_ENGINE_ROOT. The PSD-tree part runs without one.
//
//   PRISMATIX_ENGINE_ROOT=<engine> node --import ./tests/support/register.mjs --test tests/bridge/psd-import-real.test.ts

import assert from "node:assert/strict";
import {cpSync, existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";
import {applyChoices} from "../../bridge/methods-psd.ts";

const root = process.env.PRISMATIX_ENGINE_ROOT;
const sample = root ? path.join(root, "extensions", "samples", "psd-sprites", "sample", "Art", "yuki.psd") : "";
const skip = !root ? "PRISMATIX_ENGINE_ROOT is not set"
  : !existsSync(path.join(root, "packages", "authoring-sdk", "dist", "src", "index.js")) ? "the engine's SDK is not built"
  : !existsSync(sample) ? "this engine has no PSD sample in extensions/samples (older than c9f726da)" : false;

test("the author's choices rename and leave out a set's options in the PSD's own tree", () => {
  type Node = {kind: "layer" | "group"; name: string; hidden: boolean; opacity: number; children?: Node[]};
  const layer = (name: string, hidden = false): Node => ({kind: "layer", name, hidden, opacity: 255});
  const document: {width: number; height: number; children: Node[]} = {width: 10, height: 10, children: [
    layer("body"),
    {kind: "group", name: "*outfit", hidden: false, opacity: 255, children: [layer("school"), layer("#note"), layer("casual", true)]},
    {kind: "group", name: "hair", hidden: false, opacity: 255, children: [
      {kind: "group", name: "*face", hidden: false, opacity: 255, children: [layer("normal"), layer("surprised", true)]},
    ]},
  ]};
  const changed = applyChoices(document, {outfit: {exclude: [1]}, face: {rename: {1: "shock"}}});
  assert.deepEqual(changed.children[1]!.children!.map((child) => child.name), ["school", "#note"], "casual (the second option; notes do not count) is left out");
  assert.deepEqual((changed.children[2]!.children![0]!.children ?? []).map((child) => child.name), ["normal", "shock"], "inside an ordinary group too");
  assert.equal(document.children[1]!.children!.length, 3, "the read PSD is not changed");
});

test("Import from PSD: the sets and their pictures, then the character with the choices", {skip, timeout: 300_000}, async () => {
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR ??= await mkdtemp(path.join(process.env.PRISMATIX_TEST_SCRATCH ?? tmpdir(), "psd-settings-"));
  const project = await mkdtemp(path.join(process.env.PRISMATIX_TEST_SCRATCH ?? tmpdir(), "psd-project-"));
  writeFileSync(path.join(project, "prismatix.json"), `${JSON.stringify({name: "psd", characters: []}, null, 2)}\n`);
  mkdirSync(path.join(project, "Art"));
  cpSync(sample, path.join(project, "Art", "yuki.psd"));
  const {methods} = await import("../../bridge/methods-psd.ts");
  type Inspected = {sets: {name: string; role: string; defaultOption: string; options: {index: number; name: string; excluded: boolean; picture: string | null}[]}[];
    portraits: string[]; defaultPortrait: string; picture: string | null};
  const inspect = methods["psd.inspect"] as (params: object, context: object) => Promise<Inspected>;
  const read = await inspect({projectRoot: project, file: "Art/yuki.psd"}, {});
  const face = read.sets.find((set) => set.role === "expression")!;
  const outfit = read.sets.find((set) => set.name === "outfit")!;
  assert.deepEqual(face.options.map((option) => option.name).sort(), ["normal", "smile", "surprised"]);
  assert.deepEqual(outfit.options.map((option) => option.name).sort(), ["casual", "school"]);
  assert.ok([...face.options, ...outfit.options].every((option) => option.picture?.startsWith("data:image/png;base64,")), "each option has a picture");
  assert.equal(read.defaultPortrait, "school_normal");
  assert.equal(read.portraits.length, 6);
  await assert.rejects(inspect({projectRoot: project, file: "../outside.psd"}, {}), {code: "bad-params"});

  const surprised = face.options.find((option) => option.name === "surprised")!.index;
  const casual = outfit.options.find((option) => option.name === "casual")!.index;
  const choices = {face: {rename: {[surprised]: "shock"}}, outfit: {exclude: [casual]}};
  const again = await inspect({projectRoot: project, file: "Art/yuki.psd", choices}, {});
  assert.deepEqual(again.portraits.sort(), ["school_normal", "school_shock", "school_smile"]);
  assert.equal(again.sets.find((set) => set.name === "outfit")!.options.find((option) => option.index === casual)!.picture, null, "left out: no picture");

  const imported = await (methods["psd.import"] as (params: object, context: object) => Promise<{portraits: string[]; characterFile: string}>)(
    {projectRoot: project, file: "Art/yuki.psd", character: "yuki", name: "由紀", choices}, {});
  assert.deepEqual(imported.portraits.sort(), ["school_normal", "school_shock", "school_smile"]);
  const character = JSON.parse(readFileSync(path.join(project, "Characters", "yuki.pxcharacter"), "utf8")) as {displayName: string; defaultExpressionId: string; expressions: {name: string; assetPath: string}[]};
  assert.equal(character.displayName, "由紀");
  assert.equal(character.defaultExpressionId, "school_normal");
  assert.ok(character.expressions.every((expression) => existsSync(path.join(project, ...expression.assetPath.split("/")))));
  const manifest = JSON.parse(readFileSync(path.join(project, "prismatix.json"), "utf8")) as {characters: {alias: string; displayName: string}[]};
  assert.deepEqual(manifest.characters, [{alias: "yuki", displayName: "由紀", source: "Characters/yuki.pxcharacter"}]);
  assert.ok(existsSync(path.join(project, "Assets", "Characters", "yuki", "layers", "shock.png")), "the renamed face's picture");
  assert.ok(!existsSync(path.join(project, "Assets", "Characters", "yuki", "layers", "outfit-casual.png")), "the left-out outfit is not written");
  await assert.rejects((methods["psd.import"] as (params: object, context: object) => Promise<unknown>)(
    {projectRoot: project, file: "Art/yuki.psd", character: "bad name!"}, {}), {code: "bad-alias"});
});
