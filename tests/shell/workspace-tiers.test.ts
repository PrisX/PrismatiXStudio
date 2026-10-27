// Simple and Full workspaces (src/lib/workspace-tiers.ts): which workspaces
// the rail shows, the shortcut table, the old shortcuts that stay as aliases,
// and who starts in which mode.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {
  inMode, legacyAliases, legacyShortcuts, movedShortcuts, offersFull, railWorkspaces, resolveMode, isFirstStartAfterUpdate,
  simpleWorkspaces, workspaceIds, workspaceShortcuts, type WorkspaceId,
} from "../../src/lib/workspace-tiers.ts";

const entries = workspaceIds.map((id) => ({id}));
const ids = (list: {id: WorkspaceId}[]) => list.map((entry) => entry.id);

test("every workspace has its own shortcut, and Simple's five are Ctrl+1 to 5 in order", () => {
  const keys = workspaceIds.map((id) => workspaceShortcuts[id]);
  assert.equal(new Set(keys).size, keys.length, keys.join());
  assert.deepEqual(simpleWorkspaces.map((id) => workspaceShortcuts[id]), ["mod+1", "mod+2", "mod+3", "mod+4", "mod+5"]);
  // Plain digits for all but the least used.
  assert.deepEqual(workspaceIds.filter((id) => !/^mod\+\d$/u.test(workspaceShortcuts[id])), ["extensions", "project"]);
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

test("old shortcuts stay only where they do not clash with a new one", () => {
  const aliases = legacyAliases();
  assert.deepEqual(aliases, [{shortcut: "mod+shift+5", workspace: "gameflow"}]);
  const current = new Set(Object.values(workspaceShortcuts));
  for (const alias of aliases) assert.ok(!current.has(alias.shortcut), `${alias.shortcut} is a current shortcut`);
  assert.equal(new Set(aliases.map((alias) => alias.shortcut)).size, aliases.length);
  // A workspace whose key did not change needs no alias.
  assert.equal(legacyShortcuts.story, workspaceShortcuts.story);
  assert.ok(!aliases.some((alias) => alias.workspace === "story" || alias.workspace === "project"));
});

test("the notice names the workspaces whose key moved without an alias", () => {
  const moved = movedShortcuts();
  assert.ok(moved.includes("flow") && moved.includes("cast") && moved.includes("play") && moved.includes("extensions"));
  assert.ok(!moved.includes("story") && !moved.includes("project") && !moved.includes("gameflow"));
});

test("a new user starts in Simple, a returning one keeps Full, a saved choice wins", () => {
  assert.equal(resolveMode({}), "simple");
  assert.equal(resolveMode({recentProjects: []}), "simple");
  assert.equal(resolveMode({recentProjects: [{root: "/a"}]}), "full");
  assert.equal(resolveMode({workspaceMode: "simple", recentProjects: [{root: "/a"}]}), "simple");
  assert.equal(resolveMode({workspaceMode: "full"}), "full");
  assert.equal(resolveMode({workspaceMode: "everything"}), "simple");
  assert.equal(isFirstStartAfterUpdate({recentProjects: [{root: "/a"}]}), true);
  assert.equal(isFirstStartAfterUpdate({}), false);
  assert.equal(isFirstStartAfterUpdate({workspaceMode: "full", recentProjects: [{root: "/a"}]}), false);
});
