// Which folders a cloud drive syncs (bridge/cloud-sync.ts): OneDrive from its
// environment variables, iCloud Drive (and Desktop & Documents in it) on
// macOS, Dropbox from its info.json; and whether a folder is inside one,
// before it exists and through a link.
// Run: pnpm test

import assert from "node:assert/strict";
import {mkdir, mkdtemp, rm, symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {syncedFolderOf, syncedFolders, type SyncEnvironment} from "../../bridge/cloud-sync.ts";

const system = (overrides: Partial<SyncEnvironment>): SyncEnvironment => ({
  platform: "win32", home: "C:\\Users\\Ann", env: {}, exists: () => false, readText: () => null, ...overrides,
});

test("Windows: OneDrive's folders and Dropbox's", () => {
  const folders = syncedFolders(system({
    env: {OneDrive: "C:\\Users\\Ann\\OneDrive", OneDriveCommercial: "C:\\Users\\Ann\\OneDrive - Studio", LOCALAPPDATA: "C:\\Users\\Ann\\AppData\\Local"},
    readText: (file) => (file === "C:\\Users\\Ann\\AppData\\Local\\Dropbox\\info.json" ? JSON.stringify({personal: {path: "D:\\Dropbox"}}) : null),
  }));
  assert.deepEqual(folders, [
    {provider: "onedrive", root: "C:\\Users\\Ann\\OneDrive"},
    {provider: "onedrive", root: "C:\\Users\\Ann\\OneDrive - Studio"},
    {provider: "dropbox", root: "D:\\Dropbox"},
  ]);
  // Documents moved into OneDrive (any case), a project in it, and a folder that is not synced.
  assert.equal(syncedFolderOf("C:\\Users\\Ann\\onedrive\\文件\\PrismatiX", folders, "win32")?.provider, "onedrive");
  assert.equal(syncedFolderOf("D:\\Dropbox\\Games\\Rain", folders, "win32")?.provider, "dropbox");
  assert.equal(syncedFolderOf("C:\\Users\\Ann\\PrismatiX", folders, "win32"), null);
  assert.equal(syncedFolderOf("C:\\Users\\Ann\\OneDrive-old\\x", folders, "win32"), null);
});

test("macOS: iCloud Drive, and Desktop and Documents when they sync too", () => {
  const drive = "/Users/ann/Library/Mobile Documents/com~apple~CloudDocs";
  const on = syncedFolders(system({platform: "darwin", home: "/Users/ann", exists: (file) => file === drive || file === `${drive}/Documents`}));
  assert.deepEqual(on, [{provider: "icloud", root: drive}, {provider: "icloud", root: "/Users/ann/Documents"}]);
  assert.equal(syncedFolderOf("/Users/ann/Documents/PrismatiX", on, "darwin")?.provider, "icloud");
  const off = syncedFolders(system({platform: "darwin", home: "/Users/ann", exists: (file) => file === drive}));
  assert.equal(syncedFolderOf("/Users/ann/Documents/PrismatiX", off, "darwin"), null);
  // A Dropbox info.json that is not JSON is ignored.
  assert.deepEqual(syncedFolders(system({platform: "linux", home: "/home/ann", readText: () => "{"})), []);
});

test("a folder reached through a link into a synced one is synced", {skip: process.platform === "win32" && "links need elevation on Windows"}, async () => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-cloud-"));
  try {
    const cloud = path.join(root, "Cloud");
    await mkdir(path.join(cloud, "Games"), {recursive: true});
    await symlink(path.join(cloud, "Games"), path.join(root, "Games"));
    const folders = [{provider: "dropbox" as const, root: cloud}];
    assert.equal(syncedFolderOf(path.join(root, "Games", "New", "Project"), folders)?.provider, "dropbox");
    assert.equal(syncedFolderOf(path.join(root, "Local"), folders), null);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
