import {decodeValue, encodeValue} from "./args.ts";
import {commandSpec, type CommandSpec, type ParamSpec} from "./catalog.ts";
import type {CommandBlock, StoryArg} from "./model.ts";

// Reading and writing one argument of a command the way an author would:
// in place when it is already written, by name when it is new.

const positionWords = new Set(["left", "center", "centre", "right", "1", "2", "3"]);

function positionalIndexes(args: readonly StoryArg[]): number[] {
  const result: number[] = [];
  args.forEach((arg, index) => {
    if (arg.name === undefined) result.push(index);
  });
  return result;
}

/** Where a parameter currently lives in `args`, if anywhere. */
export function locateParam(spec: CommandSpec, param: ParamSpec, args: readonly StoryArg[]): number {
  const named = args.findIndex((arg) => arg.name === param.name ||
    (param.name === "target" && arg.name === "goto") ||
    (param.name === "asset" && spec.name === "show" && arg.name === "sprite"));
  if (named >= 0) return named;
  if (param.positional === undefined) return -1;
  const slots = positionalIndexes(args);
  if (spec.name === "show" && (param.name === "expression" || param.name === "position")) {
    // After the alias, positional words are the position or the expression in either order.
    const startSlot = args.some((arg) => arg.name === "character") ? 0 : 1;
    for (const slot of slots.slice(startSlot)) {
      const isPosition = positionWords.has(args[slot]!.raw.toLowerCase());
      if (param.name === "position" ? isPosition : !isPosition) return slot;
    }
    return -1;
  }
  if (spec.name === "chapter") return slots.length > 0 ? slots[0]! : -1;
  return slots[param.positional] ?? -1;
}

export function readParam(block: CommandBlock, paramName: string): string | undefined {
  const spec = commandSpec(block.name);
  if (spec === undefined) {
    const arg = block.args.find((item) => item.name === paramName);
    return arg ? decodeValue(arg.raw) : undefined;
  }
  if (spec.name === "chapter" && paramName === "title") {
    const named = block.args.find((arg) => arg.name === "title");
    if (named) return decodeValue(named.raw);
    const words = block.args.filter((arg) => arg.name === undefined).map((arg) => decodeValue(arg.raw));
    return words.length > 0 ? words.join(" ") : undefined;
  }
  if ((spec.name === "if" || spec.name === "elseif") && paramName === "condition")
    return block.args.map((arg) => arg.raw).join(" ") || undefined;
  if (spec.assignment && (paramName === "name" || paramName === "value")) return assignmentPart(block, paramName);
  const param = spec.params.find((item) => item.name === paramName);
  if (!param) return undefined;
  const index = locateParam(spec, param, block.args);
  return index >= 0 ? decodeValue(block.args[index]!.raw) : undefined;
}

/** Returns new args with `paramName` set to `value` (or removed when undefined). */
export function writeParam(block: CommandBlock, paramName: string, value: string | undefined): StoryArg[] {
  const spec = commandSpec(block.name);
  const args = block.args.map((arg) => ({...arg}));
  if (spec && (spec.name === "if" || spec.name === "elseif") && paramName === "condition")
    return value === undefined || value.trim() === "" ? [] : [{raw: value.trim()}];
  if (spec && spec.name === "chapter" && paramName === "title")
    return value === undefined ? [] : [{raw: value.includes(" ") ? value : encodeValue(value)}];
  if (spec?.assignment && (paramName === "name" || paramName === "value")) {
    const name = paramName === "name" ? value : assignmentPart(block, "name");
    const assigned = paramName === "value" ? value : assignmentPart(block, "value");
    if (name && assigned !== undefined) return writeAssignment(block, name, assigned);
    // Half a pair (while it is being written): kept as name=/value= until both are there.
    const reserved = block.name === "var" ? new Set(["type", "scope"]) : new Set<string>();
    return [
      ...(name ? [{name: "name", raw: encodeValue(name)}] : []),
      ...(assigned !== undefined && assigned !== "" ? [{name: "value", raw: encodeValue(assigned)}] : []),
      ...block.args.filter((arg) => arg.name !== undefined && reserved.has(arg.name)),
    ];
  }
  const param = spec?.params.find((item) => item.name === paramName);
  const index = spec && param ? locateParam(spec, param, args) : args.findIndex((arg) => arg.name === paramName);

  if (value === undefined || value === "") {
    if (index < 0) return args;
    const removed = args[index]!;
    args.splice(index, 1);
    // Removing a positional value shifts the ones after it: name them instead.
    if (removed.name === undefined && spec && spec.name !== "show") {
      const owner = new Map<number, string>();
      for (const item of spec.params) {
        const at = locateParam(spec, item, block.args);
        if (at >= 0) owner.set(at, item.name);
      }
      for (let at = index; at < args.length; at += 1) {
        const name = owner.get(at + 1);
        if (args[at]!.name === undefined && name) args[at]!.name = name;
      }
    }
    return args;
  }

  const raw = encodeValue(value);
  if (index >= 0) {
    args[index] = {...args[index]!, raw};
    return args;
  }
  // New values: the first positional slot reads naturally; the rest go by name.
  const slots = positionalIndexes(args);
  const naturalPositional = param?.positional !== undefined && param.positional === slots.length &&
    (param.positional === 0 || spec?.name === "show" || spec?.name === "image" || spec?.name === "act" || spec?.name === "face");
  if (naturalPositional) {
    const insertAt = slots.length > 0 ? slots[slots.length - 1]! + 1 : 0;
    args.splice(insertAt, 0, {raw});
  } else args.push({name: paramName, raw});
  return args;
}

/** Arguments the catalog does not describe (kept and shown as raw). */
export function unknownArgs(block: CommandBlock): StoryArg[] {
  const spec = commandSpec(block.name);
  if (!spec || spec.name === "if" || spec.name === "elseif" || spec.name === "chapter") return [];
  if (spec.name === "set" || spec.name === "var") return [];
  const claimed = new Set<number>();
  for (const param of spec.params) {
    const index = locateParam(spec, param, block.args);
    if (index >= 0) claimed.add(index);
  }
  return block.args.filter((_, index) => !claimed.has(index));
}

/** `[set name=value]` and `[var name=default ...]` pairs. */
export function assignment(block: CommandBlock): {name: string; value: string} | undefined {
  const reserved = block.name === "var" ? new Set(["type", "scope"]) : new Set<string>();
  const named = block.args.find((arg) => arg.name !== undefined && !reserved.has(arg.name) && arg.name !== "name" && arg.name !== "value");
  if (named) return {name: named.name!, value: decodeValue(named.raw)};
  const name = block.args.find((arg) => arg.name === "name");
  const value = block.args.find((arg) => arg.name === "value");
  if (name && value) return {name: decodeValue(name.raw), value: decodeValue(value.raw)};
  return undefined;
}

/** The name or value of an assignment, also while only half of it is written (`name=` / `value=`). */
function assignmentPart(block: CommandBlock, part: "name" | "value"): string | undefined {
  const pair = assignment(block);
  if (pair) return pair[part];
  const arg = block.args.find((item) => item.name === part);
  return arg ? decodeValue(arg.raw) : undefined;
}

export function writeAssignment(block: CommandBlock, name: string, value: string): StoryArg[] {
  const reserved = block.name === "var" ? new Set(["type", "scope"]) : new Set<string>();
  const kept = block.args.filter((arg) => arg.name !== undefined && reserved.has(arg.name));
  return [{name, raw: encodeValue(value)}, ...kept];
}
