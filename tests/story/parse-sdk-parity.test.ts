// The Studio's Story parser against the Authoring SDK's parseStory, over the
// corpus in tests/story/fixtures: the same commands, arguments, labels,
// dialogue and line numbers. The Studio's parser says it mirrors the SDK's;
// this is the check, and the safety net for replacing one with the other.
//
// Needs the engine's built SDK: PRISMATIX_ENGINE_ROOT=<checkout>, or a
// ../PrismatiXEngine checkout (packages/authoring-sdk/dist/src/index.js, from
// `pnpm build` there). Without it these tests are skipped.
//
// Lines the SDK reports an error for are not compared: the Studio keeps a
// malformed line as something editable (narration, a command with a missing
// bracket) where the SDK drops it, which is a recovery choice and not drift.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {corpus, folder, variants, withCrlf, type Fixture} from "./corpus.ts";
import {loadSdk, sdkView, studioView, without, type Sdk, type ViewNode} from "./sdk-view.ts";

const sdk = await loadSdk();
const skip = sdk ? false : "the engine's Authoring SDK is not built here (set PRISMATIX_ENGINE_ROOT to a built PrismatiXEngine checkout)";

const show = (node: ViewNode | undefined): string => (node === undefined ? "(nothing)" : JSON.stringify(node));

/** Why the two parsers disagree on `source`, or undefined when they agree. */
function divergence(engine: Sdk, item: Fixture): string | undefined {
  const theirs = sdkView(engine, item.source);
  const ours = without(studioView(item.source), theirs.errorLines);
  const expected = without(theirs.nodes, theirs.errorLines);
  const length = Math.max(ours.length, expected.length);
  for (let index = 0; index < length; index += 1) {
    if (JSON.stringify(ours[index]) !== JSON.stringify(expected[index]))
      return `${item.name}, node ${index + 1}\n    Studio: ${show(ours[index])}\n    SDK:    ${show(expected[index])}`;
  }
  return undefined;
}

function divergences(engine: Sdk, fixtures: readonly Fixture[]): string[] {
  return fixtures.flatMap((item) => divergence(engine, item) ?? []);
}

test("the SDK is found, and reads a story into nodes", {skip}, () => {
  const parsed = sdkView(sdk!, "*start\n@mira Hello.\n[end]\n");
  assert.deepEqual(parsed.nodes.map((node) => node.kind), ["label", "dialogue", "command"]);
  assert.deepEqual(parsed.nodes.map((node) => node.line), [1, 2, 3]);
  assert.deepEqual(studioView("*start\n@mira Hello.\n[end]\n"), parsed.nodes);
});

for (const group of ["engine", "reference", "edge"]) {
  test(`${group} fixtures: the Studio and the SDK read the same commands`, {skip}, () => {
    assert.deepEqual(divergences(sdk!, folder(group)), []);
  });
}

test("the SDK's own test sources: the Studio and the SDK read the same commands", {skip}, () => {
  assert.deepEqual(divergences(sdk!, corpus().filter((item) => /#\d+$/u.test(item.name))), []);
});

test("CRLF, a BOM or a missing final newline change no command, argument or line number", {skip}, () => {
  const failed: string[] = [];
  for (const item of corpus()) {
    const base = JSON.stringify(studioView(item.source));
    for (const other of variants(item))
      if (JSON.stringify(studioView(other.source)) !== base) failed.push(`${other.name}: the Studio reads other commands`);
  }
  assert.deepEqual(failed, []);
  assert.deepEqual(divergences(sdk!, corpus().flatMap(variants)), []);
});

test("the engine's samples and the docs' examples are valid Story, so every one of their lines was compared", {skip}, () => {
  // vscode-grammar-sample holds a deliberately invalid label for the editor's highlighting.
  const noisy = [...folder("engine"), ...folder("reference")]
    .filter((item) => !item.name.endsWith("vscode-grammar-sample.pxstory"))
    .map((item) => ({name: item.name, errors: sdkView(sdk!, item.source).errors}))
    .filter((item) => item.errors.length > 0);
  assert.deepEqual(noisy, []);
});

// Cases where the Studio once read another command sequence than the SDK
// (when it had a parser of its own); kept by name so each stays checked.
const formerDrift = [
  "speaker-continues-past-id", "sdk-generated-id-before-dialogue", "speaker-then-id-then-choice-wait",
  "speaker-continues-past-command", "speaker-continues-past-comment", "speaker-continues-past-label",
  "speaker-options-without-text", "speaker-invalid-literal-name", "macro-malformed-header", "speaker-unterminated-quote",
].map((name) => `edge/${name}.pxstory`);

for (const name of formerDrift) {
  test(`once drift, now the same: ${name}`, {skip}, () => {
    const item = folder("edge").find((fixture) => fixture.name === name);
    assert.ok(item, name);
    const problem = divergence(sdk!, item);
    if (problem !== undefined) assert.fail(problem);
  });
}

test("CRLF does not hide or create a divergence", {skip}, () => {
  for (const item of folder("edge").filter((fixture) => formerDrift.includes(fixture.name))) {
    const crlf = {name: item.name, source: withCrlf(item.source)};
    assert.equal(divergence(sdk!, crlf) === undefined, divergence(sdk!, item) === undefined, item.name);
  }
});
