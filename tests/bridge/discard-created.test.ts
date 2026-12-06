// project.discardCreated (bridge/methods.ts) takes back the folder a
// `create <name>` run made, by moving it to the system trash. It refuses for a
// run still going, a folder that was there before, a run that was not a
// create, and anything else. The CLI is a stand-in; the trash is replaced so
// nothing lands in the real one.
// Run: pnpm test

import {trustProject} from "../support/bridge-settings.ts";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, rename, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {afterEach, test} from "node:test";
import {methods, trashing} from "../../bridge/methods.ts";
import {trashInvocations} from "../../bridge/trash.ts";

const cliSource = `
const {mkdirSync} = require("node:fs");
const path = require("node:path");
const [command, name, flag] = process.argv.slice(2);
if (command === "create") mkdirSync(path.join(process.cwd(), name), {recursive: true});
if (flag === "--hang") setTimeout(() => {}, 30_000);
`;

const realMove = trashing.move;
afterEach(() => (trashing.move = realMove));

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), "studio-discard-"));
  trustProject(root);
  const dist = path.join(root, "node_modules", "@prisx", "prismatix-cli", "dist", "src");
  await mkdir(dist, {recursive: true});
  await writeFile(path.join(dist, "cli.js"), cliSource);
  const workspace = path.join(root, "workspace");
  await mkdir(workspace);
  const trashed: string[] = [];
  trashing.move = async (folder) => {
    trashed.push(folder);
    await rename(folder, path.join(root, `trashed-${trashed.length}`));
  };
  return {root, workspace, trashed};
}

type Event = {event: string; data: Record<string, unknown>};

async function start(root: string, cwd: string, args: string[]) {
  const events: Event[] = [];
  const context = {emit: (event: string, data: Record<string, unknown>) => void events.push({event, data})};
  const {id} = await (methods["cli.run"] as (params: object, context: object) => Promise<{id: string}>)({projectRoot: root, cwd, args}, context);
  const exited = async () => {
    const deadline = Date.now() + 10_000;
    while (!events.some((item) => item.event === "proc.exit" && item.data.id === id)) {
      if (Date.now() > deadline) throw new Error("the run did not end");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  return {id, exited};
}

const discard = (processId: unknown) =>
  (methods["project.discardCreated"] as (params: object, context: object) => Promise<{removed: boolean}>)({processId}, {emit: () => {}});

const refusal = async (processId: unknown) => discard(processId).then(() => "none", (error: {code?: string}) => error.code);

test("the folder a finished create run made goes to the trash", async () => {
  const {root, workspace, trashed} = await setup();
  try {
    const run = await start(root, workspace, ["create", "MyGame", "--template", "starter"]);
    await run.exited();
    assert.ok(existsSync(path.join(workspace, "MyGame")));
    assert.deepEqual(await discard(run.id), {removed: true});
    assert.deepEqual(trashed, [path.join(workspace, "MyGame")]);
    assert.ok(!existsSync(path.join(workspace, "MyGame")));
    // Once only.
    assert.equal(await refusal(run.id), "not-created");
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test("a create run still going is refused", async () => {
  const {root, workspace, trashed} = await setup();
  try {
    const run = await start(root, workspace, ["create", "Slow", "--hang"]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(await refusal(run.id), "still-running");
    await (methods["proc.kill"] as (params: object, context: object) => Promise<boolean>)({id: run.id}, {emit: () => {}});
    await run.exited();
    assert.deepEqual(trashed, []);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test("a folder that was there before the run is kept", async () => {
  const {root, workspace, trashed} = await setup();
  try {
    await mkdir(path.join(workspace, "Existing"));
    await writeFile(path.join(workspace, "Existing", "mine.txt"), "keep");
    const run = await start(root, workspace, ["create", "Existing"]);
    await run.exited();
    assert.equal(await refusal(run.id), "existed-before");
    assert.ok(existsSync(path.join(workspace, "Existing", "mine.txt")));
    assert.deepEqual(trashed, []);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test("other runs and unknown ids are refused", async () => {
  const {root, workspace, trashed} = await setup();
  try {
    const other = await start(root, workspace, ["validate", "Game"]);
    await other.exited();
    assert.equal(await refusal(other.id), "not-created");
    // A name that is a path is never recorded.
    const escaping = await start(root, workspace, ["create", "../outside"]);
    await escaping.exited();
    assert.equal(await refusal(escaping.id), "not-created");
    for (const id of ["p999999", "", undefined, 7]) assert.equal(await refusal(id), "not-created", String(id));
    assert.deepEqual(trashed, []);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test("the trash is the platform's own, never a delete", () => {
  const [windows] = trashInvocations("C:\\Games\\New\\", "win32", "C:\\Windows");
  assert.equal(windows!.command, "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
  assert.deepEqual(windows!.env, {PRISMATIX_TRASH_TARGET: "C:\\Games\\New"});
  // Recycle (allow undo) with the warning before anything would be deleted for good; the path is not in the script.
  const script = windows!.args.at(-1)!;
  assert.match(script, /SHFileOperation/u);
  assert.match(script, /0x0040 \| 0x4000/u);
  assert.ok(!script.includes("Games"));
  assert.deepEqual(trashInvocations("/Users/a/Game", "darwin").map((item) => item.command), ["osascript"]);
  assert.deepEqual(trashInvocations("/home/a/Game", "linux").map((item) => item.command), ["gio", "trash-put", "kioclient5"]);
  for (const invocation of trashInvocations("/home/a/Game", "linux")) assert.ok(!["rm", "rmdir"].includes(invocation.command));
});
