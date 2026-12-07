// A new project from the Studio's New project dialog opens without a single
// problem, whatever the author picks: every look (the built-in screens or a
// library set) × with or without the sample story × the sample cast or the
// placeholder art. Each project is made as Home makes it: `prismatix create`
// with createArgs, then what newProjectPlan says: the starter content
// (lib/library/starter-content.ts), then the look's files
// (components/library/apply.ts). The library's files are read as the
// installed Studio's page reads them (lib/library/library-files.ts): by the
// URL its build gives each file (a small one inlined as a data: URL) and with
// a fetch that obeys the Studio's content security policy (src-tauri/
// tauri.conf.json). The installed 0.1.0 Studio fetched the inlined provenance
// notes, the policy refused, and its new projects opened with three "not
// used" warnings that a test reading the files from disk did not see.
// Then `prismatix validate`, the check the Studio runs when a project opens,
// read into its problem list (lib/project/validation.ts), must be empty, and
// so must the artifact build every release and export starts with.
//
// Needs a built engine: PRISMATIX_ENGINE_ROOT pointing at a PrismatiXEngine
// checkout with packages/cli/dist. Skipped with a message otherwise.
//
//   PRISMATIX_ENGINE_ROOT=<engine> node --import ./tests/support/register.mjs --test tests/project/new-project-matrix.test.ts
// Run: pnpm test

import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {randomUUID} from "node:crypto";
import {existsSync, lstatSync, readdirSync, readFileSync, rmdirSync, statSync, unlinkSync} from "node:fs";
import {cp, mkdir, mkdtemp, readFile, rename, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, describe, test} from "node:test";
import {cliRecords} from "../../bridge/ndjson.ts";
import {createArgs, newProjectPlan} from "../../src/lib/project/create-flow.ts";
import {libraryFiles} from "../../src/lib/library/library-files.ts";
import {addStarterContent, type StarterIo} from "../../src/lib/library/starter-content.ts";
import {problemRecords} from "../../src/lib/project/validation.ts";
import {findItem, libraryContext, resolvePlan, unusedAfter} from "../../src/lib/library/catalog.ts";
import {listScreens, studioPathFor} from "../../src/lib/screens/files.ts";
import {styleIds} from "../../src/lib/library/styles.ts";
import {generateTsx} from "../../src/lib/screens/generate.ts";
import type {ProjectManifest} from "../../src/lib/project/types.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const cli = engineRoot ? path.join(engineRoot, "packages", "cli", "dist", "src", "cli.js") : "";
const skip = !engineRoot ? "PRISMATIX_ENGINE_ROOT is not set (point it at a built PrismatiXEngine checkout)"
  : !existsSync(cli) ? `${cli} is missing: build the engine first` : false;

const libraryAssets = path.resolve(import.meta.dirname, "../../src/lib/library/assets");
/** Large folders go under H:/prismatix-wt/tmp when that exists (the work drive), else the system temp folder. */
const scratch = existsSync("H:/prismatix-wt/tmp") ? "H:/prismatix-wt/tmp" : tmpdir();

function run(args: string[], cwd: string): {code: number | null; stdout: string; stderr: string} {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd, encoding: "utf8", timeout: 600_000, windowsHide: true,
    // The engine's own CLI for every command, as the Studio runs a project's (its packages link to that engine).
    env: {...process.env, PRISMATIX_NO_DELEGATE: "1"},
  });
  return {code: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? ""};
}

/**
 * The URL the Studio's build gives a library file: inlined as a data: URL
 * under Vite's build.assetsInlineLimit (4096 bytes; vite.config.ts keeps the
 * default, checked below), else a file of the page's own.
 */
const inlineLimit = 4096;
const mimeTypes: Record<string, string> = {".png": "image/png", ".jpg": "image/jpeg", ".txt": "text/plain", ".ttf": "font/ttf", ".woff2": "font/woff2"};
function builtUrl(key: string): string | undefined {
  const file = path.join(libraryAssets, key);
  if (!existsSync(file)) return undefined;
  if (statSync(file).size >= inlineLimit) return `/assets/${key}`;
  return `data:${mimeTypes[path.extname(key)] ?? "application/octet-stream"};base64,${readFileSync(file).toString("base64")}`;
}

/** The installed Studio's connect-src: what the page may fetch. */
const tauriConfig = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../src-tauri/tauri.conf.json"), "utf8")) as {
  app: {security: {csp: Record<string, string>}};
};
const connectSources = tauriConfig.app.security.csp["connect-src"]!.split(/\s+/u);
/** fetch as the Studio's page has it: a URL connect-src does not allow fails as a browser's does. */
async function studioFetch(url: string): Promise<Response> {
  const scheme = /^([a-z][a-z0-9+.-]*):/iu.exec(url)?.[1]?.toLowerCase();
  const allowed = scheme === undefined ? connectSources.includes("'self'") : connectSources.includes(`${scheme}:`);
  if (!allowed) throw new TypeError("Failed to fetch");
  return new Response(await readFile(path.join(libraryAssets, url.replace(/^\/assets\//u, ""))));
}

const library = libraryFiles(builtUrl, studioFetch);

const nodeIo: StarterIo = {
  read: (file) => readFile(file, "utf8").catch(() => null),
  async write(file, text) {
    await mkdir(path.dirname(file), {recursive: true});
    await writeFile(file, text);
  },
  async writeBytes(file, bytes) {
    await mkdir(path.dirname(file), {recursive: true});
    await writeFile(file, bytes);
  },
  library,
  async syncIds(root) {
    const synced = run(["ids", root, "--sync", "--write", "--json"], root);
    assert.equal(synced.code, 0, synced.stderr);
  },
  uuid: () => randomUUID(),
};

/** What Home's look does once the project opens (components/library/apply.ts addLibraryItem), on disk. */
async function applyLook(root: string, look: string) {
  const set = findItem(`set-${look}`);
  assert.ok(set, `the library has set-${look}`);
  const manifestPath = path.join(root, "prismatix.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as ProjectManifest;
  const aliases = (manifest.characters ?? []).map((character) => character.alias).filter((alias): alias is string => Boolean(alias));
  const plan = resolvePlan(set.plan(libraryContext(manifest, aliases)), manifest, (rel) => existsSync(path.join(root, rel)));
  for (const screen of plan.screens) {
    await nodeIo.write(path.join(root, screen.studioPath), `${JSON.stringify(screen.doc, null, 2)}\n`);
    await nodeIo.write(path.join(root, screen.tsxPath), generateTsx(screen.doc, path.basename(screen.studioPath)).text);
  }
  for (const file of plan.texts) await nodeIo.write(path.join(root, file.path), file.text);
  for (const asset of plan.assets) await nodeIo.writeBytes(path.join(root, asset.to), await library.bytes(asset.key));
  const next = plan.manifest(manifest);
  await writeFile(manifestPath, `${JSON.stringify(next, null, 2)}\n`);
  // The screens it took routes from go to the project's trash when nothing uses them (apply.ts trashReplaced).
  const sources: Record<string, string> = {};
  for (const file of filesUnder(root)) if (file.startsWith("Content/") && /\.(?:tsx|ts|jsx|js|mjs)$/u.test(file)) sources[file] = await readFile(path.join(root, file), "utf8");
  const trash = path.join(root, ".prismatix-studio", "trash", "matrix");
  for (const rel of unusedAfter(plan.rerouted, next, sources)) {
    for (const file of [rel, studioPathFor(rel)].filter((file) => existsSync(path.join(root, file)))) {
      await mkdir(path.dirname(path.join(trash, file)), {recursive: true});
      await rename(path.join(root, file), path.join(trash, file));
    }
  }
}

/** Every file under `root` (project-relative, forward slashes), node_modules and dot folders left out. */
function filesUnder(root: string, folder = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(path.join(root, folder), {withFileTypes: true})) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const rel = folder ? `${folder}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...filesUnder(root, rel));
    else out.push(rel);
  }
  return out;
}

/** Removes a folder, unlinking every link and junction first (never following one into the engine). */
function removeTree(folder: string) {
  const unlinkLinks = (directory: string) => {
    for (const entry of readdirSync(directory)) {
      const full = path.join(directory, entry);
      const info = lstatSync(full);
      if (info.isSymbolicLink()) {
        try { unlinkSync(full); } catch { rmdirSync(full); }
      } else if (info.isDirectory()) unlinkLinks(full);
    }
  };
  if (!existsSync(folder)) return;
  unlinkLinks(folder);
  return rm(folder, {recursive: true, force: true, maxRetries: 3});
}

/**
 * Whether the engine checkout has the native UI type registry its CLI finds on
 * its own (runtime-discovery.ts repoFallbackRoots, or its native package). A
 * project the Studio makes always has it, in its native package; an engine
 * built without the native runtime (CI's) has none, and then validate says
 * PXCLI1042 "Native UI property compatibility was not checked" for any project
 * with screens: a fact about this machine, not about the new project.
 */
function engineHasUiRegistry(): boolean {
  if (!engineRoot) return false;
  const roots = ["out/install/x64-release", "out/install/x64-relwithdebinfo", "out/install/x64-debug", "out/check/sdk-package",
    "out/build/x64-release/PrismatiXEngine", "out/build/x64-relwithdebinfo/PrismatiXEngine", "out/build/x64-debug/PrismatiXEngine",
    "build/PrismatiXEngine"].map((folder) => path.join(engineRoot, folder));
  const scope = path.join(engineRoot, "packages", "cli", "node_modules", "@prisx");
  if (existsSync(scope))
    roots.push(...readdirSync(scope).filter((name) => name.startsWith("prismatix-native-")).map((name) => path.join(scope, name)));
  return roots.some((root) => existsSync(path.join(root, "PrismatiXUiTypeRegistry.json")) ||
    existsSync(path.join(root, "share", "PrismatiX", "PrismatiXUiTypeRegistry.json")));
}
const unchecked = engineHasUiRegistry() ? new Set<string>() : new Set(["PXCLI1042"]);

/** What the Studio's problem list shows for a command's output (bridge/ndjson.ts, lib/project/validation.ts). */
const problemsOf = (output: {stdout: string; stderr: string}) =>
  problemRecords(cliRecords(output.stdout, output.stderr) as {severity?: string; code?: string; message?: string}[])
    .filter((record) => !unchecked.has(record.code ?? ""))
    .map((record) => `${record.code}: ${record.message}`);

test("the library's files are read as the installed Studio reads them", async () => {
  // The build inlines what the test inlines: vite.config.ts keeps Vite's default limit.
  assert.doesNotMatch(readFileSync(path.resolve(import.meta.dirname, "../../vite.config.ts"), "utf8"), /assetsInlineLimit/u);
  // The policy refuses an inlined file (as the 0.1.0 Studio found), and the page never fetches one.
  assert.ok(builtUrl("backgrounds/PROVENANCE.txt")!.startsWith("data:"));
  await assert.rejects(studioFetch(builtUrl("backgrounds/PROVENANCE.txt")!), /Failed to fetch/u);
  assert.match(await library.text("backgrounds/PROVENANCE.txt"), /street/iu);
  assert.ok((await library.bytes("backgrounds/street.jpg")).length > inlineLimit);
});

describe("a new project from the Studio validates without a warning", {skip}, () => {
  let parent = "";
  after(async () => {
    if (parent) await removeTree(parent);
  });

  for (const sample of [true, false]) {
    for (const cast of ["sample", "placeholder"] as const) {
      test(`sample story ${sample ? "on" : "off"}, ${cast} cast, every look`, {timeout: 900_000}, async () => {
        parent ||= await mkdtemp(path.join(scratch, "studio-new-project-"));
        const id = `matrix-${sample ? "story" : "empty"}-${cast}`;
        const created = run(createArgs({id, name: id, locale: "zh-TW", width: 1920, height: 1080, sample, cast}), parent);
        assert.equal(created.code, 0, created.stderr);
        const base = path.join(parent, id);
        for (const look of ["builtin", ...styleIds]) {
          // Each look in its own copy of the new project (its installed packages left behind: the engine's CLI validates).
          const root = path.join(parent, `${id}-${look}`);
          await cp(base, root, {recursive: true, filter: (source) => path.basename(source) !== "node_modules"});
          // Home (components/shell/Home.tsx): what the dialog adds after create, in its order.
          const plan = newProjectPlan({sample, cast, look});
          if (plan.starter) await addStarterContent(root.split(path.sep).join("/"), plan.starter, nodeIo);
          if (plan.look) await applyLook(root, plan.look);
          const where = `${id} with the ${look} look`;
          // Screens lists no file the game does not use (the starter's Title.tsx, once a set took its route).
          const manifestNow = JSON.parse(await readFile(path.join(root, "prismatix.json"), "utf8")) as ProjectManifest;
          const listed = listScreens("P", manifestNow, filesUnder(root).map((file) => ({path: `P/${file}`, kind: "file" as const, name: path.basename(file), size: 0, mtime: 0})));
          assert.deepEqual(listed.filter((entry) => !entry.registered).map((entry) => entry.source), [], `${where}: unregistered screens`);
          const checked = run(["validate", root, "--json"], root);
          assert.deepEqual(problemsOf(checked), [], `${where}: the problem list`);
          assert.equal(checked.code, 0, checked.stderr);
          // One-click release and the Web export start from this build (lib/ship/pipeline.ts).
          const built = run(["build", root, "--artifact-only", "--output", path.join(parent, `${id}-${look}-artifact`), "--json"], root);
          assert.deepEqual(problemsOf(built), [], `${where}: the artifact build`);
          assert.equal(built.code, 0, built.stderr);
        }
      });
    }
  }
});
