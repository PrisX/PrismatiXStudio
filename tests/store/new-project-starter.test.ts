// New project's starter step (src/lib/project/create-flow.ts,
// src/lib/library/starter-io.ts): after `prismatix create`, a template's
// story is written through the bridge while a slow machine is at its
// busiest. A call that does not reach the bridge (the dev server's proxy
// answers 502) or a sync cut off by its time limit is tried again; a step
// that still fails leaves the project closed and says so, and Retry finishes
// it. Never a project that opens on the blank story without a word.
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {setupHarness, useProject} from "../support/project-harness.ts";
import {continueCreated, finishCreated} from "../../src/lib/project/create-flow.ts";
import {bridgeStarterIo} from "../../src/lib/library/starter-io.ts";
import {applyTemplate, templateById, templateStory} from "../../src/lib/library/templates.ts";
import {isTransient, timeoutError, withRetry} from "../../src/lib/host/retry.ts";
import {BridgeError} from "../../src/lib/host/bridge.ts";

const h = setupHarness();
const folder = "/work/new-game";
const story = `${folder}/Story/main.pxstory`;
const blank = "; @prismatix-ids\n*start\n[end]\n";
const kinetic = templateById("kinetic")!;
const noLibrary = {bytes: async () => new Uint8Array(), text: async () => ""};

/** A project `create` just made: the blank story, trusted (the bridge knows its run made it). */
function created() {
  h.bridge.seed(`${folder}/prismatix.json`, `${JSON.stringify({name: "New game", defaultLocale: "zh-TW"}, null, 2)}\n`);
  h.bridge.seed(story, blank);
  h.bridge.handle("project.createdIdentity", () => ({realRoot: folder, id: "9", created: 1}));
}

/** The template step as New project runs it, through the bridge, its retries not waiting. */
const writeTemplate = () => applyTemplate(folder, kinetic, "zh-TW", bridgeStarterIo(noLibrary, {wait: async () => undefined}));

async function settle<T>(work: Promise<T>): Promise<T> {
  work.catch(() => undefined);
  for (let round = 0; round < 10; round += 1) await h.clock.advance(20);
  return work;
}

describe("a transient failure", () => {
  test("is a failure to reach the bridge or a time limit, never a refusal", () => {
    assert.ok(isTransient(new BridgeError("http-502", "Bridge request failed (502)")));
    assert.ok(isTransient(new TypeError("Failed to fetch")));
    assert.ok(isTransient(timeoutError("cut off")));
    for (const code of ["untrusted", "conflict", "ENOENT", "internal"]) assert.ok(!isTransient(new BridgeError(code, code)), code);
    assert.ok(!isTransient(new Error("prismatix ids --sync --write failed")));
  });

  test("is tried again a few times, a refusal once", async () => {
    let tries = 0;
    const flaky = () => withRetry(async () => {
      tries += 1;
      if (tries < 3) throw new BridgeError("http-502", "502");
      return "done";
    }, {wait: async () => undefined});
    assert.equal(await flaky(), "done");
    assert.equal(tries, 3);
    tries = 0;
    await assert.rejects(withRetry(async () => {
      tries += 1;
      throw new BridgeError("untrusted", "no");
    }, {wait: async () => undefined}), /no/u);
    assert.equal(tries, 1);
  });
});

describe("New project with a template", () => {
  test("502s from the bridge and a sync cut off by its time limit: the story is still written, then the project opens", async () => {
    created();
    h.bridge.failNext("fs.write", {code: "http-502"}, {times: 2});
    let syncs = 0;
    h.bridge.handle("cli.exec", (params) => {
      // Opening the project checks it too; only the sync counts here.
      if ((params.args as string[])[0] !== "ids") return {code: 0, stdout: "", stderr: "", records: [{valid: true}]};
      syncs += 1;
      return syncs === 1 ? {code: null, stdout: "", stderr: "", records: []} : {code: 0, stdout: "", stderr: "", records: []};
    });
    let failed: unknown = null;
    const outcome = await settle(finishCreated({
      processId: "p1", folder, starter: writeTemplate,
      onStarterFailed: (error) => void (failed = error),
      open: () => useProject.getState().open(folder),
    }));
    assert.equal(failed, null);
    assert.equal(outcome, "opened");
    assert.equal(h.bridge.text(story), templateStory(kinetic, "zh-TW"), "the template's story, not the blank one");
    assert.equal(syncs, 2, "the sync that ran into its time limit ran again");
    assert.equal(useProject.getState().root, folder);
  });

  test("a step that keeps failing leaves the project closed and says what failed; Retry writes the story and opens it", async () => {
    created();
    const stop = h.bridge.failUntilStopped("fs.write", {code: "http-502"});
    let failed: unknown = null;
    const steps = {
      starter: writeTemplate,
      onStarterFailed: (error: unknown) => void (failed = error),
      open: () => useProject.getState().open(folder),
    };
    const outcome = await settle(finishCreated({processId: "p1", folder, ...steps}));
    assert.equal(outcome, "starterFailed");
    assert.match(String((failed as Error | null)?.message), /502/u, "what failed is reported");
    assert.equal(useProject.getState().root, null, "not opened on the blank story");
    assert.equal(h.bridge.text(story), blank);

    // Retry, once the bridge answers again.
    stop();
    failed = null;
    assert.equal(await settle(continueCreated(steps)), "opened");
    assert.equal(failed, null);
    assert.equal(h.bridge.text(story), templateStory(kinetic, "zh-TW"));
    assert.equal(useProject.getState().root, folder);
  });
});
