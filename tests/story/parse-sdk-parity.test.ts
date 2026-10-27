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

// Drift: valid or recoverable Story the Studio reads differently. Each of these
// is a todo until the Studio's parser follows the SDK; one that starts passing
// is fixed (move it to edge/ and drop the todo).

const driftReasons: Record<string, string> = {
  "drift/speaker-continues-past-id.pxstory":
    "after `@alias`, the SDK keeps the speaker for every prose line up to the next blank line, whatever comes between " +
    "(an [id] directive, a command, a comment, a label); the Studio ends the speaker block at the first line that is not prose, " +
    "so the lines after an `[id auto.…]` that `ids --sync` writes read as narration",
  "drift/sdk-generated-id-before-dialogue.pxstory": "same: the SDK's own `[id auto.…]` output, between `@hero` and its line",
  "drift/speaker-then-id-then-choice-wait.pxstory": "same: a quoted speaker, an [id] line, then prose",
  "drift/speaker-continues-past-command.pxstory": "same, with a command between the speaker and the prose",
  "drift/speaker-continues-past-comment.pxstory": "same, with a comment between two lines of one speaker",
  "drift/speaker-continues-past-label.pxstory": "same, with a label between the speaker and the prose",
  "drift/speaker-options-without-text.pxstory":
    "`@alias[options]` with no text: the SDK reports PXSTORY1018 and still opens a speaker block; the Studio reads an empty dialogue line " +
    "and the next line is narration (invalid Story, recovery differs)",
  "drift/speaker-invalid-literal-name.pxstory":
    "a speaker name the SDK rejects (a control character, an empty quoted name, more than 512 bytes): PXSTORY1015, and the " +
    "line after it is narration; the Studio keeps the odd name and reads dialogue (invalid Story, recovery differs)",
  "drift/macro-malformed-header.pxstory":
    "a [macro]/[credits] header the SDK cannot tokenize (PXSTORY1012/1013) is skipped and the lines after it read as ordinary Story; " +
    "the Studio still opens a macro block and takes every line up to [endmacro], or the end of the file, as its body (invalid Story)",
  "drift/speaker-unterminated-quote.pxstory":
    "`@\"Name` with no closing quote: the SDK reports an error and reads the next line as narration; the Studio makes " +
    "the next line dialogue spoken by `\"Name`",
};

for (const item of folder("drift")) {
  test(`drift: ${item.name}`, {skip, todo: driftReasons[item.name] ?? "the Studio and the SDK read this differently"}, () => {
    const problem = divergence(sdk!, item);
    if (problem !== undefined) assert.fail(problem);
  });
}

test("every drift fixture has its reason written down", () => {
  assert.deepEqual(folder("drift").map((item) => item.name).filter((name) => driftReasons[name] === undefined), []);
});

test("CRLF does not hide or create a divergence", {skip}, () => {
  for (const item of folder("drift")) {
    const crlf = {name: item.name, source: withCrlf(item.source)};
    assert.equal(divergence(sdk!, crlf) === undefined, divergence(sdk!, item) === undefined, item.name);
  }
});
