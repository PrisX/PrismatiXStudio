// The recent projects list (src/lib/project/recent.ts): pinned projects stay
// on top and are never pushed off; the rest are newest first, twelve at most.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {maxRecent, orderRecent, recentList, withOpened, withoutRecent, withPinned, type RecentProject} from "../../src/lib/project/recent.ts";

const item = (root: string, opened: number, pinned = false): RecentProject => ({root, name: root.slice(1), opened, ...(pinned ? {pinned: true} : {})});

test("opening moves a project to the top of the unpinned ones and keeps its pin", () => {
  const list = [item("/p", 1, true), item("/a", 5), item("/b", 4)];
  assert.deepEqual(withOpened(list, "/b", "b", 9).map((entry) => entry.root), ["/p", "/b", "/a"]);
  const reopened = withOpened(list, "/p", "p", 10);
  assert.equal(reopened[0]!.pinned, true);
  assert.equal(reopened[0]!.opened, 10);
});

test("pinned projects are never pushed off; the rest keep twelve", () => {
  let list: RecentProject[] = [item("/pinned", 0, true)];
  for (let index = 0; index < 20; index += 1) list = withOpened(list, `/p${index}`, `p${index}`, index + 1);
  assert.equal(list.length, maxRecent + 1);
  assert.equal(list[0]!.root, "/pinned");
  assert.equal(list[1]!.root, "/p19");
});

test("pin, unpin and remove", () => {
  let list = orderRecent([item("/a", 3), item("/b", 2), item("/c", 1)]);
  list = withPinned(list, "/c", true);
  assert.deepEqual(list.map((entry) => [entry.root, !!entry.pinned]), [["/c", true], ["/a", false], ["/b", false]]);
  list = withPinned(list, "/c", false);
  assert.deepEqual(list.map((entry) => entry.root), ["/a", "/b", "/c"]);
  assert.deepEqual(withoutRecent(list, "/b").map((entry) => entry.root), ["/a", "/c"]);
});

test("broken entries in the settings are skipped", () => {
  assert.deepEqual(recentList({recentProjects: [null, {root: "/x"}, {root: "/y", name: "y", opened: 1}]}).map((entry) => entry.root), ["/y"]);
  assert.deepEqual(recentList({recentProjects: "no"}), []);
});

test("the window title names the folder when it differs from the project (a restored copy)", async () => {
  const {titleWithFolder} = await import("../../src/lib/project/recent.ts");
  assert.equal(titleWithFolder("雨停之後", "D:/Games/雨停之後"), "雨停之後");
  assert.equal(titleWithFolder("雨停之後", "D:/Games/雨停之後 2"), "雨停之後（雨停之後 2）");
  assert.equal(titleWithFolder("First Light", "D:/Games/first-light"), "First Light", "case, spaces and - do not count");
  assert.equal(titleWithFolder("First Light", "D:/Games/First Light 2/"), "First Light (First Light 2)");
});
