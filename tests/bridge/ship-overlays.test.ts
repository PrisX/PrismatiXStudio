// What a distribution has installed in Package/updates/ and the packs this
// computer's player enabled (bridge/methods-ship.ts ship.overlays), in every
// layout a distribution comes in: flat, the Windows engine folder and a
// macOS app.
// Run: pnpm test

import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, test} from "node:test";
import {distributionDataRoot, installedOverlays, methods as shipMethods, userDataDirectory} from "../../bridge/methods-ship.ts";

const scratch = mkdtempSync(path.join(tmpdir(), "px-overlays-"));
const previousDataRoot = process.env.PRISMATIX_PLAYER_DATA_ROOT;
process.env.PRISMATIX_PLAYER_DATA_ROOT = path.join(scratch, "userdata");
after(() => {
  if (previousDataRoot === undefined) delete process.env.PRISMATIX_PLAYER_DATA_ROOT;
  else process.env.PRISMATIX_PLAYER_DATA_ROOT = previousDataRoot;
  rmSync(scratch, {recursive: true, force: true});
});

function distribution(name: string, dataFolder: string, gameId: string, overlays: Record<string, number>) {
  const root = path.join(scratch, name);
  const data = path.join(root, dataFolder);
  mkdirSync(path.join(data, "Package", "updates"), {recursive: true});
  writeFileSync(path.join(data, "Package", "manifest.json"), JSON.stringify({gameId}));
  for (const [file, size] of Object.entries(overlays)) writeFileSync(path.join(data, "Package", "updates", file), Buffer.alloc(size));
  return {root, data};
}

const posix = (value: string) => value.replaceAll("\\", "/");

test("the folder holding Package/ is found in each layout", async () => {
  const flat = distribution("flat", "", "flat-game", {});
  const bundled = distribution("bundled", "Engine", "bundled-game", {});
  const custom = distribution("custom", "Runtime", "custom-game", {});
  const mac = distribution("mac", "Hikari.app/Contents/Resources", "mac-game", {});
  assert.equal(await distributionDataRoot(flat.root), flat.root);
  assert.equal(await distributionDataRoot(bundled.root), bundled.data);
  assert.equal(await distributionDataRoot(custom.root), custom.data);
  assert.equal(await distributionDataRoot(mac.root), mac.data);
  mkdirSync(path.join(scratch, "empty"));
  assert.equal(await distributionDataRoot(path.join(scratch, "empty")), null);
});

test("installed overlays and this computer's enabled packs", async () => {
  const game = distribution("installed", "Engine", "installed-game", {"update.pdx": 10, "dlc.pdx": 4, "voice-ja.pdx": 6});
  writeFileSync(path.join(game.data, "Package", "updates", "notes.txt"), "not an overlay");
  const user = path.join(scratch, "userdata", `Game ${createHash("sha256").update("installed-game").digest("hex")}`);
  mkdirSync(user, {recursive: true});
  writeFileSync(path.join(user, "optional-pack.txt"), "voice-ja\n");

  // The distribution's own game ID wins over the project's.
  const found = await installedOverlays(game.root, "project-id");
  assert.equal(found.gameId, "installed-game");
  assert.equal(found.dataRoot, posix(game.data));
  assert.equal(found.updatesDirectory, posix(path.join(game.data, "Package", "updates")));
  assert.deepEqual(found.files.map((file) => [file.name, file.size]).sort(), [["dlc.pdx", 4], ["update.pdx", 10], ["voice-ja.pdx", 6]]);
  assert.equal(found.enabled, "voice-ja\n");
  assert.equal(found.preference, posix(path.join(user, "optional-pack.txt")));
});

test("no packs enabled, no updates folder, or no distribution at all", async () => {
  const bare = distribution("bare", "", "bare-game", {});
  rmSync(path.join(bare.data, "Package", "updates"), {recursive: true});
  const found = await installedOverlays(bare.root);
  assert.deepEqual(found.files, []);
  assert.equal(found.enabled, null);
  const none = await installedOverlays(path.join(scratch, "missing"), "x");
  assert.equal(none.dataRoot, null);
  assert.deepEqual(none.files, []);
});

test("the Studio's playtests keep their saves apart: Game <sha256(gameId)> Dev beside the released game's folder", async () => {
  // The engine's rule (docs/shipping.md "Packaged Player user data"): run --dev uses "… Dev"; a packed game, plain run
  // and run --dev --pack-media the shipped folder; PRISMATIX_PLAYER_DATA_ROOT is the parent of both.
  const hash = createHash("sha256").update("rain-after").digest("hex");
  const parent = path.join(scratch, "userdata");
  assert.equal(userDataDirectory("rain-after"), path.join(parent, `Game ${hash}`));
  assert.equal(userDataDirectory("rain-after", true), path.join(parent, `Game ${hash} Dev`));
  mkdirSync(path.join(parent, `Game ${hash} Dev`, "Save"), {recursive: true});
  writeFileSync(path.join(parent, `Game ${hash} Dev`, "Save", "save_1.pxsav"), "x");
  const userData = shipMethods["ship.userData"] as (params: {gameId: string; dev?: boolean}) => Promise<{directory: string; saves: {name: string}[]}>;
  const dev = await userData({gameId: "rain-after", dev: true});
  assert.match(dev.directory, / Dev$/u);
  assert.deepEqual(dev.saves.map((item) => item.name), ["save_1.pxsav"]);
  const shipped = await userData({gameId: "rain-after"});
  assert.doesNotMatch(shipped.directory, / Dev$/u);
  assert.deepEqual(shipped.saves, []);
});
