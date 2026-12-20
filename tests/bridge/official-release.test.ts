// The official packs' release folder (bridge/official-packs.ts): index.json
// is used only when it matches SHA256SUMS, a package only when it matches
// both, paths stay inside the folder, the folder is found in the documented
// order, and an installer build refuses a folder for another engine line or
// with test-signed native packages (scripts/bundle-engine.mjs --official).

import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdirSync, mkdtempSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";
import {checkOfficialRelease, findOfficialFolder, parseSums, readOfficialIndex, verifyFile} from "../../bridge/official-packs.ts";

const hash = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");

function release(options: {signature?: string; engine?: string; range?: string; tamper?: "index" | "file" | "size"} = {}) {
  const root = mkdtempSync(path.join(process.env.PRISMATIX_TEST_SCRATCH ?? tmpdir(), "official-release-"));
  const main = Buffer.from("main package");
  const native = Buffer.from("native package");
  writeFileSync(path.join(root, "prisx-demo-1.0.0.pxext"), main);
  writeFileSync(path.join(root, "prisx-demo-1.0.0-native-win32-x64.pxext"), native);
  mkdirSync(path.join(root, "packs", "demo", "screenshots"), {recursive: true});
  writeFileSync(path.join(root, "packs", "demo", "screenshots", "one.jpg"), "jpg");
  writeFileSync(path.join(root, "packs", "demo", "guide.md"), "# Demo\n");
  writeFileSync(path.join(root, "packs", "demo", "demo.pxextension"), JSON.stringify({
    native: {libraries: {"win32-x64": {path: "native/win32-x64/demo.dll", userFiles: [{name: "VendorCore.dll", hint: "Get it from the vendor."}]}}},
  }));
  const index = {
    format: "PrismatiXExtensionPackIndex", formatVersion: 1, commit: "abc", dirty: false, builtAt: "2026-12-20T00:00:00Z",
    engine: {version: options.engine ?? "0.1.0-rc.3"},
    packs: [{
      id: "prisx/demo", name: "demo", version: "1.0.0", requiredEngineVersion: options.range ?? ">=0.1.0 <0.2.0",
      displayName: "Demo", displayNames: {"zh-TW": "示範", "zh-CN": "示范", ja: "デモ", en: "Demo"},
      capabilities: ["runtime", "native"], native: true, platforms: ["win32-x64"], commands: [{id: "demo.go", labels: {en: "Go"}}], routes: ["demo"],
      file: "prisx-demo-1.0.0.pxext", size: options.tamper === "size" ? main.length + 1 : main.length, sha256: hash(main),
      platformFiles: [{platform: "win32-x64", file: "prisx-demo-1.0.0-native-win32-x64.pxext", size: native.length, sha256: hash(native)}],
      signature: options.signature ?? "release",
      screenshots: ["packs/demo/screenshots/one.jpg", "../outside.jpg", "C:/abs.jpg"],
      guide: "packs/demo/guide.md", readme: null, manifest: "packs/demo/demo.pxextension",
    }],
  };
  const indexText = `${JSON.stringify(index, null, 2)}\n`;
  writeFileSync(path.join(root, "index.json"), indexText);
  writeFileSync(path.join(root, "SHA256SUMS"), [
    `${hash(main)}  prisx-demo-1.0.0.pxext`,
    `${hash(native)}  prisx-demo-1.0.0-native-win32-x64.pxext`,
    `${options.tamper === "index" ? hash("other") : hash(indexText)}  index.json`, ""].join("\n"));
  if (options.tamper === "file") writeFileSync(path.join(root, "prisx-demo-1.0.0.pxext"), "changed package");
  return root;
}

test("SHA256SUMS lines are read with either separator", () => {
  const sums = parseSums(`${"a".repeat(64)}  one.pxext\n${"B".repeat(64)} *two.pxext\nnot a line\n`);
  assert.equal(sums.get("one.pxext"), "a".repeat(64));
  assert.equal(sums.get("two.pxext"), "b".repeat(64));
  assert.equal(sums.size, 2);
});

test("a release folder is read when index.json matches SHA256SUMS, and its paths stay inside it", async () => {
  const root = release();
  const {index, sums} = await readOfficialIndex(root);
  assert.equal(index.engine.version, "0.1.0-rc.3");
  const [pack] = index.packs;
  assert.equal(pack?.id, "prisx/demo");
  assert.deepEqual(pack?.screenshots, ["packs/demo/screenshots/one.jpg"], "no path leaves the folder");
  assert.equal(pack?.platformFiles[0]?.platform, "win32-x64");
  assert.equal(await verifyFile(root, sums, pack!.file), path.join(root, "prisx-demo-1.0.0.pxext"));
});

test("a changed index.json, package or size is refused", async () => {
  await assert.rejects(readOfficialIndex(release({tamper: "index"})), {code: "official-checksum"});
  for (const tamper of ["file", "size"] as const) {
    const root = release({tamper});
    const {index, sums} = await readOfficialIndex(root);
    await assert.rejects(verifyFile(root, sums, index.packs[0]!.file), {code: "official-checksum"}, tamper);
  }
  await assert.rejects(readOfficialIndex(path.join(tmpdir(), "no-such-official-folder")), {code: "official-index"});
});

test("the folder is the environment's, else an installed Studio's, else the sibling checkout's dist/", () => {
  const studio = mkdtempSync(path.join(process.env.PRISMATIX_TEST_SCRATCH ?? tmpdir(), "official-find-"));
  const bundled = path.join(studio, "app", "engine");
  const sibling = path.join(studio, "prismatix-extensions", "dist");
  const app = path.join(studio, "app");
  assert.equal(findOfficialFolder(app, bundled, {}), null);
  mkdirSync(sibling, {recursive: true});
  writeFileSync(path.join(sibling, "index.json"), "{}");
  assert.deepEqual(findOfficialFolder(app, bundled, {}), {root: sibling, kind: "sibling"});
  mkdirSync(path.join(bundled, "official"), {recursive: true});
  writeFileSync(path.join(bundled, "official", "index.json"), "{}");
  assert.deepEqual(findOfficialFolder(app, bundled, {}), {root: path.join(bundled, "official"), kind: "bundled"});
  assert.deepEqual(findOfficialFolder(app, bundled, {PRISMATIX_OFFICIAL_PACKS: studio}), {root: path.resolve(studio), kind: "environment"});
});

test("an installer build takes a folder for its engine line with release-signed native packages", async () => {
  assert.equal((await checkOfficialRelease(release(), "0.1.0-rc.3")).index.packs.length, 1);
  assert.equal((await checkOfficialRelease(release(), "0.1.4")).index.packs.length, 1, "the pack's range accepts it");
  await assert.rejects(checkOfficialRelease(release(), "0.2.0"), /does not accept 0\.2\.0/u);
  await assert.rejects(checkOfficialRelease(release({signature: "throwaway"}), "0.1.0-rc.3"), /throwaway key/u);
  assert.equal((await checkOfficialRelease(release({signature: "throwaway"}), "0.1.0-rc.3", {testSignatures: true})).index.packs.length, 1);
  await assert.rejects(checkOfficialRelease(release({tamper: "file"}), "0.1.0-rc.3"), {code: "official-checksum"});
});

test("the bridge lists a folder's packs with their files, screenshots, guide and the files the author supplies", async () => {
  const root = release();
  const saved = process.env.PRISMATIX_OFFICIAL_PACKS;
  process.env.PRISMATIX_OFFICIAL_PACKS = root;
  process.env.PRISMATIX_STUDIO_SETTINGS_DIR ??= mkdtempSync(path.join(process.env.PRISMATIX_TEST_SCRATCH ?? tmpdir(), "official-settings-"));
  try {
    const {methods} = await import("../../bridge/methods-official.ts");
    type Listed = {source: {kind: string; engineVersion: string} | null; packs: {name: string; file: string | null; preview: string | null; guide: string | null;
      native?: boolean; nativePlatforms?: string[]; userFiles?: {name: string; hint?: string}[]; problem?: {code: string}}[]};
    const list = await (methods["official.list"] as () => Promise<Listed>)();
    assert.equal(list.source?.kind, "environment");
    assert.equal(list.source?.engineVersion, "0.1.0-rc.3");
    const [pack] = list.packs;
    assert.equal(pack?.file, path.join(root, "prisx-demo-1.0.0.pxext").replaceAll("\\", "/"));
    assert.equal(pack?.preview, path.join(root, "packs/demo/screenshots/one.jpg").replaceAll("\\", "/"));
    assert.ok(pack?.guide?.endsWith("packs/demo/guide.md"));
    assert.equal(pack?.native, true);
    assert.deepEqual(pack?.nativePlatforms, ["win32-x64"]);
    if (`${process.platform}-${process.arch}` === "win32-x64") assert.deepEqual(pack?.userFiles, [{name: "VendorCore.dll", hint: "Get it from the vendor."}]);
    const file = await (methods["official.file"] as (params: {name: string}) => Promise<{file: string}>)({name: "demo"});
    assert.equal(file.file, pack?.file);
    await assert.rejects((methods["official.file"] as (params: {name: string}) => Promise<unknown>)({name: "other"}), {code: "official-unavailable"});
    await assert.rejects((methods["official.file"] as (params: {name: string}) => Promise<unknown>)({name: "../x"}), {code: "bad-params"});

    // A package changed after the folder was made: listed, not installable, and the reason given.
    const changed = release({tamper: "file"});
    process.env.PRISMATIX_OFFICIAL_PACKS = changed;
    const after = await (methods["official.list"] as () => Promise<Listed>)();
    assert.equal(after.packs[0]?.file, null);
    assert.equal(after.packs[0]?.problem?.code, "official-checksum");
    await assert.rejects((methods["official.file"] as (params: {name: string}) => Promise<unknown>)({name: "demo"}), {code: "official-checksum"});
    // index.json changed: nothing is listed, the folder's problem is.
    process.env.PRISMATIX_OFFICIAL_PACKS = release({tamper: "index"});
    const broken = await (methods["official.list"] as () => Promise<Listed & {problem?: {code: string}}>)();
    assert.deepEqual(broken.packs, []);
    assert.equal(broken.problem?.code, "official-checksum");
  } finally {
    if (saved === undefined) delete process.env.PRISMATIX_OFFICIAL_PACKS;
    else process.env.PRISMATIX_OFFICIAL_PACKS = saved;
  }
});
