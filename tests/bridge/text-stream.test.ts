// Child output that is not UTF-8 (a program writing its console code page, a
// binary dump) must never stop the bridge reading it: such bytes become
// U+FFFD and what follows still arrives (bridge/text-stream.ts).
// Run: pnpm test

import {trustProject} from "../support/bridge-settings.ts";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {PassThrough} from "node:stream";
import {test} from "node:test";
import {stopCliWorkers} from "../../bridge/cli-workers.ts";
import {methods} from "../../bridge/methods.ts";
import {readText} from "../../bridge/text-stream.ts";

// Big5 for 你好 (a zh-TW console), a stray 0xFF, then a euro sign split between two writes.
const childSource = `
process.stdout.write(Buffer.from([0xa7, 0x41, 0xa6, 0x6e, 0x0a, 0xff, 0x0a]));
process.stdout.write(Buffer.from([0xe2, 0x82]));
setTimeout(() => {
  process.stdout.write(Buffer.from([0xac, 0x0a]));
  process.stdout.write(JSON.stringify({still: "reading"}) + "\\n");
}, 50);
`;

test("bytes that are not UTF-8 become U+FFFD and reading goes on", async () => {
  const child = spawn(process.execPath, ["-e", childSource], {stdio: ["ignore", "pipe", "ignore"], windowsHide: true});
  let text = "";
  readText(child.stdout, (chunk) => (text += chunk));
  await new Promise((resolve) => child.on("close", resolve));
  const lines = text.split("\n");
  assert.ok(lines[0]!.includes("�"), "the Big5 line is replaced, not dropped");
  assert.equal(lines[1], "�");
  assert.equal(lines[2], "€", "a character split between chunks arrives whole");
  assert.equal(lines[3], '{"still":"reading"}');
});

test("a truncated character at the end is flushed, and a failing pipe is not an uncaught error", async () => {
  const stream = new PassThrough();
  let text = "";
  readText(stream, (chunk) => (text += chunk));
  stream.write(Buffer.from("ok "));
  stream.write(Buffer.from([0xe2, 0x82]));
  stream.end();
  await new Promise((resolve) => stream.on("end", resolve));
  assert.equal(text, "ok �");
  const broken = new PassThrough();
  readText(broken, () => undefined);
  broken.destroy(new Error("EPIPE"));
  await new Promise((resolve) => setImmediate(resolve));
});

test("cli.exec reads the records after output that is not UTF-8", async () => {
  // A CLI without the worker api: it runs as a `node cli.js` process.
  const root = await mkdtemp(path.join(tmpdir(), "studio-text-stream-"));
  trustProject(root);
  try {
    const dist = path.join(root, "node_modules", "@prisx", "prismatix-cli", "dist", "src");
    await mkdir(dist, {recursive: true});
    await writeFile(path.join(dist, "cli.js"), `
      process.stdout.write(Buffer.from([0xff, 0xfe, 0x0a]));
      process.stderr.write(Buffer.from([0xb6, 0x7d, 0x0a]));
      process.stdout.write(JSON.stringify({built: true}) + "\\n");
    `);
    const exec = methods["cli.exec"] as (params: object, context: object) => Promise<{code: number; stdout: string; stderr: string; records: unknown[]}>;
    const result = await exec({projectRoot: root, args: ["build"]}, {emit: () => {}});
    assert.equal(result.code, 0);
    assert.deepEqual(result.records, [{built: true}]);
    assert.ok(result.stdout.startsWith("�"));
    assert.ok(result.stderr.includes("�"));
  } finally {
    await stopCliWorkers(200);
    await rm(root, {recursive: true, force: true});
  }
});
