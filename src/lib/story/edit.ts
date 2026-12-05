import {
  locateStoryParam, readStoryParam, storyAssignment, unknownStoryArgs, writeStoryAssignment, writeStoryParam,
} from "./sdk/story-syntax.js";
import {commandSpec, type CommandSpec, type ParamSpec} from "./catalog.ts";
import type {CommandBlock, StoryArg} from "./model.ts";

// Reading and writing one argument of a command the way an author would: in
// place when it is already written, by name when it is new. The rules are the
// Authoring SDK's Story syntax; the Studio's catalog says where each
// parameter goes.
//
// A parameter may also be written under an older name the engine still
// reads (`[act ... time=1s]` for duration=). Such a line reads as the current
// name and stays as written until that parameter is edited, which writes it
// in place under the current name. A parameter can be asked for by either name.

/** The catalog parameter `name` means: its own name or one of its older ones. */
function paramOf(spec: CommandSpec | undefined, name: string): ParamSpec | undefined {
  return spec?.params.find((param) => param.name === name) ?? spec?.params.find((param) => param.aliases?.includes(name));
}

/** The layout with `param` written as `alias=` (by name only). */
function underAlias(spec: CommandSpec, param: ParamSpec, alias: string): {layout: CommandSpec; param: ParamSpec} {
  const renamed: ParamSpec = {name: alias, kind: param.kind};
  return {layout: {...spec, params: spec.params.map((item) => (item === param ? renamed : item))}, param: renamed};
}

/** The older name `param` is written under in `args`, with where. */
function writtenAlias(spec: CommandSpec, param: ParamSpec, args: readonly StoryArg[]): {alias: string; at: number} | undefined {
  if (!param.aliases || locateStoryParam(spec, param, args) >= 0) return undefined;
  for (const alias of param.aliases) {
    const renamed = underAlias(spec, param, alias);
    const at = locateStoryParam(renamed.layout, renamed.param, args);
    if (at >= 0) return {alias, at};
  }
  return undefined;
}

/** Where a parameter currently lives in `args`, if anywhere (under an older name too). */
export function locateParam(spec: CommandSpec, param: ParamSpec, args: readonly StoryArg[]): number {
  const at = locateStoryParam(spec, param, args);
  return at >= 0 ? at : writtenAlias(spec, param, args)?.at ?? -1;
}

/**
 * Parameters that are the whole rest of the line, as the compiler reads
 * them: `[while count < 3]`, `[for item in bag]`, `[return price * 2]` (the
 * SDK's syntax does the same for `[if]`, `[elseif]` and `[chapter]`). Read
 * as every word joined, written back as written.
 */
const wholeLine: Record<string, string> = {while: "condition", for: "loop", return: "value"};

export function isWholeLineParam(command: string, paramName: string): boolean {
  return wholeLine[command] === paramName;
}

export function readParam(block: CommandBlock, paramName: string): string | undefined {
  if (isWholeLineParam(block.name, paramName)) {
    const named = block.args.find((arg) => arg.name === paramName);
    if (named) return readStoryParam(block, paramName, undefined);
    return block.args.filter((arg) => !arg.name).map((arg) => arg.raw).join(" ") || undefined;
  }
  const spec = commandSpec(block.name);
  const param = paramOf(spec, paramName);
  if (!spec || !param) return readStoryParam(block, paramName, spec);
  const value = readStoryParam(block, param.name, spec);
  if (value !== undefined) return value;
  const written = writtenAlias(spec, param, block.args);
  return written ? readStoryParam(block, written.alias, underAlias(spec, param, written.alias).layout) : undefined;
}

/** Returns new args with `paramName` set to `value` (or removed when undefined). */
export function writeParam(block: CommandBlock, paramName: string, value: string | undefined): StoryArg[] {
  // A value written back as it reads keeps the line as the author wrote it (quotes, an older name, spacing).
  if (readParam(block, paramName) === value) return block.args.map((arg) => ({...arg}));
  if (isWholeLineParam(block.name, paramName)) return value === undefined || value.trim() === "" ? [] : [{raw: value.trim()}];
  const spec = commandSpec(block.name);
  const param = paramOf(spec, paramName);
  if (!spec || !param) return writeStoryParam(block, paramName, value, spec);
  const written = writtenAlias(spec, param, block.args);
  if (!written) return writeStoryParam(block, param.name, value, spec);
  // Edited where it is, under the current name.
  const args = writeStoryParam(block, written.alias, value, underAlias(spec, param, written.alias).layout);
  return args.map((arg, index) => (index === written.at && arg.name === written.alias ? {...arg, name: param.name} : arg));
}

/** Arguments the catalog does not describe (kept and shown as raw); one written under an older name is described. */
export function unknownArgs(block: CommandBlock): StoryArg[] {
  if (wholeLine[block.name] !== undefined) return [];
  const spec = commandSpec(block.name);
  const aliases = spec?.params.flatMap((param) => (param.aliases ?? []).map((alias): ParamSpec => ({name: alias, kind: param.kind}))) ?? [];
  return unknownStoryArgs(block, spec && aliases.length > 0 ? {...spec, params: [...spec.params, ...aliases]} : spec);
}

/** `[set name=value]` and `[var name=default ...]` pairs. */
export const assignment = storyAssignment;

export const writeAssignment = writeStoryAssignment;
