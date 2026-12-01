// The Studio's self-update decisions (src/lib/update/logic.ts): versions,
// releases from the shell, when to check, what holds an update back, and the
// steps from idle to applying.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {
  autoCheckDue, checkIntervalMs, compareVersions, downloadFraction, holdFor, initialUpdateState, isNewer, isVersion,
  nextCheckAt, parseRelease, parseSupport, reduceUpdate, shortNotes, shownRelease, startupDelayMs,
  type Release, type UpdateEvent, type UpdateState, type Work,
} from "../../src/lib/update/logic.ts";

test("versions compare as semantic versions, pre-releases before their release", () => {
  assert.equal(compareVersions("0.2.0", "0.1.9"), 1);
  assert.equal(compareVersions("0.10.0", "0.9.0"), 1);
  assert.equal(compareVersions("1.0.0", "1.0.0"), 0);
  assert.equal(compareVersions("v1.0.0", "1.0.0"), 0);
  assert.equal(compareVersions("1.0.0-beta.1", "1.0.0"), -1);
  assert.equal(compareVersions("1.0.0-beta.2", "1.0.0-beta.10"), -1);
  assert.equal(compareVersions("1.0.0-alpha", "1.0.0-alpha.1"), -1);
  assert.equal(compareVersions("1.0.0-1", "1.0.0-alpha"), -1);
  assert.equal(compareVersions("1.0.0+build.5", "1.0.0"), 0);
  assert.equal(isNewer("0.2.0", "0.1.0"), true);
  assert.equal(isNewer("0.1.0", "0.1.0"), false);
  assert.equal(isNewer("0.0.9", "0.1.0"), false);
  assert.equal(isNewer("garbage", "0.1.0"), false);
  assert.equal(isNewer("0.2.0", ""), false);
  assert.equal(isVersion("1.2"), false);
  assert.equal(isVersion(3), false);
});

test("a release is read from the shell's answer or a latest.json, and refused without a version", () => {
  assert.deepEqual(parseRelease({version: "0.2.0", notes: "  - Faster\n", date: 1_700_000_000, page: "https://example.com/r/v0.2.0"}),
    {version: "0.2.0", notes: "- Faster", date: 1_700_000_000, page: "https://example.com/r/v0.2.0"});
  assert.deepEqual(parseRelease({version: "v0.3.0", pub_date: "2026-12-01T00:00:00Z", platforms: {}}),
    {version: "0.3.0", notes: "", date: Date.parse("2026-12-01T00:00:00Z") / 1000, page: null});
  assert.equal(parseRelease({version: "latest"}), null);
  assert.equal(parseRelease(null), null);
  assert.equal(parseRelease([]), null);
  // Only http(s) links are followed.
  assert.equal(parseRelease({version: "0.2.0", page: "javascript:alert(1)"})?.page, null);
});

test("what the shell says the build can do; anything unreadable is off", () => {
  assert.deepEqual(parseSupport({current: "0.1.0", mode: "install", reason: null, downloadPage: "https://example.com/d", notesPage: "https://example.com/n"}),
    {current: "0.1.0", mode: "install", reason: null, downloadPage: "https://example.com/d", notesPage: "https://example.com/n"});
  assert.equal(parseSupport({mode: "notify", reason: "package"}).reason, "package");
  assert.deepEqual(parseSupport(null), {current: "", mode: "off", reason: "unknown", downloadPage: null, notesPage: null});
  assert.equal(parseSupport({mode: "sideways"}).mode, "off");
});

test("release notes are cut to a few plain lines", () => {
  const notes = "## Highlights\n\n- **Faster** open\n* Play [reloads](https://x) on save\n1. Fixes\n\nMore\nAnd more\nAnd even more";
  assert.deepEqual(shortNotes(notes, 4), {lines: ["Faster open", "Play reloads on save", "Fixes", "More"], more: true});
  assert.deepEqual(shortNotes(""), {lines: [], more: false});
});

test("the first check waits a short while after startup, then at most once a day", () => {
  const start = 1_000_000_000;
  assert.equal(nextCheckAt(start, null, start), start + startupDelayMs);
  // Checked an hour ago (an earlier start): the next is a day after that check.
  assert.equal(nextCheckAt(start, start - 3_600_000, start), start - 3_600_000 + checkIntervalMs);
  // Checked two days ago: as soon as the startup delay is over.
  assert.equal(nextCheckAt(start, start - 2 * checkIntervalMs, start), start + startupDelayMs);
  // A clock set back does not hold checks off for days.
  assert.equal(nextCheckAt(start, start + 5 * checkIntervalMs, start), start + startupDelayMs);
});

const quiet: Work = {playing: false, tasks: 0, unsaved: 0};

test("nothing interrupts a game, a build or files that failed to save", () => {
  assert.equal(holdFor(quiet), null);
  assert.equal(holdFor({...quiet, playing: true}), "play");
  assert.equal(holdFor({...quiet, tasks: 2}), "task");
  assert.equal(holdFor({playing: true, tasks: 1, unsaved: 1}), "unsaved");
});

test("an automatic check runs only when due, enabled, possible and nothing is going on", () => {
  const start = 0;
  const due = {now: start + startupDelayMs, startedAt: start, lastCheckedAt: null, enabled: true, mode: "install" as const, phase: "idle" as const, work: quiet};
  assert.equal(autoCheckDue(due), true);
  assert.equal(autoCheckDue({...due, now: start + startupDelayMs - 1}), false);
  assert.equal(autoCheckDue({...due, enabled: false}), false);
  assert.equal(autoCheckDue({...due, mode: "off"}), false);
  assert.equal(autoCheckDue({...due, mode: "notify"}), true);
  assert.equal(autoCheckDue({...due, work: {...quiet, playing: true}}), false);
  assert.equal(autoCheckDue({...due, work: {...quiet, tasks: 1}}), false);
  assert.equal(autoCheckDue({...due, work: {...quiet, unsaved: 1}}), false);
  assert.equal(autoCheckDue({...due, phase: "available"}), true);
  assert.equal(autoCheckDue({...due, phase: "downloading"}), false);
  assert.equal(autoCheckDue({...due, phase: "ready"}), false);
});

const release: Release = {version: "0.2.0", notes: "", date: null, page: null};

function run(events: UpdateEvent[], from: UpdateState = initialUpdateState): UpdateState {
  return events.reduce(reduceUpdate, from);
}

test("an update goes idle → checking → available → downloading → ready → applying", () => {
  let state = run([{type: "check", manual: false}]);
  assert.equal(state.phase, "checking");
  state = run([{type: "found", release}], state);
  assert.deepEqual(state, {phase: "available", release});
  state = run([{type: "download"}, {type: "progress", received: 50, total: 200}], state);
  assert.deepEqual(state, {phase: "downloading", release, received: 50, total: 200});
  assert.equal(downloadFraction(state), 0.25);
  state = run([{type: "downloaded"}, {type: "apply"}], state);
  assert.deepEqual(state, {phase: "applying", release});
  assert.equal(shownRelease(state), release);
});

test("failures fall back without losing what was found", () => {
  assert.deepEqual(run([{type: "check", manual: true}, {type: "none"}]), {phase: "idle"});
  assert.deepEqual(run([{type: "check", manual: true}, {type: "checkFailed"}]), {phase: "idle"});
  // A daily check that fails keeps the update found before.
  assert.deepEqual(run([{type: "check", manual: false}, {type: "found", release}, {type: "check", manual: false}, {type: "checkFailed"}]), {phase: "available", release});
  assert.deepEqual(run([{type: "check", manual: false}, {type: "found", release}, {type: "download"}, {type: "downloadFailed"}]), {phase: "available", release});
  // Applying that has to wait (saving failed, Play started) goes back to ready.
  assert.deepEqual(run([{type: "check", manual: false}, {type: "found", release}, {type: "download"}, {type: "downloaded"}, {type: "apply"}, {type: "held"}]), {phase: "ready", release});
});

test("events that do not fit the current step change nothing", () => {
  assert.equal(run([{type: "download"}]), initialUpdateState);
  assert.equal(run([{type: "apply"}]), initialUpdateState);
  assert.equal(run([{type: "found", release}]), initialUpdateState);
  const downloading = run([{type: "check", manual: false}, {type: "found", release}, {type: "download"}]);
  // No new check while a download runs, and no applying before it is done.
  assert.equal(reduceUpdate(downloading, {type: "check", manual: true}), downloading);
  assert.equal(reduceUpdate(downloading, {type: "apply"}), downloading);
  assert.equal(downloadFraction(run([{type: "progress", received: 1, total: 2}], downloading)), 0.5);
  assert.equal(downloadFraction(downloading), null);
  assert.equal(shownRelease(initialUpdateState), null);
});
