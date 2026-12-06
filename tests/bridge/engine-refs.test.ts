// A project's references to the engine's npm packages (bridge/engine-refs.ts)
// and its launcher file (bridge/launcher.ts). The installed-app test found a
// new project's package.json naming tarballs inside the Studio's install
// folder by absolute path: broken by a Studio update, another install
// location or another computer. The Studio points them at its own tarballs
// (the same version silently, another version after asking), and a copy to
// share names the version instead of the sender's path.
// Run: pnpm test

import assert from "node:assert/strict";
import {mkdir, mkdtemp, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {
  applyEngineRefs, carriedEngine, carriedPackages, engineRefsOf, planEngineRefs, rewriteLock, rewriteManifest, sharedPackageText, shippedTarballs,
} from "../../bridge/engine-refs.ts";
import {launcherName, writeLauncher} from "../../bridge/launcher.ts";

const oldStudio = "C:/Users/Ann/AppData/Local/PrismatiX Studio/engine/packages";
const names = (version: string) => ["cli", "authoring-sdk", "runtime", "native-win32-x64"].map((name) => `prisx-prismatix-${name}-${version}.tgz`);
const tools = (directory: string, version: string, native = "native-win32-x64") => Object.fromEntries(
  ["cli", "authoring-sdk", "runtime", native].map((name) => [`@prisx/prismatix-${name}`, `file:${directory}/prisx-prismatix-${name}-${version}.tgz`]));
const manifestOf = (devDependencies: Record<string, string>) => ({name: "rain", private: true, devDependencies});

test("the same version elsewhere: only the paths change; already the Studio's: nothing", () => {
  const carried = carriedPackages("D:/Apps/PrismatiX Studio/engine/packages", names("0.1.0-rc.1"));
  assert.equal(carried.get("@prisx/prismatix-cli")?.version, "0.1.0-rc.1");
  const plan = planEngineRefs(manifestOf(tools(oldStudio, "0.1.0-rc.1")), carried, "@prisx/prismatix-native-win32-x64");
  assert.equal(plan.state, "relink");
  assert.equal(plan.changes["@prisx/prismatix-cli"], "file:D:/Apps/PrismatiX Studio/engine/packages/prisx-prismatix-cli-0.1.0-rc.1.tgz");
  assert.equal(Object.keys(plan.changes).length, 4);
  const current = planEngineRefs(manifestOf(tools("D:/Apps/PrismatiX Studio/engine/packages", "0.1.0-rc.1")), carried, "@prisx/prismatix-native-win32-x64");
  assert.equal(current.state, "current");
  assert.deepEqual(current.changes, {});
});

test("a Studio update to another version asks first", () => {
  const carried = carriedPackages(oldStudio, names("0.2.0"));
  const plan = planEngineRefs(manifestOf(tools(oldStudio, "0.1.0-rc.1")), carried, "@prisx/prismatix-native-win32-x64");
  assert.equal(plan.state, "version");
  assert.equal(plan.projectVersion, "0.1.0-rc.1");
  assert.equal(plan.studioVersion, "0.2.0");
});

test("another computer's native package becomes this one's", () => {
  const carried = carriedPackages("/Applications/PrismatiX Studio.app/Contents/Resources/engine/packages",
    ["cli", "authoring-sdk", "runtime", "native-darwin-arm64"].map((name) => `prisx-prismatix-${name}-0.1.0-rc.1.tgz`));
  const plan = planEngineRefs(manifestOf(tools(oldStudio, "0.1.0-rc.1")), carried, "@prisx/prismatix-native-darwin-arm64");
  assert.equal(plan.state, "relink");
  assert.equal(plan.changes["@prisx/prismatix-native-win32-x64"], null);
  assert.match(plan.changes["@prisx/prismatix-native-darwin-arm64"]!, /prisx-prismatix-native-darwin-arm64-0\.1\.0-rc\.1\.tgz$/u);
  const text = rewriteManifest(JSON.stringify(manifestOf(tools(oldStudio, "0.1.0-rc.1")), null, 2), plan.changes);
  const written = JSON.parse(text) as {devDependencies: Record<string, string>};
  assert.deepEqual(Object.keys(written.devDependencies).sort(),
    ["@prisx/prismatix-authoring-sdk", "@prisx/prismatix-cli", "@prisx/prismatix-native-darwin-arm64", "@prisx/prismatix-runtime"]);
});

test("left alone: an engine checkout link, another registry version, a Studio without packages", () => {
  const carried = carriedPackages(oldStudio, names("0.1.0-rc.1"));
  assert.equal(planEngineRefs(manifestOf({"@prisx/prismatix-cli": "file:C:/src/PrismatiXEngine/packages/cli"}), carried, "@prisx/prismatix-native-win32-x64").state, "none");
  assert.equal(planEngineRefs(manifestOf({"@prisx/prismatix-cli": "0.3.0", "@prisx/prismatix-runtime": "0.3.0"}), carried, "@prisx/prismatix-native-win32-x64").state, "none");
  assert.equal(planEngineRefs(manifestOf({"@prisx/prismatix-cli": "^0.1.0"}), carried, "@prisx/prismatix-native-win32-x64").state, "none");
  assert.equal(planEngineRefs(manifestOf(tools(oldStudio, "0.1.0-rc.1")), new Map(), "@prisx/prismatix-native-win32-x64").state, "none");
  // The version a copy to share names, when this Studio carries it: its tarballs again.
  assert.equal(planEngineRefs(manifestOf({"@prisx/prismatix-cli": "0.1.0-rc.1"}), carried, "@prisx/prismatix-native-win32-x64").state, "relink");
});

test("only the @prisx/prismatix-* packages and their npm pack names count", () => {
  // The names before the scope move (engine 0.1.0-rc.1) are neither carried nor repointed.
  assert.equal(carriedPackages(oldStudio, ["prismatix-cli-0.1.0-rc.1.tgz", "prismatix-runtime-0.1.0-rc.1.tgz"]).size, 0);
  const carried = carriedPackages(oldStudio, names("0.1.0-rc.2"));
  assert.deepEqual([...carried.keys()].sort(),
    ["@prisx/prismatix-authoring-sdk", "@prisx/prismatix-cli", "@prisx/prismatix-native-win32-x64", "@prisx/prismatix-runtime"]);
  const before = {[["@prismatix", "cli"].join("/")]: `file:${oldStudio}/prismatix-cli-0.1.0-rc.1.tgz`};
  assert.equal(planEngineRefs(manifestOf(before), carried, "@prisx/prismatix-native-win32-x64").state, "none");
});

const lockOf = (directory: string, version: string) => ({
  name: "rain", lockfileVersion: 3, requires: true,
  packages: {
    "": {name: "rain", devDependencies: tools(directory, version)},
    "node_modules/@prisx/prismatix-cli": {version, resolved: `file:${directory}/prisx-prismatix-cli-${version}.tgz`, integrity: "sha512-old", dependencies: {"@prisx/prismatix-runtime": version}},
    "node_modules/@prisx/prismatix-runtime": {version, resolved: `file:${directory}/prisx-prismatix-runtime-${version}.tgz`, integrity: "sha512-old"},
    "node_modules/esbuild": {version: "0.25.0", resolved: "https://registry.npmjs.org/esbuild/-/esbuild-0.25.0.tgz", integrity: "sha512-keep"},
  },
});

test("the lock follows: paths with the integrity dropped; another version leaves it to npm", () => {
  const changes = {"@prisx/prismatix-cli": "file:D:/S/prisx-prismatix-cli-0.1.0-rc.1.tgz", "@prisx/prismatix-runtime": "file:D:/S/prisx-prismatix-runtime-0.1.0-rc.1.tgz"};
  const original = `${JSON.stringify(lockOf(oldStudio, "0.1.0-rc.1"), null, 2)}\n`.replace(/\n/gu, "\r\n");
  const relinked = rewriteLock(original, changes, false);
  assert.ok(relinked.includes("\r\n"), "line endings kept");
  const lock = JSON.parse(relinked) as ReturnType<typeof lockOf>;
  assert.equal(lock.packages["node_modules/@prisx/prismatix-cli"].resolved, changes["@prisx/prismatix-cli"]);
  assert.equal(lock.packages["node_modules/@prisx/prismatix-cli"].integrity, undefined);
  assert.equal(lock.packages[""].devDependencies["@prisx/prismatix-cli"], changes["@prisx/prismatix-cli"]);
  assert.equal(lock.packages["node_modules/esbuild"].integrity, "sha512-keep");
  const moved = JSON.parse(rewriteLock(original, changes, true)) as {packages: Record<string, unknown>};
  assert.equal(moved.packages["node_modules/@prisx/prismatix-cli"], undefined);
  assert.ok(moved.packages["node_modules/esbuild"]);
});

test("a copy to share names the engine by version, not by the sender's path", () => {
  const manifest = sharedPackageText("package.json", JSON.stringify(manifestOf(tools(oldStudio, "0.1.0-rc.1")), null, 2));
  assert.doesNotMatch(manifest, /AppData|Users/u);
  assert.equal((JSON.parse(manifest) as {devDependencies: Record<string, string>}).devDependencies["@prisx/prismatix-cli"], "0.1.0-rc.1");
  const lock = sharedPackageText("package-lock.json", JSON.stringify(lockOf(oldStudio, "0.1.0-rc.1"), null, 2));
  assert.doesNotMatch(lock, /AppData|Users/u);
  const parsed = JSON.parse(lock) as ReturnType<typeof lockOf>;
  assert.equal(parsed.packages["node_modules/@prisx/prismatix-cli"].version, "0.1.0-rc.1");
  // Nothing of the engine's to rewrite (or not JSON): the text as it was.
  assert.equal(sharedPackageText("package.json", "{\"name\":\"x\"}"), "{\"name\":\"x\"}");
  assert.equal(sharedPackageText("package.json", "{"), "{");
});

test("a Web Player kept in the project (vendor/prismatix) goes with it: never repointed, kept in a copy to share", () => {
  const vendored = "file:vendor/prismatix/prisx-prismatix-web-player-0.1.0-rc.2.tgz";
  const project = manifestOf({...tools(oldStudio, "0.1.0-rc.2"), "@prisx/prismatix-web-player": vendored});
  const carried = carriedPackages("D:/S", [...names("0.1.0-rc.2"), "prisx-prismatix-web-player-0.1.0-rc.2.tgz"]);
  const plan = planEngineRefs(project, carried, "@prisx/prismatix-native-win32-x64");
  assert.equal(plan.state, "relink");
  assert.equal("@prisx/prismatix-web-player" in plan.changes, false);
  const shared = JSON.parse(sharedPackageText("package.json", JSON.stringify(project, null, 2))) as {devDependencies: Record<string, string>};
  assert.equal(shared.devDependencies["@prisx/prismatix-web-player"], vendored);
  assert.equal(shared.devDependencies["@prisx/prismatix-cli"], "0.1.0-rc.2");
  // Only the vendored one: nothing to change.
  const alone = JSON.stringify(manifestOf({"@prisx/prismatix-web-player": vendored}));
  assert.equal(sharedPackageText("package.json", alone), alone);
});

test("on disk: package.json and the lock are rewritten; a version change in an installed project needs npm", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-engine-refs-"));
  try {
    const engine = path.join(root, "Studio", "engine");
    const packages = path.join(engine, "packages");
    const project = path.join(root, "Rain");
    await mkdir(packages, {recursive: true});
    await mkdir(path.join(engine, "tools"));
    await mkdir(project);
    for (const name of names("0.2.0")) await writeFile(path.join(packages, name), "");
    await writeFile(path.join(engine, "tools", "package.json"), JSON.stringify({dependencies: tools("../packages", "0.2.0")}));
    const carried = await carriedEngine(engine);
    await writeFile(path.join(project, "package.json"), JSON.stringify(manifestOf(tools(oldStudio, "0.1.0-rc.1")), null, 2));
    await writeFile(path.join(project, "package-lock.json"), JSON.stringify(lockOf(oldStudio, "0.1.0-rc.1"), null, 2));
    const plan = await engineRefsOf(project, carried);
    assert.equal(plan.state, "version");
    assert.deepEqual(await applyEngineRefs(project, plan), {needsInstall: false});
    const written = JSON.parse(await readFile(path.join(project, "package.json"), "utf8")) as {devDependencies: Record<string, string>};
    assert.match(written.devDependencies["@prisx/prismatix-cli"]!, /Studio\/engine\/packages\/prisx-prismatix-cli-0\.2\.0\.tgz$/u);
    assert.equal((await engineRefsOf(project, carried)).state, "current");
    // With installed packages, the new version needs an install.
    await writeFile(path.join(project, "package.json"), JSON.stringify(manifestOf(tools(oldStudio, "0.1.0-rc.1")), null, 2));
    await mkdir(path.join(project, "node_modules", "@prisx", "prismatix-cli"), {recursive: true});
    assert.deepEqual(await applyEngineRefs(project, await engineRefsOf(project, carried)), {needsInstall: true});
    assert.equal((await engineRefsOf(project, null)).state, "none");
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test("the Studio's engine is what its tools/package.json names, not what its packages folder holds", async () => {
  // An install over 0.1.0-rc.1 left its tarballs (older names and newer ones alike) beside rc.2's.
  assert.deepEqual(shippedTarballs(JSON.stringify({dependencies: tools("../packages", "0.1.0-rc.2")})), names("0.1.0-rc.2"));
  assert.deepEqual(shippedTarballs(JSON.stringify({dependencies: {"left-pad": "file:../packages/left-pad-1.0.0.tgz",
    "@prisx/prismatix-cli": "file:../elsewhere/prisx-prismatix-cli-0.1.0.tgz", "@prisx/prismatix-runtime": "0.1.0"}})), []);
  assert.deepEqual(shippedTarballs("not json"), []);
  const root = await mkdtemp(path.join(tmpdir(), "studio-carried-"));
  try {
    const engine = path.join(root, "engine");
    await mkdir(path.join(engine, "packages"), {recursive: true});
    await mkdir(path.join(engine, "tools"));
    const leftovers = [...names("0.1.0-rc.1"), ...names("0.1.0-rc.3"), "prismatix-cli-0.1.0-rc.1.tgz"];
    for (const name of [...leftovers, ...names("0.1.0-rc.2")]) await writeFile(path.join(engine, "packages", name), "");
    assert.equal(await carriedEngine(engine), null, "no tools/package.json: no engine");
    await writeFile(path.join(engine, "tools", "package.json"), JSON.stringify({dependencies: tools("../packages", "0.1.0-rc.2")}));
    const carried = await carriedEngine(engine);
    assert.deepEqual(carried?.files, names("0.1.0-rc.2"));
    assert.equal(carried?.directory, path.join(engine, "packages").split("\\").join("/"));
    assert.equal(carriedPackages(carried!.directory, carried!.files).get("@prisx/prismatix-cli")?.version, "0.1.0-rc.2");
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test("the launcher file: named after the folder, written once, never over a file", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-launcher-"));
  try {
    const project = path.join(root, "雨の街");
    await mkdir(project);
    assert.equal(launcherName(project), "雨の街.pxstudio");
    assert.deepEqual(await writeLauncher(project), {name: "雨の街.pxstudio", written: true});
    assert.match(await readFile(path.join(project, "雨の街.pxstudio"), "utf8"), /PrismatiX Studio/u);
    assert.deepEqual(await writeLauncher(project), {name: "雨の街.pxstudio", written: false});
    // Renamed by the author: kept, and no second one.
    const other = path.join(root, "Other");
    await mkdir(other);
    await writeFile(path.join(other, "Open me.PXSTUDIO"), "");
    assert.deepEqual(await writeLauncher(other), {name: "Open me.PXSTUDIO", written: false});
    assert.deepEqual(await readdir(other), ["Open me.PXSTUDIO"]);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
