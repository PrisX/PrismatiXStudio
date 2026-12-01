// Changing one Studio setting (src/lib/settings-update.ts) never discards the
// others: a change is written only on top of a read that succeeded, and
// changes made at the same time do not overwrite each other.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {createSettingsUpdater, isSettingsFileUnreadable, SettingsUnreadableError, type Settings} from "../../src/lib/settings-update.ts";

function store(initial: Settings) {
  let saved: Settings = initial;
  const writes: Settings[] = [];
  return {
    read: async () => structuredClone(saved),
    write: async (settings: Settings) => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      saved = settings;
      writes.push(settings);
    },
    get saved() {
      return saved;
    },
    writes,
  };
}

test("a change keeps every other setting", async () => {
  const file = store({recentProjects: [{root: "C:/a"}], engineRoot: "C:/engine"});
  const update = createSettingsUpdater(file.read, file.write);
  await update((current) => ({...current, workspaceMode: "full"}));
  assert.deepEqual(file.saved, {recentProjects: [{root: "C:/a"}], engineRoot: "C:/engine", workspaceMode: "full"});
});

test("a failed read writes nothing and rejects", async () => {
  const file = store({recentProjects: [{root: "C:/a"}]});
  const update = createSettingsUpdater(async () => {
    throw new Error("bridge unavailable");
  }, file.write);
  await assert.rejects(update((current) => ({...current, engineRoot: "C:/engine"})), SettingsUnreadableError);
  await assert.rejects(createSettingsUpdater(async () => null, file.write)(() => ({})), SettingsUnreadableError);
  assert.equal(file.writes.length, 0);
  assert.deepEqual(file.saved, {recentProjects: [{root: "C:/a"}]});
});

test("a settings file the bridge cannot parse is told apart from an unreachable bridge, and not written", async () => {
  const file = store({recentProjects: [{root: "C:/a"}]});
  const broken = Object.assign(new Error("Unexpected token"), {code: "settings-unreadable"});
  const update = createSettingsUpdater(async () => {
    throw broken;
  }, file.write);
  const failure = await update((current) => ({...current, a: 1})).catch((error: unknown) => error);
  assert.ok(failure instanceof SettingsUnreadableError);
  assert.equal(isSettingsFileUnreadable(failure), true);
  assert.equal(isSettingsFileUnreadable(broken), true);
  assert.equal(isSettingsFileUnreadable(new SettingsUnreadableError(new Error("fetch failed"))), false);
  assert.equal(file.writes.length, 0);
});

test("changes made at once all land", async () => {
  const file = store({});
  const update = createSettingsUpdater(file.read, file.write);
  await Promise.all([
    update((current) => ({...current, a: 1})),
    update((current) => ({...current, b: 2})),
    update((current) => ({...current, c: 3})),
  ]);
  assert.deepEqual(file.saved, {a: 1, b: 2, c: 3});
});

test("a failed change does not block the next one", async () => {
  const file = store({});
  const update = createSettingsUpdater(file.read, file.write);
  await assert.rejects(update(() => {
    throw new Error("bad change");
  }));
  await update((current) => ({...current, a: 1}));
  assert.deepEqual(file.saved, {a: 1});
});
