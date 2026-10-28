// Module-resolution hook for tests that load the Studio's own source.
//
// The app is bundled by Vite, which resolves `@/` aliases and extensionless
// imports; plain Node does neither. This hook adds just that:
//
// - `@/x` resolves through tsconfig.json's `paths` (to src/x.ts, x.tsx or
//   x/index.ts);
// - a relative import without an extension, from a file of the project (not
//   node_modules), finds the .ts/.tsx file it means;
// - browser-only packages named in `stubs` load a test double instead.
//
// Everything else goes to Node's own resolution, so tests that import
// `../../src/.../x.ts` directly are unaffected.
import {existsSync, readFileSync, statSync} from "node:fs";
import path from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** Packages that need a browser, replaced for tests. */
const stubs = new Map([["sonner", path.join(root, "tests/support/sonner-stub.ts")]]);

function readPaths() {
  try {
    const config = JSON.parse(readFileSync(path.join(root, "tsconfig.json"), "utf8"));
    const paths = config.compilerOptions?.paths;
    if (paths) return Object.entries(paths);
  } catch {
    // Fall through to the default below.
  }
  return [["@/*", ["./src/*"]]];
}

const aliases = readPaths();
const sourceExtensions = [".ts", ".tsx"];

const isFile = (file) => existsSync(file) && statSync(file).isFile();

/** The source file a path without (or with) an extension names. */
function findSource(base) {
  if (isFile(base) && /\.(?:[cm]?[jt]sx?|json)$/u.test(base)) return base;
  for (const extension of sourceExtensions) if (isFile(base + extension)) return base + extension;
  for (const extension of sourceExtensions) if (isFile(path.join(base, `index${extension}`))) return path.join(base, `index${extension}`);
  return null;
}

function alias(specifier) {
  for (const [pattern, targets] of aliases) {
    const star = pattern.indexOf("*");
    if (star < 0 ? specifier !== pattern : !specifier.startsWith(pattern.slice(0, star)) || !specifier.endsWith(pattern.slice(star + 1))) continue;
    const matched = star < 0 ? "" : specifier.slice(star, specifier.length - (pattern.length - star - 1));
    for (const target of targets) {
      const found = findSource(path.resolve(root, target.replace("*", matched)));
      if (found) return found;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  const stub = stubs.get(specifier);
  if (stub) return {url: pathToFileURL(stub).href, shortCircuit: true};
  if (specifier.startsWith("@/")) {
    const found = alias(specifier);
    if (found) return {url: pathToFileURL(found).href, shortCircuit: true};
  } else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:") && !context.parentURL.includes("/node_modules/")) {
    const parent = fileURLToPath(context.parentURL);
    const found = findSource(path.resolve(path.dirname(parent), specifier));
    // An explicit extension is Node's to resolve; only the missing ones are added here.
    if (found && !/\.(?:[cm]?[jt]sx?|json)$/u.test(specifier)) return {url: pathToFileURL(found).href, shortCircuit: true};
  }
  return nextResolve(specifier, context);
}
