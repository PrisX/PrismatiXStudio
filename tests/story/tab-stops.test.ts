// The block editor's Tab model (src/lib/story/tab-stops.ts) over every
// command the Studio knows, the catalog it walks checked against the SDK's
// storyCommandSchema copy, and [set]/[var] written one half at a time.
// Run: pnpm test

import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {commandSpecs, extensionCommandSpec, macroCommandSpec, type CommandSpec, type ParamSpec} from "../../src/lib/story/catalog.ts";
import {readParam, writeParam} from "../../src/lib/story/edit.ts";
import {firstStop, moreParams, neighbourStop, paramOrder, paramStops, type ParamStop} from "../../src/lib/story/tab-stops.ts";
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
  assert.deepEqual(names(paramStops(spec("var"), none)), ["name", "value", "type", "scope"]);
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

interface SdkParameter {name: string; kind: {type: string}; positional?: number; required?: boolean; advanced?: boolean; default?: string; aliases?: string[]}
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
};
/**
 * Behind the inspector's disclosure in the Studio although the SDK lists
 * them as main arguments: who stands in front, which way a character faces,
 * and how a move travels (the position is what an author picks first).
 */
const studioAdvanced = new Set(["show.z", "show.flip", "show.duration", "move.duration", "move.ease", "move.wait", "move.x", "move.y", "move.scale", "move.rotate"]);
// [var]'s name=value pair, which the SDK does not list as parameters.
const studioOnly = new Set(["var.name", "var.value", "local.name", "local.value"]);

test("every SDK command and parameter is in the catalog, as the SDK describes it", () => {
  for (const command of sdk.commands) {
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
      assert.deepEqual(param.aliases ?? [], parameter.aliases ?? [], `${key} aliases`);
    }
    for (const param of studio.params) {
      const key = `${command.name}.${param.name}`;
      assert.ok(command.parameters.some((item) => item.name === param.name) || studioOnly.has(key), `${key} is not in the SDK`);
    }
  }
});

// Older parameter names ---------------------------------------------------------------

test("a parameter written under its older name reads, and keeps that name until it is edited", () => {
  const act = command("[act hikari hop time=400ms loop=2]");
  assert.equal(readParam(act, "duration"), "400ms");
  // Asked for by the older name too (a summary written before the rename).
  assert.equal(readParam(act, "time"), "400ms");
  // Editing another parameter leaves `time=` as written.
  let edited = withChanges(act, {args: writeParam(act, "loop", "3")});
  assert.equal(edited.lines[0], "[act hikari hop time=400ms loop=3]");
  // Editing it writes the current name, in place.
  edited = withChanges(edited, {args: writeParam(edited, "duration", "1s")});
  assert.equal(edited.lines[0], "[act hikari hop duration=1s loop=3]");
  assert.equal(readParam(edited, "duration"), "1s");
  // Removed under its older name.
  const cleared = withChanges(act, {args: writeParam(act, "duration", undefined)});
  assert.equal(cleared.lines[0], "[act hikari hop loop=2]");
  // A new value takes the current name.
  const fresh = command("[act hikari hop]");
  assert.equal(withChanges(fresh, {args: writeParam(fresh, "duration", "300ms")}).lines[0], "[act hikari hop duration=300ms]");
});

test("[hud] reads its duration written positionally, by name or under the older name", () => {
  assert.equal(readParam(command("[hud false 300ms]"), "duration"), "300ms");
  assert.equal(readParam(command("[hud false time=250ms]"), "duration"), "250ms");
  assert.equal(readParam(command("[hud false duration=150ms]"), "duration"), "150ms");
  const hud = command("[hud false time=250ms]");
  assert.equal(withChanges(hud, {args: writeParam(hud, "visible", "true")}).lines[0], "[hud true time=250ms]");
  assert.equal(withChanges(hud, {args: writeParam(hud, "duration", "1s")}).lines[0], "[hud false duration=1s]");
});

test("stop commands keep fade= and read duration= as it", () => {
  const stop = command("[bgm.stop duration=2s]");
  assert.equal(readParam(stop, "fade"), "2s");
  assert.equal(withChanges(stop, {args: writeParam(stop, "fade", "1s")}).lines[0], "[bgm.stop fade=1s]");
  assert.equal(readParam(command("[se.stop 500ms channel=2]"), "fade"), "500ms");
});

test("an argument under an older name is not shown as unknown", async () => {
  const {unknownArgs} = await import("../../src/lib/story/edit.ts");
  assert.deepEqual(unknownArgs(command("[act hikari hop time=400ms mystery=1]")).map((arg) => arg.name), ["mystery"]);
});
