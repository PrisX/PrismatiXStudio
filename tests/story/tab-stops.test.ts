// The block editor's Tab model (src/lib/story/tab-stops.ts) over every
// command the Studio knows, the catalog it walks checked against the SDK's
// storyCommandSchema copy, and [set]/[var] written one half at a time.
// Run: pnpm test

import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {commandSpecs, extensionCommandSpec, macroCommandSpec, type CommandSpec, type ParamSpec} from "../../src/lib/story/catalog.ts";
import {readParam, writeParam} from "../../src/lib/story/edit.ts";
import {firstStop, missingParams, moreParams, neighbourStop, onlyStops, paramOrder, paramStops, type ParamStop} from "../../src/lib/story/tab-stops.ts";
import type {CommandBlock} from "../../src/lib/story/model.ts";
import {parseStoryText, withChanges} from "../../src/lib/story/parse.ts";

const spec = (name: string) => commandSpecs.find((item) => item.name === name)!;
const none = () => false;
const names = (stops: ParamStop[]) => stops.map((stop) => (stop.kind === "more" ? "+" : stop.name));

/** Tab from the first stop until it leaves the command. */
function walk(stops: ParamStop[], direction: 1 | -1 = 1): string[] {
  const seen: string[] = [];
  let at: ParamStop | null = direction > 0 ? stops[0]! : stops[stops.length - 1]!;
  while (at) {
    seen.push(at.kind === "more" ? "+" : at.name);
    at = neighbourStop(stops, at, direction);
  }
  return seen;
}

function command(line: string): CommandBlock {
  const block = parseStoryText(`${line}\n`).blocks.find((item) => item.kind === "command");
  assert.ok(block && block.kind === "command", line);
  return block;
}

test("[move] reaches the character and the position first, the rest behind the last stop", () => {
  const stops = paramStops(spec("move"), none);
  assert.deepEqual(names(stops), ["character", "position", "+"]);
  assert.deepEqual(moreParams(spec("move"), none).map((param) => param.name), ["duration", "ease", "wait", "x", "y", "scale", "rotate"]);
  assert.deepEqual(walk(stops), names(stops));
  assert.deepEqual(walk(stops, -1), [...names(stops)].reverse());
});

test("advanced parameters wait behind one last stop, and become stops once written or picked", () => {
  const show = spec("show");
  assert.deepEqual(names(paramStops(show, none)), ["character", "expression", "position", "transition", "+"]);
  assert.deepEqual(moreParams(show, none).map((param) => param.name),
    ["z", "flip", "duration", "color", "hold", "rule", "softness", "reverse", "x", "y", "scale", "rotate", "asset"]);
  assert.deepEqual(names(paramStops(show, (name) => name === "x")), ["character", "expression", "position", "transition", "x", "+"]);
  assert.deepEqual(names(paramStops(show, none, ["asset"])), ["character", "expression", "position", "transition", "asset", "+"]);
  const all = show.params.filter((param) => param.advanced).map((param) => param.name);
  assert.deepEqual(names(paramStops(show, none, all)), ["character", "expression", "position",
    "z", "flip", "transition", "duration", "color", "hold", "rule", "softness", "reverse", "x", "y", "scale", "rotate", "asset"]);
});

test("positional parameters come first in written order, then required, then optional", () => {
  assert.deepEqual(names(paramStops(spec("act"), none)), ["character", "preset", "size", "duration", "loop", "ease", "+"]);
  assert.deepEqual(names(paramStops(spec("bg"), none)), ["asset", "transition", "duration", "+"]);
  assert.deepEqual(names(paramStops(spec("var"), none)), ["name", "value", "type", "scope", "min", "max", "clamp", "catalog"]);
  assert.deepEqual(names(paramStops(spec("set"), none)), ["name", "value"]);
  assert.deepEqual(names(paramStops(spec("jump"), none)), ["target", "scene"]);
  assert.deepEqual(names(paramStops(spec("if"), none)), ["condition"]);
  assert.deepEqual(names(paramStops(spec("transition"), none)), ["style", "duration", "wait", "effect", "+"]);
  assert.deepEqual(names(paramStops(spec("else"), none)), []);
});

test("every built-in command: each parameter is reachable by Tab (directly or through the last stop) and Tab past the end leaves", () => {
  for (const item of commandSpecs) {
    const stops = paramStops(item, none);
    const forward = walk(stops.length > 0 ? stops : [{kind: "more"}]).filter((name) => name !== "+");
    const behind = moreParams(item, none).map((param) => param.name);
    const reached = new Set([...(stops.length > 0 ? forward : []), ...behind]);
    for (const param of item.params) assert.ok(reached.has(param.name), `[${item.name}] ${param.name}`);
    if (stops.length > 0) assert.equal(neighbourStop(stops, stops[stops.length - 1]!, 1), null, item.name);
    if (stops.length > 0) assert.equal(neighbourStop(stops, stops[0]!, -1), null, item.name);
    assert.equal(paramOrder(item).length, item.params.length, item.name);
  }
});

test("extension commands and macros follow the same model", () => {
  const extension = extensionCommandSpec("fx.glow", [
    {name: "target", type: "string", required: true},
    {name: "strength", type: "number", range: {minimum: 0, maximum: 1}},
    {name: "color", type: "color"},
    {name: "loop", type: "boolean"},
  ]);
  assert.deepEqual(names(paramStops(extension, none)), ["target", "strength", "color", "loop"]);
  const macro = macroCommandSpec("scene_change", [{name: "bg"}, {name: "rule", defaultRaw: "083r"}, {name: "time", defaultRaw: "1000ms"}], "Story/_macros.pxstory");
  assert.deepEqual(names(paramStops(macro, none)), ["bg", "rule", "time"]);
  assert.equal(macro.params[1]!.defaultValue, "083r");
});

test("editing starts at the first stop, past what a template wrote", () => {
  const auto = spec("auto");
  assert.deepEqual(firstStop(paramStops(auto, (name) => name === "mode"), ["mode"]), {kind: "param", name: "speed"});
  assert.deepEqual(firstStop(paramStops(spec("move"), none)), {kind: "param", name: "character"});
  assert.equal(firstStop([]), null);
});

test("[set] and [var] write their name=value pair one half at a time", () => {
  let block = command("[set]");
  block = withChanges(block, {args: writeParam(block, "name", "affection")});
  assert.equal(block.lines[0], "[set name=affection]");
  assert.equal(readParam(block, "name"), "affection");
  block = withChanges(block, {args: writeParam(block, "value", "3")});
  assert.equal(block.lines[0], "[set affection=3]");
  assert.equal(readParam(block, "value"), "3");
  block = withChanges(block, {args: writeParam(block, "name", "trust")});
  assert.equal(block.lines[0], "[set trust=3]");

  let declared = command("[var]");
  declared = withChanges(declared, {args: writeParam(declared, "type", "integer")});
  declared = withChanges(declared, {args: writeParam(declared, "name", "met")});
  declared = withChanges(declared, {args: writeParam(declared, "value", "0")});
  assert.equal(declared.lines[0], "[var met=0 type=integer]");
  assert.equal(readParam(declared, "type"), "integer");
  assert.equal(readParam(declared, "value"), "0");
});

// The catalog against the SDK ------------------------------------------------------------

interface SdkParameter {name: string; kind: {type: string}; positional?: number; positionalOnly?: boolean; required?: boolean; advanced?: boolean; default?: string; aliases?: string[]}
interface SdkCommand {name: string; parameters: SdkParameter[]}

const sdk = JSON.parse(readFileSync(new URL("../../src/lib/story/sdk-schema.generated.json", import.meta.url), "utf8")) as {commands: SdkCommand[]};

/** Where the Studio deliberately differs, and why. */
const refinedKinds: Record<string, string> = {
  // An enum of the actor eases, which the SDK lists as an ease kind with those values.
  "act.ease": "enum",
  // A project .pxeffect by name (the SDK: identifier / text).
  "transition.effect": "effect",
  "effect.value": "effect",
  // A transition style (the SDK: an enum of the styles): the picker with moving thumbnails.
  "bg.transition": "transition",
  "show.transition": "transition",
  "hide.transition": "transition",
  "face.transition": "transition",
  "transition.style": "transition",
  "transition.default.style": "transition",
  // How far from the camera (the SDK: a number or a name): far / back / stage / near, or a number, on a ruler.
  "camera.focus": "depth",
  "depth.value": "depth",
  // A stock or project performance by name, from the list with its words.
  "perform.name": "performance",
};
/**
 * Behind the inspector's disclosure in the Studio although the SDK lists
 * them as main arguments: who stands in front, which way a character faces,
 * and how a move travels (the position is what an author picks first).
 */
const studioAdvanced = new Set(["show.z", "show.flip", "show.duration", "move.duration", "move.ease", "move.wait", "move.x", "move.y", "move.scale", "move.rotate"]);
// [var]'s name=value pair, which the SDK does not list as parameters.
const studioOnly = new Set(["var.name", "var.value", "local.name", "local.value"]);

/** SDK commands the Studio never offers: `[id]` is made from the .pxids.json sidecar, never written in Story (PXSTORY1419). */
const notInStory = new Set(["id"]);

test("every SDK command and parameter is in the catalog, as the SDK describes it", () => {
  for (const command of sdk.commands) {
    if (notInStory.has(command.name)) {
      assert.equal(spec(command.name), undefined, `[${command.name}] is not Story`);
      continue;
    }
    const studio: CommandSpec | undefined = spec(command.name);
    assert.ok(studio, `missing [${command.name}]`);
    for (const parameter of command.parameters) {
      const key = `${command.name}.${parameter.name}`;
      const param: ParamSpec | undefined = studio.params.find((item) => item.name === parameter.name);
      assert.ok(param, `missing ${key}`);
      assert.equal(param.kind.type, refinedKinds[key] ?? parameter.kind.type, `${key} kind`);
      assert.equal(param.positional, parameter.positional, `${key} positional`);
      assert.equal(!!param.required, !!parameter.required, `${key} required`);
      assert.equal(!!param.advanced, !!parameter.advanced || studioAdvanced.has(key), `${key} advanced`);
      assert.equal(param.defaultValue, parameter.default, `${key} default`);
      // One spelling for each thing (engine ed4b6373): no parameter has another name.
      assert.deepEqual(parameter.aliases ?? [], [], `${key} has another name in the SDK`);
      assert.equal(!!param.positionalOnly, !!parameter.positionalOnly, `${key} positionalOnly`);
    }
    for (const param of studio.params) {
      const key = `${command.name}.${param.name}`;
      assert.ok(command.parameters.some((item) => item.name === param.name) || studioOnly.has(key), `${key} is not in the SDK`);
    }
  }
});

// Other names and one spelling -------------------------------------------------------

test("one spelling: goto= for options, target= for [jump]/[call], asset= for [show]; another name is an unknown argument", async () => {
  const {unknownArgs} = await import("../../src/lib/story/edit.ts");
  const jump = command("[jump goto=ending scene=s2]");
  assert.equal(readParam(jump, "target"), undefined);
  assert.deepEqual(unknownArgs(jump).map((arg) => arg.name), ["goto"]);
  // Picking the target writes it by place; the unknown word stays as written for the author to remove.
  assert.equal(withChanges(jump, {args: writeParam(jump, "target", "start")}).lines[0], "[jump start goto=ending scene=s2]");
  assert.equal(readParam(command("[call shop target=sell]"), "target"), "sell");
  const show = command("[show kei sprite=a.png z=2]");
  assert.equal(readParam(show, "asset"), undefined);
  assert.deepEqual(unknownArgs(show).map((arg) => arg.name), ["sprite"]);
  const option = command("[jump end]");
  assert.equal(readParam(option, "target"), "end");
});

test("[show] takes the character, the expression and the position by place only; [hide] writes the character by place", async () => {
  const {unknownArgs} = await import("../../src/lib/story/edit.ts");
  const show = command("[show kei smile left]");
  assert.equal(readParam(show, "character"), "kei");
  assert.equal(readParam(show, "expression"), "smile");
  assert.equal(readParam(show, "position"), "left");
  assert.equal(withChanges(show, {args: writeParam(show, "position", "far-right")}).lines[0], "[show kei smile far-right]");
  // Named, they are not read: the engine rejects them.
  const named = command("[show character=kei expression=smile position=left]");
  assert.equal(readParam(named, "character"), undefined);
  assert.equal(readParam(named, "expression"), undefined);
  assert.deepEqual(unknownArgs(named).map((arg) => arg.name), ["character", "expression", "position"]);
  // Written from nothing: each by place.
  let built = command("[show]");
  built = withChanges(built, {args: writeParam(built, "character", "kei")});
  built = withChanges(built, {args: writeParam(built, "position", "left")});
  built = withChanges(built, {args: writeParam(built, "expression", "smile")});
  assert.equal(built.lines[0], "[show kei left smile]");
  const hide = command("[hide]");
  assert.equal(withChanges(hide, {args: writeParam(hide, "character", "kei")}).lines[0], "[hide kei]");
  const timed = command("[hide duration=1s]");
  assert.equal(withChanges(timed, {args: writeParam(timed, "character", "kei")}).lines[0], "[hide kei duration=1s]");
});

test("[hud], [act] and the stops take duration= only; time= and fade= are unknown there", async () => {
  const {unknownArgs} = await import("../../src/lib/story/edit.ts");
  assert.equal(readParam(command("[hud false 300ms]"), "duration"), "300ms");
  assert.equal(readParam(command("[hud false duration=150ms]"), "duration"), "150ms");
  const stop = command("[bgm.stop duration=2s]");
  assert.equal(readParam(stop, "duration"), "2s");
  assert.equal(withChanges(stop, {args: writeParam(stop, "duration", "1s")}).lines[0], "[bgm.stop duration=1s]");
  assert.equal(readParam(command("[se.stop 500ms channel=2]"), "duration"), "500ms");
  assert.deepEqual(unknownArgs(command("[act hikari hop time=400ms]")).map((arg) => arg.name), ["time"]);
  assert.deepEqual(unknownArgs(command("[ambience.stop fade=1s]")).map((arg) => arg.name), ["fade"]);
});

test("[move]'s position is only ever written as a word", () => {
  const named = command("[move kei position=left duration=1s]");
  assert.equal(withChanges(named, {args: writeParam(named, "position", "right")}).lines[0], "[move kei right duration=1s]");
  const bare = command("[move kei duration=1s]");
  assert.equal(withChanges(bare, {args: writeParam(bare, "position", "far-left")}).lines[0], "[move kei far-left duration=1s]");
  const moved = command("[move kei left wait=true]");
  assert.equal(withChanges(moved, {args: writeParam(moved, "position", "center")}).lines[0], "[move kei center wait=true]");
});

// 換表情 is a [show] that asks for the character and the expression only, and
// Escape on a command inserted from the menu takes it out while it still lacks
// what it needs (controller.ts abandonUnfinished).
test("a command asked for some parameters only walks those", () => {
  const show = spec("show");
  const stops = paramStops(show, none);
  assert.deepEqual(names(onlyStops(stops, ["character", "expression"])), ["character", "expression"]);
  assert.deepEqual(names(onlyStops(stops)), names(stops));
  assert.deepEqual(walk(onlyStops(stops, ["character", "expression"])), ["character", "expression"]);
});

test("what a command inserted from the menu still lacks", () => {
  const show = spec("show");
  const has = (...written: string[]) => (name: string) => written.includes(name);
  assert.deepEqual(missingParams(show, has()), ["character"]);
  assert.deepEqual(missingParams(show, has("character")), []);
  // 換表情 needs the expression too.
  assert.deepEqual(missingParams(show, has("character"), ["character", "expression"]), ["expression"]);
  assert.deepEqual(missingParams(show, has("character", "expression"), ["character", "expression"]), []);
  // [bg] with only its transition written still has no picture.
  assert.deepEqual(missingParams(spec("bg"), has("transition")), ["asset"]);
  // Nothing required: nothing missing.
  assert.deepEqual(missingParams(spec("camera"), has()), []);
});
