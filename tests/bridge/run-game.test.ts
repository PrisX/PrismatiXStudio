// Ship's "Run game" (bridge/methods-ship.ts ship.runGame) starts the published
// game; the installed-app test found it showing the program in Explorer
// instead (shell.open shows any program in its folder, on purpose). Here: the
// program of a PrismatiX distribution is found from the program or its folder
// on each system, a macOS app starts through `open`, and the method refuses an
// untrusted project and anything that is not a published game.
// Run: pnpm test

import {settingsDir, trustProject} from "../support/bridge-settings.ts";
import assert from "node:assert/strict";
import {chmod, mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, test} from "node:test";
import {gameInvocation, methods, publishedPlayer} from "../../bridge/methods-ship.ts";

void settingsDir;
const roots: string[] = [];
after(async () => {
  for (const root of roots) await rm(root, {recursive: true, force: true});
});

async function distribution(files: string[], dataRoot = "") {
  const root = await mkdtemp(path.join(tmpdir(), "studio-run-game-"));
  roots.push(root);
  const folder = path.join(root, "dist", "windows-x64");
  await mkdir(path.join(folder, dataRoot, "Package"), {recursive: true});
  await writeFile(path.join(folder, dataRoot, "Package", "manifest.json"), "{}");
  for (const file of files) {
    if (file.endsWith("/")) await mkdir(path.join(folder, file), {recursive: true});
    else await writeFile(path.join(folder, file), "");
  }
  return {root, folder};
}

test("Windows: the game's own program is found from its folder, and the one named is kept", async () => {
  const {folder} = await distribution(["PrismatiXPlayer.exe", "雨停之後.exe", "PrismatiXPlayerQA.exe", "SDL3.dll"], "Engine");
  assert.deepEqual(await publishedPlayer(folder, "win32"), {folder, program: path.join(folder, "雨停之後.exe")});
  assert.deepEqual(await publishedPlayer(path.join(folder, "PrismatiXPlayer.exe"), "win32"), {folder, program: path.join(folder, "PrismatiXPlayer.exe")});
  const player = (await publishedPlayer(path.join(folder, "雨停之後.exe"), "win32"))!;
  assert.deepEqual(gameInvocation(player, "win32"), {command: player.program, args: [], cwd: folder});
});

test("macOS: the app bundle starts through open", async () => {
  const {folder} = await distribution(["Rain.app/Contents/Resources/"]);
  const player = await publishedPlayer(folder, "darwin");
  assert.equal(player?.program, path.join(folder, "Rain.app"));
  assert.deepEqual(gameInvocation(player!, "darwin"), {command: "open", args: ["-n", path.join(folder, "Rain.app")], cwd: folder});
});

test("Linux: the executable at the top of the distribution", {skip: process.platform === "win32" && "file modes are not kept on Windows"}, async () => {
  const {folder} = await distribution(["rain", "libSDL3.so", "README.txt"]);
  await chmod(path.join(folder, "rain"), 0o755);
  await chmod(path.join(folder, "libSDL3.so"), 0o755);
  assert.equal((await publishedPlayer(folder, "linux"))?.program, path.join(folder, "rain"));
});

test("a folder that is not a published game has no Player", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-run-game-"));
  roots.push(root);
  await writeFile(path.join(root, "tool.exe"), "");
  assert.equal(await publishedPlayer(path.join(root, "tool.exe"), "win32"), null);
  assert.equal(await publishedPlayer(path.join(root, "missing.exe"), "win32"), null);
});

const runGame = (params: object) => (methods["ship.runGame"] as (params: object, context: object) => Promise<unknown>)(params, {});

test("Run game refuses an untrusted project and anything but a published game", async () => {
  const {root, folder} = await distribution(["Game.exe"]);
  await assert.rejects(runGame({path: path.join(folder, "Game.exe"), projectRoot: root}), {code: "untrusted"});
  trustProject(root);
  const other = await mkdtemp(path.join(tmpdir(), "studio-run-game-"));
  roots.push(other);
  await writeFile(path.join(other, "tool.exe"), "");
  await assert.rejects(runGame({path: path.join(other, "tool.exe"), projectRoot: root}), {code: "not-a-game"});
});
