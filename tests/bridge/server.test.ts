// The bridge's HTTP server end to end (bridge/server.ts): Host, token and
// Origin checks, the /bridge/file allowlist and byte ranges, conditional
// fs.write, and finishing a write in flight when the shell goes away.
// Run: pnpm test

import assert from "node:assert/strict";
import {spawn, type ChildProcessWithoutNullStreams} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {request as httpRequest} from "node:http";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, before, test} from "node:test";

const token = "test-token-0123456789";
let bridge: ChildProcessWithoutNullStreams;
let port = 0;
let project = "";

function start(): Promise<{child: ChildProcessWithoutNullStreams; port: number}> {
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", path.resolve(import.meta.dirname, "../../bridge/server.ts"), "--port", "0", "--token", token], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  return new Promise((resolve, reject) => {
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      out += chunk;
      const match = /PRISMATIX_BRIDGE (\{.*\})/u.exec(out);
      if (match) resolve({child, port: (JSON.parse(match[1]!) as {port: number}).port});
    });
    child.on("exit", (code) => reject(new Error(`bridge exited (${code})`)));
  });
}

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function send(options: {method?: string; path: string; headers?: Record<string, string>; body?: string}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({host: "127.0.0.1", port, method: options.method ?? "GET", path: options.path, headers: {host: `127.0.0.1:${port}`, ...options.headers}}, (res) => {
      let body = "";
      res.setEncoding("utf8").on("data", (chunk: string) => (body += chunk));
      res.on("end", () => resolve({status: res.statusCode ?? 0, headers: res.headers, body}));
    });
    req.on("error", reject);
    req.end(options.body);
  });
}

const rpc = (method: string, params: unknown, headers: Record<string, string> = {}) =>
  send({method: "POST", path: "/bridge/rpc", headers: {"content-type": "application/json", "x-bridge-token": token, ...headers}, body: JSON.stringify({method, params})});

const fileUrl = (file: string) => `/bridge/file?token=${token}&path=${encodeURIComponent(file)}`;

before(async () => {
  project = await mkdtemp(path.join(tmpdir(), "studio-server-"));
  await writeFile(path.join(project, "prismatix.json"), "{}\n");
  await writeFile(path.join(project, "bytes.txt"), "0123456789");
  ({child: bridge, port} = await start());
});

after(async () => {
  bridge.kill();
  await rm(project, {recursive: true, force: true});
});

test("a request addressed to another host name is refused (DNS rebinding)", async () => {
  assert.equal((await send({path: fileUrl(path.join(project, "bytes.txt")), headers: {host: "rebind.example:" + port}})).status, 421);
  assert.equal((await send({path: fileUrl(path.join(project, "bytes.txt")), headers: {host: `127.0.0.1:${port + 1}`}})).status, 421);
});

test("a missing or wrong token is refused", async () => {
  assert.equal((await send({path: `/bridge/file?path=${encodeURIComponent(path.join(project, "bytes.txt"))}`})).status, 401);
  assert.equal((await send({path: `/bridge/file?token=${token}x&path=${encodeURIComponent(path.join(project, "bytes.txt"))}`})).status, 401);
  assert.equal((await rpc("app.info", {}, {"x-bridge-token": "dev"})).status, 401);
});

test("changes from another site or an opaque origin are refused", async () => {
  assert.equal((await rpc("fs.stat", {path: project}, {origin: "https://evil.example"})).status, 403);
  assert.equal((await rpc("fs.stat", {path: project}, {origin: "null"})).status, 403);
  assert.equal((await rpc("fs.stat", {path: project}, {origin: "http://tauri.localhost"})).status, 200);
  assert.equal((await rpc("fs.stat", {path: project})).status, 200);
});

test("/bridge/file serves opened projects and granted files only, with correct ranges", async () => {
  const bytes = path.join(project, "bytes.txt");
  assert.equal((await send({path: fileUrl(bytes)})).status, 403, "not opened yet");
  assert.equal((await send({path: fileUrl(path.join(tmpdir(), "..", "..", "Windows", "win.ini"))})).status, 403);
  const detected = JSON.parse((await rpc("project.detect", {path: project})).body) as {result: {root: string}};
  assert.ok(detected.result.root);

  const whole = await send({path: fileUrl(bytes)});
  assert.equal(whole.status, 200);
  assert.equal(whole.body, "0123456789");

  const suffix = await send({path: fileUrl(bytes), headers: {range: "bytes=-3"}});
  assert.equal(suffix.status, 206);
  assert.equal(suffix.body, "789");
  assert.equal(suffix.headers["content-range"], "bytes 7-9/10");

  const clamped = await send({path: fileUrl(bytes), headers: {range: "bytes=8-100"}});
  assert.equal(clamped.status, 206);
  assert.equal(clamped.body, "89");
  assert.equal(clamped.headers["content-range"], "bytes 8-9/10");

  const past = await send({path: fileUrl(bytes), headers: {range: "bytes=10-"}});
  assert.equal(past.status, 416);
  assert.equal(past.headers["content-range"], "bytes */10");
  assert.equal((await send({path: fileUrl(bytes), headers: {range: "bytes=5-2"}})).status, 416);

  const outside = await mkdtemp(path.join(tmpdir(), "studio-picked-"));
  try {
    const picked = path.join(outside, "picked.png");
    await writeFile(picked, "png");
    assert.equal((await send({path: fileUrl(picked)})).status, 403);
    await rpc("access.grant", {paths: [picked]});
    assert.equal((await send({path: fileUrl(picked)})).status, 200);
  } finally {
    await rm(outside, {recursive: true, force: true});
  }
});

test("fs.write with the hash of what was loaded refuses to overwrite a file changed on disk", async () => {
  const file = path.join(project, "Story.pxstory");
  await writeFile(file, "loaded\n");
  const hash = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
  const first = JSON.parse((await rpc("fs.write", {path: file, content: "mine 1\n", expectedHash: hash("loaded\n")})).body) as {result?: unknown};
  assert.ok(first.result);
  await writeFile(file, "edited in VS Code\n");
  const second = JSON.parse((await rpc("fs.write", {path: file, content: "mine 2\n", expectedHash: hash("mine 1\n")})).body) as {error?: {code: string}};
  assert.equal(second.error?.code, "conflict");
  assert.equal(await readFile(file, "utf8"), "edited in VS Code\n");
  // Without a hash (keep mine) it writes.
  assert.ok((JSON.parse((await rpc("fs.write", {path: file, content: "mine 3\n"})).body) as {result?: unknown}).result);
  assert.equal(await readFile(file, "utf8"), "mine 3\n");
});

test("when the shell goes away, a write in flight still lands before the bridge exits", async () => {
  const {child, port: ownPort} = await start();
  const file = path.join(project, "closing.pxstory");
  const content = "x".repeat(200_000);
  const body = JSON.stringify({method: "fs.write", params: {path: file, content}});
  const exited = new Promise<number | null>((resolve) => child.on("exit", (code) => resolve(code)));
  const reply = new Promise<number>((resolve, reject) => {
    const req = httpRequest({host: "127.0.0.1", port: ownPort, method: "POST", path: "/bridge/rpc",
      headers: {host: `127.0.0.1:${ownPort}`, "content-type": "application/json", "content-length": Buffer.byteLength(body), "x-bridge-token": token}}, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode ?? 0));
    });
    req.on("error", reject);
    // Half the body, then the shell exits, then the rest.
    req.write(body.slice(0, 1000));
    setTimeout(() => {
      child.stdin.end();
      setTimeout(() => req.end(body.slice(1000)), 300);
    }, 300);
  });
  assert.equal(await reply, 200);
  assert.equal(await exited, 0);
  assert.equal(await readFile(file, "utf8"), content);
});
