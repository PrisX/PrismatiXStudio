// The bridge lets `prismatix import renpy|kag` run without a trusted project
// only into a folder its own `create` just made (review finding 15): never
// into an existing project, wherever the request says to write.
// Run: pnpm test

import assert from "node:assert/strict";
import {mkdir, mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {importAllowed, noteCreate, resetImportGuard} from "../../bridge/import-guard.ts";

test("an import goes only into the folder create just made", async () => {
  const location = await mkdtemp(path.join(tmpdir(), "studio-import-guard-"));
  try {
    resetImportGuard();
    const existing = path.join(location, "existing-game");
    await mkdir(existing);
    // Into an existing project, with no create: refused, whatever the format or spelling of the path.
    assert.equal(importAllowed(["import", "renpy", "C:/src", existing, "--json"], location), false);
    assert.equal(importAllowed(["import", "kag", "C:/src", "existing-game"], location), false);
    // create on an existing folder does not open it for imports.
    noteCreate(["create", "existing-game", "--name", "x"], location);
    assert.equal(importAllowed(["import", "renpy", "C:/src", existing], location), false);
    // create of a new folder: the import into it (absolute or relative, any case) may run.
    noteCreate(["create", "imported", "--name", "x"], location, 1000);
    const made = path.join(location, "imported");
    assert.equal(importAllowed(["import", "renpy", "C:/src", made, "--json"], location, 2000), true);
    assert.equal(importAllowed(["import", "kag", "C:/src", "IMPORTED"], location, 2000), true);
    // Another command, another format, a stale create: refused.
    assert.equal(importAllowed(["import", "artemis", "C:/src", made], location, 2000), false);
    assert.equal(importAllowed(["build", "renpy", "C:/src", made], location, 2000), false);
    assert.equal(importAllowed(["import", "renpy", "C:/src", made], location, 1000 + 31 * 60_000), false);
  } finally {
    resetImportGuard();
    await rm(location, {recursive: true, force: true});
  }
});
