// Staging (engine b873de50): the stage simulation against where the real
// Player put each character (a QA Player dump, tests/story/fixtures/
// staging-positions.json), reading and writing positions, transitions and
// music tracks without typed syntax, and the move from the older spellings.
// Run: pnpm test

import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {readParam, unknownArgs, writeParam} from "../../src/lib/story/edit.ts";
import type {CommandBlock, StoryBlock} from "../../src/lib/story/model.ts";
import {parseStoryText, withChanges} from "../../src/lib/story/parse.ts";
import {simulateStage} from "../../src/lib/story/stage.ts";
import {
  arrangedFractions, legacyStaging, migrateStaging, nearestPosition, trackWords, transitionHolds, transitionParts, withTracks,
} from "../../src/lib/story/staging.ts";
// storyboard.ts is written for the app's build ("@/" imports): loaded at run time, outside the tests' type check.
const storyboard = "../../src/lib/play/storyboard.ts";
const {commandHoldMs} = await import(storyboard) as {commandHoldMs(block: CommandBlock, sceneDefault?: {style?: string; duration?: string}): number};
import {setMacroCommands} from "../../src/lib/story/catalog.ts";
import {macroCommandSpecOf, macrosOfText} from "../../src/lib/story/macros.ts";

interface Checkpoint {
  name: string;
  text: string;
  arrange: boolean;
  actors: {alias: string; targetX: number; z: number; flip: boolean; slot: number}[];
}
const fixture = JSON.parse(readFileSync(new URL("./fixtures/staging-positions.json", import.meta.url), "utf8")) as {
  width: number; story: string; macros: string; checkpoints: Checkpoint[];
};

function command(line: string): CommandBlock {
  const block = parseStoryText(`${line}\n`).blocks.find((item) => item.kind === "command");
  assert.ok(block && block.kind === "command", line);
  return block;
}

const write = (line: string, param: string, value: string | undefined) => {
  const block = command(line);
  return withChanges(block, {args: writeParam(block, param, value)}).lines[0];
};

test("the stage simulation puts every character where the Player did, line by line", () => {
  // The shared macro file's commands, as the Studio's catalog knows them (the entrance command is one).
  setMacroCommands(macrosOfText(fixture.macros, "Story/_macros.pxstory", true).map(macroCommandSpecOf));
  const blocks: StoryBlock[] = parseStoryText(fixture.story).blocks;
  for (const checkpoint of fixture.checkpoints) {
    const row = blocks.findIndex((block) => block.kind === "dialogue" && block.text === checkpoint.text);
    assert.ok(row >= 0, checkpoint.name);
    const state = simulateStage(blocks, row);
    assert.equal(state.arrange, checkpoint.arrange, `${checkpoint.name} arrange`);
    assert.deepEqual(state.characters.map((item) => item.alias).sort(), checkpoint.actors.map((item) => item.alias).sort(), `${checkpoint.name} who`);
    for (const actor of checkpoint.actors) {
      const character = state.characters.find((item) => item.alias === actor.alias)!;
      // Offstage depends on the picture's width; the Player's x there is not a fraction.
      if (actor.slot === 8 || actor.slot === 9) {
        assert.equal(character.offstage, actor.slot === 8 ? "left" : "right", `${checkpoint.name} ${actor.alias} offstage`);
        continue;
      }
      assert.equal(Math.round(character.at * fixture.width), actor.targetX, `${checkpoint.name} ${actor.alias} x`);
      assert.equal(character.z ?? 0, actor.z, `${checkpoint.name} ${actor.alias} z`);
      assert.equal(character.flip ?? false, actor.flip, `${checkpoint.name} ${actor.alias} flip`);
    }
  }
  setMacroCommands([]);
});

test("arranged characters share the stage evenly; a drag snaps to the nearest named position", () => {
  assert.deepEqual(arrangedFractions(3), [0.25, 0.5, 0.75]);
  assert.equal(nearestPosition(0.13), "far-left");
  assert.equal(nearestPosition(0.4), "center-left");
  assert.equal(nearestPosition(-0.2, true), "offstage-left");
  assert.equal(nearestPosition(1.3, true), "offstage-right");
  assert.equal(nearestPosition(1.3), "far-right");
});

test("[show] reads its nine positions in either order with the expression, and writes one without syntax", () => {
  assert.equal(readParam(command("[show kei far-left happy]"), "position"), "far-left");
  assert.equal(readParam(command("[show kei far-left happy]"), "expression"), "happy");
  assert.equal(readParam(command("[show kei happy center-right]"), "position"), "center-right");
  assert.equal(write("[show kei happy]", "position", "far-left"), "[show kei happy far-left]");
  assert.equal(write("[show kei]", "position", "offstage-right"), "[show kei offstage-right]");
  assert.equal(write("[show kei happy far-left]", "position", "right"), "[show kei happy right]");
  // 自動排列: the position goes.
  assert.equal(write("[show kei happy far-left transition=none]", "position", undefined), "[show kei happy transition=none]");
  assert.deepEqual(unknownArgs(command("[show kei far-left happy]")), []);
  assert.equal(write("[move kei]", "position", "far-right"), "[move kei far-right]");
  assert.equal(readParam(command("[move kei far-right duration=1s]"), "position"), "far-right");
});

test("[transition] takes its style and time in either order", () => {
  assert.equal(readParam(command("[transition 1s fade]"), "style"), "fade");
  assert.equal(readParam(command("[transition 1s fade]"), "duration"), "1s");
  assert.equal(readParam(command("[transition wipe 2s rule=iris]"), "style"), "wipe");
  assert.equal(readParam(command("[transition 1s]"), "style"), undefined);
  assert.equal(write("[transition 1s]", "style", "push-left"), "[transition push-left 1s]");
  assert.equal(write("[transition fade]", "duration", "2s"), "[transition fade 2s]");
  assert.deepEqual(unknownArgs(command("[transition 1s wipe rule=iris]")), []);
});

test("music tracks join with then; the tracks are not unknown arguments", () => {
  const bgm = command("[bgm opening then theme fade=1s]");
  assert.deepEqual(trackWords(bgm.args), ["opening", "theme"]);
  assert.equal(readParam(bgm, "asset"), "opening");
  assert.deepEqual(unknownArgs(bgm), []);
  assert.equal(withChanges(bgm, {args: withTracks(bgm.args, ["opening", "theme", "ending"])}).lines[0], "[bgm opening then theme then ending fade=1s]");
  assert.equal(withChanges(bgm, {args: withTracks(bgm.args, ["theme"])}).lines[0], "[bgm theme fade=1s]");
});

test("older spellings are found and brought up to date, every other argument kept", () => {
  const migrated = (line: string) => {
    const block = command(line);
    const args = migrateStaging(block.name, block.args);
    return args ? withChanges(block, {args}).lines[0] : null;
  };
  assert.equal(migrated("[bg street duration=1s transition=false x=5]"), "[bg street duration=1s transition=none x=5]");
  assert.equal(migrated("[bg street transition=true duration=1s]"), "[bg street duration=1s]");
  assert.equal(migrated("[show kei happy transition=false]"), "[show kei happy transition=none]");
  assert.equal(migrated("[face kei e1 transition=true]"), "[face kei e1 transition=dissolve]");
  assert.equal(migrated("[bg street duration=1s rule=iris vague=64]"), "[bg street duration=1s transition=wipe rule=iris softness=0.25]");
  assert.equal(migrated("[transition 1s rule=iris]"), "[transition wipe 1s rule=iris]");
  assert.equal(migrated("[bgm theme fade=1s intro=op]"), "[bgm op then theme fade=1s]");
  assert.equal(migrated("[bg street transition=fade]"), null);
  assert.deepEqual(legacyStaging("bg", command("[bg street rule=iris]").args), ["bareRule"]);
});

test("a dissolve goes on at once; any other style holds the story for its time", () => {
  assert.equal(commandHoldMs(command("[bg street]")), 0);
  assert.equal(commandHoldMs(command("[bg street transition=push-left duration=800ms]")), 800);
  assert.equal(commandHoldMs(command("[bg street transition=fade]")), 500);
  assert.equal(commandHoldMs(command("[bg street]"), {style: "wipe", duration: "1s"}), 1000);
  assert.equal(commandHoldMs(command("[show kei transition=slide-left]")), 500);
  assert.equal(commandHoldMs(command("[show kei]")), 0);
  assert.equal(commandHoldMs(command("[transition 1s fade]")), 1000);
  assert.equal(commandHoldMs(command("[move kei far-right wait=true]")), 600);
  assert.equal(transitionHolds("auto"), false);
  assert.deepEqual(transitionParts("wipe-up"), {family: "wipe-edge", direction: "up"});
});
