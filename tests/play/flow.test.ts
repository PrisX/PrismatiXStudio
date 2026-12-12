// What Play does next (src/lib/play/flow.ts): start the real game kept open,
// reload it in place on the next Play, start a new one when it cannot take
// the change, and follow its window.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {canReload, mustAwaitBuild, outputLocked, playArgs, playerProcess, playerStarted, prepareAllowed, reloadArgs, reloadOutcome, reuseUnavailable, windowChange} from "../../src/lib/play/flow.ts";

test("the real game starts kept open, at the cursor when there is one", () => {
  assert.deepEqual(playArgs("P", {mode: "game"}), ["run", "P", "--dev", "--keep-open", "--json"]);
  assert.deepEqual(playArgs("P", {mode: "game", at: "main:4"}), ["run", "P", "--dev", "--keep-open", "--at", "main:4", "--json"]);
  // The author's breakpoints and watches go with a new game (lib/debug/start.ts); the live Preview has its own way.
  assert.deepEqual(playArgs("P", {mode: "game", debug: ["--debug", "P/.prismatix/studio-debug.json"]}),
    ["run", "P", "--dev", "--keep-open", "--debug", "P/.prismatix/studio-debug.json", "--json"]);
  assert.deepEqual(playArgs("P", {mode: "live", debug: ["--debug", "x"]}), ["dev", "P"]);
  // The live Preview is unchanged: a route wins over a position.
  assert.deepEqual(playArgs("P", {mode: "live", at: "main:4"}), ["dev", "P", "--at", "main:4"]);
  assert.deepEqual(playArgs("P", {mode: "live", route: "save", at: "main:4"}), ["dev", "P", "--route", "save"]);
});

test("the next Play reloads the open game and never starts a Player itself", () => {
  assert.deepEqual(reloadArgs("P"), ["run", "P", "--dev", "--reuse-only", "--json"]);
  assert.deepEqual(reloadArgs("P", "main:9"), ["run", "P", "--dev", "--reuse-only", "--at", "main:9", "--json"]);
});

test("only the real game this Studio keeps open is reloaded", () => {
  const open = {mode: "game" as const, status: "running" as const, processId: "7", player: true};
  assert.equal(canReload(open, {mode: "game"}), true);
  assert.equal(canReload({...open, status: "ready"}, {mode: "game", at: "main:2"}), true);
  // Nothing open, still starting, ended, or the live Preview: start afresh.
  assert.equal(canReload({...open, processId: null}, {mode: "game"}), false);
  assert.equal(canReload({...open, status: "starting"}, {mode: "game"}), false);
  assert.equal(canReload({...open, status: "exited"}, {mode: "game"}), false);
  assert.equal(canReload({...open, mode: "live"}, {mode: "game"}), false);
  assert.equal(canReload(open, {mode: "live"}), false);
  // The run is there but still building: there is no game yet, so no --reuse-only.
  assert.equal(canReload({...open, player: false}, {mode: "game"}), false);
});

test("a Play while the game run is still building waits for it instead of racing it", () => {
  const building = {mode: "game" as const, status: "running" as const, processId: "7", player: false};
  assert.equal(mustAwaitBuild(building), true);
  assert.equal(mustAwaitBuild({...building, status: "starting"}), true);
  assert.equal(mustAwaitBuild({...building, player: true}), false);
  assert.equal(mustAwaitBuild({...building, processId: null}), false);
  assert.equal(mustAwaitBuild({...building, status: "exited"}), false);
  assert.equal(mustAwaitBuild({...building, mode: "live"}), false);
});

test("the Player's start record says there is a game to reload", () => {
  assert.equal(playerStarted(JSON.stringify({event: "run.player", phase: "start", code: "PXCLI1313", pid: 4})), true);
  assert.equal(playerStarted(JSON.stringify({event: "run.player", phase: "hidden"})), false);
  assert.equal(playerStarted(JSON.stringify({event: "run.reuse", phase: "unavailable", code: "PXCLI1318"})), false);
  assert.equal(playerStarted("Game started \"run.player\" start"), false);
});

test("the start record names the Player's process: Play hands it the front (src-tauri/src/foreground.rs)", () => {
  // A tester's first Play left the game window behind the Studio, as if minimized.
  assert.equal(playerProcess(JSON.stringify({event: "run.player", phase: "start", code: "PXCLI1313", pid: 4120})), 4120);
  assert.equal(playerProcess(JSON.stringify({event: "run.player", phase: "start", code: "PXCLI1313"})), null, "no pid (the CLI could not tell)");
  assert.equal(playerProcess(JSON.stringify({event: "run.player", phase: "start", pid: "4120"})), null);
  assert.equal(playerProcess(JSON.stringify({event: "run.player", phase: "exit", pid: 4120})), null);
});

test("a run that found the game's output held is told apart from a broken project", () => {
  const message = "Run failed";
  // The engine names the owner (a lock whose owner is gone is taken over, so only a live run holds it).
  assert.equal(outputLocked({code: "PXCLI1301", message, details: "Error: Output is locked by another publication (process 4120): C:/p/.prismatix/run"}), true);
  assert.equal(outputLocked({code: "PXCLI1301", message, details: "Error: Output is locked by another publication (process 77 on build-box): /p/.prismatix/run"}), true);
  assert.equal(outputLocked({code: "PXCLI1301", message, details: "Error: Output is locked by another publication: C:/p/.prismatix/run"}), true);
  assert.equal(outputLocked({code: "PXCLI1301", message: "Run failed — Output is locked by another publication"}), true);
  assert.equal(outputLocked({code: "PXCLI1301", message, details: "Error: ENOENT"}), false);
  assert.equal(outputLocked({code: "PXSTORY1241", message: "Output is locked"}), false);
});

test("a reload that cannot take the change starts a new game; a failed build keeps the open one", () => {
  assert.equal(reuseUnavailable, 3);
  assert.equal(reloadOutcome(0), "reloaded");
  assert.equal(reloadOutcome(3), "restart");
  assert.equal(reloadOutcome(1), "failed");
  assert.equal(reloadOutcome(null), "failed");
});

test("the open game's window is followed through the CLI's run.player records", () => {
  assert.equal(windowChange(JSON.stringify({event: "run.player", phase: "hidden", code: "PXCLI1322"})), "hidden");
  assert.equal(windowChange(JSON.stringify({event: "run.player", phase: "shown"})), "shown");
  assert.equal(windowChange(JSON.stringify({event: "run.player", phase: "start", pid: 4})), null);
  assert.equal(windowChange(JSON.stringify({event: "run.build", phase: "hidden"})), null);
  assert.equal(windowChange("[info] Development session: window hidden \"run.player\""), null);
  assert.equal(windowChange("plain text"), null);
});

test("Play is brought up to date in the background unless a game is being built or reloaded", () => {
  assert.equal(prepareAllowed("starting"), false);
  for (const status of ["idle", "running", "ready", "exited"] as const) assert.equal(prepareAllowed(status), true, status);
});
