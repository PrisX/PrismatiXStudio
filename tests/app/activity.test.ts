// Long work in the background (src/lib/activity.ts): which tasks just
// finished, the taskbar's progress, and when a finished task notifies.
// Run: pnpm test

// The task store listens to the bridge's events when it loads: give it the browser globals first.
import "../support/project-env.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {finishedTasks, notifyAfterMs, overallProgress, shouldNotify} from "../../src/lib/activity.ts";
import {logMessage, maxMessages, useMessagesLog, withDetails} from "../../src/lib/messages-log.ts";
import type {Task} from "../../src/lib/ship/tasks.ts";

const task = (key: string, status: Task["status"], endedAt: number | null = null) => ({
  key, args: ["build"], processId: null, status, startedAt: 0, endedAt, exitCode: null, lines: [], diagnostics: [], progress: null, result: null, stdout: "", error: null,
} satisfies Task);

test("a task finished when it ran before and has ended now", () => {
  const before = {a: task("a", "running"), b: task("b", "running"), c: task("c", "success", 5)};
  const after = {a: task("a", "success", 9), b: task("b", "running"), c: task("c", "success", 5), d: task("d", "failed", 3)};
  assert.deepEqual(finishedTasks(before, after).map((item) => item.key), ["a"]);
});

test("taskbar progress: none, a share, or busy", () => {
  assert.deepEqual(overallProgress([]), {status: "none"});
  assert.deepEqual(overallProgress([{progress: 0.5}, {progress: 1}]), {status: "normal", progress: 75});
  assert.deepEqual(overallProgress([{progress: 0.5}, {progress: null}]), {status: "indeterminate"});
});

test("only work that took a while and ended in the background notifies", () => {
  const long = {startedAt: 0, endedAt: notifyAfterMs + 1, kind: "build" as const};
  assert.equal(shouldNotify(long, false), true);
  assert.equal(shouldNotify(long, true), false, "the author is looking");
  assert.equal(shouldNotify({...long, endedAt: 100}, false), false, "too short to have looked away");
  assert.equal(shouldNotify({...long, kind: "import"}, false), true);
});

test("recent messages keep the newest first, with the raw text, and only so many", () => {
  useMessagesLog.setState({messages: [], unseen: 0});
  withDetails("ENOENT: x");
  logMessage("error", "A file was not found");
  logMessage("success", "Saved", {description: "to disk"});
  const [newest, older] = useMessagesLog.getState().messages;
  assert.equal(newest!.title, "Saved");
  assert.equal(newest!.details, "to disk");
  assert.equal(older!.details, "ENOENT: x");
  assert.equal(useMessagesLog.getState().unseen, 1, "only errors and warnings count as unseen");
  for (let index = 0; index < maxMessages + 5; index += 1) logMessage("info", `m${index}`);
  assert.equal(useMessagesLog.getState().messages.length, maxMessages);
});
