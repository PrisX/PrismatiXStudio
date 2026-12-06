// The background and rule pickers list pictures of that kind, as the asset
// library sorts them, even when a Story search root is as wide as `Assets`
// (the starter's `storyAssets.bg`): character and UI pictures stay out.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
// assets.ts is written for the app's build ("@/" imports): loaded at run time, outside the tests' type check.
const assetsModule = "../../src/lib/project/assets.ts";
const {storyAssetNames} = await import(assetsModule) as {
  storyAssetNames(root: string, manifest: object, files: readonly {path: string; kind: string}[], category: string): {name: string; rel: string}[];
};

test("a root as wide as Assets lists only backgrounds; rules only rule pictures", () => {
  const root = "/game";
  const files = ["Assets/Backgrounds/street.jpg", "Assets/Characters/shirone/normal.png", "Assets/UI/button.png", "Assets/Rules/iris.png",
    "Content/UI/PrismatiX/logo.png", "Assets/park.jpg"].map((rel) => ({path: `${root}/${rel}`, kind: "file"}));
  const manifest = {storyAssets: {bg: ["Assets"]}, assets: [{id: "1", name: "Street", kind: "background", source: "Assets/Backgrounds/street.jpg"}]};
  assert.deepEqual(storyAssetNames(root, manifest, files, "bg").map((item) => item.rel), ["Assets/park.jpg", "Assets/Backgrounds/street.jpg"]);
  assert.deepEqual(storyAssetNames(root, manifest, files, "rule").map((item) => item.rel), ["Assets/Rules/iris.png"]);
});
