// Puts a PrismatiX engine inside the Studio, for a build whose users install
// nothing else (a test build for friends, before the packages are on npm):
//
//   node scripts/bundle-engine.mjs --packages <folder of the engine's npm tarballs> [--version <x.y.z>]
//     [--preview <prismatix-wasm-preview-<version>.tgz or folder> [--engine-commit <sha>]]
//     [--official <release folder of PrisX/prismatix-extensions> [--official-test-signatures]]
//   pnpm tauri build --config src-tauri/tauri.engine.conf.json
//
// The tarballs come from the engine's `node scripts/assemble-release.mjs
// assemble` (out/.../npm). src-tauri/engine-bundle/ (copied to
// <resources>/engine/) then holds:
//   packages/  prisx-prismatix-cli, -authoring-sdk, -runtime and this platform's
//              -native-<platform>-<arch> tarball (npm pack's names for
//              @prisx/prismatix-<name>); the bridge points
//              PRISMATIX_PACKAGES here, so `prismatix create` installs a new
//              project's tools from them instead of the registry.
//   tools/     those packages installed (with their npm dependencies), the CLI
//              the Studio runs when no project has one yet (create). Its
//              package.json names the tarballs: the Studio goes by that list
//              (bridge/engine-refs.ts carriedEngine), never by the folder.
//   preview/   with --preview: the engine's WASM Preview of the same version
//              (prismatix-preview.mjs/.wasm and preview-contract.json), which
//              draws the Studio's engine view: the Story stage, the Screens
//              editor and the Play panel (bridge/methods-preview.ts). Without
//              it an installed Studio shows only sketches there. From 0.1.0-rc.7
//              it is a release asset, prismatix-wasm-preview-<version>.tgz: given
//              as that archive, it must be listed in and match the SHA256SUMS
//              next to the tarballs when there is one. A folder (the engine's
//              `pnpm run build:wasm-preview -- --package <folder>`) is for local
//              builds. Its preview-contract.json must name this engine version,
//              and with --engine-commit that commit. The source map
//              (prismatix-preview.wasm.map) is left out: nothing in the Studio
//              reads it.
//   official/  with --official: the official extension packs, a release
//              folder of PrisX/prismatix-extensions (what `node tools/check.mjs`
//              writes to dist/ there: index.json, SHA256SUMS, the .pxext
//              files, packs/<name>/), copied unchanged once index.json matches
//              SHA256SUMS, every package matches both, and every pack accepts
//              this engine version. Native packages signed with a throwaway
//              key (a local or CI build of that repository) are refused unless
//              --official-test-signatures is given: a build for others takes
//              release-signed ones. The Extensions workspace lists them
//              (bridge/methods-official.ts, bridge/official-packs.ts).
// The install uses the Node and npm the Studio ships (scripts/fetch-node.mjs).

import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {cp, copyFile, mkdir, readdir, readFile, rm, stat, writeFile} from "node:fs/promises";
import path from "node:path";
import {gunzipSync} from "node:zlib";

const repo = path.resolve(import.meta.dirname, "..");
const output = path.join(repo, "src-tauri", "engine-bundle");
const nodeRoot = path.join(repo, "src-tauri", "node-runtime");

const option = (name) => {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
};
const source = option("packages");
const previewSource = option("preview");
if (!source) {
  console.error("usage: node scripts/bundle-engine.mjs --packages <folder of prisx-prismatix-*.tgz> [--preview <prismatix-wasm-preview-<version>.tgz or folder> [--engine-commit <sha>]]");
  process.exit(2);
}

const host = `${process.platform}-${process.arch}`;
const wanted = ["cli", "authoring-sdk", "runtime", `native-${host}`];
const tarballs = (await readdir(source)).filter((name) => name.endsWith(".tgz"));
// One engine version, named (--version) or the only one there: never the first a listing happens to show.
const versions = [...new Set(tarballs.map((name) => /^prisx-prismatix-cli-(.+)\.tgz$/u.exec(name)?.[1]).filter(Boolean))];
const version = option("version") ?? (versions.length === 1 ? versions[0] : undefined);
if (!version) {
  throw new Error(versions.length === 0 ? `${source} has no prisx-prismatix-cli-<version>.tgz`
    : `${source} holds the CLI at ${versions.join(", ")}; pass --version <one of them>`);
}
const names = wanted.map((name) => `prisx-prismatix-${name}-${version}.tgz`);
for (const name of names)
  if (!tarballs.includes(name)) throw new Error(`${source} has no ${name}`);
// Tarballs downloaded from an engine GitHub Release come with its SHA256SUMS
// (`<hash>  <file name>` per line); when it is there, every tarball used must match it.
const sums = await readFile(path.join(source, "SHA256SUMS"), "utf8").catch(() => null);
const expected = new Map((sums ?? "").split(/\r?\n/u).map((line) => line.trim().split(/\s+\*?/u)).filter((parts) => parts.length === 2).map(([hash, name]) => [name, hash.toLowerCase()]));
if (sums !== null) {
  for (const name of names) {
    const actual = createHash("sha256").update(await readFile(path.join(source, name))).digest("hex");
    if (expected.get(name) !== actual) throw new Error(`${name} does not match ${path.join(source, "SHA256SUMS")}`);
  }
  console.log(`Checked ${names.length} tarballs against SHA256SUMS`);
}

// Checked before anything is written: a Preview or a folder that does not hold up stops the build here.
const previewFiles = ["prismatix-preview.mjs", "prismatix-preview.wasm", "preview-contract.json"];
const preview = previewSource ? await readPreview(previewSource) : null;

/** The WASM Preview's files by name, from the release archive or a folder, checked against this engine. */
async function readPreview(from) {
  const files = new Map();
  if ((await stat(from)).isDirectory()) {
    for (const name of previewFiles) files.set(name, await readFile(path.join(from, name)).catch(() => null));
  } else {
    const bytes = await readFile(from);
    const name = path.basename(from);
    if (name !== `prismatix-wasm-preview-${version}.tgz`) throw new Error(`${from} is not prismatix-wasm-preview-${version}.tgz`);
    if (sums !== null) {
      if (!expected.has(name)) throw new Error(`${name} is not listed in ${path.join(source, "SHA256SUMS")}`);
      if (expected.get(name) !== createHash("sha256").update(bytes).digest("hex")) throw new Error(`${name} does not match ${path.join(source, "SHA256SUMS")}`);
      console.log(`Checked ${name} against SHA256SUMS`);
    }
    const entries = untar(gunzipSync(bytes));
    for (const file of previewFiles) files.set(file, entries.get(file) ?? null);
  }
  const missing = previewFiles.filter((name) => !files.get(name));
  if (missing.length > 0) throw new Error(`${from} has no ${missing.join(", ")}`);
  // The engine view must be the same engine version (and build) as the CLI it ships with.
  const contract = JSON.parse(files.get("preview-contract.json").toString("utf8"));
  if (contract.engineVersion !== version)
    throw new Error(`${from} is the WASM Preview of engine ${contract.engineVersion ?? "(unknown)"}, not ${version}`);
  const commit = option("engine-commit");
  if (commit && contract.engineCommit?.toLowerCase() !== commit.toLowerCase())
    throw new Error(`${from} was built from engine commit ${contract.engineCommit ?? "(unknown)"}, not ${commit}`);
  if (!contract.surfaces?.includes("memory"))
    throw new Error(`${from} is a WASM Preview without the memory surface the Studio draws with`);
  console.log(`Checked the WASM Preview: engine ${contract.engineVersion} at ${contract.engineCommit?.slice(0, 8) ?? "an unknown commit"}`);
  return files;
}

/** The regular files of a tar archive by base name (the Preview archive is flat). */
function untar(data) {
  const files = new Map();
  let offset = 0;
  let longName = null;
  while (offset + 512 <= data.length) {
    const header = data.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start, length) => header.subarray(start, start + length).toString("utf8").replace(/\0[\s\S]*$/u, "");
    const size = Number.parseInt(field(124, 12).trim() || "0", 8);
    const type = field(156, 1) || "0";
    const prefix = field(345, 155);
    const name = longName ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
    longName = null;
    const body = data.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (type === "x") longName = /\d+ path=([^\n]*)\n/u.exec(body.toString("utf8"))?.[1] ?? null;
    else if (type === "L") longName = body.toString("utf8").replace(/\0[\s\S]*$/u, "");
    else if (type === "0") files.set(name.split("/").pop(), body);
  }
  return files;
}

const officialSource = option("official");
let official = null;
if (officialSource) {
  // The Studio's own reader checks it (bridge/official-packs.ts checkOfficialRelease).
  const {checkOfficialRelease} = await import("../bridge/official-packs.ts");
  const root = path.resolve(officialSource);
  const {index, warnings} = await checkOfficialRelease(root, version, {testSignatures: process.argv.includes("--official-test-signatures")});
  for (const warning of warnings) console.warn(warning);
  official = {root, index};
}

await rm(output, {recursive: true, force: true});
const packages = path.join(output, "packages");
const tools = path.join(output, "tools");
await mkdir(packages, {recursive: true});
await mkdir(tools, {recursive: true});
for (const name of names) await copyFile(path.join(source, name), path.join(packages, name));

const node = path.join(nodeRoot, process.platform === "win32" ? "node.exe" : path.join("bin", "node"));
const npm = path.join(nodeRoot, process.platform === "win32" ? "" : "lib", "node_modules", "npm", "bin", "npm-cli.js");
await writeFile(path.join(tools, "package.json"), `${JSON.stringify({
  name: "prismatix-studio-engine", private: true,
  dependencies: Object.fromEntries(wanted.map((name, index) => [`@prisx/prismatix-${name}`, `file:../packages/${names[index]}`])),
}, null, 2)}\n`);
if (preview) {
  const folder = path.join(output, "preview");
  await mkdir(folder, {recursive: true});
  for (const name of previewFiles) await writeFile(path.join(folder, name), preview.get(name));
}

if (official) {
  await cp(official.root, path.join(output, "official"), {recursive: true, filter: (file) => !file.split(/[\\/]/u).includes("node_modules")});
  console.log(`Bundled the official packs (${official.index.commit?.slice(0, 8) ?? "unknown commit"}, engine ${official.index.engine.version}): ${official.index.packs.map((pack) => `${pack.id} ${pack.version}`).join(", ")}`);
}

const install = spawnSync(node, [npm, "install", "--omit=dev", "--no-audit", "--no-fund", "--no-package-lock"],
  {cwd: tools, stdio: "inherit"});
if (install.status !== 0) throw new Error(`npm install failed (${install.status ?? install.signal})`);
console.log(`Bundled PrismatiX ${version} (${host})${preview ? " with its WASM Preview" : ""} into ${path.relative(repo, output)}`);
