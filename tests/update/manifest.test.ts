// The self-update manifest a release carries (scripts/update-manifest.mjs):
// what each system contributes and the latest.json made from them, which the
// Studio must be able to read (src/lib/update/logic.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {assembleManifest, collectFragment, releaseAssetName} from "../../scripts/update-manifest.mjs";
import {parseRelease} from "../../src/lib/update/logic.ts";

function bundle(files: Record<string, string>) {
  const root = mkdtempSync(path.join(tmpdir(), "prismatix-update-"));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), {recursive: true});
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

test("GitHub's names for uploaded files replace spaces with dots", () => {
  assert.equal(releaseAssetName("bundle/nsis/PrismatiX Studio_0.2.0_x64-setup.exe"), "PrismatiX.Studio_0.2.0_x64-setup.exe");
});

test("Windows contributes its NSIS and MSI installers, each with its signature", () => {
  const root = bundle({
    "nsis/PrismatiX Studio_0.2.0_x64-setup.exe": "exe",
    "nsis/PrismatiX Studio_0.2.0_x64-setup.exe.sig": "c2lnLW5zaXM=\n",
    "msi/PrismatiX Studio_0.2.0_x64_en-US.msi": "msi",
    "msi/PrismatiX Studio_0.2.0_x64_en-US.msi.sig": "c2lnLW1zaQ==",
  });
  try {
    assert.deepEqual(collectFragment(root, {platform: "win32", arch: "x64"}), {platforms: {
      "windows-x86_64-nsis": {name: "PrismatiX.Studio_0.2.0_x64-setup.exe", signature: "c2lnLW5zaXM="},
      "windows-x86_64-msi": {name: "PrismatiX.Studio_0.2.0_x64_en-US.msi", signature: "c2lnLW1zaQ=="},
    }});
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test("Linux contributes only the AppImage; a .deb or .rpm, signed or not, gets no entry", () => {
  const root = bundle({
    "appimage/PrismatiX Studio_0.2.0_amd64.AppImage": "elf",
    "appimage/PrismatiX Studio_0.2.0_amd64.AppImage.sig": "c2ln",
    "deb/PrismatiX Studio_0.2.0_amd64.deb": "deb",
    "deb/PrismatiX Studio_0.2.0_amd64.deb.sig": "c2ln",
  });
  try {
    assert.deepEqual(Object.keys(collectFragment(root, {platform: "linux", arch: "x64"}).platforms), ["linux-x86_64-appimage"]);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test("a system without updater files (no signing key) contributes nothing", () => {
  const root = bundle({"dmg/PrismatiX Studio_0.2.0_aarch64.dmg": "dmg", "macos/PrismatiX Studio.app.tar.gz": "tgz"});
  try {
    assert.deepEqual(collectFragment(root, {platform: "darwin", arch: "arm64"}), {platforms: {}});
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test("latest.json covers every system's files and reads back as the release", () => {
  const manifest = assembleManifest({
    fragments: [
      {platforms: {"windows-x86_64-nsis": {name: "PrismatiX.Studio_0.2.0_x64-setup.exe", signature: "a"}}},
      {platforms: {"darwin-aarch64-app": {name: "PrismatiX.Studio.app.tar.gz", signature: "b"}}},
      {platforms: {}},
    ],
    version: "v0.2.0",
    downloadBase: "https://github.com/owner/repo/releases/download/v0.2.0",
    page: "https://github.com/owner/repo/releases/tag/v0.2.0",
    notes: "\n- Faster\n",
    pubDate: new Date("2026-12-01T00:00:00Z"),
  });
  assert.deepEqual(manifest, {
    version: "0.2.0",
    notes: "- Faster",
    pub_date: "2026-12-01T00:00:00.000Z",
    page: "https://github.com/owner/repo/releases/tag/v0.2.0",
    platforms: {
      "windows-x86_64-nsis": {signature: "a", url: "https://github.com/owner/repo/releases/download/v0.2.0/PrismatiX.Studio_0.2.0_x64-setup.exe"},
      "darwin-aarch64-app": {signature: "b", url: "https://github.com/owner/repo/releases/download/v0.2.0/PrismatiX.Studio.app.tar.gz"},
    },
  });
  assert.deepEqual(parseRelease(manifest), {version: "0.2.0", notes: "- Faster", date: Date.parse("2026-12-01T00:00:00Z") / 1000, page: manifest.page});
});

test("a manifest is refused without files, with a bad version or over plain http", () => {
  const base = {version: "0.2.0", downloadBase: "https://example.com/d", page: "https://example.com/p"};
  assert.throws(() => assembleManifest({...base, fragments: [{platforms: {}}]}), /No platform/u);
  const fragments = [{platforms: {"linux-x86_64-appimage": {name: "a.AppImage", signature: "s"}}}];
  assert.throws(() => assembleManifest({...base, fragments, version: "latest"}), /not a version/u);
  assert.throws(() => assembleManifest({...base, fragments, downloadBase: "http://example.com/d"}), /https/u);
  assert.throws(() => assembleManifest({...base, fragments: [...fragments, ...fragments]}), /Two fragments/u);
});
