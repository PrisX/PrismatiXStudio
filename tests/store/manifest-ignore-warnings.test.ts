// prismatix.json `ignoreWarnings` (the author's list of warning codes the CLI
// and SDK stay quiet about) is author-only data the Studio does not edit: any
// manifest write the Studio makes keeps it as it was.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {manifestPath, setupHarness, useProject} from "../support/project-harness.ts";
import {patchManifest, patchSetting} from "../../src/lib/project-settings/manifest.ts";

const h = setupHarness();

/** Runs a store write to the end on the virtual clock. */
async function settled(write: Promise<unknown>) {
  await h.clock.advance(2000);
  await write;
}

const written = () => JSON.parse(h.bridge.writes.filter((write) => write.path === manifestPath).at(-1)!.text) as Record<string, unknown>;

test("manifest writes keep ignoreWarnings as the author wrote it", async () => {
  const ignoreWarnings = ["PXBUILD1140", "PXBUILD1141"];
  h.project({}, {name: "Test Game", defaultLocale: "en", ignoreWarnings, settings: {}});
  await h.open();
  assert.deepEqual(useProject.getState().manifest?.ignoreWarnings, ignoreWarnings);

  await settled(patchManifest(["name"], "Renamed"));
  assert.deepEqual(written().ignoreWarnings, ignoreWarnings);
  assert.equal(written().name, "Renamed");

  await settled(patchSetting("player.textSpeed", 40));
  assert.deepEqual(written().ignoreWarnings, ignoreWarnings);

  await settled(useProject.getState().updateManifest((manifest) => ({...manifest, supportedLocales: ["en", "zh-TW"]})));
  assert.deepEqual(written().ignoreWarnings, ignoreWarnings);
  // Where the author put it.
  assert.deepEqual(Object.keys(written()).slice(0, 3), ["name", "defaultLocale", "ignoreWarnings"]);
});
