import {
  locateStoryParam, readStoryParam, storyAssignment, unknownStoryArgs, writeStoryAssignment, writeStoryParam,
} from "./sdk/story-syntax.js";
import {commandSpec, type CommandSpec, type ParamSpec} from "./catalog.ts";
import type {CommandBlock, StoryArg} from "./model.ts";

// Reading and writing one argument of a command the way an author would: in
// place when it is already written, by name when it is new. The rules are the
// Authoring SDK's Story syntax; the Studio's catalog says where each
// parameter goes.

/** Where a parameter currently lives in `args`, if anywhere. */
export function locateParam(spec: CommandSpec, param: ParamSpec, args: readonly StoryArg[]): number {
  return locateStoryParam(spec, param, args);
}

export function readParam(block: CommandBlock, paramName: string): string | undefined {
  return readStoryParam(block, paramName, commandSpec(block.name));
}

/** Returns new args with `paramName` set to `value` (or removed when undefined). */
export function writeParam(block: CommandBlock, paramName: string, value: string | undefined): StoryArg[] {
  return writeStoryParam(block, paramName, value, commandSpec(block.name));
}

/** Arguments the catalog does not describe (kept and shown as raw). */
export function unknownArgs(block: CommandBlock): StoryArg[] {
  return unknownStoryArgs(block, commandSpec(block.name));
}

/** `[set name=value]` and `[var name=default ...]` pairs. */
export const assignment = storyAssignment;

export const writeAssignment = writeStoryAssignment;
