// settings.read (bridge/methods.ts) answers {} only when there is no settings
// file yet; a file that cannot be read or parsed fails with
// `settings-unreadable`, so the page never writes over it. The bridge runs
// with a temporary home folder, so the real settings are never touched.
// Run: pnpm test

import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {request as httpRequest} from "node:http";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";

const token = "settings-token-0123456789";

async function withBridge(home: string, body: (read: () => Promise<{result?: unknown; error?: {code: string}}>) => Promise<void>) {
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", path.resolve(import.meta.dirname, "../../bridge/server.ts"), "--port", "0", "--token", token], {
    stdio: ["pipe", "pipe", "pipe"], windowsHide: true, env: {...process.env, HOME: home, USERPROFILE: home},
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
    const read = () => new Promise<{result?: unknown; error?: {code: string}}>((resolve, reject) => {
      const req = httpRequest({host: "127.0.0.1", port, method: "POST", path: "/bridge/rpc",
        headers: {host: `127.0.0.1:${port}`, "content-type": "application/json", "x-bridge-token": token}}, (res) => {
        let text = "";
        res.setEncoding("utf8").on("data", (chunk: string) => (text += chunk));
        res.on("end", () => resolve(JSON.parse(text) as {result?: unknown; error?: {code: string}}));
      });
      req.on("error", reject);
      req.end(JSON.stringify({method: "settings.read", params: {}}));
    });
    await body(read);
  } finally {
    child.stdin.end();
    await exited;
  }
}

test("settings.read: {} without a file, the settings with one, an error when unreadable", async () => {
  const home = await mkdtemp(path.join(tmpdir(), "studio-settings-home-"));
  const file = path.join(home, ".prismatix-studio", "settings.json");
  try {
    await withBridge(home, async (read) => {
      assert.deepEqual(await read(), {result: {}});
      await mkdir(path.dirname(file), {recursive: true});
      await writeFile(file, JSON.stringify({engineRoot: "D:/Engine", recentProjects: []}));
      assert.deepEqual(await read(), {result: {engineRoot: "D:/Engine", recentProjects: []}});
      for (const broken of ["{\"engineRoot\": ", "", "[1, 2]", "null"]) {
        await writeFile(file, broken);
        assert.equal((await read()).error?.code, "settings-unreadable", JSON.stringify(broken));
      }
      // A folder where the file should be: it exists but cannot be read.
      await rm(file);
      await mkdir(file);
      assert.equal((await read()).error?.code, "settings-unreadable");
    });
  } finally {
    await rm(home, {recursive: true, force: true});
  }
});
