// The rules behind saving open documents (src/lib/project/save-queue.ts):
// one save per document at a time with the newest text written last, retry
// timing, conflict decisions, and patching the file list for single changes.
// Plus the conflict dialog's line diff (src/lib/project/text-diff.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {test} from "node:test";
import {
  createSerialRunner, decideExternalChange, isTemporaryFile, listedPath, patchFileList, retryDelay, textHash, type ListedFile,
} from "../../src/lib/project/save-queue.ts";
import {diffStats, lineDiff} from "../../src/lib/project/text-diff.ts";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A fake disk whose writes take as long as the test says. */
function slowDisk() {
  const disk = new Map<string, string>();
  const pending: (() => void)[] = [];
  let active = 0;
  let maxActive = 0;
  return {
    disk,
    get maxActive() {
      return maxActive;
    },
    async write(path: string, text: string) {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise<void>((resolve) => pending.push(resolve));
      disk.set(path, text);
      active -= 1;
    },
    /** Lets the oldest write finish. */
    finishOne() {
      pending.shift()?.();
    },
    get waiting() {
      return pending.length;
    },
  };
}

test("saves of one document never overlap, and the newest text lands last", async () => {
  const fake = slowDisk();
  let text = "v1";
  const runner = createSerialRunner<string>(async (path) => fake.write(path, text));

  const first = runner.request("a.pxstory");
  await tick();
  assert.equal(fake.waiting, 1);
  assert.ok(runner.busy("a.pxstory"));

  // Typing continues while the slow write is in flight: two more saves are asked for.
  text = "v2";
  const second = runner.request("a.pxstory");
  text = "v3";
  const third = runner.request("a.pxstory");
  assert.strictEqual(second, third, "requests during a run share one follow-up");
  await tick();
  assert.equal(fake.waiting, 1, "the follow-up waits for the write in flight");

  fake.finishOne();
  await first;
  await tick();
  assert.equal(fake.disk.get("a.pxstory"), "v1");
  assert.equal(fake.waiting, 1, "then exactly one more write starts");

  fake.finishOne();
  await second;
  assert.equal(fake.disk.get("a.pxstory"), "v3", "with the newest text");
  assert.equal(fake.maxActive, 1);
  assert.ok(!runner.busy("a.pxstory"));
});

test("different documents save independently, and a failed run does not block the next", async () => {
  const fake = slowDisk();
  const runner = createSerialRunner<string>(async (path) => fake.write(path, path));
  const a = runner.request("a");
  const b = runner.request("b");
  await tick();
  assert.equal(fake.waiting, 2);
  fake.finishOne();
  fake.finishOne();
  await Promise.all([a, b]);

  let runs = 0;
  const flaky = createSerialRunner<string>(async () => {
    await tick();
    if (++runs === 1) throw new Error("EBUSY");
  });
  const failing = flaky.request("x");
  const after = flaky.request("x");
  await assert.rejects(failing, /EBUSY/u);
  await after;
  assert.equal(runs, 2);
});

test("failed saves are retried sooner at first, then every 30 s", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 50].map(retryDelay), [1000, 2000, 5000, 10_000, 30_000, 30_000, 30_000]);
  assert.equal(retryDelay(0), 1000);
});

test("a change on disk is ignored, taken in, or a conflict", () => {
  // Our own write coming back.
  assert.equal(decideExternalChange({text: "b", saved: "a"}, "a"), "ignore");
  assert.equal(decideExternalChange({text: "c", saved: "a"}, "b", "b"), "ignore", "the save in flight, before its reply");
  // The disk caught up with the editor.
  assert.equal(decideExternalChange({text: "b", saved: "a"}, "b"), "mark-saved");
  // No unsaved edits: take the outside edit.
  assert.equal(decideExternalChange({text: "a", saved: "a"}, "git pull"), "reload");
  // Unsaved edits and an outside edit: never overwrite either.
  assert.equal(decideExternalChange({text: "mine", saved: "a"}, "VS Code"), "conflict");
});

test("text hashes match the bridge's (SHA-256 of UTF-8)", async () => {
  for (const text of ["", "Hello.\n", "雪が降る。\r\n[bg forest]\n", "\uFEFFBOM", "😀"]) {
    assert.equal(await textHash(text), createHash("sha256").update(text, "utf8").digest("hex"));
  }
});

test("temporary files of atomic writes are recognised", () => {
  assert.ok(isTemporaryFile("C:/game/Story/.main.pxstory.a1b2c3d4e5f6.pxtmp"));
  assert.ok(isTemporaryFile("C:/game/Story/main.pxstory.1234.1718000000000.tmp"));
  assert.ok(!isTemporaryFile("C:/game/Story/main.pxstory"));
});

const root = "C:/game";
const entry = (path: string, kind: "file" | "directory" = "file", size = 1, mtime = 1): ListedFile =>
  ({path: `${root}/${path}`, name: path.split("/").pop()!, kind, size, mtime});

test("the listing rules match the bridge's", () => {
  assert.ok(listedPath(root, `${root}/Story/main.pxstory`));
  assert.ok(listedPath(root, `${root}/.prismatix-studio/layout.json`));
  assert.ok(listedPath(root, `${root}/Extensions/a/dist/studio.js`), "only the root dist/ is skipped");
  assert.ok(!listedPath(root, `${root}/dist/game.exe`));
  assert.ok(!listedPath(root, `${root}/.git/HEAD`));
  assert.ok(!listedPath(root, `${root}/node_modules/x/index.js`));
  assert.ok(!listedPath(root, `${root}/.prismatix-studio/trash/2026/a.pxstory`));
  assert.ok(!listedPath(root, `${root}/Story/.main.pxstory.abc.pxtmp`));
  assert.ok(!listedPath(root, `${root}/.gitignore`), "hidden files are not listed");
  assert.ok(!listedPath(root, "C:/other/a.png"));
});

test("single-file changes patch the file list instead of listing the project", () => {
  const files = [entry("Story", "directory"), entry("Story/main.pxstory"), entry("Assets", "directory"), entry("Assets/bg.png")];

  assert.strictEqual(patchFileList(files, root, [{path: `${root}/Story/main.pxstory`, entry: entry("Story/main.pxstory")}]), files, "nothing changed");

  const edited = patchFileList(files, root, [{path: `${root}/Story/main.pxstory`, entry: entry("Story/main.pxstory", "file", 9, 2)}])!;
  assert.equal(edited.length, 4);
  assert.equal(edited[1]!.size, 9);
  assert.strictEqual(edited[0], files[0], "untouched entries keep their identity");

  const added = patchFileList(files, root, [{path: `${root}/Story/new.pxstory`, entry: entry("Story/new.pxstory")}])!;
  assert.ok(added.some((file) => file.path === `${root}/Story/new.pxstory`));

  const removed = patchFileList(files, root, [{path: `${root}/Assets`, entry: null}])!;
  assert.deepEqual(removed.map((file) => file.path), [`${root}/Story`, `${root}/Story/main.pxstory`], "a removed folder takes its files");

  assert.strictEqual(patchFileList(files, root, [{path: `${root}/Story/.main.pxstory.abc.pxtmp`, entry: entry("Story/.main.pxstory.abc.pxtmp")}]), files,
    "temporary files never enter the list");

  // Cases a patch cannot cover: the project is listed again.
  assert.equal(patchFileList(files, root, [{path: `${root}/Audio`, entry: entry("Audio", "directory")}]), null, "a new folder");
  assert.equal(patchFileList(files, root, [{path: `${root}/Audio/bgm.ogg`, entry: entry("Audio/bgm.ogg")}]), null, "a file in an unknown folder");
});

test("the line diff shows what each side changed, in order", () => {
  const lines = lineDiff("a\nb\nc\nd\n", "a\nB\nc\nd\ne\n");
  assert.deepEqual(lines.map((line) => `${line.kind[0]}${line.text}`), ["sa", "rb", "aB", "sc", "sd", "ae", "s"]);
  assert.deepEqual(diffStats(lines), {added: 2, removed: 1});
  assert.deepEqual(diffStats(lineDiff("same\r\n", "same\n")), {added: 0, removed: 0}, "line endings are not differences");
  assert.deepEqual(diffStats(lineDiff("", "x")), {added: 1, removed: 1});
  const big = Array.from({length: 3000}, (_, index) => `line ${index}`);
  const bigDiff = lineDiff(big.join("\n"), [...big.slice(0, 1500), "inserted", ...big.slice(1500)].join("\n"));
  assert.deepEqual(diffStats(bigDiff), {added: 1, removed: 0});
});
