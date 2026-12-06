// Ship → Android and the desktop's macOS section offer an id made from this
// project's game id (src/lib/ship/app-ids.ts), never a sample's: the retest's
// project "retest" was offered com.example.firstlight.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {androidApplicationId, macBundleIdentifier} from "../../src/lib/ship/app-ids.ts";

test("the Android application id is com.example.<game id>, in the letters Android allows", () => {
  assert.equal(androidApplicationId("retest"), "com.example.retest");
  assert.equal(androidApplicationId("game-ohi6rj"), "com.example.game_ohi6rj");
  assert.equal(androidApplicationId("rain.stops"), "com.example.rain.stops");
  assert.equal(androidApplicationId("2049-night"), "com.example.app_2049_night");
  assert.equal(androidApplicationId("Rain_Stops"), "com.example.rain_stops");
  assert.equal(androidApplicationId(undefined), "com.example.game");
  assert.equal(androidApplicationId("--"), "com.example.game");
  for (const id of ["retest", "game-ohi6rj", "2049-night", "a..b", "x_"])
    assert.match(androidApplicationId(id), /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/u, id);
});

test("the macOS bundle id is com.example.<game id>, in the letters Apple allows", () => {
  assert.equal(macBundleIdentifier("retest"), "com.example.retest");
  assert.equal(macBundleIdentifier("rain_stops"), "com.example.rain-stops");
  assert.equal(macBundleIdentifier(undefined), "com.example.game");
});
