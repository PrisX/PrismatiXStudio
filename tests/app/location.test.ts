// Where a new project goes by default (src/lib/project/location.ts and
// location-rule.ts): the last folder used, else PrismatiX in the Documents
// folder, unless a cloud drive syncs Documents (the installed-app test found
// the default inside OneDrive): then PrismatiX in the home folder, and the
// dialog says why. Outside the desktop app (no system folder to ask)
// Documents is guessed under the home folder. The picker opens at the folder
// the dialog shows, or the nearest one above it that exists.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {defaultProjectLocation} from "../../src/lib/project/location.ts";
import {defaultLocationFor, pickerStart} from "../../src/lib/project/location-rule.ts";
import {setPref} from "../../src/lib/prefs.ts";

const local = async () => null;
const oneDriveDocuments = async (folder: string) => (folder.startsWith("C:/Users/Ann/Documents") ? {provider: "onedrive" as const} : null);

test("without a remembered folder: Documents/PrismatiX", async () => {
  assert.deepEqual(await defaultProjectLocation("C:/Users/Ann/", local), {folder: "C:/Users/Ann/Documents/PrismatiX", synced: null, movedFrom: null});
});

test("Documents synced by a cloud drive: a local PrismatiX folder, and the dialog says why", async () => {
  assert.deepEqual(await defaultProjectLocation("C:/Users/Ann", oneDriveDocuments), {folder: "C:/Users/Ann/PrismatiX", synced: null, movedFrom: "onedrive"});
  assert.deepEqual(defaultLocationFor({remembered: null, documents: "C:/Users/Ann/OneDrive/文件", home: "C:\\Users\\Ann\\", synced: "onedrive"}),
    {folder: "C:/Users/Ann/PrismatiX", synced: null, movedFrom: "onedrive"});
  assert.deepEqual(defaultLocationFor({remembered: null, documents: "/Users/ann/Documents", home: "/Users/ann", synced: "icloud"}),
    {folder: "/Users/ann/PrismatiX", synced: null, movedFrom: "icloud"});
});

test("the folder used last wins, synced or not (the dialog only says so)", async () => {
  void setPref("lastProjectLocation", "D:/Games");
  assert.deepEqual(await defaultProjectLocation("C:/Users/Ann", local), {folder: "D:/Games", synced: null, movedFrom: null});
  void setPref("lastProjectLocation", "C:/Users/Ann/Documents/VN");
  assert.deepEqual(await defaultProjectLocation("C:/Users/Ann", oneDriveDocuments), {folder: "C:/Users/Ann/Documents/VN", synced: "onedrive", movedFrom: null});
  void setPref("lastProjectLocation", undefined);
});

test("the picker opens at the folder shown, or the nearest one that exists", async () => {
  const existing = new Set(["C:/Users/Ann", "C:/Users", "D:/Games/PrismatiX"]);
  const exists = async (folder: string) => existing.has(folder);
  assert.equal(await pickerStart("D:/Games/PrismatiX/", exists), "D:/Games/PrismatiX");
  assert.equal(await pickerStart("C:/Users/Ann/PrismatiX", exists), "C:/Users/Ann");
  assert.equal(await pickerStart("E:\\New\\Deep", exists), "E:/");
  assert.equal(await pickerStart("", exists), undefined);
});
