// The release pipeline's command lines and how a `prismatix release` run is
// split back into steps (src/lib/ship/pipeline.ts). Saves load across every
// build of a game, so no step names a previous build any more.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
// The browser globals the bridge client reads when it loads.
import "../support/project-env.ts";
import {blocksRelease, freshArtifact, releaseStageOf, stageArgs, type ShipOptions} from "../../src/lib/ship/pipeline.ts";
import type {Task} from "../../src/lib/ship/tasks.ts";
import type {CliRecord} from "../../src/lib/host/bridge.ts";

const options: ShipOptions = {
  output: "release/v2", compression: "balanced", archiveShards: 2, encrypt: true, publisherKey: "keys/public.txt",
  noTranscode: false, ignoreDiskSpace: false,
};

test("release passes the Ship options and nothing about earlier builds", async () => {
  assert.deepEqual(await stageArgs("release", "C:/game", null, options), [
    "release", "C:/game", "--output", "C:/game/release/v2", "--compression", "balanced", "--archive-shards", "2", "--encrypt",
    "--publisher-key", "C:/game/keys/public.txt", "--json",
  ]);
});

test("a release run's records land on their steps", () => {
  assert.equal(releaseStageOf({code: "PXCLI1102", phase: "story-compile"}), "check");
  assert.equal(releaseStageOf({code: "PXCLI1102", phase: "copy"}), "build");
  // The version-change hint is information from Pack, not a refusal.
  assert.equal(releaseStageOf({code: "PXCLI1223", severity: "information"}), "pack");
  assert.equal(releaseStageOf({code: "PXCLI1230"}), "verify");
  assert.equal(releaseStageOf({released: true}), "release");
});

test("Check passes with Story lines that have no save identity yet, but a release cannot ship them", () => {
  const task = (status: Task["status"], diagnostics: CliRecord[]): Task => ({
    key: "ship.check", args: ["validate"], processId: null, status, startedAt: 0, endedAt: 1, exitCode: status === "success" ? 0 : 1,
    lines: [], diagnostics, progress: null, result: null, stdout: "", error: null,
  });
  const unsynced: CliRecord = {severity: "warning", code: "PXSTORY1405", message: "Story lines changed since their save IDs were written",
    hint: "Before you release, run prismatix ids --sync --write"};
  assert.equal(blocksRelease(task("success", [unsynced])), true);
  assert.equal(blocksRelease(task("success", [{severity: "warning", code: "PXBUILD1140", message: "unused asset"}])), false);
  assert.equal(blocksRelease(task("success", [])), false);
  // Already failed: nothing to add.
  assert.equal(blocksRelease(task("failed", [unsynced])), false);
});

test("Pack uses Build's artifact only while nothing changed since that build started", () => {
  const build = (args: string[], startedAt: number, status: Task["status"] = "success"): Task => ({
    key: "ship.build", args, processId: null, status, startedAt, endedAt: startedAt + 5, exitCode: status === "success" ? 0 : 1,
    lines: [], diagnostics: [], progress: null, result: null, stdout: "", error: null,
  });
  const args = ["build", "C:/game", "--artifact-only", "--output", "C:/game/.prismatix/artifact", "--json"];
  assert.equal(freshArtifact("C:/game", build(args, 200), 100), true);
  assert.equal(freshArtifact("C:/game", build(args, 200), 300), false, "an edit after the build: pack compiles again");
  assert.equal(freshArtifact("C:/game", build(args, 200), 200), false, "an edit as the build started");
  assert.equal(freshArtifact("C:/other", build(args, 200), 100), false, "another project's build");
  assert.equal(freshArtifact("C:/game", build(args, 200, "failed"), 100), false);
  assert.equal(freshArtifact("C:/game", undefined, 0), false, "nothing built in this session");
  assert.equal(freshArtifact("C:/game", build([...args.slice(0, 3), "--placeholder-images", ...args.slice(3)], 200), 100), false,
    "a Preview's artifact never ships");
});
