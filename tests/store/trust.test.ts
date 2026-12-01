// Trust (src/lib/project/trust.ts): a project that holds code opens
// restricted until the author trusts it. Nothing that runs its code starts
// before that (the check on open, Check, tasks, Play, code screens); the
// answer is kept per folder identity; trusting a project with its own engine
// asks which engine to use; the recent list is trusted once on upgrade.
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {setupHarness, useProject} from "../support/project-harness.ts";
import {toasts} from "../support/sonner-stub.ts";
import {
  askTrust, chooseEngine, codeRuns, migrateTrust, requireTrust, restrictProject, revokeTrust, trustEntries, trustProject, useTrustUi,
  withTrusted, withoutTrust,
} from "../../src/lib/project/trust.ts";
import {finishCreated} from "../../src/lib/project/create-flow.ts";
import {screensApi} from "../../src/lib/screens/client.ts";
import {useTasks} from "../../src/lib/ship/tasks.ts";

const h = setupHarness();
const state = () => useProject.getState();

/** A project that holds code; trusted once its identity is in the settings (as the real bridge decides). */
function codeProject(options: {ownCli?: boolean; id?: string} = {}) {
  h.project();
  h.bridge.handle("project.trustState", (params) => {
    const root = String(params.root);
    const identity = {realRoot: root, id: options.id ?? "7"};
    const entry = trustEntries(h.bridge.settings).find((item) => item.realRoot === root && item.id === identity.id);
    return entry
      ? {state: "trusted", ownCli: !!options.ownCli, engine: entry.engine, identity}
      : {state: "untrusted", ownCli: !!options.ownCli, engine: null, identity};
  });
}

async function settle<T>(work: Promise<T>): Promise<T> {
  work.catch(() => undefined);
  await h.clock.advance(20);
  return work;
}

describe("the settings entry", () => {
  test("one entry per real folder, newest first, others kept", () => {
    let settings: Record<string, unknown> = {theme: "dark"};
    settings = withTrusted(settings, {root: "/a", realRoot: "/a", id: "1", engine: "bundled", at: 1});
    settings = withTrusted(settings, {root: "/b", realRoot: "/b", id: "2", engine: "project", at: 2});
    settings = withTrusted(settings, {root: "/a/", realRoot: "/a/", id: "3", engine: "bundled", at: 3});
    assert.deepEqual(trustEntries(settings).map((entry) => [entry.root, entry.id]), [["/a/", "3"], ["/b", "2"]]);
    assert.equal(settings.theme, "dark");
    assert.deepEqual(trustEntries(withoutTrust(settings, "/b")).map((entry) => entry.root), ["/a/"]);
  });

  test("broken entries (and entries without an identity) are ignored", () => {
    assert.deepEqual(trustEntries({projectTrust: [{root: 3}, {root: "/x", engine: "project", at: 1}, null]}), []);
    assert.deepEqual(trustEntries({projectTrust: "nope"}), []);
  });
});

describe("a project that holds code", () => {
  test("opens with the question and runs nothing of its code before the answer", async () => {
    codeProject();
    await h.open();
    assert.equal(state().codeTrust, "ask");
    assert.equal(codeRuns(), false);
    assert.equal(h.bridge.callsTo("cli.exec").length, 0, "no check on open");
    await state().validate();
    assert.equal(h.bridge.callsTo("cli.exec").length, 0, "no check by hand either");
  });

  test("Esc / 'Open without running its code' keeps it restricted; blocked actions say so once, with the trust button", async () => {
    codeProject();
    await h.open();
    restrictProject();
    assert.equal(state().codeTrust, "restricted");
    toasts.length = 0;
    assert.equal(requireTrust(), false);
    assert.equal(toasts.length, 1);
    assert.equal((toasts[0]!.options?.action as {label: string}).label.length > 0, true);

    const task = await settle(useTasks.getState().run("ship.build", ["build", h.root], {projectRoot: h.root}));
    assert.equal(task.status, "cancelled");
    assert.equal(h.bridge.callsTo("cli.run").length, 0, "no build ran");

    const screen = await screensApi.compile(h.root, `${h.root}/Content/UI/title.tsx`);
    assert.equal(screen.document, null);
    assert.equal(screen.diagnostics[0]!.code, "PXSTUDIOTRUST");
    assert.equal(h.bridge.callsTo("screens.compile").length, 0, "the screen was not evaluated");

    askTrust();
    assert.equal(state().codeTrust, "ask", "the trust button asks again");
    assert.deepEqual(trustEntries(h.bridge.settings), [], "nothing was remembered");
  });

  test("trusting it is remembered by identity and runs the check", async () => {
    codeProject();
    await h.open();
    await settle(trustProject(h.root));
    assert.equal(state().codeTrust, "trusted");
    assert.deepEqual(trustEntries(h.bridge.settings).map((entry) => [entry.realRoot, entry.id, entry.engine]), [[h.root, "7", "bundled"]]);
    assert.equal(h.bridge.callsTo("cli.exec").length, 1, "checked once trusted");
    assert.equal(useTrustUi.getState().engineQuestion, null, "no engine of its own: no second question");
  });

  test("a project with its own engine asks which engine, after trust", async () => {
    codeProject({ownCli: true});
    await h.open();
    await settle(trustProject(h.root));
    assert.equal(useTrustUi.getState().engineQuestion, h.root);
    await settle(chooseEngine(h.root, "project"));
    assert.equal(useTrustUi.getState().engineQuestion, null);
    assert.equal(trustEntries(h.bridge.settings)[0]!.engine, "project");
  });

  test("a different folder at the same path (another identity) is asked about again", async () => {
    codeProject({id: "7"});
    await h.open();
    await settle(trustProject(h.root));
    state().close();
    codeProject({id: "8"});
    await h.open();
    assert.equal(state().codeTrust, "ask");
  });

  test("taking the trust back restricts the open project and asks next time", async () => {
    codeProject();
    await h.open();
    await settle(trustProject(h.root));
    await settle(revokeTrust(h.root));
    assert.deepEqual(trustEntries(h.bridge.settings), []);
    assert.equal(state().codeTrust, "restricted");
  });

  test("a project trusted before opens trusted and is checked at once", async () => {
    h.project();
    await h.open();
    assert.equal(state().codeTrust, "trusted");
    assert.equal(h.bridge.callsTo("cli.exec").length, 1);
  });

  test("no CLI call leaves the page while it is restricted: it fails at once, in the author's language", async () => {
    codeProject();
    await h.open();
    restrictProject();
    const {cli} = await import("../../src/lib/host/bridge.ts");
    await assert.rejects(cli.exec(["add", "platform", "--check", "--project", h.root], {projectRoot: h.root}), (error: {code?: string}) => error.code === "untrusted");
    assert.equal(h.bridge.callsTo("cli.exec").length, 0);
  });

  test("the action that asked for trust continues once it is given (after the engine question too)", async () => {
    codeProject({ownCli: true});
    await h.open();
    restrictProject();
    let ran = 0;
    assert.equal(requireTrust(() => void (ran += 1)), false);
    askTrust();
    await settle(trustProject(h.root));
    assert.equal(ran, 0, "waits for the engine question");
    await settle(chooseEngine(h.root, "bundled"));
    assert.equal(ran, 1);
    assert.equal(requireTrust(() => void (ran += 1)), true, "trusted now: nothing waits");
  });

  test("choosing to stay restricted drops the waiting action", async () => {
    codeProject();
    await h.open();
    let ran = 0;
    requireTrust(() => void (ran += 1));
    restrictProject();
    await settle(trustProject(h.root));
    assert.equal(ran, 0);
  });
});

describe("upgrading", () => {
  test("recent projects are trusted once, if their folder is no newer than their last open", async () => {
    h.bridge.settings = {recentProjects: [
      {root: "/p/one", name: "one", opened: 100},
      {root: "/p/two", name: "two", opened: 100},
      {root: "/p/replaced", name: "replaced", opened: 100},
      {root: "/p/new", name: "new", opened: 500, v: 2},
    ]};
    h.bridge.handle("project.trustState", (params) => ({
      state: "untrusted", ownCli: params.root === "/p/two", engine: null,
      identity: {realRoot: String(params.root), id: "x", created: params.root === "/p/replaced" ? 200 : 50},
    }));
    await settle(migrateTrust());
    assert.deepEqual(trustEntries(h.bridge.settings).map((entry) => [entry.root, entry.engine]), [["/p/one", "bundled"], ["/p/two", "project"]],
      "not a folder made after its last open, not an entry this version wrote");
    assert.equal(h.bridge.settings.trustMigrated, 1);
    h.bridge.settings = {...h.bridge.settings, projectTrust: []};
    await settle(migrateTrust());
    assert.deepEqual(trustEntries(h.bridge.settings), [], "only once");
  });

  test("when the flag cannot be written, nothing is trusted", async () => {
    h.bridge.settings = {recentProjects: [{root: "/p/one", name: "one", opened: 100}]};
    h.bridge.handle("project.trustState", (params) => ({state: "untrusted", ownCli: false, engine: null, identity: {realRoot: String(params.root), id: "x", created: 50}}));
    h.bridge.failUntilStopped("settings.write", {code: "EPERM"});
    await settle(migrateTrust());
    assert.deepEqual(trustEntries(h.bridge.settings), []);
    assert.equal(h.bridge.settings.trustMigrated, undefined);
  });

  test("a project this version opened is marked in the recent list, so a later migration never trusts it", async () => {
    codeProject();
    await h.open();
    const recent = h.bridge.settings.recentProjects as {root: string; v?: number}[];
    assert.equal(recent[0]!.v, 2);
  });
});

describe("creating a project", () => {
  for (const sample of [false, true]) {
    test(`the new project is trusted before its first step (sample content ${sample ? "on" : "off"})`, async () => {
      const folder = "/work/new-game";
      h.bridge.seed(`${folder}/prismatix.json`, "{}\n");
      h.bridge.handle("project.createdIdentity", () => ({realRoot: folder, id: "9", created: 1}));
      // As the bridge does: nothing runs on a project that is not trusted.
      h.bridge.handle("cli.exec", (params) => {
        const trusted = trustEntries(h.bridge.settings).some((entry) => entry.realRoot === params.projectRoot);
        if (!trusted) throw Object.assign(new Error("untrusted"), {code: "untrusted"});
        return {code: 0, stdout: "", stderr: "", records: [{valid: true}]};
      });
      h.bridge.handle("project.trustState", (params) => {
        const entry = trustEntries(h.bridge.settings).find((item) => item.realRoot === params.root);
        return {state: entry ? "trusted" : "untrusted", ownCli: false, engine: entry?.engine ?? null, identity: {realRoot: String(params.root), id: "9", created: 1}};
      });
      const {cli} = await import("../../src/lib/host/bridge.ts");
      let starter = "not run";
      await settle(finishCreated({
        processId: "p1", folder, sample,
        starter: async () => {
          await cli.exec(["ids", folder, "--sync", "--write", "--json"], {projectRoot: folder});
          starter = "ran";
        },
        onStarterFailed: (error) => {
          starter = `failed: ${(error as Error).message}`;
        },
        open: () => useProject.getState().open(folder),
      }));
      assert.equal(starter, sample ? "not run" : "ran");
      assert.equal(state().root, folder);
      assert.equal(state().codeTrust, "trusted", "never asked about");
    });
  }
});
