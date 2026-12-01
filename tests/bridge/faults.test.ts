// Faults the bridge must survive (bridge/server.ts): one outside any request
// (a timer that throws, a promise nobody awaits) is logged, sent to the page
// as `bridge.fault`, and requests keep being answered; a method answering
// with a value JSON cannot carry gets an error answer, never a hang; a fault
// while the bridge stops is only logged, and the bridge still exits.
// Run: pnpm test

import assert from "node:assert/strict";
import {spawn, type ChildProcessWithoutNullStreams} from "node:child_process";
import {existsSync} from "node:fs";
import {mkdtemp, rm, writeFile} from "node:fs/promises";
import {request as httpRequest, type IncomingMessage} from "node:http";
import {tmpdir} from "node:os";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {test} from "node:test";

const token = "fault-token-0123456789";
const methodsUrl = pathToFileURL(path.resolve(import.meta.dirname, "../../bridge/methods.ts")).href;

// Loaded before the bridge: throws once, and leaves a rejection unhandled,
// as soon as the test creates the trigger file. It also adds methods whose
// answers JSON cannot carry (the bridge imports the same methods module).
const preloadSource = `
import {existsSync, writeFileSync} from "node:fs";
import {methods} from ${JSON.stringify(methodsUrl)};
methods["test.bigint"] = async () => ({size: 1n});
methods["test.cycle"] = async () => { const value = {}; value.self = value; return value; };
// Says when it has started, so a test can stop the bridge while it is in flight.
methods["test.slow"] = async () => { writeFileSync(process.env.FAULT_TRIGGER + ".slow", ""); await new Promise((resolve) => setTimeout(resolve, 2500)); return "done"; };
const trigger = process.env.FAULT_TRIGGER;
const timer = setInterval(() => {
  if (!existsSync(trigger)) return;
  clearInterval(timer);
  Promise.reject(new Error("stray rejection"));
  throw new Error("stray fault");
}, 20);
timer.unref();
`;

interface Bridge {
  child: ChildProcessWithoutNullStreams;
  port: number;
  trigger: string;
  stderr(): string;
  exited(): Promise<number | null>;
  /** Server-sent events received so far, once `listen` has been called. */
  listen(): Promise<{text(): string; close(): void; ended: Promise<void>}>;
  close(): Promise<void>;
}

async function startBridge(): Promise<Bridge> {
  const folder = await mkdtemp(path.join(tmpdir(), "studio-fault-"));
  const script = path.join(folder, "preload.mjs");
  const trigger = path.join(folder, "now");
  await writeFile(script, preloadSource);
  const child = spawn(process.execPath, [
    "--disable-warning=ExperimentalWarning", "--import", pathToFileURL(script).href,
    path.resolve(import.meta.dirname, "../../bridge/server.ts"), "--port", "0", "--token", token,
  ], {stdio: ["pipe", "pipe", "pipe"], windowsHide: true, env: {...process.env, FAULT_TRIGGER: trigger}});
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
  const exit = new Promise<number | null>((resolve) => child.on("exit", resolve));
  const port = await new Promise<number>((resolve, reject) => {
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      out += chunk;
      const match = /PRISMATIX_BRIDGE (\{.*\})/u.exec(out);
      if (match) resolve((JSON.parse(match[1]!) as {port: number}).port);
    });
    child.on("exit", (code) => reject(new Error(`bridge exited (${code}): ${stderr}`)));
  });
  const streams: IncomingMessage[] = [];
  return {
    child, port, trigger,
    stderr: () => stderr,
    exited: () => exit,
    listen: async () => {
      const stream = await new Promise<IncomingMessage>((resolve, reject) => {
        const req = httpRequest({host: "127.0.0.1", port, path: `/bridge/events?token=${token}`, headers: {host: `127.0.0.1:${port}`}}, resolve);
        req.on("error", reject);
        req.end();
      });
      streams.push(stream);
      let text = "";
      stream.setEncoding("utf8").on("data", (chunk: string) => (text += chunk));
      stream.on("error", () => undefined);
      // The bridge ends every event stream first thing when it stops.
      const ended = new Promise<void>((resolve) => stream.on("end", resolve));
      return {text: () => text, close: () => stream.destroy(), ended};
    },
    close: async () => {
      for (const stream of streams) stream.destroy();
      child.stdin.end();
      if (child.exitCode === null) await exit;
      await rm(folder, {recursive: true, force: true, maxRetries: 10, retryDelay: 100}).catch(() => undefined);
    },
  };
}

function post(port: number, method: string, params: unknown, timeoutMs = 10_000): Promise<{status: number; body: string}> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({host: "127.0.0.1", port, method: "POST", path: "/bridge/rpc",
      headers: {host: `127.0.0.1:${port}`, "content-type": "application/json", "x-bridge-token": token}}, (res) => {
      let body = "";
      res.setEncoding("utf8").on("data", (chunk: string) => (body += chunk));
      res.on("end", () => resolve({status: res.statusCode ?? 0, body}));
      res.on("error", reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`${method} got no answer within ${timeoutMs} ms`)));
    req.on("error", reject);
    req.end(JSON.stringify({method, params}));
  });
}

async function waitFor(done: () => boolean, what: string, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("a stray fault is reported and the bridge keeps serving", async () => {
  const bridge = await startBridge();
  try {
    const events = await bridge.listen();
    await writeFile(bridge.trigger, "");
    await waitFor(() => events.text().includes("stray fault") && events.text().includes("stray rejection"), "bridge.fault events");
    assert.match(events.text(), /event: bridge\.fault\ndata: \{"kind":"exception","message":"stray fault"\}/u);
    assert.match(events.text(), /event: bridge\.fault\ndata: \{"kind":"rejection","message":"stray rejection"\}/u);
    assert.match(bridge.stderr(), /uncaught exception: Error: stray fault/u);

    const reply = await post(bridge.port, "app.info", {});
    assert.equal(reply.status, 200);
    assert.ok((JSON.parse(reply.body) as {result?: {node?: string}}).result?.node);
    assert.equal(bridge.child.exitCode, null, "still running");
  } finally {
    await bridge.close();
  }
});

test("an answer JSON cannot carry is an error answer, and the request is not left in flight", async () => {
  const bridge = await startBridge();
  try {
    for (const method of ["test.bigint", "test.cycle"]) {
      const reply = await post(bridge.port, method, {});
      assert.equal(reply.status, 200, method);
      const body = JSON.parse(reply.body) as {result?: unknown; error?: {code: string; message: string}};
      assert.equal(body.result, undefined, method);
      assert.equal(body.error?.code, "failed", method);
      assert.ok(body.error?.message, method);
    }
    assert.equal((await post(bridge.port, "app.info", {})).status, 200);
    // Nothing is in flight: the bridge exits at once, not after the grace period.
    const started = Date.now();
    bridge.child.stdin.end();
    await bridge.exited();
    // A request left in flight would hold the exit for the whole 3 s grace.
    assert.ok(Date.now() - started < 2900, `exited after ${Date.now() - started} ms`);
  } finally {
    await bridge.close();
  }
});

test("a fault while the bridge stops is only logged, and it still exits", async () => {
  const bridge = await startBridge();
  try {
    const events = await bridge.listen();
    await waitFor(() => events.text().includes(": connected"), "the event stream");
    // A request in flight holds the exit; stop, then the fault, while the event stream is ended.
    const slow = post(bridge.port, "test.slow", {});
    await waitFor(() => existsSync(`${bridge.trigger}.slow`), "the request to be in flight");
    bridge.child.stdin.end();
    // Set off the fault only once the bridge is stopping: under load, the
    // preload could otherwise see the trigger before the bridge has read the
    // end of its stdin, and that fault would rightly be reported.
    await events.ended;
    await writeFile(bridge.trigger, "");
    await waitFor(() => bridge.stderr().includes("stray fault"), "the fault while stopping");
    assert.deepEqual(JSON.parse((await slow).body), {result: "done"}, "the request in flight is answered");
    const code = await bridge.exited();
    assert.equal(code, 0);
    assert.ok(!events.text().includes("bridge.fault"), "no event after stopping");
    // Logged once each: reporting it caused nothing further.
    assert.equal((bridge.stderr().match(/uncaught/gu) ?? []).length, 2, bridge.stderr());
  } finally {
    await bridge.close();
  }
});
