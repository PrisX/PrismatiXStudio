// Simple and Full workspaces (src/lib/workspace-tiers.ts): which workspaces
// the rail shows, the shortcut table, and which mode the Studio starts in.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {
  inMode, offersFull, railWorkspaces, resolveMode,
  simpleWorkspaces, workspaceIds, workspaceShortcuts, type WorkspaceId,
} from "../../src/lib/workspace-tiers.ts";

const entries = workspaceIds.map((id) => ({id}));
const ids = (list: {id: WorkspaceId}[]) => list.map((entry) => entry.id);

test("every workspace has its own shortcut, and Simple's five are Ctrl+1 to 5 in order", () => {
  const keys = workspaceIds.map((id) => workspaceShortcuts[id]);
  assert.equal(new Set(keys).size, keys.length, keys.join());
  assert.deepEqual(simpleWorkspaces.map((id) => workspaceShortcuts[id]), ["mod+1", "mod+2", "mod+3", "mod+4", "mod+5"]);
  // Plain digits for all but the least used.
  assert.deepEqual(workspaceIds.filter((id) => !/^mod\+\d$/u.test(workspaceShortcuts[id])), ["translate", "voice", "extensions", "project"]);
  assert.equal(workspaceShortcuts.gameflow, "mod+8", "the Screen flow has a plain digit");
});

test("Simple lists Story, Cast, Assets, Play and Ship; Full lists everything", () => {
  assert.deepEqual(ids(railWorkspaces(entries, "simple", "story")), ["story", "cast", "assets", "play", "ship"]);
  assert.deepEqual(ids(railWorkspaces(entries, "full", "story")), [...workspaceIds]);
});

test("a workspace open while hidden stays in the rail", () => {
  assert.deepEqual(ids(railWorkspaces(entries, "simple", "flow")), ["story", "cast", "assets", "play", "ship", "flow"]);
  assert.deepEqual(ids(railWorkspaces(entries, "simple", "project")), ["story", "cast", "assets", "play", "ship", "project"]);
  assert.ok(!ids(railWorkspaces(entries, "simple", "play")).includes("project"));
});

test("opening a hidden workspace offers Full, but never for Project or in Full", () => {
  for (const id of workspaceIds) {
    const hidden = !simpleWorkspaces.includes(id) && id !== "project";
    assert.equal(offersFull(id, "simple"), hidden, id);
    assert.equal(offersFull(id, "full"), false, id);
  }
  assert.ok(inMode("flow", "full") && !inMode("flow", "simple") && inMode("play", "simple"));
});

test("the Studio starts in the saved mode, else Simple", () => {
  assert.equal(resolveMode({}), "simple");
  assert.equal(resolveMode({recentProjects: [{root: "/a"}]}), "simple");
  assert.equal(resolveMode({workspaceMode: "simple"}), "simple");
  assert.equal(resolveMode({workspaceMode: "full"}), "full");
  assert.equal(resolveMode({workspaceMode: "everything"}), "simple");
});
