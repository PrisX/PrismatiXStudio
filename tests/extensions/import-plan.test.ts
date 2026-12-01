// An importer's plan as Studio checks it before showing and copying it
// (src/lib/extensions/studio/import-plan.ts). Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {checkPlan, renamed, relativePath, snippetFor} from "../../src/lib/extensions/studio/import-plan.ts";

const source = {files: [
  {path: "runtime/haru.model3.json", size: 2_000},
  {path: "runtime/haru.moc3", size: 400_000},
  {path: "runtime/haru.2048/texture_00.png", size: 3_000_000},
  {path: "haru.cmo3", size: 9_000_000},
]};

const plan = {
  folder: "Assets/Live2D/haru",
  files: [
    {from: "runtime/haru.model3.json", to: "haru.model3.json"},
    {from: "runtime/haru.moc3", to: "haru.moc3"},
    {from: "runtime/haru.2048/texture_00.png", to: "haru.2048/texture_00.png"},
  ],
  open: "haru.model3.json",
  snippet: "[live2d.show id=haru model=\"{folder}/haru.model3.json\"]",
  notes: [{level: "warning", message: "Physics is not supported yet."}, {level: "loud", message: "Unknown levels are info."}, {message: ""}],
};

test("a plan is checked against the picked files and keeps their sizes", () => {
  const checked = checkPlan(plan, source);
  assert.equal(checked.folder, "Assets/Live2D/haru");
  assert.deepEqual(checked.files.map((file) => [file.to, file.size]), [["haru.model3.json", 2_000], ["haru.moc3", 400_000], ["haru.2048/texture_00.png", 3_000_000]]);
  assert.equal(checked.open, "haru.model3.json");
  assert.deepEqual(checked.notes, [{level: "warning", message: "Physics is not supported yet."}, {level: "info", message: "Unknown levels are info."}],
    "empty notes are dropped");
});

test("a plan cannot read or write outside what was picked and the project", () => {
  const broken = (change: Record<string, unknown>) => () => checkPlan({...plan, ...change}, source);
  assert.throws(broken({folder: "../elsewhere"}), /folder/u);
  assert.throws(broken({folder: "C:/Windows"}), /folder/u);
  assert.throws(broken({folder: ""}), /folder/u);
  assert.throws(broken({files: []}), /no files/u);
  assert.throws(broken({files: [{from: "../../secret.txt", to: "secret.txt"}]}), /not one of the picked files/u);
  assert.throws(broken({files: [{from: "haru.cmo3", to: "../haru.cmo3"}]}), /not a path inside the folder/u);
  assert.throws(broken({files: [{from: "haru.cmo3", to: "a/b"}, {from: "runtime/haru.moc3", to: "A/B"}]}), /two files at/u,
    "names differing in case are one file on Windows and macOS");
  assert.throws(broken({open: "elsewhere.json"}), /opens a file it does not copy/u);
  assert.throws(broken({folder: "NativeUserFiles/win32-x64"}), /NativeUserFiles/u, "an importer never places native files");
  assert.throws(broken({files: [{from: "haru.cmo3", to: "run.bat"}]}), /cannot be written/u);
  assert.throws(broken({folder: ".git/hooks"}), /hidden/u);
});

test("renaming the folder moves every file and the snippet with it", () => {
  const checked = renamed(checkPlan(plan, source), "Haru");
  assert.equal(checked.folder, "Assets/Live2D/Haru");
  assert.equal(snippetFor(checked), "[live2d.show id=haru model=\"Assets/Live2D/Haru/haru.model3.json\"]");
  assert.equal(renamed({...checked, folder: "Haru"}, "Hiyori").folder, "Hiyori");
});

test("relative paths", () => {
  assert.equal(relativePath("a/b.png"), "a/b.png");
  for (const bad of ["", "/a", "a//b", "./a", "a/../b", "a\\b", "C:a", 7])
    assert.equal(relativePath(bad), null, String(bad));
});
