// Where a new project goes by default (src/lib/project/location.ts): the last
// folder used, else PrismatiX in the Documents folder. Outside the desktop
// app (no system folder to ask) Documents is guessed under the home folder.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {defaultProjectLocation} from "../../src/lib/project/location.ts";
import {setPref} from "../../src/lib/prefs.ts";

test("without a remembered folder: Documents/PrismatiX", async () => {
  assert.equal(await defaultProjectLocation("C:/Users/Ann/"), "C:/Users/Ann/Documents/PrismatiX");
});

test("the folder used last wins", async () => {
  void setPref("lastProjectLocation", "D:/Games");
  assert.equal(await defaultProjectLocation("C:/Users/Ann"), "D:/Games");
  void setPref("lastProjectLocation", undefined);
});
