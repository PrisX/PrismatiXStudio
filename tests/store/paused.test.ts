// Paused, not failed (src/lib/project/trust.ts): while a project is not
// trusted, what needs its code is paused. Screens that load such a thing when
// they open (Ship's save-compatibility and target checks, the Extensions
// list and registry, code screens, the Problems panel) show the calm paused
// state: nothing runs, no toast, and no count from before shows as current.
// Run: pnpm test

import assert from "node:assert/strict";
import {beforeEach, describe, test} from "node:test";
import {setupHarness, useProject} from "../support/project-harness.ts";
import {toasts} from "../support/sonner-stub.ts";
import {BridgeError} from "../../src/lib/host/bridge.ts";
import {
  checksPaused, isUntrustedError, loadOutcome, loadWithCode, pausedFor, restrictProject, revokeTrust, shownDiagnostics, trustProject,
} from "../../src/lib/project/trust.ts";
import {fileDiagnosticsOf, problemCountsOf} from "../../src/lib/project/diagnostics.ts";
import type {Diagnostic} from "../../src/lib/project/store.ts";
import {useIds} from "../../src/lib/ship/ids.ts";
import {checkPlatforms, checkWebPlayer} from "../../src/lib/ship/target-checks.ts";
import {loadInstalled, loadRegistry} from "../../src/lib/extensions/packages.ts";
import {isRestrictedScreen, useCompiledScreens, useScreenContract} from "../../src/lib/screens/client.ts";
import {applyLiveCheck, runLiveCheck} from "../../src/workspaces/story/live-check.ts";

const h = setupHarness();
const state = () => useProject.getState();

/** A project the author has not trusted (as the real bridge answers until it is). */
function untrustedProject(files: Record<string, string> = {}) {
  h.project(files);
  h.bridge.handle("project.trustState", (params) => ({state: "untrusted", ownCli: false, engine: null, identity: {realRoot: String(params.root), id: "7", created: 1}}));
}

/** Opens it and answers the question with "Open without running its code". */
async function openRestricted(files: Record<string, string> = {}) {
  untrustedProject(files);
  await h.open();
  restrictProject();
  assert.equal(state().codeTrust, "restricted");
}

async function settle<T>(work: Promise<T>): Promise<T> {
  work.catch(() => undefined);
  await h.clock.advance(20);
  return work;
}

const problem = (file: string, severity: "error" | "warning" = "error"): Diagnostic =>
  ({severity, code: "PXSTORY1199", message: "Unknown command", file, line: 1});

beforeEach(() => {
  useIds.setState({status: "unknown", checkedAt: null, reports: [], diagnostics: [], sync: null, syncDiagnostics: [], busy: null});
  useCompiledScreens.setState({entries: {}});
  useScreenContract.setState({root: null, loading: false, error: null});
});

describe("the classification", () => {
  test("checks are paused while a project is open and not trusted, never otherwise", () => {
    assert.equal(checksPaused("restricted"), true);
    assert.equal(checksPaused("ask"), true, "the question is showing: nothing ran yet");
    assert.equal(checksPaused("trusted"), false);
    assert.equal(checksPaused(null), false, "no project open");
  });

  test("the refusal is recognised by its code, also when wrapped", () => {
    assert.equal(isUntrustedError(new BridgeError("untrusted", "runs once trusted")), true);
    assert.equal(isUntrustedError(Object.assign(new Error("x"), {code: "untrusted"})), true);
    assert.equal(isUntrustedError(new Error("outer", {cause: new BridgeError("untrusted", "inner")})), true);
    assert.equal(isUntrustedError(new BridgeError("ENOENT", "missing")), false);
    assert.equal(isUntrustedError(new Error("untrusted")), false, "the word in a message is not the code");
    assert.equal(isUntrustedError(null), false);
    assert.equal(isUntrustedError("untrusted"), false);
  });

  test("a load that did not succeed is paused (not trusted, or refused for it) or failed", () => {
    assert.equal(loadOutcome("restricted", new Error("anything")), "paused");
    assert.equal(loadOutcome("ask"), "paused");
    assert.equal(loadOutcome("trusted", new BridgeError("untrusted", "refused")), "paused", "the bridge knows better");
    assert.equal(loadOutcome("trusted", new BridgeError("ENOENT", "missing")), "failed");
    assert.equal(loadOutcome(null, new Error("x")), "failed");
  });

  test("problems shown: none while paused, all otherwise; the per-file selectors agree", () => {
    const list = [problem("/work/game/Story/a.pxstory"), problem("/work/game/Story/a.pxstory", "warning")];
    assert.deepEqual(shownDiagnostics({diagnostics: list, codeTrust: "restricted"}), []);
    assert.deepEqual(shownDiagnostics({diagnostics: list, codeTrust: "ask"}), []);
    assert.equal(shownDiagnostics({diagnostics: list, codeTrust: "trusted"}), list);
    assert.equal(shownDiagnostics({diagnostics: list}), list);
    assert.deepEqual(fileDiagnosticsOf("/work/game/Story/a.pxstory")({diagnostics: list, codeTrust: "restricted"}), []);
    assert.deepEqual(problemCountsOf({diagnostics: list, codeTrust: "restricted"}), {});
    assert.equal(fileDiagnosticsOf("/work/game/Story/a.pxstory")({diagnostics: list, codeTrust: "trusted"}).length, 2);
    assert.deepEqual(problemCountsOf({diagnostics: list, codeTrust: "trusted"}), {"/work/game/story/a.pxstory": 2});
  });
});

describe("loadWithCode", () => {
  test("paused at once for the open, untrusted project: the load is not even started", async () => {
    await openRestricted();
    let started = 0;
    const result = await loadWithCode(h.root, async () => (started += 1));
    assert.deepEqual(result, {paused: true});
    assert.equal(started, 0);
    assert.equal(pausedFor(h.root), true);
    assert.equal(pausedFor("/elsewhere"), false, "another folder is not the open project");
  });

  test("trusted: the value; refused for trust: paused; any other failure: thrown", async () => {
    h.project();
    await h.open();
    assert.deepEqual(await loadWithCode(h.root, async () => 42), {paused: false, value: 42});
    assert.deepEqual(await loadWithCode(h.root, async () => {
      throw new BridgeError("untrusted", "refused");
    }), {paused: true});
    await assert.rejects(loadWithCode(h.root, async () => {
      throw new BridgeError("ENOENT", "missing");
    }), (error: {code?: string}) => error.code === "ENOENT");
    assert.equal(toasts.length, 0);
  });
});

describe("the Problems panel", () => {
  test("taking trust back drops the counts of the last check: nothing from before shows while paused", async () => {
    codeProjectTrusted();
    await h.open();
    await settle(trustProject(h.root));
    useProject.setState({diagnostics: [problem(h.abs("Story/main.pxstory")), problem(h.abs("Story/main.pxstory"))], validation: {state: "done", at: 1, valid: false}});
    await settle(revokeTrust(h.root));
    assert.equal(state().codeTrust, "restricted");
    assert.deepEqual(state().diagnostics, []);
    assert.equal(state().validation.state, "idle", "not 'done': the header shows the paused line, not '0 errors'");
    assert.deepEqual(shownDiagnostics(state()), []);
  });

  test("a check still running when trust is taken back does not land", async () => {
    codeProjectTrusted();
    h.bridge.handle("cli.exec", () => ({code: 1, stdout: "", stderr: "", records: [{severity: "error", code: "PXSTORY1199", message: "Unknown command", path: "Story/main.pxstory", line: 1}]}));
    await h.open();
    await settle(trustProject(h.root));
    h.bridge.latency("cli.exec", 500);
    const before = h.bridge.callsTo("cli.exec").length;
    const checking = state().validate();
    await h.clock.advance(50);
    assert.equal(h.bridge.callsTo("cli.exec").length, before + 1, "the check is under way");
    assert.equal(state().validation.state, "running");
    await settle(revokeTrust(h.root));
    await h.clock.advance(600);
    await checking;
    assert.deepEqual(state().diagnostics, []);
    assert.equal(state().validation.state, "idle");
    assert.equal(toasts.filter((item) => item.kind === "error").length, 0);
  });

  test("the Story's live check is paused too: nothing is sent, and a late answer does not count", async () => {
    await openRestricted({"Story/main.pxstory": "# start\nHello\n"});
    await runLiveCheck(h.root, h.abs("Story/main.pxstory"), "# start\n[nope]\n", state().revision);
    assert.equal(h.bridge.callsTo("story.check").length, 0);
    applyLiveCheck(h.root, h.abs("Story/main.pxstory"), [{severity: "error", code: "PXSTORY1199", message: "Unknown command", line: 2, column: 1, endLine: 2, endColumn: 7}]);
    assert.deepEqual(state().diagnostics, []);
  });
});

/** A project the author trusts once `trustProject` remembers it. */
function codeProjectTrusted() {
  h.project();
  h.bridge.handle("project.trustState", (params) => {
    const trusted = Array.isArray(h.bridge.settings.projectTrust) && (h.bridge.settings.projectTrust as {realRoot: string}[]).some((entry) => entry.realRoot === params.root);
    return {state: trusted ? "trusted" : "untrusted", ownCli: false, engine: trusted ? "bundled" : null, identity: {realRoot: String(params.root), id: "7", created: 1}};
  });
}

describe("screens that load the project's code when they open", () => {
  test("Ship → Save compatibility: paused, no toast, nothing run", async () => {
    await openRestricted();
    toasts.length = 0;
    await settle(useIds.getState().check());
    assert.equal(useIds.getState().status, "paused");
    assert.deepEqual(useIds.getState().diagnostics, [], "no error record either");
    assert.equal(h.bridge.callsTo("cli.exec").length, 0);
    assert.equal(toasts.length, 0);
  });

  test("Ship → Save compatibility: refused by the bridge (trust changed elsewhere) is paused, not a problem", async () => {
    h.project();
    await h.open();
    h.bridge.failNext("cli.exec", {code: "untrusted", message: "runs its code only once the project is trusted"});
    await settle(useIds.getState().check());
    assert.equal(useIds.getState().status, "paused");
    assert.equal(toasts.length, 0);
  });

  test("Ship → Save compatibility: write and assign by hand say it calmly, once, with the trust button", async () => {
    await openRestricted();
    toasts.length = 0;
    const written = await settle(useIds.getState().write(false));
    assert.equal(written.paused, true);
    assert.equal(written.ok, false);
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0]!.kind, "info", "not an error toast");
    assert.ok(toasts[0]!.options?.action, "with the trust action");
    assert.equal(h.bridge.callsTo("cli.exec").length, 0);
  });

  test("Ship → Targets: the platform and Web Player checks are paused", async () => {
    await openRestricted();
    toasts.length = 0;
    assert.equal(await settle(checkPlatforms(h.root)), "paused");
    assert.equal(await settle(checkWebPlayer(h.root)), "paused");
    assert.equal(h.bridge.callsTo("cli.exec").length, 0);
    assert.equal(toasts.length, 0);
  });

  test("Ship → Targets: trusted, the checks still answer as before", async () => {
    h.project();
    h.bridge.handle("cli.exec", (params) => {
      const args = params.args as string[];
      const record = args.includes("web-player") ? {webPlayer: {installed: true, version: "1.0.0", install: "x"}}
        : {platforms: [{platform: "win32-x64", label: "Windows", host: true, installed: true, install: "x"}]};
      return {code: 0, stdout: "", stderr: "", records: [record]};
    });
    await h.open();
    const platforms = await settle(checkPlatforms(h.root));
    assert.ok(Array.isArray(platforms) && platforms[0]!.platform === "win32-x64");
    const player = await settle(checkWebPlayer(h.root));
    assert.ok(player !== null && player !== "paused" && player.installed);
  });

  test("Extensions: the installed list and the registry are paused, not 'none' or 'off'", async () => {
    await openRestricted();
    toasts.length = 0;
    assert.equal(await settle(loadInstalled(h.root)), "paused");
    assert.equal(await settle(loadRegistry(h.root)), "paused");
    assert.equal(h.bridge.callsTo("cli.exec").length, 0);
    assert.equal(toasts.length, 0);
  });

  test("Screens and Game flow: a code screen is the paused stand-in, the contract stays the Studio's, nothing is evaluated", async () => {
    await openRestricted();
    toasts.length = 0;
    const path = h.abs("Content/UI/title.tsx");
    const compiled = await settle(useCompiledScreens.getState().compile(h.root, path, 1));
    assert.equal(compiled?.document, null);
    assert.equal(isRestrictedScreen(compiled), true);
    assert.equal(useCompiledScreens.getState().entries[path]?.error, undefined, "no error stored");
    await settle(useScreenContract.getState().load(h.root, true));
    assert.equal(useScreenContract.getState().error, null);
    assert.equal(h.bridge.callsTo("screens.compile").length + h.bridge.callsTo("screens.contract").length, 0);
    assert.equal(toasts.length, 0);
  });

  test("a screen refused by the bridge (trust changed elsewhere) is the paused stand-in too, not a compile error", async () => {
    h.project();
    await h.open();
    h.bridge.failNext("screens.compile", {code: "untrusted", message: "runs its code only once the project is trusted"});
    const path = h.abs("Content/UI/title.tsx");
    const compiled = await settle(useCompiledScreens.getState().compile(h.root, path, 1));
    assert.equal(isRestrictedScreen(compiled), true);
    assert.equal(useCompiledScreens.getState().entries[path]?.error, undefined);
    h.bridge.failNext("screens.contract", {code: "untrusted"});
    await settle(useScreenContract.getState().load(h.root, true));
    assert.equal(useScreenContract.getState().error, null);
  });
});
