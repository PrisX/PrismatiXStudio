// What a Studio-side extension with project.write may write
// (src/lib/extensions/studio/paths.ts, calls.ts): an allow-list of content
// types, never what runs or decides what runs, and never through a link
// that leads out of the project.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {assertWritable, writableExtensions} from "../../src/lib/extensions/studio/paths.ts";
import {hostCall} from "../../src/lib/extensions/studio/calls.ts";

const refused = /cannot be written/u;

test("code, executables and libraries cannot be written", () => {
  for (const path of ["Content/UI/title.tsx", "tests/a.test.ts", "scripts/x.js", "x.mjs", "x.cjs", "a.jsx", "b.mts", "c.cts", "Content/UI/TITLE.TSX",
    "a.dll", "b.so", "c.dylib", "d.exe", "e.bat", "f.ps1", "g.sh", "h.wasm", "i.node", "fx/glow.pxeffect", "build/game.pxir", "noextension"]) {
    assert.throws(() => assertWritable(path), refused, path);
  }
});

test("project, package and lock files, and extension manifests cannot be written", () => {
  for (const path of ["prismatix.json", "project.pxproject", "package.json", "pnpm-lock.yaml", "package-lock.json", "yarn.lock", "prismatix-extensions.lock",
    "Extensions/x/x.pxextension", "sub/prismatix.json"]) {
    assert.throws(() => assertWritable(path), refused, path);
  }
});

test("node_modules, git, the Studio's folders, NativeUserFiles and a registered extension's folder are off limits", () => {
  for (const path of ["node_modules/x/data.json", ".git/hooks/data.json", ".prismatix-studio/trash/a.png", "NativeUserFiles/a.png", "Assets/.hidden/a.png"]) {
    assert.throws(() => assertWritable(path), refused, path);
  }
  assert.throws(() => assertWritable("Extensions/weather/data.json", ["Extensions/weather/weather.pxextension"]), refused);
  assert.doesNotThrow(() => assertWritable("Extensions/other/data.json", ["Extensions/weather/weather.pxextension"]));
});

test("content stays writable", () => {
  for (const path of ["Story/main.pxstory", "Characters/a.pxcharacter", "Assets/bg.png", "Assets/se/hit.ogg", "data/table.json", "notes/readme.md", "Fonts/a.woff2", "Content/UI/menu.pxui"]) {
    assert.doesNotThrow(() => assertWritable(path), path);
  }
  assert.ok(writableExtensions.has(".pxstory"));
  assert.ok(!writableExtensions.has(".svg"), "an SVG can carry script");
});

test("a link out of the project is refused for reading, listing and writing", async () => {
  const root = "/work/game";
  // Assets/cfg is a junction to the Studio's settings folder: inside by name, outside on disk.
  const within = async (path: string) => !path.startsWith(`${root}/Assets/cfg`);
  const exists = async (path: string) => path === `${root}/Assets/cfg` || path === `${root}/Assets`;
  const options = {within, exists};
  const all = ["project.read", "project.write"];
  await assert.rejects(hostCall(root, all, "project.readText", {path: "Assets/cfg/settings.json"}, options), /outside the project/u);
  await assert.rejects(hostCall(root, all, "project.list", {path: "Assets/cfg"}, options), /outside the project/u);
  await assert.rejects(hostCall(root, all, "project.writeFile", {path: "Assets/cfg/settings.json", text: "{}"}, options), /outside the project/u);
});
