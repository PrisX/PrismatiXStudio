// What closing the Studio would stop (src/lib/running-work.ts): the window
// asks once, naming each kind of running work.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {runningWork, taskKind} from "../../src/lib/running-work.ts";

test("a task's kind comes from its command", () => {
  assert.equal(taskKind(["build", "/p"]), "build");
  assert.equal(taskKind(["pack", "/p", "--json"]), "pack");
  assert.equal(taskKind(["release"]), "release");
  assert.equal(taskKind(["verify-package", "x.pxpkg"]), "verify");
  assert.equal(taskKind(["create", "game"]), "create");
  assert.equal(taskKind(["add", "web-player"]), "task");
  assert.equal(taskKind([]), "task");
});

test("only running tasks and a game being built or on screen count, each kind once", () => {
  const tasks = [
    {status: "running", args: ["pack"]},
    {status: "running", args: ["build"]},
    {status: "success", args: ["release"]},
    {status: "running", args: ["build", "--other"]},
  ];
  assert.deepEqual(runningWork(tasks, "idle"), ["pack", "build"]);
  assert.deepEqual(runningWork([], "running"), ["play"]);
  assert.deepEqual(runningWork([], "starting"), ["play"]);
  // The game's window was closed: the Player is only kept hidden for the next Play.
  assert.deepEqual(runningWork([], "ready"), []);
  assert.deepEqual(runningWork([{status: "running", args: ["pack"]}], "ready"), ["pack"]);
  assert.deepEqual(runningWork([], "exited"), []);
  assert.deepEqual(runningWork([{status: "cancelled", args: ["pack"]}], "idle"), []);
});
