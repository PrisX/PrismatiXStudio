// The official packs of a real release folder of PrisX/prismatix-extensions
// (`node tools/check.mjs` there writes dist/), as the bridge lists them
// (bridge/methods-official.ts): every pack in index.json with its words in
// four languages, screenshots and guide, its .pxext checked by SHA-256, and
// Live2D as a native pack whose Cubism Core the author supplies.
//
// Needs PRISMATIX_OFFICIAL_PACKS pointing at that dist/ folder. Skipped otherwise.
//
//   PRISMATIX_OFFICIAL_PACKS=<prismatix-extensions>/dist node --import ./tests/support/register.mjs --test tests/bridge/official-packs-real.test.ts

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";

const folder = process.env.PRISMATIX_OFFICIAL_PACKS;
const skip = !folder ? "PRISMATIX_OFFICIAL_PACKS is not set" : !existsSync(path.join(folder, "index.json")) ? `${folder} has no index.json` : false;

type Pack = {name: string; id: string; version: string; routes: string[]; preview: string | null; guide: string | null; file: string | null;
  displayNames?: Record<string, string>; descriptions?: Record<string, string>; screenshots?: string[]; native?: boolean;
  userFiles?: {name: string; hint?: string}[]; problem?: {code: string; message: string}; commands: {id: string; labels?: Record<string, string>}[]};

test("the release folder's packs are listed from index.json and their files are checked", {skip, timeout: 120_000}, async () => {
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR ??= await mkdtemp(path.join(process.env.PRISMATIX_TEST_SCRATCH ?? tmpdir(), "official-settings-"));
  const {methods} = await import("../../bridge/methods-official.ts");
  const list = await (methods["official.list"] as () => Promise<{source: {kind: string; engineVersion: string} | null; packs: Pack[]; problem?: unknown}>)();
  assert.equal(list.problem, undefined);
  assert.equal(list.source?.kind, "environment");
  assert.match(list.source?.engineVersion ?? "", /^0\.1\./u);
  assert.deepEqual(list.packs.map((pack) => pack.id).sort(), ["prisx/live2d-cubism", "prisx/map-select", "prisx/phone", "prisx/tips"]);
  for (const pack of list.packs) {
    assert.equal(pack.problem, undefined, `${pack.id}: ${pack.problem?.message}`);
    for (const locale of ["zh-TW", "zh-CN", "ja", "en"]) {
      assert.ok(pack.displayNames?.[locale], `${pack.id} is named in ${locale}`);
      assert.ok(pack.descriptions?.[locale], `${pack.id} is described in ${locale}`);
    }
    // Live2D brings no pictures (the author supplies the model): its card shows the placeholder.
    const pictures = pack.screenshots ?? [];
    assert.equal(pictures.length > 0, pack.id !== "prisx/live2d-cubism", `${pack.id}'s screenshots`);
    assert.ok(pictures.every((shot) => existsSync(shot)), `${pack.id}'s screenshots are there`);
    assert.equal(pack.preview, pictures[0] ?? null);
    assert.ok(pack.guide && existsSync(pack.guide), `${pack.id}'s guide`);
    assert.ok(pack.file?.endsWith(`prisx-${pack.name}-${pack.version}.pxext`) && existsSync(pack.file), `${pack.id}'s package`);
    const checked = await (methods["official.file"] as (params: {name: string}) => Promise<{file: string}>)({name: pack.name});
    assert.equal(checked.file, pack.file);
  }
  const map = list.packs.find((pack) => pack.id === "prisx/map-select")!;
  assert.deepEqual(map.routes, ["map"]);
  assert.equal(map.commands.find((command) => command.id === "map.open")?.labels?.["zh-TW"], "地圖選擇");
  const live2d = list.packs.find((pack) => pack.id === "prisx/live2d-cubism")!;
  assert.equal(live2d.native, true);
  if (process.platform === "win32" && process.arch === "x64") {
    assert.deepEqual(live2d.userFiles?.map((file) => file.name), ["Live2DCubismCore.dll"]);
    assert.match(live2d.userFiles?.[0]?.hint ?? "", /Live2D/u);
  }
});
