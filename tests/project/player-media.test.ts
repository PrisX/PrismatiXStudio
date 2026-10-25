// The music list and screen transition helpers behind the Player settings
// page (src/lib/project-settings/player-media.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {
  cleanTransitions, duplicateStems, freeRoutePair, musicStem, playerRoutes, routeOverrideProblems,
} from "../../src/lib/project-settings/player-media.ts";

test("a track's unlock key is its file name without the extension", () => {
  assert.equal(musicStem("Assets/Original/sound/bgm/bgm001.ogg"), "bgm001");
  assert.equal(musicStem("theme.v2.opus"), "theme.v2");
  assert.deepEqual([...duplicateStems(["a/bgm1.ogg", "b/bgm1.opus", "a/bgm2.ogg"])], ["bgm1"]);
  assert.equal(duplicateStems(["a/bgm1.ogg", "a/bgm2.ogg"]).size, 0);
});

test("routes are the stock ones plus every UI entry point, once each", () => {
  const routes = playerRoutes({title: "Content/UI/Title.tsx", extra: "Content/UI/Extra.tsx"});
  assert.ok(routes.includes("video"));
  assert.ok(routes.includes("extra"));
  assert.equal(routes.filter((route) => route === "title").length, 1);
});

test("route overrides report what the SDK rejects", () => {
  const routes = playerRoutes({extra: "x.tsx"});
  const problems = routeOverrideProblems([
    {from: "title", to: "settings", preset: "fade", duration: 0.3},
    {from: "title", to: "settings", preset: "crossfade", duration: 0.5},
    {from: "title", to: "nowhere", preset: "fade", duration: 0.3},
    {from: "extra", to: "extra", preset: "fade", duration: 0.3},
  ], routes);
  assert.deepEqual(problems, [null, {kind: "duplicate"}, {kind: "unknown", route: "nowhere"}, {kind: "same"}]);
});

test("unset transition keys disappear, and an empty setting is removed", () => {
  assert.deepEqual(cleanTransitions({routePreset: "fade", routeDuration: undefined, routeOverrides: []}), {routePreset: "fade"});
  assert.equal(cleanTransitions({titlePreset: undefined}), undefined);
});

test("a new override picks a pair that is not listed yet", () => {
  const routes = playerRoutes({});
  assert.deepEqual(freeRoutePair([], routes), {from: "title", to: "settings"});
  const next = freeRoutePair([{from: "title", to: "settings", preset: "fade", duration: 0.3}], routes);
  assert.notDeepEqual(next, {from: "title", to: "settings"});
  assert.notEqual(next.from, next.to);
});
