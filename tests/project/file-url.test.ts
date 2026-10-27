// File URLs carry each file's own version (src/lib/host/file-url.ts): the
// bridge lets the browser keep a versioned URL's bytes, so a URL may change
// only when its file does.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {buildFileUrl, entryVersion} from "../../src/lib/host/file-url.ts";

const endpoint = {base: "http://127.0.0.1:5000/bridge", token: "t0k"};

test("a file's URL follows its time and size, not other files", () => {
  const files = [
    {path: "C:/game/Assets/a b.png", mtime: 1793122778000.25, size: 1200},
    {path: "C:/game/Assets/c.png", mtime: 1793122779000, size: 800},
  ];
  const urls = (list: typeof files) => list.map((file) => buildFileUrl(endpoint, file.path, entryVersion(file)));
  const before = urls(files);
  // c.png is rewritten; a.png is not, so its URL (and the cached bytes) stay.
  const after = urls([files[0]!, {...files[1]!, mtime: files[1]!.mtime + 2000}]);
  assert.equal(after[0], before[0]);
  assert.notEqual(after[1], before[1]);
  // Same time (coarse clocks), another size: still a new version.
  assert.notEqual(entryVersion({mtime: 1000, size: 1}), entryVersion({mtime: 1000, size: 2}));
  // Sub-millisecond time noise does not change it.
  assert.equal(entryVersion({mtime: 1000.1, size: 1}), entryVersion({mtime: 1000.9, size: 1}));
});

test("the URL carries the endpoint, the escaped path and the version", () => {
  assert.equal(buildFileUrl(endpoint, "C:/game/Assets/a b.png", "x-1"),
    "http://127.0.0.1:5000/bridge/file?token=t0k&path=C%3A%2Fgame%2FAssets%2Fa%20b.png&v=x-1");
  assert.equal(buildFileUrl(endpoint, "/g/a.png"), "http://127.0.0.1:5000/bridge/file?token=t0k&path=%2Fg%2Fa.png");
});
