// Non-execution, proven with the real engine. A project whose title screen
// computes a word ("ran42", which its source never spells out) and shows it.
// Not trusted: the bridge refuses, and the word appears nowhere. Trusted: the
// same call runs the screen, and the word appears in what the call returns
// or in the compiled screen it writes (so these tests can fail). The engine
// runs screens in a permission-limited process (docs/security.md), so a
// screen cannot prove it ran by writing a file of its own; its output does.
// A manifest pointing into node_modules or .git is refused in both states:
// by the Studio while untrusted, by the engine itself once trusted.
//
// Needs a built engine: PRISMATIX_ENGINE_ROOT pointing at a PrismatiXEngine
// checkout whose packages/cli/dist is newer than its sources. Skipped with
// a message otherwise (pnpm test runs without it). The engine is only read.
//
//   PRISMATIX_ENGINE_ROOT=<engine> node --import ./tests/support/register.mjs --test tests/bridge/trust-real-engine.test.ts
// Run: pnpm test

import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {existsSync, readdirSync, statSync} from "node:fs";
import {mkdir, mkdtemp, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {request as httpRequest} from "node:http";
import {tmpdir} from "node:os";
import path from "node:path";
import {describe, test} from "node:test";

const token = "real-trust-token-0123456789";
type Reply = {result?: Record<string, unknown> | null; error?: {code: string; message: string}};
type Rpc = (method: string, params: unknown) => Promise<Reply>;

/** The engine to run, or why there is none. */
function engine(): {root: string} | {skip: string} {
  const root = process.env.PRISMATIX_ENGINE_ROOT;
  if (!root) return {skip: "PRISMATIX_ENGINE_ROOT is not set (point it at a built PrismatiXEngine checkout to prove non-execution with the real engine)"};
  const cli = path.join(root, "packages", "cli", "dist", "src", "cli.js");
  if (!existsSync(cli)) return {skip: `${cli} is missing: build the engine first`};
  const built = statSync(cli).mtimeMs;
  const newest = (folder: string): number => {
    let latest = 0;
    for (const entry of readdirSync(folder, {withFileTypes: true})) {
      const full = path.join(folder, entry.name);
      latest = Math.max(latest, entry.isDirectory() ? newest(full) : entry.name.endsWith(".ts") ? statSync(full).mtimeMs : 0);
    }
    return latest;
  };
  for (const source of ["cli", "authoring-sdk"]) {
    const folder = path.join(root, "packages", source, "src");
    if (existsSync(folder) && newest(folder) > built) return {skip: `${source}'s dist is older than its sources: rebuild the engine (or point at a checkout that is not being edited)`};
  }
  return {root};
}

const found = engine();
const skip = "skip" in found ? found.skip : false;

async function withBridge(home: string, body: (rpc: Rpc) => Promise<void>) {
  const env: NodeJS.ProcessEnv = {...process.env, HOME: home, USERPROFILE: home, PRISMATIX_STUDIO_SETTINGS_DIR: path.join(home, ".prismatix-studio")};
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", path.resolve(import.meta.dirname, "../../bridge/server.ts"), "--port", "0", "--token", token], {
    stdio: ["pipe", "pipe", "pipe"], windowsHide: true, env,
  });
  const exited = new Promise((resolve) => child.on("exit", resolve));
  try {
    const port = await new Promise<number>((resolve, reject) => {
      let out = "";
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
        out += chunk;
        const match = /PRISMATIX_BRIDGE (\{.*\})/u.exec(out);
        if (match) resolve((JSON.parse(match[1]!) as {port: number}).port);
      });
      child.on("exit", (code) => reject(new Error(`bridge exited (${code})`)));
    });
    const rpc: Rpc = (method, params) => new Promise((resolve, reject) => {
      const req = httpRequest({host: "127.0.0.1", port, method: "POST", path: "/bridge/rpc",
        headers: {host: `127.0.0.1:${port}`, "content-type": "application/json", "x-bridge-token": token}}, (res) => {
        let text = "";
        res.setEncoding("utf8").on("data", (chunk: string) => (text += chunk));
        res.on("end", () => resolve(JSON.parse(text) as Reply));
      });
      req.on("error", reject);
      req.end(JSON.stringify({method, params}));
    });
    await body(rpc);
  } finally {
    child.stdin.end();
    await exited;
  }
}

const posix = (value: string) => value.replaceAll("\\", "/");

/** What the screen computes when it runs; its source never contains it. */
const proof = "ran42";

/** A project whose title screen (at `screen`, project-relative) computes `proof`, logs it and shows it. */
async function proofProject(home: string, name: string, screen: string) {
  const root = path.join(home, name);
  await mkdir(path.join(root, "Story"), {recursive: true});
  await mkdir(path.dirname(path.join(root, screen)), {recursive: true});
  await writeFile(path.join(root, "prismatix.json"), JSON.stringify({
    name, id: "33333333-3333-4333-8333-333333333333", defaultLocale: "en", resolution: {width: 1280, height: 720},
    uiEntryPoints: {title: screen},
  }));
  await writeFile(path.join(root, "Story", "main.pxstory"), "*top\nHello.\n[end]\n");
  await writeFile(path.join(root, screen), [
    `import {Scene, Text} from "@prisx/prismatix-authoring-sdk";`,
    `const word = ["ra", "n"].join("") + String(6 * 7);`,
    `console.log("screen says " + word);`,
    `export default (<Scene name="Proof" width={1280} height={720}><Text name="Proof" position={[0, 0]} size={[400, 40]} text={word} /></Scene>);`,
    "",
  ].join("\n"));
  assert.ok(!(await readFile(path.join(root, screen), "utf8")).includes(proof));
  return root;
}

/** Every file under `folder` (none when it is missing). */
async function filesUnder(folder: string): Promise<string[]> {
  const found: string[] = [];
  let entries;
  try {
    entries = await readdir(folder, {withFileTypes: true});
  } catch {
    return found;
  }
  for (const entry of entries) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) found.push(...await filesUnder(full));
    else found.push(full);
  }
  return found;
}

/** Where the screen's computed word shows up: the call's reply, or a screen the call compiled under .prismatix. */
async function whereItRan(root: string, reply: Reply): Promise<string[]> {
  const places: string[] = [];
  if (JSON.stringify(reply).includes(proof)) places.push("reply");
  for (const file of await filesUnder(path.join(root, ".prismatix"))) {
    if (!file.endsWith(".pxui")) continue;
    if ((await readFile(file, "utf8")).includes(proof)) places.push(posix(path.relative(root, file)));
  }
  return places;
}

interface Case {
  name: string;
  screen: string;
  call: (root: string) => [string, Record<string, unknown>];
  /** Trusted, the engine itself refuses the manifest: the record that says so. */
  engineRefuses?: RegExp;
}

const validate = (root: string): [string, Record<string, unknown>] => ["cli.exec", {projectRoot: root, args: ["validate", root, "--json"], timeoutMs: 120_000}];

const cases: Case[] = [
  {name: "the check on open (validate)", screen: "Content/UI/title.tsx", call: validate},
  {name: "Play's preparation (run --prepare)", screen: "Content/UI/title.tsx", call: (root) => ["cli.exec", {projectRoot: root, args: ["run", root, "--dev", "--prepare", "--json"], timeoutMs: 300_000}]},
  {name: "drawing a screen (screens.compile)", screen: "Content/UI/title.tsx", call: (root) => ["screens.compile", {projectRoot: root, path: path.join(root, "Content", "UI", "title.tsx")}]},
  {name: "the preview build (preview.build)", screen: "Content/UI/title.tsx", call: (root) => ["preview.build", {projectRoot: root}]},
  {name: "a manifest pointing into node_modules", screen: "node_modules/x/Title.tsx", call: validate, engineRefuses: /under node_modules/u},
  {name: "a manifest pointing into .git", screen: ".git/hooks/Title.tsx", call: validate, engineRefuses: /under \.git/u},
];

/** The diagnostics a CLI call returned. */
const records = (reply: Reply) => (Array.isArray(reply.result?.records) ? reply.result.records : []) as Record<string, unknown>[];

describe("non-execution with the real engine", {skip}, () => {
  for (const item of cases) {
    test(`${item.name}: ${item.engineRefuses ? "refused trusted or not, never run" : "runs only once trusted"}`, async () => {
      const home = await mkdtemp(path.join(tmpdir(), "studio-real-trust-"));
      try {
        await mkdir(path.join(home, ".prismatix-studio"), {recursive: true});
        const root = await proofProject(home, "game", item.screen);
        await withBridge(home, async (rpc) => {
          const [method, params] = item.call(root);
          const refused = await rpc(method, params);
          assert.equal(refused.error?.code, "untrusted", "not trusted: the Studio refuses");
          assert.deepEqual(await whereItRan(root, refused), [], "not trusted: the screen never ran");

          const identity = (await rpc("project.trustState", {root})).result!.identity as {realRoot: string; id: string};
          await rpc("settings.write", {settings: {projectTrust: [{root: posix(root), realRoot: identity.realRoot, id: identity.id, engine: "bundled", at: 1}]}});
          const trusted = await rpc(method, params);
          assert.equal(trusted.error, undefined, "trusted: the call itself is not refused by the Studio");
          if (item.engineRefuses) {
            const refusal = records(trusted).find((record) => record.severity === "error" &&
              item.engineRefuses!.test(`${String(record.message)}\n${String(record.hint ?? "")}`));
            assert.ok(refusal, `trusted: the engine refuses the manifest (${JSON.stringify(records(trusted)).slice(0, 400)})`);
            assert.notEqual(trusted.result!.code, 0);
            assert.deepEqual(await whereItRan(root, trusted), [], "trusted: the engine still never ran the screen");
          } else {
            assert.notDeepEqual(await whereItRan(root, trusted), [], "trusted: the same call does run the project's code (the test can fail)");
          }
        });
      } finally {
        await rm(home, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
      }
    });
  }

  test("Play and tests started as processes are refused before they start", async () => {
    const home = await mkdtemp(path.join(tmpdir(), "studio-real-trust-"));
    try {
      const root = await proofProject(home, "game", "Content/UI/title.tsx");
      await withBridge(home, async (rpc) => {
        assert.equal((await rpc("cli.run", {projectRoot: root, args: ["run", root, "--dev", "--json"]})).error?.code, "untrusted");
        assert.equal((await rpc("cli.run", {projectRoot: root, args: ["test", "--project", root, "--json"]})).error?.code, "untrusted");
      });
      assert.deepEqual(await whereItRan(root, {}), []);
    } finally {
      await rm(home, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
    }
  });
});

if (skip) test(`non-execution with the real engine: skipped (${skip})`, {skip}, () => undefined);
