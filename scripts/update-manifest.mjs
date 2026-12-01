// The self-update manifest (latest.json) of a Studio release, in two steps
// that .github/workflows/build.yml runs (docs/releasing.md):
//
//   node scripts/update-manifest.mjs collect --bundle src-tauri/target/release/bundle --out fragment.json
//     on each system after `tauri build` made the updater files: which of them
//     this system contributes, with their signatures.
//
//   node scripts/update-manifest.mjs assemble --fragments <folder> --version 0.2.0
//       --download-base https://github.com/<owner>/<repo>/releases/download/v0.2.0
//       --page https://github.com/<owner>/<repo>/releases/tag/v0.2.0
//       [--notes notes.md] [--allow-http] --out latest.json
//     once, from every system's fragment. --allow-http is for a local test
//     of an update (docs/releasing.md), never a release.
//
// The files are referred to by the names a GitHub Release gives them (spaces
// become dots), so the installers attached by hand are the ones the manifest
// points at. Each platform is keyed `{os}-{arch}-{installer}`, the first key
// the updater looks for: only the formats the Studio installs itself have one
// (NSIS and MSI, the macOS app, the AppImage), so a .deb or .rpm never gets
// an AppImage.

import {existsSync, readdirSync, readFileSync, writeFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

/** Where `tauri build` puts each updatable format, and its updater key. */
const formats = [
  {os: "windows", installer: "nsis", folder: "nsis", suffix: "-setup.exe"},
  {os: "windows", installer: "msi", folder: "msi", suffix: ".msi"},
  {os: "darwin", installer: "app", folder: "macos", suffix: ".app.tar.gz"},
  {os: "linux", installer: "appimage", folder: "appimage", suffix: ".AppImage"},
];

const archNames = {x64: "x86_64", arm64: "aarch64", ia32: "i686", arm: "armv7"};

/** The name a GitHub Release gives an uploaded file. */
export function releaseAssetName(file) {
  return path.basename(file).replaceAll(" ", ".");
}

const versionPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;

/**
 * This system's updater files in `bundle` (src-tauri/target/release/bundle):
 * `{platforms: {key: {name, signature}}}`. A format without its .sig is left
 * out (the build made no updater artifacts for it).
 */
export function collectFragment(bundle, {platform = process.platform, arch = process.arch} = {}) {
  const os = {win32: "windows", darwin: "darwin", linux: "linux"}[platform];
  const updaterArch = archNames[arch];
  if (!os || !updaterArch) throw new Error(`No updater target for ${platform}-${arch}`);
  const platforms = {};
  for (const format of formats.filter((item) => item.os === os)) {
    const folder = path.join(bundle, format.folder);
    if (!existsSync(folder)) continue;
    const files = readdirSync(folder).filter((name) => name.endsWith(format.suffix) && existsSync(path.join(folder, `${name}.sig`)));
    if (files.length > 1) throw new Error(`${folder} has more than one ${format.suffix}: ${files.join(", ")}`);
    if (files.length === 0) continue;
    const signature = readFileSync(path.join(folder, `${files[0]}.sig`), "utf8").trim();
    if (!signature) throw new Error(`${files[0]}.sig is empty`);
    platforms[`${os}-${updaterArch}-${format.installer}`] = {name: releaseAssetName(files[0]), signature};
  }
  return {platforms};
}

/**
 * latest.json from the systems' fragments. `notes` is the release's short
 * notes (may be empty); `page` its full notes.
 */
export function assembleManifest({fragments, version, downloadBase, page, notes = "", pubDate = new Date(), allowHttp = false}) {
  const bare = String(version).replace(/^v/u, "");
  if (!versionPattern.test(bare)) throw new Error(`"${version}" is not a version`);
  const base = new URL(downloadBase.endsWith("/") ? downloadBase : `${downloadBase}/`);
  if (base.protocol !== "https:" && !(allowHttp && base.protocol === "http:")) throw new Error(`The download base must be https: ${downloadBase}`);
  const platforms = {};
  for (const fragment of fragments) {
    for (const [key, entry] of Object.entries(fragment?.platforms ?? {})) {
      if (platforms[key]) throw new Error(`Two fragments describe ${key}`);
      if (!entry?.name || !entry?.signature) throw new Error(`${key} has no file name or signature`);
      platforms[key] = {signature: entry.signature, url: new URL(encodeURIComponent(entry.name), base).href};
    }
  }
  if (Object.keys(platforms).length === 0) throw new Error("No platform has updater files");
  return {
    version: bare,
    notes: notes.trim(),
    pub_date: pubDate.toISOString(),
    page,
    platforms,
  };
}

function option(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function required(name) {
  const value = option(name);
  if (!value) {
    console.error(`--${name} is required`);
    process.exit(2);
  }
  return value;
}

function main() {
  const command = process.argv[2];
  if (command === "collect") {
    const fragment = collectFragment(required("bundle"));
    writeFileSync(required("out"), `${JSON.stringify(fragment, null, 2)}\n`);
    const keys = Object.keys(fragment.platforms);
    console.log(keys.length > 0 ? `Updater files for ${keys.join(", ")}` : "No updater files on this system");
  } else if (command === "assemble") {
    const folder = required("fragments");
    const fragments = readdirSync(folder, {recursive: true})
      .map(String)
      .filter((name) => name.endsWith(".json"))
      .map((name) => JSON.parse(readFileSync(path.join(folder, name), "utf8")));
    const notesFile = option("notes");
    const manifest = assembleManifest({
      fragments,
      version: required("version"),
      downloadBase: required("download-base"),
      page: required("page"),
      notes: notesFile && existsSync(notesFile) ? readFileSync(notesFile, "utf8") : "",
      allowHttp: process.argv.includes("--allow-http"),
    });
    writeFileSync(required("out"), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`latest.json for ${manifest.version}: ${Object.keys(manifest.platforms).join(", ")}`);
  } else {
    console.error("usage: node scripts/update-manifest.mjs collect|assemble ... (see the top of this file)");
    process.exit(2);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
