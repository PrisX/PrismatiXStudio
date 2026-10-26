// Puts a PrismatiX engine inside the Studio, for a build whose users install
// nothing else (a test build for friends, before the packages are on npm):
//
//   node scripts/bundle-engine.mjs --packages <folder of the engine's npm tarballs>
//   pnpm tauri build --config src-tauri/tauri.engine.conf.json
//
// The tarballs come from the engine's `node scripts/assemble-release.mjs
// assemble` (out/.../npm). src-tauri/engine-bundle/ (copied to
// <resources>/engine/) then holds:
//   packages/  prismatix-cli, -authoring-sdk, -runtime and this platform's
//              -native-<platform>-<arch> tarball; the bridge points
//              PRISMATIX_PACKAGES here, so `prismatix create` installs a new
//              project's tools from them instead of the registry.
//   tools/     those packages installed (with their npm dependencies), the CLI
//              the Studio runs when no project has one yet (create).
// The install uses the Node and npm the Studio ships (scripts/fetch-node.mjs).

import {spawnSync} from "node:child_process";
import {copyFile, mkdir, readdir, rm, writeFile} from "node:fs/promises";
import path from "node:path";

const repo = path.resolve(import.meta.dirname, "..");
const output = path.join(repo, "src-tauri", "engine-bundle");
const nodeRoot = path.join(repo, "src-tauri", "node-runtime");

const flag = process.argv.indexOf("--packages");
const source = flag >= 0 ? process.argv[flag + 1] : undefined;
if (!source) {
  console.error("usage: node scripts/bundle-engine.mjs --packages <folder of prismatix-*.tgz>");
  process.exit(2);
}

const host = `${process.platform}-${process.arch}`;
const wanted = ["cli", "authoring-sdk", "runtime", `native-${host}`];
const tarballs = (await readdir(source)).filter((name) => name.endsWith(".tgz"));
const version = tarballs.find((name) => name.startsWith("prismatix-cli-"))?.slice("prismatix-cli-".length, -".tgz".length);
if (!version) throw new Error(`${source} has no prismatix-cli-<version>.tgz`);
const names = wanted.map((name) => `prismatix-${name}-${version}.tgz`);
for (const name of names)
  if (!tarballs.includes(name)) throw new Error(`${source} has no ${name}`);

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
  dependencies: Object.fromEntries(wanted.map((name, index) => [`@prismatix/${name}`, `file:../packages/${names[index]}`])),
}, null, 2)}\n`);
const install = spawnSync(node, [npm, "install", "--omit=dev", "--no-audit", "--no-fund", "--no-package-lock"],
  {cwd: tools, stdio: "inherit"});
if (install.status !== 0) throw new Error(`npm install failed (${install.status ?? install.signal})`);
console.log(`Bundled PrismatiX ${version} (${host}) into ${path.relative(repo, output)}`);
