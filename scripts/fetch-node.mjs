// Puts the Node.js runtime the Studio ships with into src-tauri/node-runtime/,
// which the Tauri bundle copies to <resources>/node/. The bridge, the
// prismatix CLI it starts and the package manager `prismatix create` runs all
// use this one Node, so users install nothing.
//
//   node scripts/fetch-node.mjs [--target <rust triple>] [--optional]
//   node scripts/fetch-node.mjs --pins     print the pin table for NODE_VERSION
//
// The archive comes from nodejs.org/dist at build time (never from git) and is
// cached in node_modules/.cache/prismatix-node/. It must match the SHA-256
// pinned below AND the line in the release's SHASUMS256.txt fetched over
// HTTPS. The pins were copied from a SHASUMS256.txt.asc whose signature was
// checked with gpg against the Node.js release keys
// (github.com/nodejs/release-keys); `--pins` repeats that check when gpg has
// the keys, so changing NODE_VERSION means: run --pins, paste, commit.
//
// What is kept: the node executable, npm without its manual (the CLI's fallback package manager:
// `prismatix create` runs npm-cli.js beside process.execPath when pnpm is not
// installed) with its npm/npx shims, and the licence. Corepack is left out
// (Node 25 drops it too); a pnpm the user installed is still found on PATH and
// runs on this Node.
//
// --target defaults to TAURI_ENV_TARGET_TRIPLE (Tauri sets it for
// beforeBuildCommand/beforeDevCommand), else the machine running the script.
// --optional (used by `tauri dev`) turns a failure into a warning: a dev
// build then falls back to the system Node.

import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {createReadStream, createWriteStream, existsSync} from "node:fs";
import {chmod, copyFile, cp, mkdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import path from "node:path";
import {Readable} from "node:stream";
import {pipeline} from "node:stream/promises";

export const NODE_VERSION = "24.22.0";

/** SHA-256 of each release archive, from the GPG-verified SHASUMS256.txt. */
const PINS = {
  "node-v24.22.0-win-x64.zip": "f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3",
  "node-v24.22.0-win-arm64.zip": "3a5c209a5bc59e65b3bc0fa13ed5e166a26bd3d55332847f498b76b037408d61",
  "node-v24.22.0-darwin-arm64.tar.gz": "6a9724d9b50a5f22b4816cded441b5a8d9ddae546191a5e5b7efa5a5e2ee26d5",
  "node-v24.22.0-darwin-x64.tar.gz": "495e3f273c645f3c4677d438304cdfc701729ea5dec5728f5c8e76a2dece4b91",
  "node-v24.22.0-linux-x64.tar.gz": "28ea0a438de9a13bd7891fd758eee6c7819ee8af5442dfd8d45bd65e56d4228c",
  "node-v24.22.0-linux-arm64.tar.gz": "b7e7991d5407815adfa74a2a9cd4db683552c8ce32ff4a295c22e972849c3f5d",
};

/** Rust target triple → Node's platform-arch and archive type. */
const TARGETS = {
  "x86_64-pc-windows-msvc": {platform: "win-x64", archive: "zip"},
  "aarch64-pc-windows-msvc": {platform: "win-arm64", archive: "zip"},
  "aarch64-apple-darwin": {platform: "darwin-arm64", archive: "tar.gz"},
  "x86_64-apple-darwin": {platform: "darwin-x64", archive: "tar.gz"},
  "x86_64-unknown-linux-gnu": {platform: "linux-x64", archive: "tar.gz"},
  "aarch64-unknown-linux-gnu": {platform: "linux-arm64", archive: "tar.gz"},
};

const repo = path.resolve(import.meta.dirname, "..");
const output = path.join(repo, "src-tauri", "node-runtime");
const cache = path.join(repo, "node_modules", ".cache", "prismatix-node");
const dist = `https://nodejs.org/dist/v${NODE_VERSION}`;

const argv = process.argv.slice(2);
const option = (name) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
};

function hostTriple() {
  const arch = {x64: "x86_64", arm64: "aarch64"}[process.arch];
  const rest = {win32: "pc-windows-msvc", darwin: "apple-darwin", linux: "unknown-linux-gnu"}[process.platform];
  return arch && rest ? `${arch}-${rest}` : `${process.arch}-${process.platform}`;
}

async function download(url, file) {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`GET ${url}: HTTP ${response.status}`);
  await mkdir(path.dirname(file), {recursive: true});
  const partial = `${file}.part`;
  await pipeline(Readable.fromWeb(response.body), createWriteStream(partial));
  await rename(partial, file);
}

async function sha256(file) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

/** The archive's line in SHASUMS256.txt, fetched over HTTPS (cached). */
async function publishedSum(name) {
  const file = path.join(cache, `SHASUMS256-v${NODE_VERSION}.txt`);
  if (!existsSync(file)) await download(`${dist}/SHASUMS256.txt`, file);
  const line = (await readFile(file, "utf8")).split("\n").find((entry) => entry.trim().endsWith(`  ${name}`));
  if (!line) throw new Error(`${name} is not listed in ${dist}/SHASUMS256.txt`);
  return line.split(/\s+/u)[0];
}

function run(command, args) {
  const result = spawnSync(command, args, {stdio: ["ignore", "inherit", "inherit"]});
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (${result.error?.message ?? result.status})`);
}

/** bsdtar reads zip too; on Windows use the system one, not Git's GNU tar. */
function tarCommand() {
  if (process.platform === "win32") {
    const system = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
    if (existsSync(system)) return system;
  }
  return "tar";
}

const npmShim = (script) => `#!/bin/sh
# ${script} on the Node.js PrismatiX Studio ships with.
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec "$here/node" "$here/../lib/node_modules/npm/bin/${script}-cli.js" "$@"
`;

async function prepare(triple) {
  const target = TARGETS[triple];
  if (!target) throw new Error(`No Node.js runtime is set up for ${triple} (known: ${Object.keys(TARGETS).join(", ")}). Build one architecture at a time.`);
  const base = `node-v${NODE_VERSION}-${target.platform}`;
  const name = `${base}.${target.archive}`;
  const pinned = PINS[name];
  if (!pinned) throw new Error(`${name} has no pinned SHA-256; run node scripts/fetch-node.mjs --pins and update PINS`);

  const stampFile = path.join(output, "runtime.json");
  const stamp = {version: NODE_VERSION, target: triple, archive: name, sha256: pinned};
  if (existsSync(stampFile)) {
    const current = JSON.parse(await readFile(stampFile, "utf8"));
    if (JSON.stringify(current) === JSON.stringify(stamp)) {
      console.log(`fetch-node: Node.js ${NODE_VERSION} for ${triple} is already in place`);
      return;
    }
  }

  const archive = path.join(cache, name);
  if (existsSync(archive) && (await sha256(archive)) !== pinned) await rm(archive);
  if (!existsSync(archive)) {
    console.log(`fetch-node: downloading ${dist}/${name}`);
    await download(`${dist}/${name}`, archive);
  }
  const actual = await sha256(archive);
  if (actual !== pinned) {
    await rm(archive, {force: true});
    throw new Error(`${name}: SHA-256 ${actual} does not match the pinned ${pinned}`);
  }
  const published = await publishedSum(name);
  if (published !== pinned) throw new Error(`${name}: SHASUMS256.txt lists ${published}, the pin is ${pinned}`);

  const scratch = path.join(cache, `extract-${process.pid}`);
  await rm(scratch, {recursive: true, force: true});
  await mkdir(scratch, {recursive: true});
  try {
    run(tarCommand(), ["-xf", archive, "-C", scratch]);
    const from = path.join(scratch, base);
    const staged = `${output}.staging`;
    await rm(staged, {recursive: true, force: true});
    await mkdir(staged, {recursive: true});
    if (target.platform.startsWith("win")) {
      await copyFile(path.join(from, "node.exe"), path.join(staged, "node.exe"));
      for (const shim of ["npm.cmd", "npx.cmd"]) await copyFile(path.join(from, shim), path.join(staged, shim));
      await cp(path.join(from, "node_modules", "npm"), path.join(staged, "node_modules", "npm"), {recursive: true});
    } else {
      await mkdir(path.join(staged, "bin"), {recursive: true});
      await copyFile(path.join(from, "bin", "node"), path.join(staged, "bin", "node"));
      await chmod(path.join(staged, "bin", "node"), 0o755);
      // The archive's bin/npm and bin/npx are symlinks, which a bundle copy
      // would flatten into broken scripts: small shims instead.
      for (const script of ["npm", "npx"]) {
        await writeFile(path.join(staged, "bin", script), npmShim(script));
        await chmod(path.join(staged, "bin", script), 0o755);
      }
      await cp(path.join(from, "lib", "node_modules", "npm"), path.join(staged, "lib", "node_modules", "npm"), {recursive: true});
    }
    // npm's manual pages are only read by `npm help`.
    const npm = target.platform.startsWith("win") ? path.join(staged, "node_modules", "npm") : path.join(staged, "lib", "node_modules", "npm");
    for (const folder of ["docs", "man"]) await rm(path.join(npm, folder), {recursive: true, force: true});
    await copyFile(path.join(from, "LICENSE"), path.join(staged, "LICENSE"));
    await writeFile(path.join(staged, "runtime.json"), `${JSON.stringify(stamp, null, 2)}\n`);
    await rm(output, {recursive: true, force: true});
    await rename(staged, output);
  } finally {
    await rm(scratch, {recursive: true, force: true});
  }
  console.log(`fetch-node: Node.js ${NODE_VERSION} for ${triple} → ${path.relative(repo, output)}`);
}

/** Prints PINS for NODE_VERSION, after gpg checks SHASUMS256.txt.asc when it can. */
async function printPins() {
  const asc = path.join(cache, `SHASUMS256-v${NODE_VERSION}.txt.asc`);
  await download(`${dist}/SHASUMS256.txt.asc`, asc);
  const verified = spawnSync("gpg", ["--batch", "--verify", asc], {encoding: "utf8"});
  if (verified.error) console.error("fetch-node: gpg is not installed; the sums below are only as good as HTTPS");
  else if (verified.status !== 0) {
    console.error(verified.stderr);
    throw new Error("gpg could not verify SHASUMS256.txt.asc (import github.com/nodejs/release-keys first)");
  } else console.error(verified.stderr.split("\n").filter((line) => /Good signature/u.test(line)).join("\n"));
  const text = await readFile(asc, "utf8");
  const wanted = new Set(Object.values(TARGETS).map((target) => `node-v${NODE_VERSION}-${target.platform}.${target.archive}`));
  for (const line of text.split("\n")) {
    const [sum, name] = line.trim().split(/\s+/u);
    if (wanted.has(name)) console.log(`  "${name}": "${sum}",`);
  }
}

try {
  if (argv.includes("--pins")) await printPins();
  else await prepare(option("target") ?? process.env.TAURI_ENV_TARGET_TRIPLE ?? hostTriple());
} catch (error) {
  if (!argv.includes("--optional")) {
    console.error(`fetch-node: ${error.message}`);
    process.exit(1);
  }
  console.warn(`fetch-node: ${error.message}\nfetch-node: continuing without a bundled Node.js; the app will use the system one`);
  // Tauri checks that every resource path exists, even in development.
  if (!existsSync(output)) {
    await mkdir(output, {recursive: true});
    await writeFile(path.join(output, "README.txt"), "No Node.js runtime was fetched; run node scripts/fetch-node.mjs.\n");
  }
}
