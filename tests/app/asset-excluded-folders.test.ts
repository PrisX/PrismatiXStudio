// Which project folders the asset library and the unused-asset check skip
// (src/lib/assets/library.ts isExcludedRel): build output, installed
// packages, hidden folders, and the engine's packages the CLI keeps in the
// project (vendor/prismatix/, a Web Player from the engine's release), which
// are not the game's assets. Backups keep vendor/prismatix
// (tests/bridge/backup.test.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {isExcludedRel} from "@/lib/assets/library";

test("the engine's vendored packages, build output and hidden folders are not assets", () => {
  for (const rel of ["vendor/prismatix/prisx-prismatix-web-player-0.1.0-rc.2.tgz", "dist/web/index.html", "node_modules/x/y.png", ".prismatix/cache/a.png", "Assets/.hidden/b.png"])
    assert.equal(isExcludedRel(rel), true, rel);
  for (const rel of ["Assets/Backgrounds/street.jpg", "vendor/art/logo.png", "Vendor.png"])
    assert.equal(isExcludedRel(rel), false, rel);
});
