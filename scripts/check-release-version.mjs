// Fails when a release tag and the app's version numbers disagree.
//
//   node scripts/check-release-version.mjs v0.2.0
//
// package.json, src-tauri/tauri.conf.json and src-tauri/Cargo.toml must all say
// 0.2.0 (the build workflow runs this on tags `v*`; docs/releasing.md).

import {readFileSync} from "node:fs";
import path from "node:path";

const repo = path.resolve(import.meta.dirname, "..");
const read = (file) => readFileSync(path.join(repo, file), "utf8");

const tag = process.argv[2]?.replace(/^v/u, "");
if (!tag) {
  console.error("usage: node scripts/check-release-version.mjs v<version>");
  process.exit(2);
}

const found = {
  "package.json": JSON.parse(read("package.json")).version,
  "src-tauri/tauri.conf.json": JSON.parse(read("src-tauri/tauri.conf.json")).version,
  "src-tauri/Cargo.toml": /^version\s*=\s*"([^"]+)"/mu.exec(read("src-tauri/Cargo.toml"))?.[1],
};

const wrong = Object.entries(found).filter(([, version]) => version !== tag);
for (const [file, version] of wrong) console.error(`::error file=${file}::version is ${version ?? "missing"}, the tag says ${tag}`);
if (wrong.length > 0) process.exit(1);
console.log(`package.json, tauri.conf.json and Cargo.toml all say ${tag}`);
