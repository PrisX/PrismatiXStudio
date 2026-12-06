// The Studio requires the engine it was built for (src/lib/engine-match.ts):
// the bridge describes the engine it found from its files
// (bridge/engine-identity.ts), and the Studio compares it with the engine its
// SDK copy was synced from. Fake engines report another version, another
// commit, another SDK build, another compiled-story format and Players that
// read another one; the snapshot engine (PRISMATIX_ENGINE_ROOT) is the one
// this Studio was built for.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, test} from "node:test";
import {engineIdentity, fingerprintFiles, gitCommit} from "../../bridge/engine-identity.ts";
import {checkEngineMatch, engineDifferences, engineHeld, expectedEngine, useEngineMatch, type EngineIdentity} from "../../src/lib/engine-match.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const snapshotSdk = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src") : "";
const skip = snapshotSdk && existsSync(path.join(snapshotSdk, "story-syntax.js")) ? false : "the engine's Authoring SDK is not built here";

const scratch = mkdtempSync(path.join(tmpdir(), "px-engine-match-"));
after(() => rmSync(scratch, {recursive: true, force: true}));

let count = 0;
/** A fake engine checkout: the snapshot's SDK modules (or stand-ins), a version, a commit, runtime manifests. */
function fakeCheckout(options: {version?: string; commit?: string; format?: number; editSdk?: boolean; playerFormats?: (number | undefined)[]; worktree?: boolean} = {}) {
  const root = path.join(scratch, `engine-${count += 1}`);
  const sdk = path.join(root, "packages", "authoring-sdk");
  const dist = path.join(sdk, "dist", "src");
  mkdirSync(dist, {recursive: true});
  writeFileSync(path.join(sdk, "package.json"), JSON.stringify({name: "@prisx/prismatix-authoring-sdk", version: options.version ?? expectedEngine.version}));
  for (const file of fingerprintFiles) {
    if (skip === false) copyFileSync(path.join(snapshotSdk, file), path.join(dist, file));
    else writeFileSync(path.join(dist, file), file === "runtime-binary.js" ? "export const runtimeBinaryFormatRevision = 2;\n" : "export {};\n");
  }
  if (options.format !== undefined) {
    const file = path.join(dist, "runtime-binary.js");
    writeFileSync(file, readFileSync(file, "utf8").replace(/runtimeBinaryFormatRevision = \d+;/u, `runtimeBinaryFormatRevision = ${options.format};`));
  }
  if (options.editSdk) writeFileSync(path.join(dist, "story-syntax.js"), `${readFileSync(path.join(dist, "story-syntax.js"), "utf8")}\n// another build\n`);
  (options.playerFormats ?? []).forEach((format, index) => {
    const dir = path.join(root, "out", "build", `preset-${index}`, "PrismatiXEngine");
    mkdirSync(dir, {recursive: true});
    writeFileSync(path.join(dir, "runtime-manifest.json"), JSON.stringify({format: "PrismatiXRuntimeManifest", schemaRevision: 1, version: "0.1.0", ...(format === undefined ? {} : {contentFormat: format})}));
  });
  if (options.commit) {
    if (options.worktree) {
      // A worktree: .git is a file pointing at its own git folder; the branch ref lives in the main one.
      const main = path.join(root, "..", `main-${count}.git`);
      const own = path.join(main, "worktrees", "engine");
      mkdirSync(path.join(main, "refs", "heads"), {recursive: true});
      mkdirSync(own, {recursive: true});
      writeFileSync(path.join(root, ".git"), `gitdir: ${own}\n`);
      writeFileSync(path.join(own, "HEAD"), "ref: refs/heads/review\n");
      writeFileSync(path.join(own, "commondir"), "../..\n");
      writeFileSync(path.join(main, "packed-refs"), `# pack-refs with: peeled\n${options.commit} refs/heads/review\n`);
    } else {
      mkdirSync(path.join(root, ".git", "refs", "heads"), {recursive: true});
      writeFileSync(path.join(root, ".git", "HEAD"), "ref: refs/heads/master\n");
      writeFileSync(path.join(root, ".git", "refs", "heads", "master"), `${options.commit}\n`);
    }
  }
  return root;
}

const otherCommit = "0123456789abcdef0123456789abcdef01234567";

test("the snapshot engine is the one this Studio was built for", {skip}, () => {
  const found = engineIdentity(engineRoot!, "checkout");
  assert.equal(found.fingerprint, expectedEngine.fingerprint, "pnpm sync:sdk from this engine");
  assert.equal(found.contentFormat, expectedEngine.contentFormat);
  assert.deepEqual(engineDifferences(expectedEngine, found), []);
});

test("a copy of the same engine build matches; its Players reading the same format too", {skip}, () => {
  const found = engineIdentity(fakeCheckout({playerFormats: [2]}), "checkout");
  assert.deepEqual(engineDifferences(expectedEngine, found), []);
});

test("another version, another SDK build, another format or a Player reading another format is a mismatch", {skip}, () => {
  const differences = (root: string) => engineDifferences(expectedEngine, engineIdentity(root, "checkout"));
  assert.deepEqual(differences(fakeCheckout({version: "0.2.0"})), ["version"]);
  assert.deepEqual(differences(fakeCheckout({editSdk: true})), ["build"]);
  assert.deepEqual(differences(fakeCheckout({format: 3})), ["build", "format"]);
  assert.deepEqual(differences(fakeCheckout({playerFormats: [2, 3]})), ["playerFormat"]);
  // A runtime manifest without contentFormat reads format 1, as the CLI reads it.
  assert.deepEqual(differences(fakeCheckout({playerFormats: [undefined]})), ["playerFormat"]);
});

test("the engine commit counts when both are known; read from a checkout and a worktree", () => {
  assert.equal(gitCommit(fakeCheckout({commit: otherCommit})), otherCommit);
  assert.equal(gitCommit(fakeCheckout({commit: otherCommit, worktree: true})), otherCommit);
  assert.equal(gitCommit(fakeCheckout()), null);
  const base: EngineIdentity = {location: "/e", kind: "checkout", version: expectedEngine.version, commit: expectedEngine.commit,
    fingerprint: expectedEngine.fingerprint, contentFormat: expectedEngine.contentFormat, runtimeContentFormats: []};
  assert.deepEqual(engineDifferences(expectedEngine, base), []);
  assert.deepEqual(engineDifferences(expectedEngine, {...base, commit: otherCommit}), expectedEngine.commit ? ["commit"] : []);
  // Unknown on either side (a bundled engine has no commit): the rest decides.
  assert.deepEqual(engineDifferences(expectedEngine, {...base, kind: "bundled", commit: null}), []);
  assert.deepEqual(engineDifferences(expectedEngine, {...base, fingerprint: null}), ["build"]);
});

test("a pre-release engine matches only itself: not its release, not another pre-release", () => {
  const expected = {version: "0.1.0-rc.1", commit: null, fingerprint: "f", contentFormat: 2};
  const found: EngineIdentity = {location: "/e", kind: "bundled", version: "0.1.0-rc.1", commit: null, fingerprint: "f", contentFormat: 2, runtimeContentFormats: [2]};
  assert.deepEqual(engineDifferences(expected, found), []);
  assert.deepEqual(engineDifferences(expected, {...found, version: "0.1.0"}), ["version"]);
  assert.deepEqual(engineDifferences(expected, {...found, version: "0.1.0-rc.2"}), ["version"]);
  assert.deepEqual(engineDifferences({...expected, version: "0.1.0"}, found), ["version"]);
});

test("a bundled engine is read from its installed SDK and the native packages its tools/package.json names", () => {
  const root = path.join(scratch, "bundled");
  const sdk = path.join(root, "tools", "node_modules", "@prisx", "prismatix-authoring-sdk");
  mkdirSync(path.join(sdk, "dist", "src"), {recursive: true});
  writeFileSync(path.join(sdk, "package.json"), JSON.stringify({version: "0.1.0"}));
  writeFileSync(path.join(root, "tools", "package.json"), JSON.stringify({dependencies: {
    "@prisx/prismatix-authoring-sdk": "file:../packages/prisx-prismatix-authoring-sdk-0.1.0.tgz",
    "@prisx/prismatix-native-win32-x64": "file:../packages/prisx-prismatix-native-win32-x64-0.1.0.tgz"}}));
  const share = path.join(root, "tools", "node_modules", "@prisx", "prismatix-native-win32-x64", "share", "PrismatiX");
  mkdirSync(share, {recursive: true});
  writeFileSync(path.join(share, "runtime-manifest.json"), JSON.stringify({contentFormat: 2}));
  // Left by an earlier install: not this engine's, not read.
  const stale = path.join(root, "tools", "node_modules", "@prisx", "prismatix-native-linux-x64", "share", "PrismatiX");
  mkdirSync(stale, {recursive: true});
  writeFileSync(path.join(stale, "runtime-manifest.json"), JSON.stringify({contentFormat: 1}));
  const found = engineIdentity(root, "bundled");
  assert.equal(found.version, "0.1.0");
  assert.equal(found.commit, null);
  assert.equal(found.fingerprint, null, "not built: no fingerprint");
  assert.deepEqual(found.runtimeContentFormats, [2]);
});

test("a mismatch holds Check, Play and Ship and asks once; the project's own engine is not held", async () => {
  const other: EngineIdentity = {location: "/engines/other", kind: "checkout", version: "0.2.0", commit: otherCommit, fingerprint: "x", contentFormat: 3, runtimeContentFormats: [3]};
  useEngineMatch.setState({status: "mismatch", found: other, bundled: null, differences: engineDifferences(expectedEngine, other), open: false});
  assert.equal(engineHeld(), true);
  assert.equal(engineHeld(true), false, "a project run with its own engine");
  useEngineMatch.setState({status: "match", differences: []});
  assert.equal(engineHeld(), false);
  // No bridge to ask: nothing is held, nothing asked.
  assert.equal(await checkEngineMatch(), true);
  assert.equal(useEngineMatch.getState().status, "unknown");
  assert.equal(useEngineMatch.getState().open, false);
});
