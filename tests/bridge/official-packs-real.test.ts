// The official extension packs of a real engine checkout, as the bridge
// lists them (bridge/methods-official.ts): every pack under
// extensions/official/ with its words, picture and guide, and a .pxext
// packed by the checkout's own script on first use.
//
// Needs a built engine: PRISMATIX_ENGINE_ROOT pointing at a PrismatiXEngine
// checkout with extensions/official/ (engine 35030435 or newer). Skipped otherwise.
//
//   PRISMATIX_ENGINE_ROOT=<engine> node --import ./tests/support/register.mjs --test tests/bridge/official-packs-real.test.ts

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";

const root = process.env.PRISMATIX_ENGINE_ROOT;
const skip = !root ? "PRISMATIX_ENGINE_ROOT is not set"
  : !existsSync(path.join(root, "packages", "cli", "dist", "src", "cli.js")) ? "the engine's CLI is not built"
  : !existsSync(path.join(root, "extensions", "official")) ? "this engine has no official packs (older than 4957698a)" : false;

type Pack = {name: string; id: string; version: string; routes: string[]; preview: string | null; guide: string | null;
  displayNames?: Record<string, string>; descriptions?: Record<string, string>; screenshots?: string[];
  commands: {id: string; labels?: Record<string, string>}[]};

test("the engine's official packs are listed from their own files and packed on first use", {skip, timeout: 300_000}, async () => {
  // Settings of its own: the engine is the one PRISMATIX_ENGINE_ROOT names, never one a real Studio remembers.
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR ??= await mkdtemp(path.join(process.env.PRISMATIX_TEST_SCRATCH ?? tmpdir(), "official-settings-"));
  const {methods} = await import("../../bridge/methods-official.ts");
  const list = await (methods["official.list"] as () => Promise<{engine: {root: string; kind: string}; packs: Pack[]}>)();
  assert.equal(list.engine.kind, "checkout");
  const map = list.packs.find((pack) => pack.name === "map-select");
  assert.ok(map, `map-select is listed: ${list.packs.map((pack) => pack.name).join(", ")}`);
  assert.equal(map.id, "prisx/map-select");
  assert.deepEqual(map.routes, ["map"]);
  assert.equal(map.commands.find((command) => command.id === "map.open")?.labels?.["zh-TW"], "地圖選擇");
  assert.ok(map.preview && existsSync(map.preview), "a picture of it (its sample's map)");
  assert.ok(map.guide?.endsWith("docs/official/map-select.md") && existsSync(map.guide));
  // Engine 6295f158: every pack names and describes itself in the four languages and lists its screenshots;
  // the packs after Map select (TIPS, Phone messages) are listed and packed with no Studio code of their own.
  assert.equal(map.displayNames?.["zh-TW"], "地圖選擇");
  for (const name of ["map-select", "tips", "phone"]) {
    const pack = list.packs.find((item) => item.name === name);
    assert.ok(pack, `${name} is listed`);
    for (const locale of ["zh-TW", "zh-CN", "ja", "en"]) {
      assert.ok(pack.displayNames?.[locale], `${name} is named in ${locale}`);
      assert.ok(pack.descriptions?.[locale], `${name} is described in ${locale}`);
    }
    assert.ok((pack.screenshots ?? []).length > 0 && pack.screenshots!.every((shot) => existsSync(shot)), `${name} shows its screenshots`);
    assert.equal(pack.preview, pack.screenshots![0]);
    assert.ok(pack.guide?.endsWith(`docs/official/${name}.md`), `${name}'s guide`);
    const packed = await (methods["official.file"] as (params: {name: string}) => Promise<{file: string}>)({name});
    assert.ok(packed.file.endsWith(`prisx-${name}-${pack.version}.pxext`) && existsSync(packed.file), `${name} is packed`);
  }
  assert.ok(!list.packs.some((pack) => pack.name === "psd-sprites"), "PSD import is a CLI command with a sample, not a pack");
  const {file} = await (methods["official.file"] as (params: {name: string}) => Promise<{file: string}>)({name: "map-select"});
  assert.ok(file.endsWith(`prisx-map-select-${map.version}.pxext`) && existsSync(file));
  // The same content is not packed again.
  const again = await (methods["official.file"] as (params: {name: string}) => Promise<{file: string}>)({name: "map-select"});
  assert.equal(again.file, file);
  await assert.rejects((methods["official.file"] as (params: {name: string}) => Promise<unknown>)({name: "no-such-pack"}), {code: "official-unavailable"});
  await assert.rejects((methods["official.file"] as (params: {name: string}) => Promise<unknown>)({name: "../x"}), {code: "bad-params"});
});
