// A library item that takes a route over (介面 → 從範本庫, "完整介面組 · 夜想")
// leaves no mystery file behind: a tester found the project's previous Title
// screen listed under Screens' unregistered files after adding the Nocturne
// set. The file the route showed before goes to the project's trash in the
// item's undo step (components/library/apply.ts trashReplaced) when nothing
// uses it any more (src/lib/library/catalog.ts unusedAfter); a file a route,
// a component, a startup screen or another script still uses stays.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {findItem, libraryContext, resolvePlan, unusedAfter} from "../../src/lib/library/catalog.ts";
import {listScreens} from "../../src/lib/screens/files.ts";
import type {ProjectManifest} from "../../src/lib/project/types.ts";

/** What `prismatix create --template minimal` registers (the engine's templates/minimal/prismatix.json). */
const created: ProjectManifest = {
  name: "雨停之後", defaultLocale: "zh-TW", resolution: {width: 1920, height: 1080},
  uiEntryPoints: {splash: "Content/UI/Splash.tsx", title: "Content/UI/Title.tsx"},
} as ProjectManifest;
const files = ["Content/UI/Splash.tsx", "Content/UI/Title.tsx", "Content/UI/Title.studio.json"];

function addSet(manifest: ProjectManifest, present: readonly string[]) {
  const set = findItem("set-nocturne")!;
  const plan = resolvePlan(set.plan(libraryContext(manifest, [])), manifest, (rel) => present.includes(rel));
  return {plan, next: plan.manifest(manifest)};
}

const entries = (manifest: ProjectManifest, present: readonly string[]) =>
  listScreens("P", manifest, present.map((rel) => ({path: `P/${rel}`, name: rel.split("/").pop()!, kind: "file" as const, size: 0, mtime: 0})));

test("the Nocturne set takes the title route: the starter's Title.tsx is used by nothing and goes", () => {
  const {plan, next} = addSet(created, files);
  assert.deepEqual(plan.rerouted, [{route: "title", before: "Content/UI/Title.tsx"}]);
  assert.equal(next.uiEntryPoints!.title, "Content/UI/TitleNocturne.tsx");
  // Left in place, it is what the tester saw: a screen the game never shows.
  const kept = [...files, ...plan.screens.map((screen) => screen.tsxPath)];
  assert.deepEqual(entries(next, kept).filter((entry) => !entry.registered).map((entry) => entry.source), ["Content/UI/Title.tsx"]);
  const unused = unusedAfter(plan.rerouted, next, {"Content/UI/Splash.tsx": "export default function Splash() {}"});
  assert.deepEqual(unused, ["Content/UI/Title.tsx"]);
  const after = kept.filter((rel) => !unused.includes(rel));
  assert.deepEqual(entries(next, after).filter((entry) => !entry.registered), []);
});

test("a replaced screen something still uses stays", () => {
  const {plan, next} = addSet(created, files);
  // Another script imports it (a hand-written screen reusing its menu), in any spelling of the path.
  for (const specifier of ["./Title", "./Title.tsx", "../UI/Title.js", "./Title"]) {
    assert.deepEqual(unusedAfter(plan.rerouted, next, {"Content/UI/Extras.tsx": `import {Menu} from "${specifier}";\n`}), [], specifier);
  }
  assert.deepEqual(unusedAfter(plan.rerouted, next, {"Content/Scripts/x.ts": "export * from \"../UI/Title\";"}), []);
  // A name that only looks like it, or a package, does not count.
  assert.deepEqual(unusedAfter(plan.rerouted, next, {"Content/UI/Extras.tsx": "import {Menu} from \"./TitleParts\";\nimport x from \"Title\";"}), ["Content/UI/Title.tsx"]);
  // The file itself importing its own neighbours does not keep it.
  assert.deepEqual(unusedAfter(plan.rerouted, next, {"Content/UI/Title.tsx": "import {x} from \"./Title\";"}), ["Content/UI/Title.tsx"]);
  // Still a startup screen, another route's file or a component's source.
  const splash = {...next, settings: {"player.splashes": [{scene: "Content/UI/Title.tsx"}]}} as ProjectManifest;
  assert.deepEqual(unusedAfter(plan.rerouted, splash, {}), []);
  const routed = {...next, uiEntryPoints: {...next.uiEntryPoints, extras: "Content/UI/Title.tsx"}};
  assert.deepEqual(unusedAfter(plan.rerouted, routed, {}), []);
  const component = {...next, uiComponents: [{id: "menu", source: "Content/UI/./Title.tsx"}]} as ProjectManifest;
  assert.deepEqual(unusedAfter(plan.rerouted, component, {}), []);
  // A path outside the project is never touched.
  assert.deepEqual(unusedAfter([{before: "../Shared/Title.tsx"}], next, {}), []);
});

test("one file behind two routes goes once both are taken", () => {
  const shared = {...created, uiEntryPoints: {...created.uiEntryPoints, save: "Content/UI/SaveLoad.tsx", load: "Content/UI/SaveLoad.tsx"}} as ProjectManifest;
  const {plan, next} = addSet(shared, [...files, "Content/UI/SaveLoad.tsx"]);
  assert.deepEqual(unusedAfter(plan.rerouted, next, {}), ["Content/UI/Title.tsx", "Content/UI/SaveLoad.tsx"]);
});
