// Project backup and restore (bridge/backup.ts): one dated zip of the
// project's own files, never node_modules, caches, build output or anything
// behind a junction; a copy to share without keys or history; restored into
// a new folder, trusted again only when this Studio wrote that exact zip of
// a trusted project; every hostile or broken zip refused before anything is
// written, and every failure answered (never a hang) with nothing left half-made.
// Run: pnpm test

import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {appendFile, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, truncate, unlink, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {
  backupEntries, backupFileName, backupRecords, guessNameEncoding, keyLike, markerName, planRestore, readZipEntries, restoreBackup, safeEntryPath, unsafeSegment, writeBackup,
} from "../../bridge/backup.ts";
import {projectIdentity} from "../../bridge/trust.ts";
import {craft, type CraftEntry} from "./zipcraft.ts";

/** Large files go under H:/prismatix-wt/tmp when that exists (the work drive), else the system temp folder. */
const scratch = existsSync("H:/prismatix-wt/tmp") ? "H:/prismatix-wt/tmp" : tmpdir();

async function makeProject(parent: string) {
  const root = path.join(parent, "雨停之後");
  const outside = path.join(parent, "engine-elsewhere");
  await mkdir(path.join(root, "Story"), {recursive: true});
  await mkdir(path.join(root, "Assets", "背景"), {recursive: true});
  await mkdir(path.join(root, "node_modules", "@prisx"), {recursive: true});
  await mkdir(path.join(root, ".prismatix", "cache"), {recursive: true});
  await mkdir(path.join(root, "dist", "game"), {recursive: true});
  await mkdir(outside, {recursive: true});
  await writeFile(path.join(root, "prismatix.json"), JSON.stringify({name: "雨停之後", id: "game-abc123"}));
  await writeFile(path.join(root, "Story", "main.pxstory"), "; @prismatix-ids\n@白音\n啊，你來了。\n".repeat(2000));
  await writeFile(path.join(root, "Assets", "背景", "街道 夜.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
  await writeFile(path.join(root, "node_modules", "@prisx", "x.js"), "never");
  await writeFile(path.join(root, ".prismatix", "cache", "c.json"), "{}");
  await writeFile(path.join(root, "dist", "game", "game.exe"), "build");
  await writeFile(path.join(outside, "engine.js"), "outside the project");
  // A junction into another folder, as node_modules/@prisx/prismatix-* are into the engine.
  await symlink(outside, path.join(root, "linked-engine"), process.platform === "win32" ? "junction" : "dir");
  return {root, outside};
}

/** Removes a test folder: the junction first (unlinked, never followed), then the rest. */
async function cleanup(parent: string, root?: string) {
  if (root) await unlink(path.join(root, "linked-engine")).catch(() => undefined);
  await rm(parent, {recursive: true, force: true, maxRetries: 3});
}

/** Marks `root` trusted in the settings the bridge reads (as the Studio's trust question does). */
async function trust(root: string, engine: "project" | "bundled") {
  const identity = (await projectIdentity(root))!;
  const settings = path.join(process.env.PRISMATIX_STUDIO_SETTINGS_DIR!, "settings.json");
  await mkdir(path.dirname(settings), {recursive: true});
  await writeFile(settings, JSON.stringify({projectTrust: [{root, realRoot: identity.realRoot, id: identity.id, engine, at: Date.now()}]}));
}

async function rejects(run: Promise<unknown>, code: string): Promise<Record<string, unknown>> {
  try {
    await run;
  } catch (error) {
    assert.equal((error as {code?: string}).code, code, (error as Error).message);
    return (error as {data?: Record<string, unknown>}).data ?? {};
  }
  assert.fail(`expected ${code}`);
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

    const result = await writeBackup({root, folder: path.join(parent, "Backups"), project: "雨停之後", now: new Date(2026, 11, 1, 15, 30, 45)});
    assert.match(result.path, /雨停之後 2026-12-01 1530\.zip$/u);
    assert.equal(result.incomplete, false);
    const zipped = (await readZipEntries(result.path)).map((entry) => entry.name);
    assert.ok(zipped.includes(markerName));
    assert.ok(zipped.includes("Assets/背景/街道 夜.png"), "non-ASCII names survive as UTF-8");
    assert.ok(!zipped.some((name) => name.startsWith("node_modules") || name.startsWith(".prismatix/") || name.startsWith("dist/") || name.startsWith("linked-engine")));
    // The junction's target was never touched.
    assert.equal(await readFile(path.join(outside, "engine.js"), "utf8"), "outside the project");

    // A second and third backup in the same minute keep the time, with seconds, then a number.
    const again = await writeBackup({root, folder: path.join(parent, "Backups"), project: "雨停之後", now: new Date(2026, 11, 1, 15, 30, 45)});
    assert.match(again.path, /雨停之後 2026-12-01 153045\.zip$/u);
    const third = await writeBackup({root, folder: path.join(parent, "Backups"), project: "雨停之後", now: new Date(2026, 11, 1, 15, 30, 45)});
    assert.match(third.path, /雨停之後 2026-12-01 153045 2\.zip$/u);

    // Restored into a new folder (the original name is taken: " 2").
    const restored = await restoreBackup({zip: result.path, parent, name: "雨停之後"});
    assert.match(restored.root, /雨停之後 2$/u);
    assert.equal(restored.files, 3);
    assert.equal(await readFile(path.join(restored.root, "Story", "main.pxstory"), "utf8"), await readFile(path.join(root, "Story", "main.pxstory"), "utf8"));
    assert.deepEqual([...await readFile(path.join(restored.root, "Assets", "背景", "街道 夜.png"))], [0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    assert.ok(!existsSync(path.join(restored.root, markerName)), "the marker is not left in the project");
    assert.ok(!existsSync(path.join(restored.root, "node_modules")));
  } finally {
    await cleanup(parent, root);
  }
});

// Trust (finding 1) --------------------------------------------------------------------------

test("a backup of an untrusted project restores untrusted", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-backup-"));
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR = path.join(parent, "settings");
  const {root} = await makeProject(parent);
  try {
    const result = await writeBackup({root, folder: path.join(parent, "Backups"), project: "雨停之後"});
    const [record] = await backupRecords();
    assert.equal(record?.trusted, false, "the record says the source was not trusted");
    const restored = await restoreBackup({zip: result.path, parent: path.join(parent, "back"), name: "copy"});
    assert.equal(restored.trust, null);
  } finally {
    await cleanup(parent, root);
  }
});

test("a backup of a trusted project restores trusted, with the engine it was trusted with, only while the zip is unchanged", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-backup-"));
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR = path.join(parent, "settings");
  const {root} = await makeProject(parent);
  try {
    await trust(root, "project");
    const result = await writeBackup({root, folder: path.join(parent, "Backups"), project: "雨停之後"});
    const records = await backupRecords();
    assert.equal(records.length, 1);
    assert.match(records[0]!.sha256, /^[0-9a-f]{64}$/u);
    assert.equal(records[0]!.trusted, true);
    assert.equal(records[0]!.engine, "project");
    // The record lives in the Studio's settings folder, never in the zip.
    const zipText = (await readFile(result.path)).toString("latin1");
    assert.ok(!zipText.includes(records[0]!.sha256));

    const restored = await restoreBackup({zip: result.path, parent: path.join(parent, "back"), name: "copy"});
    assert.deepEqual(restored.trust, {engine: "project"}, "hash match: trusted again, engine choice kept");

    // A shared-and-modified copy that keeps the marker (and its id): one more byte at the end changes the hash.
    const modified = path.join(parent, "modified.zip");
    await writeFile(modified, await readFile(result.path));
    await appendFile(modified, Buffer.from([0]));
    const laundered = await restoreBackup({zip: modified, parent: path.join(parent, "back2"), name: "copy"});
    assert.equal(laundered.trust, null, "a modified zip with the id kept is not trusted");

    // The record file gone (another machine, settings reset): untrusted.
    await rm(path.join(process.env.PRISMATIX_STUDIO_SETTINGS_DIR, "backups.json"));
    const elsewhere = await restoreBackup({zip: result.path, parent: path.join(parent, "back3"), name: "copy"});
    assert.equal(elsewhere.trust, null);

    // An older record file that kept only ids grants nothing either.
    await writeFile(path.join(process.env.PRISMATIX_STUDIO_SETTINGS_DIR, "backups.json"), JSON.stringify({ids: ["anything"]}));
    assert.equal((await restoreBackup({zip: result.path, parent: path.join(parent, "back4"), name: "copy"})).trust, null);
  } finally {
    await cleanup(parent, root);
  }
});

test("a copy to share never restores trusted", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-backup-"));
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR = path.join(parent, "settings");
  const {root} = await makeProject(parent);
  try {
    await trust(root, "bundled");
    const result = await writeBackup({root, folder: path.join(parent, "Backups"), project: "雨停之後", kind: "share", fileLabel: "雨停之後 分享用"});
    assert.match(result.path, /雨停之後 分享用 \d{4}-\d{2}-\d{2} \d{4}\.zip$/u);
    assert.equal((await backupRecords()).length, 0, "no record of a shared copy");
    assert.equal((await restoreBackup({zip: result.path, parent: path.join(parent, "back"), name: "copy"})).trust, null);
  } finally {
    await cleanup(parent, root);
  }
});

// What goes in (findings 8, 9, 18) -----------------------------------------------------------

async function addEverything(root: string) {
  await mkdir(path.join(root, ".git", "objects"), {recursive: true});
  await writeFile(path.join(root, ".git", "HEAD"), "ref: refs/heads/main");
  await writeFile(path.join(root, ".env"), "STORE_PASSWORD=x");
  await writeFile(path.join(root, ".env.local"), "KEY_PASSWORD=y");
  await mkdir(path.join(root, "keys"), {recursive: true});
  await writeFile(path.join(root, "keys", "release.pem"), "-----BEGIN PRIVATE KEY-----");
  await writeFile(path.join(root, "keys", "upload.jks"), "keystore");
  await writeFile(path.join(root, "keys", "android.cer.bin"), "named by the manifest");
  await writeFile(path.join(root, "prismatix.json"), JSON.stringify({name: "雨停之後", targets: {android: {keystore: {path: "keys/android.cer.bin", alias: "upload"}}}}));
  await writeFile(path.join(root, "Thumbs.db"), "junk");
  await writeFile(path.join(root, "Assets", "desktop.ini"), "junk");
  await writeFile(path.join(root, "Assets", ".DS_Store"), "junk");
  await mkdir(path.join(root, ".prismatix-studio", "trash", "20261201"), {recursive: true});
  await writeFile(path.join(root, ".prismatix-studio", "trash", "20261201", "old.pxstory"), "deleted");
  await writeFile(path.join(root, ".prismatix-studio", "assets.json"), "{\"tags\":{}}");
  await writeFile(path.join(root, ".prismatix-studio", "flow.json"), "{}");
  await writeFile(path.join(root, ".prismatix-studio", "gameflow.json"), "{}");
  await writeFile(path.join(root, ".prismatix-studio", "session.json"), "{\"me\":1}");
  await mkdir(path.join(root, ".prismatix", "identity-backup-2026-12-01T00-00-00"), {recursive: true});
  await writeFile(path.join(root, ".prismatix", "identity-backup-2026-12-01T00-00-00", "main.pxids.json"), "{}");
}

test("a backup is complete for the author: keys, Studio state and identity copies in; OS junk, trash and .git (unless asked) out", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-backup-"));
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR = path.join(parent, "settings");
  const {root} = await makeProject(parent);
  try {
    await addEverything(root);
    const walk = await backupEntries(root, {kind: "full"});
    const names = walk.entries.map((entry) => entry.name).sort();
    assert.deepEqual(names, [
      ".env", ".env.local",
      ".prismatix-studio/assets.json", ".prismatix-studio/flow.json", ".prismatix-studio/gameflow.json", ".prismatix-studio/session.json",
      ".prismatix/identity-backup-2026-12-01T00-00-00/main.pxids.json",
      "Assets/背景/街道 夜.png", "Story/main.pxstory",
      "keys/android.cer.bin", "keys/release.pem", "keys/upload.jks", "prismatix.json",
    ].sort());
    assert.deepEqual(walk.secrets.sort(), [".env", ".env.local", "keys/android.cer.bin", "keys/release.pem", "keys/upload.jks"].sort());
    const withGit = await backupEntries(root, {kind: "full", includeGit: true});
    assert.ok(withGit.entries.some((entry) => entry.name === ".git/HEAD"));
  } finally {
    await cleanup(parent, root);
  }
});

test("a copy to share leaves out .git, keys, passwords, signing files and per-user Studio state, and says what", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-backup-"));
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR = path.join(parent, "settings");
  const {root} = await makeProject(parent);
  try {
    await addEverything(root);
    const result = await writeBackup({root, folder: path.join(parent, "Out"), project: "雨停之後", kind: "share", includeGit: true});
    const zipped = (await readZipEntries(result.path)).map((entry) => entry.name).filter((name) => name !== markerName).sort();
    assert.deepEqual(zipped, [
      ".prismatix-studio/assets.json", ".prismatix-studio/flow.json", ".prismatix-studio/gameflow.json",
      "Assets/背景/街道 夜.png", "Story/main.pxstory", "prismatix.json",
    ].sort());
    assert.deepEqual(result.leftOut.sort(), [".env", ".env.local", ".git/", ".prismatix-studio/session.json", "keys/android.cer.bin", "keys/release.pem", "keys/upload.jks"].sort());
    assert.deepEqual(result.secrets, []);
  } finally {
    await cleanup(parent, root);
  }
});

test("a Web Player kept in the project (vendor/prismatix) goes into a backup and a copy to share, still named there", async () => {
  // `prismatix add web-player` keeps one from the engine's release in vendor/prismatix/ and names it relatively in package.json.
  const parent = await mkdtemp(path.join(scratch, "studio-backup-"));
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR = path.join(parent, "settings");
  const {root} = await makeProject(parent);
  try {
    const tarball = "vendor/prismatix/prisx-prismatix-web-player-0.1.0-rc.2.tgz";
    await mkdir(path.join(root, "vendor", "prismatix"), {recursive: true});
    await writeFile(path.join(root, ...tarball.split("/")), Buffer.from([0x1f, 0x8b, 8, 0]));
    const spec = `file:${tarball}`;
    await writeFile(path.join(root, "package.json"), JSON.stringify({name: "rain", private: true, devDependencies: {
      "@prisx/prismatix-cli": "file:C:/Users/Ann/AppData/Local/PrismatiX Studio/engine/packages/prisx-prismatix-cli-0.1.0-rc.2.tgz",
      "@prisx/prismatix-web-player": spec}}, null, 2));
    assert.ok((await backupEntries(root)).entries.some((entry) => entry.name === tarball));
    const shared = await writeBackup({root, folder: path.join(parent, "Out"), project: "雨停之後", kind: "share"});
    const zipped = await readZipEntries(shared.path);
    assert.ok(zipped.some((entry) => entry.name === tarball));
    const restored = await restoreBackup({zip: shared.path, parent, name: "shared"});
    const manifest = JSON.parse(await readFile(path.join(restored.root, "package.json"), "utf8")) as {devDependencies: Record<string, string>};
    assert.equal(manifest.devDependencies["@prisx/prismatix-web-player"], spec);
    assert.equal(manifest.devDependencies["@prisx/prismatix-cli"], "0.1.0-rc.2");
    assert.ok(existsSync(path.join(restored.root, ...tarball.split("/"))));
  } finally {
    await cleanup(parent, root);
  }
});

test("key-like names", () => {
  for (const name of [".env", ".env.production", "keys/a.pem", "b.KEY", "c.p12", "d.pfx", "e.jks", "f.keystore", "first-light-private-key.txt", "private_key"]) assert.ok(keyLike(name), name);
  for (const name of ["env.txt", "monkey.png", "keys/readme.md", "Story/main.pxstory", "keyboard.ogg"]) assert.ok(!keyLike(name), name);
});

test("the folder the backup goes to is left out by its real path, whatever its name", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-backup-"));
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR = path.join(parent, "settings");
  const {root} = await makeProject(parent);
  try {
    const inside = path.join(root, "..backups");
    const first = await writeBackup({root, folder: inside, project: "雨停之後", now: new Date(2026, 0, 1, 1, 1, 1)});
    const second = await writeBackup({root, folder: inside, project: "雨停之後", now: new Date(2026, 0, 1, 1, 2, 1)});
    const zipped = (await readZipEntries(second.path)).map((entry) => entry.name);
    assert.ok(!zipped.some((name) => name.startsWith("..backups")), "the earlier backup is not inside the next one");
    assert.ok(existsSync(first.path));
  } finally {
    await cleanup(parent, root);
  }
});

// Failures that used to hang (findings 2, 3, 10) -----------------------------------------------

test("a backup that cannot be written fails at once and leaves nothing", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-backup-"));
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR = path.join(parent, "settings");
  const {root} = await makeProject(parent);
  try {
    // The folder is a file.
    const file = path.join(parent, "not-a-folder");
    await writeFile(file, "x");
    await rejects(writeBackup({root, folder: file, project: "雨停之後"}), "cannot-write");
    // A folder inside a file.
    await rejects(writeBackup({root, folder: path.join(file, "Backups"), project: "雨停之後"}), "cannot-write");
    assert.deepEqual(await readdir(parent).then((items) => items.filter((item) => item.endsWith(".partial"))), []);
  } finally {
    await cleanup(parent, root);
  }
});

test("a file another program holds open is skipped and reported; the backup finishes, marked incomplete", {skip: process.platform !== "win32"}, async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-backup-"));
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR = path.join(parent, "settings");
  const {root} = await makeProject(parent);
  const locked = path.join(root, "Story", "locked.pxstory");
  await writeFile(locked, "busy");
  // Opened with no sharing, as an editor or a sync tool may do.
  const holder = spawn("powershell", ["-NoProfile", "-Command",
    `$f = [System.IO.File]::Open('${locked.replaceAll("'", "''")}', 'Open', 'Read', 'None'); 'ready'; Start-Sleep -Seconds 20; $f.Close()`]);
  try {
    await new Promise<void>((resolve, reject) => {
      holder.stdout.on("data", (chunk: Buffer) => chunk.toString().includes("ready") && resolve());
      holder.once("exit", () => reject(new Error("the holder ended early")));
    });
    const result = await writeBackup({root, folder: path.join(parent, "Backups"), project: "雨停之後"});
    assert.deepEqual(result.skipped.map((item) => item.name), ["Story/locked.pxstory"]);
    assert.equal(result.skipped[0]!.reason, "EBUSY");
    assert.equal(result.incomplete, true);
    assert.equal((await backupRecords())[0]?.incomplete, true, "the record says so too");
    const zipped = (await readZipEntries(result.path)).map((entry) => entry.name);
    assert.ok(zipped.includes("Story/main.pxstory") && !zipped.includes("Story/locked.pxstory"));
    const restored = await restoreBackup({zip: result.path, parent: path.join(parent, "back"), name: "copy"});
    assert.equal(restored.incomplete, true);
    assert.equal(restored.files, 3);
  } finally {
    holder.kill();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await cleanup(parent, root);
  }
});

test("Cancel stops a backup and a restore, and removes what they wrote", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-backup-cancel-"));
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR = path.join(parent, "settings");
  const root = path.join(parent, "big");
  try {
    await mkdir(path.join(root, "Assets"), {recursive: true});
    await writeFile(path.join(root, "prismatix.json"), "{}");
    for (let index = 0; index < 4; index += 1) {
      await writeFile(path.join(root, "Assets", `v${index}.txt`), Buffer.alloc(40 * 1024 * 1024, 65 + index));
    }
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 30);
    await rejects(writeBackup({root, folder: path.join(parent, "Backups"), project: "big", signal: stop.signal}), "cancelled");
    assert.deepEqual(await readdir(path.join(parent, "Backups")), [], "no zip and no partial left");

    const done = await writeBackup({root, folder: path.join(parent, "Backups"), project: "big"});
    const again = new AbortController();
    const restoring = restoreBackup({zip: done.path, parent: path.join(parent, "back"), name: "big", signal: again.signal});
    setTimeout(() => again.abort(), 60);
    const data = await rejects(restoring, "cancelled");
    assert.equal(data.removed ?? true, true);
    assert.deepEqual(existsSync(path.join(parent, "back")) ? await readdir(path.join(parent, "back")) : [], [], "the half-made folder is gone");
  } finally {
    await rm(parent, {recursive: true, force: true});
  }
});

// Hostile and broken zips (findings 2, 6, 7, 19) ------------------------------------------------

/** Restores a crafted zip; returns the refusal's data and checks nothing was left in `out`. */
async function refused(parent: string, label: string, entries: CraftEntry[], code: string) {
  const zip = path.join(parent, `${label}.zip`);
  craft(zip, entries);
  const out = path.join(parent, `${label}-out`);
  await mkdir(out, {recursive: true});
  const data = await rejects(restoreBackup({zip, parent: out, name: "proj"}), code);
  assert.deepEqual(await readdir(out), [], `${label}: nothing is left behind`);
  assert.ok(!existsSync(path.join(parent, "evil.txt")), `${label}: nothing escaped`);
  return data;
}

test("names no system can take are refused before anything is written", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-restore-"));
  const B = (text: string) => Buffer.from(text);
  try {
    for (const [label, name] of [
      ["dotdot", "../evil.txt"], ["nested", "a/../../evil.txt"], ["absolute", "/evil.txt"], ["drive", "C:/evil.txt"], ["drive-relative", "C:evil.txt"],
      ["dot-drive", "./H:/evil.txt"], ["mid-drive", "sub/H:evil.txt"], ["stream", "ab:stream"], ["stream2", "sub/x.txt:zone"],
      ["con", "CON"], ["nul", "NUL"], ["aux-ext", "aux.txt"], ["com1", "COM1"], ["conin", "CONIN$"], ["lpt-ext", "Story/lpt1.pxstory"],
      ["trailing-dot", "file."], ["trailing-space", "file "], ["dot-space-dot", ". ./x.txt"], ["dotdot-space", ".. /x.txt"],
      ["control", "a\u0001b.txt"], ["question", "what?.txt"], ["empty", ""],
    ] as const) {
      await refused(parent, label, [{name, data: B("x")}, {name: "Story/main.pxstory", data: B("ok")}], "unsafe-names");
    }
  } finally {
    await rm(parent, {recursive: true, force: true});
  }
});

test("duplicates and names that differ only by case or Unicode form are refused (they used to hang or silently keep one)", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-restore-"));
  const big = Buffer.alloc(200 * 1024, 7);
  try {
    await refused(parent, "dup-small", [{name: "x.txt", data: Buffer.from("first")}, {name: "x.txt", data: Buffer.from("second")}], "duplicate-names");
    await refused(parent, "dup-large", [{name: "x.bin", data: big}, {name: "x.bin", data: big}], "duplicate-names");
    const pairs = await refused(parent, "case", [{name: "Big.bin", data: big}, {name: "big.bin", data: big}], "names-collide");
    assert.deepEqual((pairs.pairs as string[][])[0], ["Big.bin", "big.bin"]);
    // が as one character and as か + combining mark (macOS writes the second).
    await refused(parent, "nfd", [{name: "が.txt", data: Buffer.from("a")}, {name: "か\u3099.txt", data: Buffer.from("b")}], "names-collide");
    await refused(parent, "file-folder", [{name: "f", data: Buffer.from("x")}, {name: "f/x", data: Buffer.from("y")}], "names-collide");
  } finally {
    await rm(parent, {recursive: true, force: true});
  }
});

test("sizes that cannot be true are refused: overlapping data, impossible ratios, more output than declared, no room", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-restore-"));
  try {
    // One 40 MB deflated block named by 25 entries (1 GB out of a few KB).
    await refused(parent, "overlap", [{name: "o0.bin", data: Buffer.alloc(40 * 1024 * 1024), deflate: true}, ...Array.from({length: 24}, (_, index) => ({name: `o${index + 1}.bin`, reuse: 0}))], "overlapping");
    // Declares 4 GB from a few KB.
    await refused(parent, "ratio", [{name: "bomb.bin", data: Buffer.alloc(1024 * 1024), deflate: true, declaredSize: 0xfffffff0}], "suspicious");
    // Declares 10 bytes and unpacks to 300 MB: stopped at byte 11, the folder removed.
    const zip = path.join(parent, "liar.zip");
    craft(zip, [{name: "ok.txt", data: Buffer.from("fine")}, {name: "liar.bin", data: Buffer.alloc(300 * 1024 * 1024), deflate: true, declaredSize: 10}]);
    const out = path.join(parent, "liar-out");
    const started = Date.now();
    const data = await rejects(restoreBackup({zip, parent: out, name: "proj"}), "suspicious");
    assert.ok(Date.now() - started < 5000, "stopped early, not after 300 MB");
    assert.equal(data.removed, true);
    assert.deepEqual(await readdir(out), []);
    // Not enough room on the disk: refused with how much is needed.
    const fits = path.join(parent, "fits.zip");
    craft(fits, [{name: "a.bin", data: Buffer.alloc(2 * 1024 * 1024, 1), deflate: true}]);
    const room = await rejects(planRestore(fits, {destinationParent: parent, freeBytes: 1024 * 1024}), "no-room");
    assert.ok(Number(room.needed) > 2 * 1024 * 1024);
    assert.equal(room.free, 1024 * 1024);
  } finally {
    await rm(parent, {recursive: true, force: true});
  }
});

test("a restore into a place that cannot be written fails at once", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-restore-"));
  try {
    const zip = path.join(parent, "ok.zip");
    craft(zip, [{name: "a.txt", data: Buffer.from("a")}]);
    const file = path.join(parent, "a-file");
    await writeFile(file, "x");
    await rejects(restoreBackup({zip, parent: file, name: "proj"}), "cannot-write");
    await rejects(restoreBackup({zip: path.join(parent, "missing.zip"), parent, name: "proj"}), "not-a-backup");
  } finally {
    await rm(parent, {recursive: true, force: true});
  }
});

test("names not flagged UTF-8: UTF-8, Shift-JIS and the unclear case", async () => {
  const parent = await mkdtemp(path.join(scratch, "studio-restore-"));
  try {
    const sjis = Buffer.from([0x83, 0x65, 0x83, 0x58, 0x83, 0x67, 0x2e, 0x74, 0x78, 0x74]); // テスト.txt
    const plain = path.join(parent, "utf8.zip");
    craft(plain, [{name: Buffer.from("背景/街道.png", "utf8"), utf8: false, data: Buffer.from("p")}]);
    const restored = await restoreBackup({zip: plain, parent: path.join(parent, "o1"), name: "proj"});
    assert.ok(existsSync(path.join(restored.root, "背景", "街道.png")), "valid UTF-8 without the flag is UTF-8");

    const japanese = path.join(parent, "ja.zip");
    craft(japanese, [{name: sjis, utf8: false, data: Buffer.from("sjis")}, {name: Buffer.from([0x82, 0xa0, 0x82, 0xa2, 0x2e, 0x74, 0x78, 0x74]), utf8: false, data: Buffer.from("x")}]);
    const fromJapan = await restoreBackup({zip: japanese, parent: path.join(parent, "o2"), name: "proj"});
    assert.ok(existsSync(path.join(fromJapan.root, "テスト.txt")));
    assert.ok(existsSync(path.join(fromJapan.root, "あい.txt")));

    // Only common ideographs that read as GBK and as Big5 alike: the author is asked, with a preview of each.
    const unclear = Buffer.from([0xb4, 0xba, 0xb0, 0xa1, 0x2e, 0x74, 0x78, 0x74]);
    assert.equal(guessNameEncoding([unclear]).encoding, null);
    const out = path.join(parent, "o3");
    craft(path.join(parent, "zh.zip"), [{name: unclear, utf8: false, data: Buffer.from("z")}]);
    const data = await rejects(restoreBackup({zip: path.join(parent, "zh.zip"), parent: out, name: "proj"}), "names-ambiguous");
    const choices = data.choices as {encoding: string; sample: string[]}[];
    assert.deepEqual(choices.map((choice) => choice.encoding).sort(), ["big5", "gbk"]);
    assert.ok(choices.every((choice) => choice.sample.length === 1));
    assert.ok(!existsSync(out), "nothing written before the choice");
    const chosen = await restoreBackup({zip: path.join(parent, "zh.zip"), parent: out, name: "proj", encoding: "big5"});
    assert.ok(existsSync(path.join(chosen.root, new TextDecoder("big5").decode(unclear))));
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
  assert.equal(safeEntryPath(destination, "./H:/x"), null);
  assert.equal(safeEntryPath(destination, "Story/main.pxstory"), path.join(destination, "Story", "main.pxstory"));
  assert.equal(safeEntryPath(destination, "./Story//main.pxstory"), path.join(destination, "Story", "main.pxstory"));
  for (const segment of ["CON", "con.txt", "NUL", "COM1", "COM¹", "LPT9.log", "CONIN$", "CONOUT$", "a:b", "x.", "x ", "a\u0000", "a\tb", "?"]) assert.ok(unsafeSegment(segment), segment);
  for (const segment of ["console.txt", "CONTENT", "nullable", "雨停之後", ".gitignore", "a b"]) assert.equal(unsafeSegment(segment), null, segment);
  assert.equal(backupFileName("a/b:c?", new Date(2026, 0, 2, 3, 4, 5)), "a b c 2026-01-02 0304.zip");
  assert.equal(backupFileName("a", new Date(2026, 0, 2, 3, 4, 5), 1), "a 2026-01-02 030405.zip");
  assert.equal(backupFileName("a", new Date(2026, 0, 2, 3, 4, 5), 3), "a 2026-01-02 030405 3.zip");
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
