// Project backup and restore (bridge/backup.ts): one dated zip of the
// project's own files, never node_modules, caches, build output or anything
// behind a junction; restored into a new folder, "made here" only for a
// backup this machine's Studio wrote.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, truncate, unlink, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {backupEntries, backupFileName, markerName, readZipEntries, restoreBackup, safeEntryPath, writeBackup} from "../../bridge/backup.ts";

/** Large files go under H:/prismatix-wt/tmp when that exists (the work drive), else the system temp folder. */
const scratch = existsSync("H:/prismatix-wt/tmp") ? "H:/prismatix-wt/tmp" : tmpdir();

async function makeProject(parent: string) {
  const root = path.join(parent, "雨停之後");
  const outside = path.join(parent, "engine-elsewhere");
  await mkdir(path.join(root, "Story"), {recursive: true});
  await mkdir(path.join(root, "Assets", "背景"), {recursive: true});
  await mkdir(path.join(root, "node_modules", "@prismatix"), {recursive: true});
  await mkdir(path.join(root, ".prismatix", "cache"), {recursive: true});
  await mkdir(path.join(root, "dist", "game"), {recursive: true});
  await mkdir(outside, {recursive: true});
  await writeFile(path.join(root, "prismatix.json"), JSON.stringify({name: "雨停之後", id: "game-abc123"}));
  await writeFile(path.join(root, "Story", "main.pxstory"), "; @prismatix-ids\n@白音\n啊，你來了。\n".repeat(2000));
  await writeFile(path.join(root, "Assets", "背景", "街道 夜.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
  await writeFile(path.join(root, "node_modules", "@prismatix", "x.js"), "never");
  await writeFile(path.join(root, ".prismatix", "cache", "c.json"), "{}");
  await writeFile(path.join(root, "dist", "game", "game.exe"), "build");
  await writeFile(path.join(outside, "engine.js"), "outside the project");
  // A junction into another folder, as node_modules/@prismatix/* are into the engine.
  await symlink(outside, path.join(root, "linked-engine"), process.platform === "win32" ? "junction" : "dir");
  return {root, outside};
}

/** Removes a test folder: the junction first (unlinked, never followed), then the rest. */
async function cleanup(parent: string, root: string) {
  await unlink(path.join(root, "linked-engine")).catch(() => undefined);
  await rm(parent, {recursive: true, force: true});
}

test("a backup holds the project's own files and leaves out node_modules, caches, build output and junctions", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-backup-"));
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR = path.join(parent, "settings");
  const {root, outside} = await makeProject(parent);
  try {
    const {entries, skippedLinks} = await backupEntries(root);
    const names = entries.map((entry) => entry.name);
    assert.deepEqual(names.sort(), ["Assets/背景/街道 夜.png", "Story/main.pxstory", "prismatix.json"].sort());
    assert.deepEqual(skippedLinks, ["linked-engine"]);

    const result = await writeBackup({root, folder: path.join(parent, "Backups"), project: "雨停之後", now: new Date(2026, 11, 1, 15, 30)});
    assert.match(result.path, /雨停之後 2026-12-01 1530\.zip$/u);
    const zipped = (await readZipEntries(result.path)).map((entry) => entry.name);
    assert.ok(zipped.includes(markerName));
    assert.ok(zipped.includes("Assets/背景/街道 夜.png"), "non-ASCII names survive as UTF-8");
    assert.ok(!zipped.some((name) => name.startsWith("node_modules") || name.startsWith(".prismatix/") || name.startsWith("dist/") || name.startsWith("linked-engine")));
    // The junction's target was never touched.
    assert.equal(await readFile(path.join(outside, "engine.js"), "utf8"), "outside the project");

    // A second backup in the same minute does not overwrite the first.
    const again = await writeBackup({root, folder: path.join(parent, "Backups"), project: "雨停之後", now: new Date(2026, 11, 1, 15, 30)});
    assert.notEqual(again.path, result.path);

    // Restored into a new folder (the original name is taken: " 2"), made here.
    const restored = await restoreBackup({zip: result.path, parent, name: "雨停之後"});
    assert.match(restored.root, /雨停之後 2$/u);
    assert.equal(restored.madeHere, true);
    assert.equal(restored.files, 3);
    assert.equal(await readFile(path.join(restored.root, "Story", "main.pxstory"), "utf8"), await readFile(path.join(root, "Story", "main.pxstory"), "utf8"));
    assert.deepEqual([...await readFile(path.join(restored.root, "Assets", "背景", "街道 夜.png"))], [0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    assert.ok(!existsSync(path.join(restored.root, markerName)), "the marker is not left in the project");
    assert.ok(!existsSync(path.join(restored.root, "node_modules")));
  } finally {
    await cleanup(parent, root);
  }
});

test("a backup made elsewhere restores as not made here", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-backup-"));
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR = path.join(parent, "settings-a");
  const {root} = await makeProject(parent);
  try {
    const result = await writeBackup({root, folder: path.join(parent, "Backups"), project: "雨停之後"});
    // Another machine: its Studio never wrote this backup's id.
    process.env.PRISMATIX_STUDIO_SETTINGS_DIR = path.join(parent, "settings-b");
    const restored = await restoreBackup({zip: result.path, parent: path.join(parent, "friend"), name: "friend copy"});
    assert.equal(restored.madeHere, false);
    assert.ok((await readdir(restored.root)).includes("prismatix.json"));
  } finally {
    await cleanup(parent, root);
  }
});

test("a 200 MB file streams through backup and restore intact", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-backup-big-"));
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR = path.join(parent, "settings");
  const root = path.join(parent, "big");
  try {
    await mkdir(path.join(root, "Assets", "影片"), {recursive: true});
    await writeFile(path.join(root, "prismatix.json"), "{}");
    const video = path.join(root, "Assets", "影片", "片頭.mp4");
    await writeFile(video, "");
    await truncate(video, 200 * 1024 * 1024);
    // A deflated file too (text), with content that is not all zeros.
    await writeFile(path.join(root, "notes.txt"), Array.from({length: 200_000}, (_, at) => `line ${at} 行`).join("\n"));
    const result = await writeBackup({root, folder: path.join(parent, "Backups"), project: "big"});
    const restored = await restoreBackup({zip: result.path, parent, name: "big"});
    assert.equal((await stat(path.join(restored.root, "Assets", "影片", "片頭.mp4"))).size, 200 * 1024 * 1024);
    assert.equal(await readFile(path.join(restored.root, "notes.txt"), "utf8"), await readFile(path.join(root, "notes.txt"), "utf8"));
  } finally {
    await rm(parent, {recursive: true, force: true});
  }
});

test("restore never writes outside its folder, and names are safe for the file system", () => {
  const destination = path.resolve(scratch, "restore-target");
  assert.equal(safeEntryPath(destination, "../evil.txt"), null);
  assert.equal(safeEntryPath(destination, "Story/../../evil.txt"), null);
  assert.equal(safeEntryPath(destination, "/etc/passwd"), null);
  assert.equal(safeEntryPath(destination, "C:/Windows/evil.dll"), null);
  assert.equal(safeEntryPath(destination, "Story/main.pxstory"), path.join(destination, "Story", "main.pxstory"));
  assert.equal(backupFileName("a/b:c?", new Date(2026, 0, 2, 3, 4)), "a b c 2026-01-02 0304.zip");
});
