// Trust at the bridge (bridge/trust.ts): a project that holds code (a TSX
// screen, a script, its own engine) runs none of it until the author trusted
// that folder. cli.run / cli.exec (but `create`) and screens.* refuse with
// `untrusted`; a different folder later at the same path is not trusted; the
// project's own CLI runs only when trusted with its own engine. The bridge
// runs with a temporary settings folder, so the real settings are untouched.
// Run: pnpm test

import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {request as httpRequest} from "node:http";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";

const token = "trust-token-0123456789";
type Reply = {result?: Record<string, unknown> | null; error?: {code: string; message: string}};
type Rpc = (method: string, params: unknown) => Promise<Reply>;

async function withBridge(home: string, body: (rpc: Rpc) => Promise<void>) {
  const env: NodeJS.ProcessEnv = {...process.env, HOME: home, USERPROFILE: home, PRISMATIX_STUDIO_SETTINGS_DIR: path.join(home, ".prismatix-studio")};
  delete env.PRISMATIX_ENGINE_ROOT;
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

async function fixture() {
  const home = await mkdtemp(path.join(tmpdir(), "studio-trust-home-"));
  const engine = path.join(home, "engine");
  const project = path.join(home, "game");
  const marker = path.join(home, "screen-ran.txt");
  await mkdir(path.join(engine, "packages", "cli", "dist", "src"), {recursive: true});
  await writeFile(path.join(engine, "packages", "cli", "dist", "src", "cli.js"), "export {};\n");
  const writeProject = async () => {
    await mkdir(path.join(project, "Content", "UI"), {recursive: true});
    await writeFile(path.join(project, "prismatix.json"), "{}\n");
    // Were it evaluated, the screen would leave a file behind.
    await writeFile(path.join(project, "Content", "UI", "title.tsx"),
      `(globalThis as any).process.getBuiltinModule("node:fs").writeFileSync(${JSON.stringify(marker)}, "ran");\nexport default function Title() { return null; }\n`);
  };
  await writeProject();
  await mkdir(path.join(home, ".prismatix-studio"), {recursive: true});
  const settings = (value: unknown) => writeFile(path.join(home, ".prismatix-studio", "settings.json"), JSON.stringify(value));
  await settings({engineRoot: engine});
  return {home, engine, project, marker, settings, writeProject};
}

const posix = (value: string) => value.replaceAll("\\", "/");

test("an untrusted project with a TSX screen runs nothing: not the check, not Play, not its screens", async () => {
  const f = await fixture();
  try {
    await withBridge(f.home, async (rpc) => {
      const state = (await rpc("project.trustState", {root: f.project})).result!;
      assert.equal(state.state, "untrusted");
      for (const [method, params] of [
        ["cli.exec", {projectRoot: f.project, args: ["validate", f.project, "--json"]}],
        ["cli.run", {projectRoot: f.project, args: ["run", f.project, "--dev", "--json"]}],
        ["cli.run", {projectRoot: f.project, args: ["test", "--project", f.project]}],
        ["cli.exec", {cwd: path.join(f.project, "Content"), args: ["build", ".", "--json"]}],
        ["screens.compile", {projectRoot: f.project, path: path.join(f.project, "Content", "UI", "title.tsx")}],
        ["screens.compileMany", {projectRoot: f.project, paths: [path.join(f.project, "Content", "UI", "title.tsx")]}],
        ["screens.contract", {projectRoot: f.project}],
        ["preview.build", {projectRoot: f.project}],
      ] as const) {
        const reply = await rpc(method, params);
        assert.equal(reply.error?.code, "untrusted", `${method} ${JSON.stringify(params).slice(0, 60)}`);
      }
      // Creating a project runs no project's code.
      const create = await rpc("cli.exec", {cwd: f.home, args: ["create", "other", "--json"]});
      assert.notEqual(create.error?.code, "untrusted");
      // Reading still works.
      assert.ok((await rpc("fs.read", {path: path.join(f.project, "prismatix.json")})).result);
    });
    assert.equal(existsSync(f.marker), false, "the screen was never evaluated");
  } finally {
    await rm(f.home, {recursive: true, force: true});
  }
});

test("trusted by identity it runs; a different folder at the same path is asked about again", async () => {
  const f = await fixture();
  try {
    await withBridge(f.home, async (rpc) => {
      const identity = (await rpc("project.trustState", {root: f.project})).result!.identity as {realRoot: string; id: string};
      await rpc("settings.write", {settings: {engineRoot: f.engine, projectTrust: [{root: posix(f.project), realRoot: identity.realRoot, id: identity.id, engine: "bundled", at: 1}]}});
      assert.equal((await rpc("project.trustState", {root: f.project})).result!.state, "trusted");
      const validate = await rpc("cli.exec", {projectRoot: f.project, args: ["--version"], timeoutMs: 20_000});
      assert.notEqual(validate.error?.code, "untrusted");

      // The folder is replaced by another one with the same name.
      await rm(f.project, {recursive: true, force: true});
      await new Promise((resolve) => setTimeout(resolve, 20));
      await f.writeProject();
      const again = (await rpc("project.trustState", {root: f.project, fresh: true})).result!;
      assert.equal(again.state, "untrusted");
      assert.equal((await rpc("screens.contract", {projectRoot: f.project})).error?.code, "untrusted");
    });
  } finally {
    await rm(f.home, {recursive: true, force: true});
  }
});

test("a project without any code file is asked about too; its own engine runs only when trusted with it", async () => {
  const f = await fixture();
  try {
    await rm(path.join(f.project, "Content"), {recursive: true, force: true});
    await withBridge(f.home, async (rpc) => {
      // No "this project has no code" shortcut: a manifest alone can point the engine at code.
      assert.equal((await rpc("project.trustState", {root: f.project})).result!.state, "untrusted");
      assert.equal((await rpc("cli.exec", {projectRoot: f.project, args: ["--version"], timeoutMs: 20_000})).error?.code, "untrusted");

      await mkdir(path.join(f.project, "node_modules", "@prisx", "prismatix-cli", "dist", "src"), {recursive: true});
      await writeFile(path.join(f.project, "node_modules", "@prisx", "prismatix-cli", "dist", "src", "cli.js"), "export {};\n");
      let info = (await rpc("project.trustState", {root: f.project})).result!;
      assert.equal(info.ownCli, true);
      assert.equal((await rpc("cli.locate", {projectRoot: f.project})).result!.source, "engine");

      const identity = info.identity as {realRoot: string; id: string};
      const entry = {root: posix(f.project), realRoot: identity.realRoot, id: identity.id, at: 1};
      await rpc("settings.write", {settings: {engineRoot: f.engine, projectTrust: [{...entry, engine: "bundled"}]}});
      assert.equal((await rpc("cli.locate", {projectRoot: f.project})).result!.source, "engine", "trusted, with the Studio's engine");
      await rpc("settings.write", {settings: {engineRoot: f.engine, projectTrust: [{...entry, engine: "project"}]}});
      info = (await rpc("cli.locate", {projectRoot: f.project})).result!;
      assert.equal(info.source, "project");
      assert.match(String(info.cli), /game\/node_modules\/@prisx\/prismatix-cli/u);
    });
  } finally {
    await rm(f.home, {recursive: true, force: true});
  }
});

test("the command acts on the trusted project only: its folder, its working folder and the paths it names", async () => {
  const f = await fixture();
  try {
    const other = path.join(f.home, "other");
    await mkdir(other, {recursive: true});
    await writeFile(path.join(other, "prismatix.json"), "{}\n");
    const saves = path.join(f.home, "saves");
    await mkdir(saves, {recursive: true});
    await writeFile(path.join(saves, "slot1.pxsave"), "x");
    await withBridge(f.home, async (rpc) => {
      const identity = (await rpc("project.trustState", {root: f.project})).result!.identity as {realRoot: string; id: string};
      await rpc("settings.write", {settings: {engineRoot: f.engine, projectTrust: [{root: posix(f.project), realRoot: identity.realRoot, id: identity.id, engine: "bundled", at: 1}]}});
      const refused = async (params: Record<string, unknown>) => (await rpc("cli.exec", {timeoutMs: 20_000, ...params})).error?.code;
      assert.equal(await refused({projectRoot: path.join(f.home, "missing"), args: ["validate"]}), "untrusted", "no such folder");
      assert.equal(await refused({projectRoot: path.join(f.project, "prismatix.json"), args: ["validate"]}), "untrusted", "a file, not a folder");
      assert.equal(await refused({projectRoot: f.project, args: ["validate", other, "--json"]}), "untrusted", "another project named");
      assert.equal(await refused({projectRoot: f.project, args: ["test", "--project", other]}), "untrusted", "--project of another project");
      assert.equal(await refused({projectRoot: f.project, cwd: other, args: ["build", "."]}), "untrusted", "run in another project");
      assert.equal(await refused({args: ["validate", f.project, "--json"]}), undefined, "a trusted project named without projectRoot runs");
      assert.equal(await refused({args: ["validate", other, "--json"]}), "untrusted", "an untrusted project named without projectRoot");
      // A path in no project (a save file elsewhere) is fine.
      assert.notEqual(await refused({projectRoot: f.project, args: ["inspect-save", path.join(saves, "slot1.pxsave"), "--json"]}), "untrusted");
    });
  } finally {
    await rm(f.home, {recursive: true, force: true});
  }
});

test("every CLI the bridge starts gets PRISMATIX_NO_DELEGATE=1 unless the project runs with its own engine", async () => {
  const f = await fixture();
  try {
    // Both CLIs say what they were given (a process run: neither has the worker api).
    const report = "console.log(JSON.stringify({noDelegate: process.env.PRISMATIX_NO_DELEGATE ?? null, which: import.meta.url.includes('game') ? 'project' : 'engine'}));\n";
    await writeFile(path.join(f.engine, "packages", "cli", "dist", "src", "cli.js"), report);
    await mkdir(path.join(f.project, "node_modules", "@prisx", "prismatix-cli", "dist", "src"), {recursive: true});
    await writeFile(path.join(f.project, "node_modules", "@prisx", "prismatix-cli", "dist", "src", "cli.js"), report);
    await withBridge(f.home, async (rpc) => {
      const identity = (await rpc("project.trustState", {root: f.project})).result!.identity as {realRoot: string; id: string};
      const entry = {root: posix(f.project), realRoot: identity.realRoot, id: identity.id, at: 1};
      const run = async () => {
        const result = (await rpc("cli.exec", {projectRoot: f.project, args: ["run", f.project, "--dev"], timeoutMs: 20_000})).result!;
        return JSON.parse(String(result.stdout).trim()) as {noDelegate: string | null; which: string};
      };
      await rpc("settings.write", {settings: {engineRoot: f.engine, projectTrust: [{...entry, engine: "bundled"}]}});
      assert.deepEqual(await run(), {noDelegate: "1", which: "engine"}, "the Studio's engine never hands over to the project's");
      await rpc("settings.write", {settings: {engineRoot: f.engine, projectTrust: [{...entry, engine: "project"}]}});
      assert.deepEqual(await run(), {noDelegate: null, which: "project"}, "its own engine, as the author chose");
    });
  } finally {
    await rm(f.home, {recursive: true, force: true});
  }
});

test("a folder without a creation time has no identity, so it is never trusted", async () => {
  const {identityOf} = await import("../../bridge/trust.ts");
  const folder = {isDirectory: () => true, birthtimeMs: 0n, ino: 42n};
  assert.equal(identityOf("/p", folder), null);
  assert.equal(identityOf("/p", {...folder, birthtimeMs: 5n})?.id, "5:42");
  assert.equal(identityOf("/p", {...folder, isDirectory: () => false, birthtimeMs: 5n}), null);
});

test("CLI workers get the same environment as processes", async () => {
  const {cliEnvironment} = await import("../../bridge/cli-workers.ts");
  assert.equal(cliEnvironment(false).PRISMATIX_NO_DELEGATE, "1");
  assert.equal(cliEnvironment(undefined).PRISMATIX_NO_DELEGATE, "1");
  process.env.PRISMATIX_NO_DELEGATE = "1";
  try {
    assert.equal(cliEnvironment(true).PRISMATIX_NO_DELEGATE, undefined, "an inherited value does not stick to the project's own engine");
  } finally {
    delete process.env.PRISMATIX_NO_DELEGATE;
  }
});
