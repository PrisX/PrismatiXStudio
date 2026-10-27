// Atomic writes (bridge/atomic.ts): unique temporary names the watcher can
// recognise, and a rename retried while another program holds the file.
// Run: pnpm test

import assert from "node:assert/strict";
import {mkdtemp, readdir, readFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {isTemporaryPath, renameWithRetry, temporaryPathFor, writeAtomic} from "../../bridge/atomic.ts";

const busy = (code: string) => Object.assign(new Error(code), {code});

test("temporary names are unique, beside the target, and recognised as temporary", () => {
  const file = path.join("C:", "Projects", "game", "Story", "main.pxstory");
  const names = new Set(Array.from({length: 200}, () => temporaryPathFor(file)));
  assert.equal(names.size, 200);
  for (const name of names) {
    assert.equal(path.dirname(name), path.dirname(file));
    assert.ok(isTemporaryPath(name));
  }
  assert.ok(isTemporaryPath("C:/p/Story/main.pxstory.1234.1718000000000.tmp"), "the older spelling too");
  assert.ok(!isTemporaryPath("C:/p/Story/main.pxstory"));
  assert.ok(!isTemporaryPath("C:/p/notes.tmp"));
});

test("a rename refused with EPERM/EBUSY/EACCES is retried until it succeeds", async () => {
  const failures = ["EPERM", "EBUSY", "EACCES"];
  const waits: number[] = [];
  let calls = 0;
  await renameWithRetry("a", "b", {
    delays: [1, 2, 3, 4],
    rename: async () => {
      calls += 1;
      const code = failures.shift();
      if (code) throw busy(code);
    },
    sleep: async (ms) => void waits.push(ms),
  });
  assert.equal(calls, 4);
  assert.deepEqual(waits, [1, 2, 3]);
});

test("a rename gives up after the last retry, and never retries other errors", async () => {
  let calls = 0;
  await assert.rejects(renameWithRetry("a", "b", {delays: [1, 1], rename: async () => {
    calls += 1;
    throw busy("EBUSY");
  }, sleep: async () => undefined}), {code: "EBUSY"});
  assert.equal(calls, 3);

  calls = 0;
  await assert.rejects(renameWithRetry("a", "b", {delays: [1, 1], rename: async () => {
    calls += 1;
    throw busy("ENOENT");
  }, sleep: async () => undefined}), {code: "ENOENT"});
  assert.equal(calls, 1);
});

test("writeAtomic writes the file, retries a locked target and leaves no temporary file", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "studio-atomic-"));
  try {
    const file = path.join(directory, "My Name", "a&b.pxstory");
    let locked = 2;
    const {rename} = await import("node:fs/promises");
    await writeAtomic(file, "hello\n", {
      delays: [1, 1, 1],
      sleep: async () => undefined,
      rename: async (from, to) => {
        if (locked-- > 0) throw busy("EPERM");
        await rename(from, to);
      },
    });
    assert.equal(await readFile(file, "utf8"), "hello\n");
    assert.deepEqual(await readdir(path.dirname(file)), ["a&b.pxstory"]);

    // A rename that keeps failing leaves the old file and no temporary behind.
    await assert.rejects(writeAtomic(file, "lost\n", {delays: [1], sleep: async () => undefined, rename: async () => {
      throw busy("EBUSY");
    }}), {code: "EBUSY"});
    assert.equal(await readFile(file, "utf8"), "hello\n");
    assert.deepEqual(await readdir(path.dirname(file)), ["a&b.pxstory"]);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});
