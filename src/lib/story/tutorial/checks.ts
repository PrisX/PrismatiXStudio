import {decodeValue} from "../args.ts";
import type {CommandBlock, StoryArg, StoryBlock, StoryDocumentModel} from "../model.ts";
import {bodyRange, choiceRange, optionRowsOf} from "../flat.ts";
import {parseStoryText} from "../parse.ts";
import {stagePositionNames} from "../staging.ts";

// The Story tutorial's step checks: small predicates over what the author has
// written in the practice scene (parsed the way the editor parses it) and the
// editor events since the step began. A check compares the practice scene now
// with the scene when the step started, so a line only counts once it is new.
//
// No React or app imports so node can run it in tests.

/** Something the author did in the editor or the Studio around it. */
export type TutorialEvent =
  /** A registered command ran, by its key or from the palette ("project.save", "story.comment"…). */
  | {type: "command"; id: string}
  | {type: "palette"}
  | {type: "jumpDialog"}
  | {type: "cheatsheet"}
  | {type: "problems"}
  /** Ctrl+Space in a parameter field: every suggestion listed. */
  | {type: "browse"}
  /** A suggestion (speaker, insert menu entry, parameter value) was taken. */
  | {type: "suggestion"; what: "speaker" | "insert" | "value"}
  | {type: "mode"; mode: "blocks" | "source"}
  | {type: "play"; at: string | null};

export interface TutorialCharacter {
  alias: string;
  displayName: string;
  /** Every alias, the first being `alias`. */
  aliases: string[];
  /** Expression names and their aliases. */
  expressions: string[];
}

/** What a check sees. */
export interface TutorialWorld {
  text: string;
  model: StoryDocumentModel;
  characters: TutorialCharacter[];
  /** Short names of the backgrounds a Story can write (`[bg street]`). */
  backgrounds: string[];
  /** Problems the live check reported for the practice scene. */
  problems: {severity: "error" | "warning"; code?: string; line?: number}[];
  mode: "blocks" | "source";
  /** The practice scene's id (Preview's `--at scene:line`). */
  sceneId: string;
  /** Editor events since the step began, oldest first. */
  events: TutorialEvent[];
}

export function worldOf(text: string, rest: Partial<Omit<TutorialWorld, "text" | "model">> = {}): TutorialWorld {
  return {
    text, model: parseStoryText(text), characters: [], backgrounds: [], problems: [], mode: "blocks", sceneId: "practice", events: [],
    ...rest,
  };
}

export type Check = (now: TutorialWorld, before: TutorialWorld) => boolean;

// Reading blocks --------------------------------------------------------------------

/** A command line written out in full: `[name ...]`, closed and parseable. */
export function command(block: StoryBlock, name: string): block is CommandBlock {
  if (block.kind !== "command" || block.name !== name) return false;
  const line = block.lines[0]!.trim();
  return line.endsWith("]") && line.length > name.length + 1;
}

export function positionals(block: CommandBlock): string[] {
  return block.args.filter((arg) => arg.name === undefined).map((arg) => decodeValue(arg.raw));
}

export function named(block: CommandBlock, name: string): string | undefined {
  const arg = block.args.find((item) => item.name === name);
  return arg ? decodeValue(arg.raw) : undefined;
}

const fold = (value: string) => value.trim().toLowerCase();

/** The character a name in a Story means: an alias or a display name (quotes allowed). */
export function findCharacter(world: TutorialWorld, written: string | undefined): TutorialCharacter | undefined {
  if (!written) return undefined;
  const name = fold(decodeValue(written));
  return world.characters.find((character) => fold(character.displayName) === name || character.aliases.some((alias) => fold(alias) === name));
}

/** A speaker a check accepts: one of the cast, or any name when the project has no cast yet. */
export function knownSpeaker(world: TutorialWorld, speaker: string): boolean {
  if (speaker.trim() === "") return false;
  return world.characters.length === 0 || findCharacter(world, speaker) !== undefined;
}

export function knownBackground(world: TutorialWorld, written: string | undefined): boolean {
  if (!written || written.trim() === "") return false;
  if (world.backgrounds.length === 0) return true;
  const bare = (value: string) => fold(value).replace(/\.[a-z0-9]+$/u, "");
  const name = bare(written);
  return world.backgrounds.some((item) => {
    const known = bare(item);
    // `street`, `Backgrounds/street.jpg` or the project path all name the same file.
    return known === name || name.endsWith(`/${known}`) || known.endsWith(`/${name}`);
  });
}

/** The nine positions the engine reads (lower case). */
export const positions: readonly string[] = stagePositionNames;

/** `[show alias expression position]`, either order after the alias; by place only (the engine reads no names). */
export function readShow(block: CommandBlock): {character?: string; expression?: string; position?: string} {
  const words = positionals(block);
  const character = words.shift();
  let position: string | undefined;
  let expression: string | undefined;
  for (const word of words) {
    if (positions.includes(word.toLowerCase()) && position === undefined) position = word;
    else if (expression === undefined) expression = word;
  }
  return {character, expression, position};
}

/** Label names in the scene. */
export function labels(world: TutorialWorld): Set<string> {
  return new Set(world.model.blocks.filter((block) => block.kind === "label").map((block) => block.name));
}

/** Variables the scene declares with `[var name=value]`. */
export function variables(world: TutorialWorld): string[] {
  const names: string[] = [];
  for (const block of world.model.blocks) {
    if (!command(block, "var")) continue;
    const declared = block.args.find((arg) => arg.name !== undefined && arg.name !== "type" && arg.name !== "scope");
    if (declared?.name && declared.raw !== "") names.push(declared.name);
  }
  return names;
}

const labelName = /^[^\s[\]*@;]+$/u;

/** A label an author wrote: a name that is not the editor's placeholder. */
export function isLabel(block: StoryBlock): boolean {
  return block.kind === "label" && labelName.test(block.name) && block.name !== "new_label";
}

export interface ChoiceView {
  /** The choice's lines, trimmed, as one key (to tell a new choice from one that was there). */
  key: string;
  closed: boolean;
  /** No stray line (before the first option, or one that does not read as an option). */
  clean: boolean;
  options: {text: string; target: string; body: StoryBlock[]}[];
}

/** Each choice of the scene with its options and the rows of each option's branch. */
export function choicesOf(world: TutorialWorld): ChoiceView[] {
  const blocks = world.model.blocks;
  const result: ChoiceView[] = [];
  blocks.forEach((block, index) => {
    if (block.kind !== "choiceHead") return;
    const [start, end] = choiceRange(blocks, index);
    const rows = optionRowsOf(blocks, index);
    let clean = true;
    for (let at = index + 1; at < (rows[0] ?? end); at += 1) {
      const kind = blocks[at]!.kind;
      if (kind !== "blank" && kind !== "comment") clean = false;
    }
    const options = rows.flatMap((row) => {
      const item = blocks[row]!;
      if (item.kind !== "option" || !item.option) {
        clean = false;
        return [];
      }
      const [from, to] = bodyRange(blocks, row);
      return [{text: item.option.text, target: item.option.target.trim(), body: blocks.slice(from, to)}];
    });
    const key = blocks.slice(start, end).flatMap((row) => row.lines).map((line) => line.trim()).join("\n");
    result.push({key, closed: block.closed, clean, options});
  });
  return result;
}

/** Choices that were not there when the step began (as written). */
export function freshChoices(now: TutorialWorld, before: TutorialWorld): ChoiceView[] {
  const seen = new Map<string, number>();
  for (const choice of choicesOf(before)) seen.set(choice.key, (seen.get(choice.key) ?? 0) + 1);
  return choicesOf(now).filter((choice) => {
    const left = seen.get(choice.key) ?? 0;
    if (left > 0) {
      seen.set(choice.key, left - 1);
      return false;
    }
    return true;
  });
}

/** Rows of a branch the player sees (dialogue, narration, a speaker block's lines). */
export function spokenLines(rows: readonly StoryBlock[]): number {
  return rows.reduce((count, row) => count + (row.kind === "dialogue" || (row.kind === "narration" && !row.text.trim().startsWith("@")) ? 1
    : row.kind === "speaker" ? row.texts.length : 0), 0);
}

/** The label a choice target or a jump names, when it names one in this scene. */
export function targetLabel(target: string): string | undefined {
  const words = target.trim().split(/\s+/u).filter(Boolean);
  if (words.some((word) => word.startsWith("scene="))) return undefined;
  const word = words.find((item) => !item.includes("=")) ?? words.find((item) => item.startsWith("target=") || item.startsWith("goto="))?.split("=")[1];
  return word ? decodeValue(word) : undefined;
}

export function jumpTarget(block: CommandBlock): string | undefined {
  return named(block, "target") ?? named(block, "goto") ?? positionals(block)[0];
}

/** Identifiers a condition reads (`trust >= 3 && met` -> trust, met). */
export function conditionNames(condition: string): string[] {
  const stripped = condition.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/gu, " ");
  return [...stripped.matchAll(/[A-Za-z_][A-Za-z0-9_.]*/gu)].map((match) => match[0]).filter((word) => !["true", "false", "and", "or", "not"].includes(word));
}

/** The condition of an `[if …]` line as written. */
export function conditionOf(block: CommandBlock): string {
  const line = block.lines[0]!.trim();
  return line.slice(1 + block.name.length, line.endsWith("]") ? -1 : undefined).trim();
}

// New lines -------------------------------------------------------------------------

function key(block: StoryBlock): string {
  return block.lines.map((line) => line.trim()).join("\n");
}

/**
 * Blocks matching `test` now that were not there when the step began (as
 * written; editing a matching line into another matching line counts too).
 */
export function fresh<T extends StoryBlock>(now: TutorialWorld, before: TutorialWorld, test: (block: StoryBlock) => block is T): T[];
export function fresh(now: TutorialWorld, before: TutorialWorld, test: (block: StoryBlock) => boolean): StoryBlock[];
export function fresh(now: TutorialWorld, before: TutorialWorld, test: (block: StoryBlock) => boolean): StoryBlock[] {
  const seen = new Map<string, number>();
  for (const block of before.model.blocks) if (test(block)) seen.set(key(block), (seen.get(key(block)) ?? 0) + 1);
  const result: StoryBlock[] = [];
  for (const block of now.model.blocks) {
    if (!test(block)) continue;
    const left = seen.get(key(block)) ?? 0;
    if (left > 0) seen.set(key(block), left - 1);
    else result.push(block);
  }
  return result;
}

export function happened(world: TutorialWorld, test: (event: TutorialEvent) => boolean): boolean {
  return world.events.some(test);
}

export function ranCommand(world: TutorialWorld, ...ids: string[]): boolean {
  return happened(world, (event) => event.type === "command" && ids.includes(event.id));
}

// Checks -----------------------------------------------------------------------------

// A malformed `@` line is kept as narration by the parser; it is not narration the author meant.
const prose = (text: string) => text.trim() !== "" && !text.trim().startsWith("@");

export const checks = {
  /** A new line of narration. */
  narration: ((now, before) => fresh(now, before, (block) => block.kind === "narration" && prose(block.text)).length > 0) as Check,

  /** A new spoken line: `@name text`, or a `@name` block with a line in it, by one of the cast. */
  dialogue: ((now, before) => fresh(now, before, (block) =>
    (block.kind === "dialogue" && block.text.trim() !== "" && knownSpeaker(now, block.speaker)) ||
    (block.kind === "speaker" && block.texts.some((text) => text.trim() !== "") && knownSpeaker(now, block.speaker))).length > 0) as Check,

  label: ((now, before) => fresh(now, before, isLabel).length > 0) as Check,

  end: ((now, before) => fresh(now, before, (block) => command(block, "end") && block.args.length === 0).length > 0) as Check,

  sourceMode: ((now) => now.mode === "source") as Check,
  blocksMode: ((now) => now.mode === "blocks") as Check,

  /** `[bg name]` naming one of the project's backgrounds. */
  background: ((now, before) => fresh(now, before, (block) =>
    command(block, "bg") && knownBackground(now, named(block, "asset") ?? positionals(block)[0])).length > 0) as Check,

  /** `[show alias expression position]`: one of the cast, at a position, with an expression it has (if any). */
  show: ((now, before) => fresh(now, before, (block) => {
    if (!command(block, "show")) return false;
    if (["character", "expression", "position"].some((name) => named(block, name) !== undefined)) return false;
    const {character, expression, position} = readShow(block);
    const known = findCharacter(now, character);
    if (!known && !(now.characters.length === 0 && character)) return false;
    if (!position || !positions.includes(position.toLowerCase())) return false;
    return expression === undefined || !known || known.expressions.length === 0 || known.expressions.some((item) => fold(item) === fold(expression));
  }).length > 0) as Check,

  /** `[move alias position]` (or x / y / scale / rotate). */
  move: ((now, before) => fresh(now, before, (block) => {
    if (!command(block, "move")) return false;
    const words = positionals(block);
    const character = named(block, "character") ?? words.shift();
    if (!findCharacter(now, character) && !(now.characters.length === 0 && character)) return false;
    // The position is only ever the word after the character (the engine reads no position=).
    if (named(block, "position") !== undefined) return false;
    const position = words[0];
    if (position !== undefined) return positions.includes(position.toLowerCase());
    return ["x", "y", "scale", "rotate"].some((name) => {
      const value = named(block, name);
      return value !== undefined && Number.isFinite(Number.parseFloat(value));
    });
  }).length > 0) as Check,

  /** `[hide alias]` or `[hide all]`. */
  hide: ((now, before) => fresh(now, before, (block) => {
    if (!command(block, "hide")) return false;
    // The character by place only: the engine reads no `character=` on [hide].
    const target = positionals(block)[0];
    return target?.toLowerCase() === "all" || findCharacter(now, target) !== undefined || (now.characters.length === 0 && !!target);
  }).length > 0) as Check,

  /** A closed `[choice]` block with two or more options, each going somewhere: lines of its own or a label. */
  choice: ((now, before) => freshChoices(now, before).some((choice) => choice.closed && choice.clean && choice.options.length >= 2 &&
    choice.options.every((option) => option.text !== "" && (option.target !== "" || spokenLines(option.body) > 0)))) as Check,

  /** A closed choice with two or more options, each with two lines of its own. */
  choiceBodies: ((now, before) => freshChoices(now, before).some((choice) => choice.closed && choice.clean && choice.options.length >= 2 &&
    choice.options.every((option) => option.text !== "" && spokenLines(option.body) >= 2))) as Check,

  /** A choice whose every label exists, with at least one of those labels new. */
  choiceLabels: ((now, before) => {
    const defined = labels(now);
    const added = new Set(fresh(now, before, isLabel).map((block) => (block.kind === "label" ? block.name : "")));
    return choicesOf(now).some((choice) => {
      if (!choice.closed || !choice.clean || choice.options.length < 2) return false;
      const targets = choice.options.map((option) => targetLabel(option.target));
      return targets.every((target) => target === undefined || defined.has(target)) && targets.some((target) => target !== undefined && added.has(target));
    });
  }) as Check,

  /** `[jump label]` to a label in this scene. */
  jump: ((now, before) => {
    const defined = labels(now);
    return fresh(now, before, (block) => command(block, "jump") && !named(block, "scene") && defined.has(jumpTarget(block) ?? "")).length > 0;
  }) as Check,

  /** `[var name=value]`. */
  declare: ((now, before) => fresh(now, before, (block) => command(block, "var") && block.args.some((arg) =>
    arg.name !== undefined && /^[A-Za-z_][A-Za-z0-9_]*$/u.test(arg.name) && arg.name !== "type" && arg.name !== "scope" && arg.raw !== "")).length > 0) as Check,

  /** `[set name=value]` for a variable the scene declares. */
  assign: ((now, before) => {
    const declared = variables(now);
    return fresh(now, before, (block) => command(block, "set") && block.args.some((arg: StoryArg) =>
      arg.name !== undefined && declared.includes(arg.name) && arg.raw.trim() !== "")).length > 0;
  }) as Check,

  /** `[if cond]` on a declared variable, `[else]`, `[endif]`, with something in each branch. */
  branch: ((now, before) => {
    const declared = variables(now);
    const added = new Set<StoryBlock>(fresh(now, before, (block) => command(block, "if")));
    const bare = (block: StoryBlock, text: string) => block.lines.length === 1 && block.lines[0]!.trim() === text;
    const blocks = now.model.blocks;
    return blocks.some((block, index) => {
      if (!added.has(block) || block.kind !== "command") return false;
      const condition = conditionOf(block);
      if (!condition || !conditionNames(condition).some((name) => declared.includes(name))) return false;
      // Walk to this [if]'s own [else] and [endif].
      let depth = 0;
      let elseAt = -1;
      for (let at = index + 1; at < blocks.length; at += 1) {
        const item = blocks[at]!;
        if (command(item, "if")) depth += 1;
        else if (bare(item, "[endif]")) {
          if (depth > 0) {
            depth -= 1;
            continue;
          }
          const filled = (from: number, to: number) => blocks.slice(from, to).some((inner) => inner.kind !== "blank" && inner.kind !== "comment");
          return elseAt > index && filled(index + 1, elseAt) && filled(elseAt + 1, at);
        } else if (depth === 0 && bare(item, "[else]")) elseAt = at;
      }
      return false;
    });
  }) as Check,

  saved: ((now) => ranCommand(now, "project.save")) as Check,
  palette: ((now) => happened(now, (event) => event.type === "palette")) as Check,
  comment: ((now) => ranCommand(now, "story.comment")) as Check,
  insertMenu: ((now) => ranCommand(now, "story.insert")) as Check,
  /** Ctrl+Space in a field, and the jump it was for finished with a label (an empty [jump] would break the scene). */
  browse: ((now, before) => happened(now, (event) => event.type === "browse") && checks.jump(now, before)) as Check,
  jumpDialog: ((now) => happened(now, (event) => event.type === "jumpDialog")) as Check,
  cheatsheet: ((now) => happened(now, (event) => event.type === "cheatsheet")) as Check,
  /** Preview started at a line of the practice scene. */
  playHere: ((now) => happened(now, (event) => event.type === "play" && event.at !== null && event.at.startsWith(`${now.sceneId}:`))) as Check,
};

/**
 * The problem the "fix a problem" step plants: `[set name=…]` on a variable
 * nobody declared. Fixed once the variable is declared, or the line is gone.
 */
export function fixedUndeclared(name: string): Check {
  const broken = (world: TutorialWorld) => world.model.blocks.some((block) => command(block, "set") && block.args.some((arg) => arg.name === name)) &&
    !variables(world).includes(name);
  return (now, before) => broken(before) && !broken(now);
}
