// "移到存檔 ID 檔" with the real engine (fdad6bc3) through the bridge: a
// project whose Story has its save ID file and marker, `[id]` lines and an
// unrelated error. The Studio runs `prismatix ids --write` as the fix does
// (cli.exec), reads the per-line results (lib/ship/id-moves.ts), removes the
// `[id]` lines the author keeps through the edit guard (lib/story/id-lines.ts)
// and runs it again with `--replace-ids` for the line whose name wins.
//
// Needs a built engine: PRISMATIX_ENGINE_ROOT. Skipped otherwise.
// Run: pnpm test

import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {request as httpRequest} from "node:http";
import {tmpdir} from "node:os";
import path from "node:path";
import {describe, test} from "node:test";
import {idMoveOutcome, issueKey, planOf, type IdChoice, type IdsRecord} from "../../src/lib/ship/id-moves.ts";
import {removeIdLines} from "../../src/lib/story/id-lines.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const cliEntry = engineRoot ? path.join(engineRoot, "packages", "cli", "dist", "src", "cli.js") : "";
const skip = !engineRoot ? "PRISMATIX_ENGINE_ROOT is not set" : !existsSync(cliEntry) ? "the engine's CLI is not built" : false;

const token = "ids-move-real-token-0123456789";
type Reply = {result?: {code?: number; stdout?: string; records?: IdsRecord[]} | null; error?: {code: string; message: string}};
type Rpc = (method: string, params: unknown) => Promise<Reply>;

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

describe("moving [id] lines into the save ID file, with the real engine", {skip}, () => {
  test("moves, reports each line that cannot move, keeps or takes a name as chosen", async () => {
    const home = await mkdtemp(path.join(tmpdir(), "studio-ids-move-"));
    try {
      await mkdir(path.join(home, ".prismatix-studio"), {recursive: true});
      const root = path.join(home, "game");
      const story = path.join(root, "Story", "main.pxstory");
      const sidecar = `${story}.pxids.json`;
      await mkdir(path.dirname(story), {recursive: true});
      await writeFile(path.join(root, "prismatix.json"), JSON.stringify({
        name: "ids", id: "55555555-5555-4555-8555-555555555555", defaultLocale: "zh-TW", resolution: {width: 1280, height: 720},
      }));
      await writeFile(story, "*top\n開場。\n第二行。\n第三行。\n[end]\n");
      await withBridge(home, async (rpc) => {
        const identity = (await rpc("project.trustState", {root})).result as unknown as {identity: {realRoot: string; id: string}};
        await rpc("settings.write", {settings: {projectTrust: [{root: posix(root), realRoot: identity.identity.realRoot, id: identity.identity.id, engine: "bundled", at: 1}]}});
        const write = async (...extra: string[]) => {
          const reply = await rpc("cli.exec", {projectRoot: root, args: ["ids", root, "--write", ...extra, "--json"], timeoutMs: 120_000});
          assert.equal(reply.error, undefined, JSON.stringify(reply.error));
          const {code = 1, stdout = "", records = []} = reply.result ?? {};
          return idMoveOutcome(code, stdout.trim() ? JSON.parse(stdout) as unknown : null, records);
        };

        // The first write gives the Story its save ID file and the marker (as every project has).
        assert.deepEqual(await write(), {ok: true, moved: 0});
        assert.match(await readFile(story, "utf8"), /^; @prismatix-ids\n/u);
        const before = JSON.parse(await readFile(sidecar, "utf8")) as {entries: {id?: string; sourceId?: string}[]};

        // A new line with its own [id], and an unrelated error elsewhere: it moves.
        await writeFile(story, "; @prismatix-ids\n*top\n開場。\n第二行。\n[id fresh]\n新的一行。\n第三行。\n[bg nosuch durtion=1]\n[end]\n");
        assert.deepEqual(await write(), {ok: true, moved: 1});
        assert.doesNotMatch(await readFile(story, "utf8"), /\[id /u);
        assert.ok((JSON.parse(await readFile(sidecar, "utf8")) as {entries: {id?: string}[]}).entries.some((entry) => entry.id === "fresh"));

        // Two [id] lines on lines saves already know: nothing is written, each is reported.
        const conflicted = "; @prismatix-ids\n*top\n[id opening]\n開場。\n第二行。\n新的一行。\n[id third]\n第三行。\n[bg nosuch durtion=1]\n[end]\n";
        await writeFile(story, conflicted);
        const sidecarBefore = await readFile(sidecar, "utf8");
        const outcome = await write();
        assert.ok(!outcome.ok);
        if (outcome.ok) return;
        assert.deepEqual(outcome.issues.map(({kind, line, name, target}) => ({kind, line, name, target})), [
          {kind: "taken", line: 3, name: "opening", target: 4},
          {kind: "taken", line: 7, name: "third", target: 8},
        ]);
        assert.equal(await readFile(story, "utf8"), conflicted, "nothing written");
        assert.equal(await readFile(sidecar, "utf8"), sidecarBefore, "nothing written");

        // Keep the first line's save position (its [id] line goes), use the second's name.
        const [opening, third] = outcome.issues;
        const plan = planOf(outcome.issues, new Map<string, IdChoice>([[issueKey(opening!), "keep"], [issueKey(third!), "use"]]))!;
        assert.equal(plan.replace, true);
        const removed = removeIdLines(conflicted, plan.deletes.get("Story/main.pxstory")!);
        assert.ok("text" in removed);
        if (!("text" in removed)) return;
        await writeFile(story, removed.text);
        assert.deepEqual(await write("--replace-ids"), {ok: true, moved: 1});
        assert.equal(await readFile(story, "utf8"), "; @prismatix-ids\n*top\n開場。\n第二行。\n新的一行。\n第三行。\n[bg nosuch durtion=1]\n[end]\n");
        const after = JSON.parse(await readFile(sidecar, "utf8")) as {entries: {id?: string; sourceId?: string}[]};
        assert.equal(after.entries[1]!.sourceId, before.entries[1]!.sourceId, "the kept line keeps the save position saves use");
        assert.ok(after.entries.some((entry) => entry.id === "third"), "the name took the other line");

        // A name another line already has, and a line that cannot be found while the Story has an open choice.
        await writeFile(story, "; @prismatix-ids\n*top\n開場。\n[id fresh]\n第二行。\n新的一行。\n第三行。\n[bg nosuch durtion=1]\n[end]\n");
        const named = await write("--replace-ids");
        assert.ok(!named.ok && named.issues.some((issue) => issue.kind === "nameTaken" && issue.name === "fresh" && issue.line === 4));
        await writeFile(sidecar, sidecarBefore);
        await writeFile(story, "; @prismatix-ids\n*top\n開場。\n[choice]\n- 去\n  走了。\n第二行。\n[id late]\n全新的一行。\n第三行。\n[end]\n");
        const behind = await write();
        assert.ok(!behind.ok);
        if (behind.ok) return;
        assert.deepEqual(behind.issues.map(({kind, line, name, blocking}) => ({kind, line, name, blocking: blocking?.line})), [
          {kind: "unplaced", line: 8, name: "late", blocking: 4},
        ]);
      });
    } finally {
      await rm(home, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
    }
  });
});

if (skip) test(`moving [id] lines with the real engine: skipped (${skip})`, {skip}, () => undefined);
