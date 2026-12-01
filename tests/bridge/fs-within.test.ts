// fs.within (bridge/methods.ts) says whether a path is inside a folder both as
// written and on disk: the documentation reader asks it before following a
// link, so a junction or symbolic link inside a project cannot lead a README
// to files elsewhere.
// Run: pnpm test

import assert from "node:assert/strict";
import {mkdir, mkdtemp, rm, symlink, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {methods} from "../../bridge/methods.ts";

const within = (file: string, root: string) =>
  (methods["fs.within"] as (params: object, context: object) => Promise<{inside: boolean; real?: string}>)({path: file, root}, {emit: () => {}});

test("a file reached through a junction to another folder is outside", async () => {
  const parent = await mkdtemp(path.join(tmpdir(), "studio-within-"));
  try {
    const root = path.join(parent, "project");
    const outside = path.join(parent, "elsewhere");
    await mkdir(path.join(root, "docs"), {recursive: true});
    await mkdir(outside);
    await writeFile(path.join(root, "docs", "guide.md"), "# Guide\n");
    await writeFile(path.join(outside, "secret.pdf"), "%PDF");
    // A junction on Windows (no rights needed), a symbolic link elsewhere.
    await symlink(outside, path.join(root, "linked"), process.platform === "win32" ? "junction" : "dir");

    assert.equal((await within(path.join(root, "docs", "guide.md"), root)).inside, true);
    assert.equal((await within(path.join(root, "linked", "secret.pdf"), root)).inside, false);
    assert.equal((await within(path.join(root, "docs", "missing.md"), root)).inside, false, "a path that does not exist");
    assert.equal((await within(path.join(outside, "secret.pdf"), root)).inside, false, "outside by name");
    assert.equal((await within(path.join(root, "..", "elsewhere", "secret.pdf"), root)).inside, false);
    assert.equal((await within(`${root}-other${path.sep}x.md`, root)).inside, false, "a sibling whose name starts the same");

    // A root that is itself reached through a link: real paths on both sides.
    const viaLink = path.join(parent, "project-link");
    await symlink(root, viaLink, process.platform === "win32" ? "junction" : "dir");
    assert.equal((await within(path.join(viaLink, "docs", "guide.md"), viaLink)).inside, true);
  } finally {
    await rm(parent, {recursive: true, force: true});
  }
});
