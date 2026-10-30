// fs.list (bridge/list.ts): concurrent stats and folder walks that give
// exactly what the one-at-a-time walk gave, in the same order.
// Run: pnpm test

import assert from "node:assert/strict";
import {mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, before, test} from "node:test";
import {listDirectory, type ListEntry} from "../../bridge/list.ts";
import {isTemporaryPath} from "../../bridge/atomic.ts";
import {ignoredNames, skippedAtRoot} from "../../bridge/watch-feed.ts";

let root = "";

/** The walk as the bridge did it before: one stat after another, depth first. */
function sequential(directory: string, recursive: boolean, depth: number, includeHidden: boolean): ListEntry[] {
  const result: ListEntry[] = [];
  const walk = (folder: string, level: number) => {
    let entries;
    try {
      entries = readdirSync(folder, {withFileTypes: true});
    } catch {
      return;
    }
    for (const entry of entries) {
      if (ignoredNames.has(entry.name) || isTemporaryPath(entry.name)) continue;
      if (!includeHidden && entry.name.startsWith(".") && entry.name !== ".prismatix-studio") continue;
      if (level === 0 && entry.isDirectory() && skippedAtRoot.has(entry.name)) continue;
      if (entry.name === "trash" && path.basename(folder) === ".prismatix-studio") continue;
      const full = path.join(folder, entry.name);
      const info = statSync(full);
      const kind = entry.isDirectory() ? "directory" : "file";
      result.push({path: full.replaceAll("\\", "/"), name: entry.name, kind, size: info.size, mtime: info.mtimeMs});
      if (kind === "directory" && recursive && level < depth) walk(full, level + 1);
    }
  };
  walk(directory, 0);
  return result;
}

before(() => {
  root = mkdtempSync(path.join(process.env.TEMP ?? tmpdir(), "px-list-"));
  const file = (relative: string, text = "x") => {
    mkdirSync(path.dirname(path.join(root, relative)), {recursive: true});
    writeFileSync(path.join(root, relative), text);
  };
  file("prismatix.json", "{}");
  for (let scene = 0; scene < 40; scene += 1) file(`Story/zh-TW/s${scene}.pxstory`, "line\n".repeat(scene + 1));
  for (let set = 0; set < 6; set += 1) for (let image = 0; image < 30; image += 1) file(`Assets/gen/set-${set}/img-${image}.png`, "p".repeat(image));
  file("Assets/deep/a/b/c/d/e.txt");
  file(".git/HEAD");
  file(".hidden/notes.txt");
  file(".prismatix/studio-preview/out.json");
  file(".prismatix-studio/flow.json");
  file(".prismatix-studio/trash/2026/old.pxstory");
  file("node_modules/pkg/index.js");
  file("Story/zh-TW/s1.pxstory.1234.abcd.tmp");
  for (const name of skippedAtRoot) file(`${name}/built.txt`);
  utimesSync(path.join(root, "Story/zh-TW/s3.pxstory"), new Date(1_600_000_000_000), new Date(1_600_000_000_000));
});

after(() => rmSync(root, {recursive: true, force: true}));

test("a recursive listing is the sequential walk's, entry for entry and in order", async () => {
  const expected = sequential(root, true, 32, false);
  assert.ok(expected.length > 220);
  assert.deepEqual(await listDirectory(root, true, 32, false), expected);
  // However many run at once.
  assert.deepEqual(await listDirectory(root, true, 32, false, 1), expected);
  assert.deepEqual(await listDirectory(root, true, 32, false, 3), expected);
});

test("hidden files, the trash, tool folders and temporary files are left out as before", async () => {
  const listed = (await listDirectory(root, true, 32, false)).map((entry) => entry.path.slice(root.length + 1));
  assert.ok(listed.includes(".prismatix-studio/flow.json"), "the Studio's own folder is listed");
  for (const left of [".git", ".hidden", ".prismatix", "node_modules", ".prismatix-studio/trash", "Story/zh-TW/s1.pxstory.1234.abcd.tmp", ...skippedAtRoot]) {
    assert.ok(!listed.some((item) => item === left || item.startsWith(`${left}/`)), left);
  }
  const hidden = (await listDirectory(root, true, 32, true)).map((entry) => entry.path.slice(root.length + 1));
  assert.deepEqual(hidden, sequential(root, true, 32, true).map((entry) => entry.path.slice(root.length + 1)));
  assert.ok(hidden.includes(".hidden/notes.txt"));
});

test("depth and a flat listing are honoured, sizes and times are the files' own", async () => {
  assert.deepEqual(await listDirectory(root, false, 32, false), sequential(root, false, 32, false));
  assert.deepEqual(await listDirectory(root, true, 2, false), sequential(root, true, 2, false));
  const s3 = (await listDirectory(root, true, 32, false)).find((entry) => entry.path.endsWith("/s3.pxstory"))!;
  assert.equal(s3.size, 20);
  assert.equal(s3.mtime, 1_600_000_000_000);
});

test("a folder that cannot be read lists as empty", async () => {
  assert.deepEqual(await listDirectory(path.join(root, "nowhere"), true, 32, false), []);
  assert.deepEqual(readdirSync(root).length > 0, true);
});
