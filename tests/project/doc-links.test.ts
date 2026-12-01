// Links in the documentation reader (src/lib/project-settings/docs.ts): a
// project README must not reach files outside its folder or open anything
// that runs. Paths inside the root and http(s) links keep working.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {classifyLink, docRoot, resolveDocPath} from "../../src/lib/project-settings/docs.ts";

const root = "C:/Games/Demo";
const readme = `${root}/README.md`;
const guide = `${root}/docs/guide.md`;
const engine = "D:/PrismatiXEngine";
const roots = [root, engine];

test("relative paths resolve inside the root, case-insensitively on drive letters", () => {
  assert.equal(resolveDocPath(`${root}/docs`, "../README.md", root), readme);
  assert.equal(resolveDocPath(`${root}/docs`, "./a/%20b.md", root), `${root}/docs/a/ b.md`);
  assert.equal(resolveDocPath("c:/games/demo/docs", "x.md", root), "c:/games/demo/docs/x.md");
});

test("paths that leave the root or are absolute do not resolve", () => {
  for (const href of [
    "../../Windows/System32/calc.exe", "../Other/README.md", "docs/../../x.md", "%2e%2e/%2e%2e/x.md", "..\\..\\x.pdf",
    "C:/Windows/notepad.exe", "c:x.pdf", "/etc/passwd", "//server/share/a.pdf", "\\\\server\\share\\a.pdf",
    "notes.md:hidden", "a%00.md", "%E0%A4%A",
  ]) assert.equal(resolveDocPath(root, href, root), null, href);
});

test("a document's root is the longest root holding it, else its own folder", () => {
  assert.equal(docRoot(guide, roots), root);
  assert.equal(docRoot(`${engine}/docs/authoring.md`, roots), engine);
  assert.equal(docRoot(`${root}/Extensions/pack/README.md`, [...roots, `${root}/Extensions/pack`]), `${root}/Extensions/pack`);
  assert.equal(docRoot("E:/loose/notes.md", roots), "E:/loose");
});

test("README links: documents and images open, programs and other folders do not", () => {
  assert.deepEqual(classifyLink("docs/guide.md#setup", readme, roots), {kind: "doc", path: guide, id: "setup"});
  assert.deepEqual(classifyLink("../README.md", guide, roots), {kind: "doc", path: readme, id: undefined});
  assert.deepEqual(classifyLink("Art/cover.PNG", readme, roots), {kind: "file", path: `${root}/Art/cover.PNG`});
  assert.deepEqual(classifyLink("docs/manual.pdf", readme, roots), {kind: "file", path: `${root}/docs/manual.pdf`});
  assert.deepEqual(classifyLink("#install", readme, roots), {kind: "anchor", id: "install"});
  for (const href of ["tools/setup.exe", "run.bat", "start.cmd", "x.ps1", "game.lnk", "page.html", "notes.pdf.", "Story/main.pxstory", "../../x.md", "C:/Windows/x.pdf"])
    assert.equal(classifyLink(href, readme, roots).kind, "blocked", href);
});

test("only http(s) links leave the reader", () => {
  assert.deepEqual(classifyLink("https://example.com/a", readme, roots), {kind: "external", url: "https://example.com/a"});
  assert.deepEqual(classifyLink("http://example.com", readme, roots), {kind: "external", url: "http://example.com"});
  for (const href of ["file:///C:/Windows/notepad.exe", "javascript:alert(1)", "ms-settings:privacy", "mailto:a@example.com", "smb://server/x"])
    assert.equal(classifyLink(href, readme, roots).kind, "blocked", href);
});

test("engine docs link within the engine", () => {
  const doc = `${engine}/docs/authoring.md`;
  assert.deepEqual(classifyLink("../README.md", doc, roots), {kind: "doc", path: `${engine}/README.md`, id: undefined});
  assert.equal(classifyLink("../../Games/Demo/README.md", doc, roots).kind, "blocked");
});
