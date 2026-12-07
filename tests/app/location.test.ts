// Where a new project goes by default (src/lib/project/location.ts and
// location-rule.ts): the folder the author chose last, while it is still
// there and can take a project; else PrismatiX in the Documents folder,
// unless a cloud drive syncs Documents (the installed-app test found the
// default inside OneDrive): then PrismatiX in the home folder, and the dialog
// says why. A tester found New project offering the parent of the last
// project they made, a scratch folder long deleted: a remembered folder that
// is gone (or cannot be written to) is not offered, and making a project in
// the default folder remembers nothing. Outside the desktop app (no system
// folder to ask) Documents is guessed under the home folder. The picker opens
// at the folder the dialog shows, or the nearest one above it that exists.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {defaultProjectLocation} from "../../src/lib/project/location.ts";
import {defaultLocationFor, pickerStart, rememberedLocation, sameFolder} from "../../src/lib/project/location-rule.ts";
import {setPref} from "../../src/lib/prefs.ts";

const local = async () => null;
const oneDriveDocuments = async (folder: string) => (folder.startsWith("C:/Users/Ann/Documents") ? {provider: "onedrive" as const} : null);
const everywhere = async () => true;
/** Folders that exist and can be written to. */
const only = (...folders: string[]) => async (folder: string) => folders.includes(folder);

test("without a remembered folder: Documents/PrismatiX", async () => {
  assert.deepEqual(await defaultProjectLocation("C:/Users/Ann/", {cloudSync: local, usable: everywhere}),
    {folder: "C:/Users/Ann/Documents/PrismatiX", synced: null, movedFrom: null, standard: "C:/Users/Ann/Documents/PrismatiX"});
});

test("Documents synced by a cloud drive: a local PrismatiX folder, and the dialog says why", async () => {
  assert.deepEqual(await defaultProjectLocation("C:/Users/Ann", {cloudSync: oneDriveDocuments, usable: everywhere}),
    {folder: "C:/Users/Ann/PrismatiX", synced: null, movedFrom: "onedrive", standard: "C:/Users/Ann/PrismatiX"});
  assert.deepEqual(defaultLocationFor({remembered: null, synced: null, documents: "C:/Users/Ann/OneDrive/文件", home: "C:\\Users\\Ann\\", documentsSynced: "onedrive"}),
    {folder: "C:/Users/Ann/PrismatiX", synced: null, movedFrom: "onedrive", standard: "C:/Users/Ann/PrismatiX"});
  assert.deepEqual(defaultLocationFor({remembered: null, synced: null, documents: "/Users/ann/Documents", home: "/Users/ann", documentsSynced: "icloud"}),
    {folder: "/Users/ann/PrismatiX", synced: null, movedFrom: "icloud", standard: "/Users/ann/PrismatiX"});
});

test("the folder chosen last wins, synced or not (the dialog only says so)", async () => {
  void setPref("lastProjectLocation", "D:/Games");
  assert.deepEqual(await defaultProjectLocation("C:/Users/Ann", {cloudSync: local, usable: everywhere}),
    {folder: "D:/Games", synced: null, movedFrom: null, standard: "C:/Users/Ann/Documents/PrismatiX"});
  void setPref("lastProjectLocation", "C:/Users/Ann/Documents/VN");
  assert.deepEqual(await defaultProjectLocation("C:/Users/Ann", {cloudSync: oneDriveDocuments, usable: everywhere}),
    {folder: "C:/Users/Ann/Documents/VN", synced: "onedrive", movedFrom: null, standard: "C:/Users/Ann/PrismatiX"});
  void setPref("lastProjectLocation", undefined);
});

test("a remembered folder that is gone or cannot take a project is not offered: the default projects folder is", async () => {
  // The tester's case: the scratch folder the last project was made in was deleted since.
  void setPref("lastProjectLocation", "H:/scratch/round1");
  assert.deepEqual(await defaultProjectLocation("C:/Users/Ann", {cloudSync: local, usable: only("C:/Users/Ann/Documents/PrismatiX")}),
    {folder: "C:/Users/Ann/Documents/PrismatiX", synced: null, movedFrom: null, standard: "C:/Users/Ann/Documents/PrismatiX"});
  // Not writable (a read-only share, a drive that went away): the same; and so when the check itself fails.
  const failing = async () => { throw new Error("bridge gone"); };
  assert.equal((await defaultProjectLocation("C:/Users/Ann", {cloudSync: oneDriveDocuments, usable: failing})).folder, "C:/Users/Ann/PrismatiX");
  // Still there: still offered.
  assert.equal((await defaultProjectLocation("C:/Users/Ann", {cloudSync: local, usable: only("H:/scratch/round1")})).folder, "H:/scratch/round1");
  void setPref("lastProjectLocation", undefined);
});

test("only a folder the author chose is remembered; making a project in the default folder remembers nothing", () => {
  const standard = "C:/Users/Ann/Documents/PrismatiX";
  assert.equal(rememberedLocation("D:/Games", standard), "D:/Games");
  assert.equal(rememberedLocation(standard, standard), undefined);
  assert.equal(rememberedLocation("c:\\Users\\Ann\\Documents\\PrismatiX\\", standard), undefined, "the same folder, however it is written");
  assert.equal(sameFolder("/home/ann/PrismatiX", "/home/ann/prismatix"), false, "case matters off Windows drives");
});

test("the picker opens at the folder shown, or the nearest one that exists", async () => {
  const existing = new Set(["C:/Users/Ann", "C:/Users", "D:/Games/PrismatiX"]);
  const exists = async (folder: string) => existing.has(folder);
  assert.equal(await pickerStart("D:/Games/PrismatiX/", exists), "D:/Games/PrismatiX");
  assert.equal(await pickerStart("C:/Users/Ann/PrismatiX", exists), "C:/Users/Ann");
  assert.equal(await pickerStart("E:\\New\\Deep", exists), "E:/");
  assert.equal(await pickerStart("", exists), undefined);
});
