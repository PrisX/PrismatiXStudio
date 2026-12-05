// The block editor's guard against two choices meeting follows what the
// project's engine does with them, found by compiling two of them and
// counting the menus (bridge/story-capabilities.ts), not by a revision
// number alone: off for an engine that makes them two menus, on for one that
// merges them, and by the bundled Story syntax revision until it answers.
// The real engine (PRISMATIX_ENGINE_ROOT) is asked when one is at hand.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {menuCount, storyCapabilities} from "../../bridge/story-capabilities.ts";
import {adjacentChoicesMerge, setAdjacentChoicesProbe} from "../../src/lib/story/sdk-version.ts";
import {settleRowsEdit} from "../../src/lib/story/edit-guard.ts";
import {moveUnits} from "../../src/lib/story/choice-edit.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";

test("menus are runs of options in a row", () => {
  const op = (kind: string) => ({kind});
  assert.equal(menuCount([op("label"), op("choiceOption"), op("choiceOption"), op("jump")]), 1);
  assert.equal(menuCount([op("choiceOption"), op("jump"), op("label"), op("choiceOption")]), 2);
  assert.equal(menuCount([op("narration")]), 0);
});

/** A fake SDK whose compile gives `operations`. */
async function fakeSdk(root: string, name: string, operations: string[]): Promise<string> {
  const folder = path.join(root, name);
  await mkdir(folder, {recursive: true});
  const file = path.join(folder, "index.js");
  await writeFile(file, `export const parseStory = (source) => ({source});
export const compileStory = () => ({runtimeIr: {operations: ${JSON.stringify(operations.map((kind) => ({kind})))}}});\n`);
  return file;
}

test("an engine that merges two choices keeps the guard on; one that separates them turns it off", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-capabilities-"));
  try {
    const older = await fakeSdk(root, "older", ["label", "choiceOption", "choiceOption", "jump"]);
    const newer = await fakeSdk(root, "newer", ["label", "choiceOption", "jump", "label", "choiceOption", "jump"]);
    const broken = path.join(root, "missing", "index.js");
    assert.deepEqual(await storyCapabilities(older), {adjacentChoices: "merge"});
    assert.deepEqual(await storyCapabilities(newer), {adjacentChoices: "separate"});
    assert.deepEqual(await storyCapabilities(broken), {adjacentChoices: "unknown"});

    // Moving the first choice down makes the two meet.
    const text = "*a\n[choice]\n- A\n  a\n[endchoice]\nmiddle\n[choice]\n- B\n  b\n[endchoice]\nend\n";
    const move = () => {
      const model = parseStoryText(text);
      return settleRowsEdit(model, moveUnits(model.blocks, 1, 1, 1)!, "move");
    };
    setAdjacentChoicesProbe("merge");
    assert.equal(adjacentChoicesMerge(99), true, "the engine's answer wins over a revision");
    assert.deepEqual(move(), {refused: "adjacentChoices"});
    setAdjacentChoicesProbe("separate");
    assert.equal(adjacentChoicesMerge(4), false);
    assert.ok(!("refused" in move()));
    setAdjacentChoicesProbe("unknown");
    assert.equal(adjacentChoicesMerge(4), true, "no answer: revision 4 and before merge");
    assert.equal(adjacentChoicesMerge(5), false);
  } finally {
    setAdjacentChoicesProbe(null);
    await rm(root, {recursive: true, force: true});
  }
});

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const sdkEntry = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src", "index.js") : "";
test("the engine at PRISMATIX_ENGINE_ROOT makes two choices in a row two menus", {skip: !engineRoot || !existsSync(sdkEntry) ? "no built engine" : false}, async () => {
  assert.deepEqual(await storyCapabilities(sdkEntry), {adjacentChoices: "separate"});
});
