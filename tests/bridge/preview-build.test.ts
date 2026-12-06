// preview.build runs `prismatix build --artifact-only` like every other CLI
// command (bridge/methods-preview.ts through cli.exec): in a warm CLI worker
// when the CLI offers its api, in a `node cli.js` process otherwise, with the
// same result either way. The CLI is a stand-in written to a temp folder.
// Run: pnpm test

import {trustProject} from "../support/bridge-settings.ts";
import assert from "node:assert/strict";
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {afterEach, test} from "node:test";
import {stopCliWorkers} from "../../bridge/cli-workers.ts";
import {methods} from "../../bridge/methods-preview.ts";

// Both write the output listing and answer the `built` record; `via` says which ran.
const buildSource = (via: string) => `
  const output = args[args.indexOf("--output") + 1];
  const {mkdirSync, writeFileSync} = await import("node:fs");
  const path = await import("node:path");
  mkdirSync(path.join(output, "Runtime"), {recursive: true});
  writeFileSync(path.join(output, "Runtime", "main.pxir"), "ir");
  writeFileSync(path.join(output, ".prismatix-output.json"), JSON.stringify({files: {"Runtime/main.pxir": "abc", Runtime: "directory"}}));
  say(JSON.stringify({event: "progress", message: "compiling"}));
  say(JSON.stringify({severity: "warning", code: "PX1", message: "${via}"}));
  say(JSON.stringify({built: true, output, runtimeIr: "Runtime/main.pxir", sourceMap: "Runtime/main.pxmap"}));
`;

const apiSource = `
export async function runCommand(args, {onOutput}) {
  const say = (line) => onOutput("stdout", line + "\\n");
  ${buildSource("worker")}
  return {exitCode: 0};
}
`;

const cliSource = `
const args = process.argv.slice(2);
const say = (line) => process.stdout.write(line + "\\n");
${buildSource("process")}
`;

async function fakeProject(withApi: boolean) {
  const root = await mkdtemp(path.join(tmpdir(), "studio-preview-build-"));
  trustProject(root);
  const dist = path.join(root, "node_modules", "@prisx", "prismatix-cli", "dist", "src");
  await mkdir(dist, {recursive: true});
  await writeFile(path.join(dist, "cli.js"), cliSource);
  if (withApi) await writeFile(path.join(dist, "api.js"), apiSource);
  await writeFile(path.join(root, "node_modules", "@prisx", "prismatix-cli", "package.json"), JSON.stringify({name: "@prisx/prismatix-cli", version: "0.0.0"}));
  return root;
}

interface Build {
  ok: boolean;
  output: string;
  runtimeIr: string;
  files: {path: string; sha256: string; size: number}[];
  diagnostics: {severity: string; code: string; message: string}[];
  generation: number;
}
const build = (projectRoot: string) =>
  (methods["preview.build"] as (params: object, context: object) => Promise<Build>)({projectRoot, force: true}, {emit: () => {}});

afterEach(() => stopCliWorkers(200));

for (const withApi of [true, false]) {
  test(`preview.build runs in ${withApi ? "a CLI worker" : "a process"} when the CLI ${withApi ? "offers" : "lacks"} the api`, async () => {
    const root = await fakeProject(withApi);
    try {
      const first = await build(root);
      assert.equal(first.ok, true);
      assert.equal(first.runtimeIr, "Runtime/main.pxir");
      assert.deepEqual(first.files, [{path: "Runtime/main.pxir", sha256: "abc", size: 2}]);
      assert.deepEqual(first.diagnostics, [{severity: "warning", code: "PX1", message: withApi ? "worker" : "process"}]);
      const second = await build(root);
      assert.equal(second.generation, first.generation + 1);
    } finally {
      await stopCliWorkers(200);
      await rm(root, {recursive: true, force: true});
    }
  });
}
