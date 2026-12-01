// The recovery journal (src/lib/project/recovery.ts): text that has not
// reached the disk for a couple of seconds is kept outside the project,
// forgotten once it saves, kept when the project closes with it unsaved, and
// offered back on the next open unless the disk already holds it.
// Run: pnpm test

import assert from "node:assert/strict";
import {afterEach, beforeEach, describe, test} from "node:test";
import {setupHarness, storyPath, useProject} from "../support/project-harness.ts";
import {
  copyPath, discardEntry, findRecoverable, journalAfterMs, journalNow, journalTick, resetRecoveryState, restoreEntry, saveCopy, setRecoveryBackend,
  startRecoveryJournal, type RecoveryBackend, type RecoveryEntry,
} from "../../src/lib/project/recovery.ts";
import {sha256} from "../support/fake-bridge.ts";
import {toasts} from "../support/sonner-stub.ts";

const h = setupHarness();
const state = () => useProject.getState();

/** A journal in memory, keyed by project and path. */
function memoryBackend() {
  const entries = new Map<string, RecoveryEntry>();
  const backend: RecoveryBackend = {
    async write(project, path, text, baseHash) {
      entries.set(`${project}|${path}`, {project, path, text, baseHash, at: Date.now()});
    },
    async remove(project, path) {
      entries.delete(`${project}|${path}`);
    },
    async list(project) {
      return [...entries.values()].filter((entry) => entry.project === project);
    },
  };
  return {backend, entries};
}

let journal: ReturnType<typeof memoryBackend>;
let stop: (() => void) | null = null;

beforeEach(() => {
  journal = memoryBackend();
  setRecoveryBackend(journal.backend);
  resetRecoveryState();
});

afterEach(() => {
  stop?.();
  stop = null;
  setRecoveryBackend(null);
});

async function openScene() {
  h.project({"Story/main.pxstory": "one"});
  await h.open();
  await h.load(storyPath);
}

describe("the journal", () => {
  test("keeps text that could not be saved for a couple of seconds, and forgets it once it saves", async () => {
    await openScene();
    const failing = h.bridge.failUntilStopped("fs.write", {code: "EPERM"});
    state().setText(storyPath, "two");
    await h.clock.advance(800);
    await journalTick(h.clock.now);
    assert.equal(journal.entries.size, 0, "not yet: autosave may still get there");
    await h.clock.advance(journalAfterMs);
    await journalTick(h.clock.now);
    assert.deepEqual([...journal.entries.values()].map((entry) => [entry.path, entry.text]), [[storyPath, "two"]]);

    failing();
    await state().retrySaves();
    await h.clock.advance(10);
    assert.equal(h.bridge.text(storyPath), "two");
    await journalTick(h.clock.now);
    assert.equal(journal.entries.size, 0, "saved: nothing to recover");
  });

  test("an edit that saves in time never reaches the journal", async () => {
    await openScene();
    state().setText(storyPath, "two");
    await h.clock.advance(800);
    await journalTick(h.clock.now);
    await h.clock.advance(journalAfterMs + 10);
    await journalTick(h.clock.now);
    assert.equal(journal.entries.size, 0);
  });

  test("closing with edits that could not be saved keeps them", async () => {
    await openScene();
    stop = startRecoveryJournal();
    h.bridge.failUntilStopped("fs.write", {code: "EPERM"});
    state().setText(storyPath, "unsaved");
    await h.clock.advance(800);
    state().close();
    await h.clock.advance(10);
    assert.deepEqual([...journal.entries.values()].map((entry) => entry.text), ["unsaved"]);
  });

  test("journalNow keeps every unsaved document at once", async () => {
    await openScene();
    h.bridge.failUntilStopped("fs.write", {code: "EPERM"});
    state().setText(storyPath, "now");
    await journalNow();
    assert.equal(journal.entries.size, 1);
  });
});

describe("offering it back", () => {
  test("text the disk already holds is dropped; the rest is offered, restored or discarded", async () => {
    await openScene();
    await journal.backend.write(h.root, storyPath, "recovered", sha256("one"));
    await journal.backend.write(h.root, `${h.root}/prismatix.json`, h.bridge.text(`${h.root}/prismatix.json`)!, null);
    const found = await findRecoverable(h.root);
    assert.deepEqual(found.map((entry) => entry.path), [storyPath]);
    assert.equal(journal.entries.size, 1, "the one the disk holds is gone");

    await restoreEntry(found[0]!);
    assert.equal(state().documents[storyPath]?.text, "recovered");
    await h.clock.advance(10);
    assert.equal(h.bridge.text(storyPath), "recovered", "autosave wrote it");
    await journalTick(h.clock.now);
    assert.equal(journal.entries.size, 0, "and the journal let it go");
  });

  test("discard forgets it", async () => {
    await openScene();
    await journal.backend.write(h.root, storyPath, "old idea", null);
    const [entry] = await findRecoverable(h.root);
    await discardEntry(entry!);
    assert.equal(journal.entries.size, 0);
    assert.equal(h.bridge.text(storyPath), "one");
  });
});

describe("never old text over newer work", () => {
  test("a file changed since the edits began is marked, and restoring it opens the comparison instead of saving", async () => {
    await openScene();
    // Kept when the file held "one"; the file now holds newer text.
    await journal.backend.write(h.root, storyPath, "kept", sha256("one"));
    h.bridge.edit(storyPath, "newer");
    await h.clock.advance(300);
    const [entry] = await findRecoverable(h.root);
    assert.equal(entry!.status, "changed");
    assert.equal(entry!.disk, "newer");
    assert.equal(await restoreEntry(entry!), "compare");
    await h.clock.advance(1000);
    assert.equal(h.bridge.text(storyPath), "newer", "nothing was written over the newer file");
    const doc = state().documents[storyPath]!;
    assert.equal(doc.conflict, true);
    assert.equal(doc.text, "kept");
    assert.equal(doc.disk, "newer");
  });

  test("a file unchanged since is restored and saved", async () => {
    await openScene();
    await journal.backend.write(h.root, storyPath, "kept", sha256("one"));
    const [entry] = await findRecoverable(h.root);
    assert.equal(entry!.status, "ok");
    assert.equal(await restoreEntry(entry!), "restored");
    await h.clock.advance(10);
    assert.equal(h.bridge.text(storyPath), "kept");
    assert.equal(journal.entries.size, 0);
  });

  test("a file that is gone is offered as a copy, not recreated", async () => {
    await openScene();
    const gone = `${h.root}/Story/old.pxstory`;
    await journal.backend.write(h.root, gone, "lost words", null);
    const [entry] = await findRecoverable(h.root);
    assert.equal(entry!.status, "missing");
    assert.equal(await restoreEntry(entry!), "skipped");
    const target = await saveCopy(entry!);
    assert.equal(target, `${h.root}/Story/old (recovered).pxstory`);
    assert.equal(h.bridge.text(target), "lost words");
    assert.equal(h.bridge.text(gone), undefined);
    assert.equal(journal.entries.size, 0);
    assert.equal(copyPath("/p/a.txt", (path) => path === "/p/a (recovered).txt"), "/p/a (recovered 2).txt");
  });

  test("an entry found at open leaves once its file saves by any path", async () => {
    await openScene();
    stop = startRecoveryJournal();
    await journal.backend.write(h.root, storyPath, "kept", sha256("one"));
    await findRecoverable(h.root);
    state().setText(storyPath, "written fresh");
    await h.clock.advance(800);
    assert.equal(h.bridge.text(storyPath), "written fresh");
    await h.clock.advance(10);
    assert.equal(journal.entries.size, 0);
  });

  test("text over the journal's limit is not kept, and the author is told", async () => {
    await openScene();
    setRecoveryBackend({...journal.backend, write: async () => { throw new Error("too-large"); }});
    h.bridge.failUntilStopped("fs.write", {code: "EPERM"});
    state().setText(storyPath, "huge");
    toasts.length = 0;
    await journalNow();
    assert.equal(journal.entries.size, 0);
    assert.equal(toasts.length, 1);
    assert.match(toasts[0]!.message, /main\.pxstory/u);
  });
});

describe("only a proven match restores without a comparison", () => {
  test("text kept without a recorded base, for a file that is on disk now, counts as changed", async () => {
    await openScene();
    await journal.backend.write(h.root, storyPath, "kept", null);
    const [entry] = await findRecoverable(h.root);
    assert.equal(entry!.status, "changed");
  });

  test("a file that changes after the dialog opened is compared, not written over", async () => {
    await openScene();
    await journal.backend.write(h.root, storyPath, "kept", sha256("one"));
    const [entry] = await findRecoverable(h.root);
    assert.equal(entry!.status, "ok");
    // Another program changes the file while the dialog is open; the editor takes in the change.
    h.bridge.edit(storyPath, "edited meanwhile");
    await h.clock.advance(300);
    assert.equal(await restoreEntry(entry!), "compare");
    await h.clock.advance(1000);
    assert.equal(h.bridge.text(storyPath), "edited meanwhile");
    assert.equal(state().documents[storyPath]!.conflict, true);
  });

  test("a hash that cannot be made counts as changed", async () => {
    await openScene();
    await journal.backend.write(h.root, storyPath, "kept", sha256("one"));
    const subtle = globalThis.crypto.subtle as unknown as {digest: unknown};
    const digest = subtle.digest;
    subtle.digest = async () => {
      throw new Error("no hashing here");
    };
    try {
      const [entry] = await findRecoverable(h.root);
      assert.equal(entry!.status, "changed");
    } finally {
      subtle.digest = digest;
    }
  });
});
