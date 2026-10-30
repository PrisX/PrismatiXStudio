// Updates and optional packs (src/lib/ship/overlay.ts): one cumulative
// update.pdx built against the released base, optional packs with
// --optional-id (on the base or on an update with --update), signing only
// when asked, and what a distribution has installed.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {
  createOverlayArgs, defaultOverlayOutput, installedOverlays, optionalPackCommand, overlayReport, parseOptionalPacks, validOptionalId,
  verifyOverlayArgs, type OverlayInput,
} from "../../src/lib/ship/overlay.ts";

const input = (patch: Partial<OverlayInput> = {}): OverlayInput => ({
  kind: "update", base: "R/v1", source: "artifact", from: "P/.prismatix/artifact", dryRun: false, output: "R/update.pdx",
  signingKey: "", optionalId: "", update: "", ...patch,
});

test("an update is built against the base, unsigned unless a key is given, and never chains", () => {
  assert.deepEqual(createOverlayArgs(input()),
    ["create-overlay", "--base", "R/v1", "--artifact", "P/.prismatix/artifact", "--output", "R/update.pdx", "--json"]);
  assert.deepEqual(createOverlayArgs(input({source: "target", from: "R/v3"})),
    ["create-overlay", "--base", "R/v1", "--target", "R/v3", "--output", "R/update.pdx", "--json"]);
  assert.deepEqual(createOverlayArgs(input({signingKey: "K/private.txt"}))?.slice(-3), ["--signing-key", "K/private.txt", "--json"]);
  // A game update never names another update, whatever the form still holds.
  const args = createOverlayArgs(input({update: "R/update.pdx", optionalId: "dlc"}))!;
  assert.ok(!args.includes("--update") && !args.includes("--optional-id") && !args.includes("--updates-dir"));
});

test("a dry run counts an artifact's changes without an output or a key", () => {
  assert.deepEqual(createOverlayArgs(input({dryRun: true, output: "", signingKey: "K"})),
    ["create-overlay", "--base", "R/v1", "--artifact", "P/.prismatix/artifact", "--check", "--json"]);
  // --check only works from an artifact: a complete distribution needs an output.
  assert.equal(createOverlayArgs(input({dryRun: true, source: "target", from: "R/v3", output: ""})), null);
  assert.equal(createOverlayArgs(input({base: ""})), null);
});

test("an optional pack needs a valid ID and sits on the base or on an update", () => {
  assert.equal(createOverlayArgs(input({kind: "pack", optionalId: ""})), null);
  assert.equal(createOverlayArgs(input({kind: "pack", optionalId: "Voice_JA"})), null);
  assert.deepEqual(createOverlayArgs(input({kind: "pack", optionalId: "voice-ja", output: "R/voice-ja.pdx"})),
    ["create-overlay", "--base", "R/v1", "--artifact", "P/.prismatix/artifact", "--output", "R/voice-ja.pdx", "--optional-id", "voice-ja", "--json"]);
  assert.deepEqual(createOverlayArgs(input({kind: "pack", optionalId: "dlc", update: "R/update.pdx", output: "R/dlc.pdx"})),
    ["create-overlay", "--base", "R/v1", "--artifact", "P/.prismatix/artifact", "--output", "R/dlc.pdx", "--optional-id", "dlc", "--update", "R/update.pdx", "--json"]);
  // update.pdx is the game update's name: a pack of that name would be left out.
  assert.equal(createOverlayArgs(input({kind: "pack", optionalId: "dlc", output: "R\\updates\\Update.pdx"})), null);
  assert.ok(createOverlayArgs(input({kind: "pack", optionalId: "dlc", output: "R/update.pdx", dryRun: true})));
  // --update needs --artifact: a pack from a complete distribution sits on the base.
  assert.ok(!createOverlayArgs(input({kind: "pack", optionalId: "dlc", update: "R/update.pdx", source: "target", from: "R/v3", output: "R/dlc.pdx"}))!.includes("--update"));
});

test("pack IDs follow the Player's rule", () => {
  for (const id of ["dlc", "voice-ja", "a", "x".repeat(64), "2025-ep1"]) assert.ok(validOptionalId(id), id);
  for (const id of ["", "DLC", "voice_ja", "voice ja", "x".repeat(65), "ü"]) assert.ok(!validOptionalId(id), id);
});

test("verification takes the update a pack sits on, and a signature only when asked", () => {
  assert.deepEqual(verifyOverlayArgs({base: "R/v1", patch: "R/update.pdx", update: "", requireSignature: false}),
    ["verify-overlay", "--base", "R/v1", "--patch", "R/update.pdx", "--json"]);
  assert.deepEqual(verifyOverlayArgs({base: "R/v1", patch: "R/dlc.pdx", update: "R/update.pdx", requireSignature: true}),
    ["verify-overlay", "--base", "R/v1", "--patch", "R/dlc.pdx", "--update", "R/update.pdx", "--require-signature", "--json"]);
  assert.equal(verifyOverlayArgs({base: "R/v1", patch: "", update: "", requireSignature: false}), null);
});

test("the suggested output sits beside the base: update.pdx, or the pack's ID", () => {
  assert.equal(defaultOverlayOutput("C:/release/v1", "update", ""), "C:/release/update.pdx");
  assert.equal(defaultOverlayOutput("C:\\release\\v1\\", "pack", "voice-ja"), "C:/release/voice-ja.pdx");
  assert.equal(defaultOverlayOutput("v1", "pack", ""), "pack.pdx");
});

test("optional-pack.txt is read like the Player reads it", () => {
  assert.deepEqual(parseOptionalPacks(""), []);
  assert.deepEqual(parseOptionalPacks("dlc"), ["dlc"]);
  assert.deepEqual(parseOptionalPacks("voice-ja\r\ndlc\n\ndlc\n"), ["dlc", "voice-ja"]);
  assert.deepEqual(parseOptionalPacks("dlc\nNot Valid\n"), ["dlc"]);
});

test("installed overlays: update.pdx is the update, other .pdx files are packs", () => {
  assert.deepEqual(installedOverlays([
    {name: "voice-ja.pdx", size: 3}, {name: "readme.txt", size: 1}, {name: "dlc.pdx", size: 2}, {name: "update.pdx", size: 9},
  ]), [
    {name: "update.pdx", size: 9, role: "update"}, {name: "dlc.pdx", size: 2, role: "pack"}, {name: "voice-ja.pdx", size: 3, role: "pack"},
  ]);
  assert.deepEqual(installedOverlays([]), []);
});

test("the CLI's report and the Player's pack switch", () => {
  assert.deepEqual(overlayReport({overlayCreated: true, path: "R/update.pdx", changedResources: 3, removedResources: 1, changedRawBytes: 2048}),
    {path: "R/update.pdx", changedResources: 3, removedResources: 1, changedRawBytes: 2048});
  assert.deepEqual(overlayReport({overlayPlanned: true, changedResources: 0, removedResources: 0, changedRawBytes: 0}),
    {path: null, changedResources: 0, removedResources: 0, changedRawBytes: 0});
  assert.equal(overlayReport({overlayCreated: true}), null);
  assert.equal(overlayReport(null), null);
  assert.equal(optionalPackCommand("dlc", true), "PrismatiXPlayer --optional-pack dlc on");
  assert.equal(optionalPackCommand("voice-ja", false), "PrismatiXPlayer --optional-pack voice-ja off");
});
