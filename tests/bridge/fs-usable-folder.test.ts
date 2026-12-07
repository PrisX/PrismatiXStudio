// fs.usableFolder (bridge/methods.ts): whether New project may offer a
// remembered folder (src/lib/project/location.ts). It must be there, be a
// folder and take a new one; the probe it makes leaves nothing behind.
// Run: pnpm test

import assert from "node:assert/strict";
import {mkdtemp, readdir, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {methods} from "../../bridge/methods.ts";

const usable = (folder: string) =>
  (methods["fs.usableFolder"] as (params: object, context: object) => Promise<boolean>)({path: folder}, {emit: () => {}});

test("a folder that is there and writable is usable; a deleted folder or a file is not", async () => {
  const parent = await mkdtemp(path.join(tmpdir(), "studio-usable-"));
  try {
    assert.equal(await usable(parent), true);
    assert.deepEqual(await readdir(parent), [], "the probe is gone");
    assert.equal(await usable(path.join(parent, "deleted-scratch")), false);
    const file = path.join(parent, "notes.txt");
    await writeFile(file, "x");
    assert.equal(await usable(file), false);
    await assert.rejects(usable("relative/folder"), /absolute/u);
  } finally {
    await rm(parent, {recursive: true, force: true});
  }
});
