// Puts a PrismatiX engine inside the Studio, for a build whose users install
// nothing else (a test build for friends, before the packages are on npm):
//
//   node scripts/bundle-engine.mjs --packages <folder of the engine's npm tarballs> [--version <x.y.z>] [--preview <folder>]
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
//              (prismatix-preview.mjs/.wasm and preview-contract.json, from the
//              engine's `pnpm run build:wasm-preview -- --package <folder>`), which
//              draws the Studio's engine view (bridge/methods-preview.ts).
// The install uses the Node and npm the Studio ships (scripts/fetch-node.mjs).

import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {copyFile, mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import path from "node:path";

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
  console.error("usage: node scripts/bundle-engine.mjs --packages <folder of prisx-prismatix-*.tgz> [--preview <WASM Preview folder>]");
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
if (sums !== null) {
  const expected = new Map(sums.split(/\r?\n/u).map((line) => line.trim().split(/\s+\*?/u)).filter((parts) => parts.length === 2).map(([hash, name]) => [name, hash.toLowerCase()]));
  for (const name of names) {
    const actual = createHash("sha256").update(await readFile(path.join(source, name))).digest("hex");
    if (expected.get(name) !== actual) throw new Error(`${name} does not match ${path.join(source, "SHA256SUMS")}`);
  }
  console.log(`Checked ${names.length} tarballs against SHA256SUMS`);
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
if (previewSource) {
  // The engine view must be the same engine version as the CLI it ships with.
  const contract = JSON.parse(await readFile(path.join(previewSource, "preview-contract.json"), "utf8"));
  if (contract.engineVersion !== version)
    throw new Error(`${previewSource} is the WASM Preview of engine ${contract.engineVersion ?? "(unknown)"}, not ${version}`);
  if (!contract.surfaces?.includes("memory"))
    throw new Error(`${previewSource} is a WASM Preview without the memory surface the Studio draws with`);
  const preview = path.join(output, "preview");
  await mkdir(preview, {recursive: true});
  for (const name of ["prismatix-preview.mjs", "prismatix-preview.wasm", "preview-contract.json"])
    await copyFile(path.join(previewSource, name), path.join(preview, name));
}

const install = spawnSync(node, [npm, "install", "--omit=dev", "--no-audit", "--no-fund", "--no-package-lock"],
  {cwd: tools, stdio: "inherit"});
if (install.status !== 0) throw new Error(`npm install failed (${install.status ?? install.signal})`);
console.log(`Bundled PrismatiX ${version} (${host})${previewSource ? " with its WASM Preview" : ""} into ${path.relative(repo, output)}`);
