import {allCommandSpecs, commandSpec, type ParamSpec} from "./catalog.ts";
import {stagePositionNames} from "./staging.ts";

// What source mode offers while the author types (CodeMirror's completion,
// workspaces/story/SourceEditor.tsx): after `[`, the commands; inside a
// command, the arguments it does not have yet and, after `name=`, the values
// an argument takes; after `@name[`, a dialogue line's options. Each comes
// with its words in the interface language (`label`). No React: node tests
// run it.

export interface StoryCompletion {
  /** What is written. */
  apply: string;
  /** The word shown first (the command or value as written). */
  label: string;
  /** The author's words for it. */
  detail?: string;
  /** What the list groups it under: a command, an argument, a value. */
  type: "command" | "argument" | "value";
}

export interface StoryCompletions {
  /** Where the replaced word starts, as an offset into the line. */
  from: number;
  options: StoryCompletion[];
}

/** The words a list shows: a command's, an argument's (on a command; "@" a line's option), a value's. */
export interface CompletionWords {
  command(name: string): string;
  param(name: string, command: string): string;
  value(value: string, command: string, param: string): string;
}

/** The values an argument takes, when they are a fixed list. */
function valuesOf(param: ParamSpec): readonly string[] {
  const kind = param.kind;
  if (kind.type === "enum") return kind.values;
  if (kind.type === "boolean") return ["true", "false"];
  if (kind.type === "position") return stagePositionNames;
  return [];
}

/** A dialogue line's options (`@kei[smile left voice=k042 act=nod direction=off]`) that are written by name. */
const lineOptions: {name: string; values: readonly string[]}[] = [
  {name: "voice", values: []},
  {name: "act", values: []},
  {name: "face", values: []},
  {name: "direction", values: ["off"]},
];

/** The arguments written so far in a command's text (`[tone evening amount=0.5 `): their names, and how many bare words. */
function written(args: string): {named: Set<string>; bare: number} {
  const named = new Set<string>();
  let bare = 0;
  for (const token of args.match(/"(?:[^"\\]|\\.)*"|\S+/gu) ?? []) {
    const name = /^([A-Za-z_][\w.-]*)=/u.exec(token)?.[1];
    if (name) named.add(name);
    else bare += 1;
  }
  return {named, bare};
}

/** The completions at the end of `before` (the line up to the cursor), or null when nothing fits. */
export function storyCompletionsAt(before: string, words: CompletionWords): StoryCompletions | null {
  // A command's name: `[` at the start of the line, then the word being typed.
  const head = /^(\s*\[)([A-Za-z_][\w.]*)?$/u.exec(before);
  if (head) {
    const typed = head[2] ?? "";
    const options = allCommandSpecs()
      .filter((spec) => !spec.hidden && spec.name.startsWith(typed) && !spec.name.startsWith("end"))
      .map((spec): StoryCompletion => ({apply: spec.name, label: spec.name, detail: words.command(spec.name), type: "command"}));
    return options.length > 0 ? {from: head[1]!.length, options} : null;
  }
  // A dialogue line's options: `@kei[` … up to the cursor, not closed.
  const line = /^\s*@[^\s[]+\[([^\]]*)$/u.exec(before);
  if (line) {
    const args = line[1]!;
    const value = /([A-Za-z_][\w-]*)=([^\s\]]*)$/u.exec(args);
    if (value) {
      const option = lineOptions.find((item) => item.name === value[1]);
      const options = (option?.values ?? []).filter((item) => item.startsWith(value[2]!))
        .map((item): StoryCompletion => ({apply: item, label: item, detail: words.value(item, "@", option!.name), type: "value"}));
      return options.length > 0 ? {from: before.length - value[2]!.length, options} : null;
    }
    const word = /([A-Za-z_][\w-]*)?$/u.exec(args)![1] ?? "";
    const taken = written(args.slice(0, args.length - word.length)).named;
    const options = lineOptions.filter((item) => !taken.has(item.name) && item.name.startsWith(word))
      .map((item): StoryCompletion => ({apply: `${item.name}=`, label: `${item.name}=`, detail: words.param(item.name, "@"), type: "argument"}));
    return options.length > 0 ? {from: before.length - word.length, options} : null;
  }
  // Inside a command: `[name args` up to the cursor, not closed.
  const inside = /^\s*\[([A-Za-z_][\w.]*)\s+([^\]]*)$/u.exec(before);
  if (!inside) return null;
  const spec = commandSpec(inside[1]!);
  if (!spec) return null;
  const args = inside[2]!;
  const value = /([A-Za-z_][\w-]*)=([^\s\]]*)$/u.exec(args);
  if (value) {
    const param = spec.params.find((item) => item.name === value[1]);
    if (!param) return null;
    const options = valuesOf(param).filter((item) => item.startsWith(value[2]!))
      .map((item): StoryCompletion => ({apply: item, label: item, detail: words.value(item, spec.name, param.name), type: "value"}));
    return options.length > 0 ? {from: before.length - value[2]!.length, options} : null;
  }
  const word = /([A-Za-z_][\w-]*)?$/u.exec(args)![1] ?? "";
  const sofar = written(args.slice(0, args.length - word.length));
  const options: StoryCompletion[] = [];
  // The next word written in place, when it is a value from a list ([particles sn → snow).
  const positional = spec.params.find((param) => param.positional === sofar.bare && !sofar.named.has(param.name));
  if (positional) {
    for (const item of valuesOf(positional)) {
      if (item.startsWith(word)) options.push({apply: item, label: item, detail: words.value(item, spec.name, positional.name), type: "value"});
    }
  }
  // The arguments written by name that the line does not have yet.
  for (const param of spec.params) {
    if (param.positionalOnly || sofar.named.has(param.name) || !param.name.startsWith(word)) continue;
    if (param.positional !== undefined && param.positional < sofar.bare) continue;
    options.push({apply: `${param.name}=`, label: `${param.name}=`, detail: words.param(param.name, spec.name), type: "argument"});
  }
  return options.length > 0 ? {from: before.length - word.length, options} : null;
}
