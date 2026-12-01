#!/usr/bin/env node
// Collects the licences of everything the Studio ships into one text file,
// public/third-party-notices.txt, which About shows ("Third-party
// licences"). It runs before every build (package.json "build"), so the list
// follows the dependencies; it is never written by hand.
//
// - npm: the production dependencies (`pnpm licenses list --prod --json`);
// - cargo: the crates the desktop shell links (`cargo metadata`, normal
//   dependencies reachable from the Studio's crate, every platform);
// - the engine inside the Studio (src-tauri/engine-bundle/tools/node_modules,
//   scripts/bundle-engine.mjs), when this build carries one;
// - the Node.js runtime that comes with the app (src-tauri/node-runtime), when present.
//
// A source that cannot be listed is a warning in a local build and an error
// in CI (CI is set), so a release never ships an incomplete list.
//
// Each package lists its licence; the licence texts found in the packages
// follow once each, with the packages that carry the same text.
//
//   node scripts/collect-licenses.mjs [--out <file>] [--quiet]

import {execFileSync, execSync} from "node:child_process";
import {createHash} from "node:crypto";
import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const out = args.includes("--out") ? path.resolve(args[args.indexOf("--out") + 1]) : path.join(root, "public", "third-party-notices.txt");
const quiet = args.includes("--quiet");
const windows = process.platform === "win32";

const licenseFile = /^(?:licen[cs]e|copying|notice|unlicense)(?:[-_.][\w.-]*)?$/iu;

/** The licence and notice texts in a package folder. */
function licenseTexts(directory) {
  if (!directory || !existsSync(directory)) return [];
  let names;
  try {
    names = readdirSync(directory);
  } catch {
    return [];
  }
  return names
    .filter((name) => licenseFile.test(name))
    .sort()
    .map((name) => {
      try {
        return readFileSync(path.join(directory, name), "utf8").replaceAll("\r\n", "\n").trim();
      } catch {
        return "";
      }
    })
    .filter(Boolean);
}

function npmPackages() {
  // A fixed command line (pnpm is a .cmd script on Windows, which only runs through a shell).
  const text = execSync("pnpm licenses list --prod --json", {
    cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"],
  });
  const grouped = JSON.parse(text);
  const packages = [];
  for (const [license, entries] of Object.entries(grouped)) {
    for (const entry of entries) {
      entry.versions.forEach((version, index) => packages.push({
        name: entry.name, version, license: entry.license ?? license, url: entry.homepage ?? "",
        directory: entry.paths?.[index] ?? entry.paths?.[0],
      }));
    }
  }
  return packages;
}

function cargoPackages() {
  // Offline: the crates are in Cargo.lock and the local registry already; listing them needs no network.
  const text = execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", "--offline", "--manifest-path", path.join(root, "src-tauri", "Cargo.toml")], {
    cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"],
  });
  const metadata = JSON.parse(text);
  const byId = new Map(metadata.packages.map((item) => [item.id, item]));
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  // Normal (linked) dependencies from the Studio's own crate; build scripts and dev-only crates are not shipped.
  const seen = new Set();
  const queue = [metadata.resolve.root];
  while (queue.length > 0) {
    const id = queue.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of nodes.get(id)?.deps ?? []) {
      if (dep.dep_kinds.some((kind) => kind.kind === null)) queue.push(dep.pkg);
    }
  }
  seen.delete(metadata.resolve.root);
  return [...seen].map((id) => byId.get(id)).filter(Boolean).map((item) => ({
    name: item.name, version: item.version, license: item.license ?? (item.license_file ? `see ${item.license_file}` : "unknown"),
    url: item.repository ?? item.homepage ?? "", directory: path.dirname(item.manifest_path),
  }));
}

/** Every package installed under the bundled engine's node_modules (nested ones too). */
function enginePackages() {
  const modules = path.join(process.env.PRISMATIX_ENGINE_BUNDLE || path.join(root, "src-tauri", "engine-bundle"), "tools", "node_modules");
  if (!existsSync(modules)) return [];
  const packages = [];
  const seen = new Set();
  const visit = (folder) => {
    let names;
    try {
      names = readdirSync(folder, {withFileTypes: true});
    } catch {
      return;
    }
    for (const entry of names) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      if (entry.name.startsWith(".")) continue;
      const directory = path.join(folder, entry.name);
      if (entry.name.startsWith("@")) {
        visit(directory);
        continue;
      }
      let manifest;
      try {
        manifest = JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8"));
      } catch {
        continue;
      }
      const key = `${manifest.name}@${manifest.version}`;
      if (!seen.has(key)) {
        seen.add(key);
        const repository = typeof manifest.repository === "string" ? manifest.repository : manifest.repository?.url;
        const license = typeof manifest.license === "string" ? manifest.license : manifest.license?.type ?? "unknown";
        packages.push({name: manifest.name ?? entry.name, version: manifest.version ?? "", license, url: manifest.homepage ?? repository ?? "", directory});
      }
      visit(path.join(directory, "node_modules"));
    }
  };
  visit(modules);
  return packages;
}

function nodeRuntime() {
  const directory = path.join(root, "src-tauri", "node-runtime");
  if (!existsSync(directory)) return [];
  let version = "";
  try {
    version = execFileSync(path.join(directory, windows ? "node.exe" : path.join("bin", "node")), ["--version"], {encoding: "utf8"}).trim().replace(/^v/u, "");
  } catch {
    // Listed without a version.
  }
  return [{name: "Node.js", version, license: "MIT (and the licences in its LICENSE file)", url: "https://nodejs.org", directory}];
}

function section(title, packages, texts) {
  const lines = [`== ${title} (${packages.length}) ==`, ""];
  for (const item of packages.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))) {
    const ids = licenseTexts(item.directory).map((body) => {
      const hash = createHash("sha256").update(body).digest("hex").slice(0, 12);
      const entry = texts.get(hash) ?? {body, users: []};
      entry.users.push(`${item.name} ${item.version}`);
      texts.set(hash, entry);
      return hash;
    });
    lines.push(`${item.name} ${item.version}`.trim() + ` | ${item.license}${item.url ? ` | ${item.url}` : ""}${ids.length ? ` | text ${ids.join(", ")}` : ""}`);
  }
  lines.push("");
  return lines;
}

const texts = new Map();
const parts = [
  "PrismatiX Studio: third-party notices",
  "",
  "PrismatiX Studio includes the software listed below. Each entry names its",
  "licence; the licence texts found in the packages follow at the end, each",
  "once, with the packages that carry it.",
  "",
];
const failures = [];
const collect = (title, read) => {
  try {
    parts.push(...section(title, read(), texts));
  } catch (error) {
    failures.push(`${title}: ${error.message.split("\n")[0]}`);
  }
};
collect("JavaScript packages (npm)", npmPackages);
collect("Rust crates (cargo)", cargoPackages);
collect("The bundled engine and its packages (npm)", enginePackages);
collect("Bundled runtime", nodeRuntime);
parts.push(`== Licence texts (${texts.size}) ==`, "");
for (const [hash, {body, users}] of [...texts].sort((a, b) => a[0].localeCompare(b[0]))) {
  parts.push(`--- text ${hash}: ${users.join(", ")}`, "", body, "");
}
mkdirSync(path.dirname(out), {recursive: true});
writeFileSync(out, `${parts.join("\n").trimEnd()}\n`);
if (!quiet) console.log(`collect-licenses: ${path.relative(root, out)} (${texts.size} licence texts)`);
if (failures.length > 0) {
  const ci = !!process.env.CI;
  console.error(`collect-licenses: ${ci ? "error" : "warning"}: could not list ${failures.join("; ")}`);
  if (ci) process.exitCode = 1;
}
