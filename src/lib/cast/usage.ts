import {decodeValue, encodeValue} from "@/lib/story/args";
import {commandSpecs} from "@/lib/story/catalog";
import {readParam, writeParam} from "@/lib/story/edit";
import type {CommandBlock, StoryArg, StoryBlock} from "@/lib/story/model";
import {serializeStory, withChanges} from "@/lib/story/parse";
import {storyFacts} from "@/lib/story/analyze";
import type {CharacterInfo} from "@/lib/project/types";

// Where characters and their expressions appear in Story: who speaks which
// line, every [show]/[face]/[move]/[hide]/[act], and `@alias[expr]` /
// `@alias[face=...]` options. Also rewrites those references on a rename.

export type UsageKind = "speak" | "show" | "face" | "windowFace" | "hide" | "move" | "act" | "other";

export interface UsageRef {
  path: string;
  sceneId: string;
  line: number;
  kind: UsageKind;
  /** The expression key as written, when the reference names one. */
  expression?: string;
  /** A short preview of the line. */
  text: string;
}

export interface CharacterUsage {
  /** Lines spoken (dialogue and narration under the speaker). */
  lines: number;
  refs: UsageRef[];
  /** Expression key -> number of references. */
  expressions: Map<string, number>;
  scenes: Map<string, number>;
}

const positionWords = new Set(["left", "center", "centre", "right", "1", "2", "3"]);
const characterCommands = new Set(commandSpecs
  .filter((spec) => spec.params.some((param) => param.kind.type === "character"))
  .map((spec) => spec.name));

function unquote(speaker: string): string {
  return speaker.startsWith("\"") && speaker.endsWith("\"") ? (() => {
    try {
      return JSON.parse(speaker) as string;
    } catch {
      return speaker.slice(1, -1);
    }
  })() : speaker;
}

/** Maps every name Story may use for a character (aliases, display name) to its file. */
export function speakerIndex(characters: readonly CharacterInfo[]): Map<string, string> {
  const index = new Map<string, string>();
  for (const character of characters) {
    index.set(character.displayName, character.path);
    for (const alias of character.doc?.aliases ?? [character.alias]) index.set(alias, character.path);
  }
  for (const character of characters) for (const alias of character.doc?.aliases ?? [character.alias]) index.set(alias, character.path);
  return index;
}

function dialogueExpression(options: readonly StoryArg[] | null): string | undefined {
  const value = options?.find((arg) => !arg.name && !positionWords.has(arg.raw.toLowerCase()) && !arg.raw.includes("="))?.raw;
  return value ? decodeValue(value) : undefined;
}

function windowFace(options: readonly StoryArg[] | null): string | undefined {
  const value = options?.find((arg) => arg.name === "face")?.raw;
  return value ? decodeValue(value) : undefined;
}

function preview(block: StoryBlock): string {
  const line = block.lines.find((item) => item.trim().length > 0) ?? "";
  return line.trim().slice(0, 140);
}

export function emptyUsage(): CharacterUsage {
  return {lines: 0, refs: [], expressions: new Map(), scenes: new Map()};
}

/** Usage of every character across `stories`, keyed by character file path. */
export function scanUsage(stories: readonly {path: string; sceneId: string; text: string | null}[], characters: readonly CharacterInfo[]): Map<string, CharacterUsage> {
  const names = speakerIndex(characters);
  const result = new Map<string, CharacterUsage>();
  for (const character of characters) result.set(character.path, emptyUsage());
  for (const story of stories) {
    if (story.text === null) continue;
    const {model, facts} = storyFacts(story.path, story.text);
    const add = (who: string | undefined, ref: Omit<UsageRef, "path" | "sceneId">, spoken = 0) => {
      if (!who) return;
      const path = names.get(unquote(who));
      if (!path) return;
      const usage = result.get(path)!;
      usage.refs.push({...ref, path: story.path, sceneId: story.sceneId});
      usage.lines += spoken;
      if (spoken > 0) usage.scenes.set(story.sceneId, (usage.scenes.get(story.sceneId) ?? 0) + spoken);
      if (ref.expression) usage.expressions.set(ref.expression, (usage.expressions.get(ref.expression) ?? 0) + 1);
    };
    for (const block of model.blocks) {
      const line = facts.lineOf.get(block.id) ?? 1;
      switch (block.kind) {
        case "speaker":
          add(block.speaker, {line, kind: "speak", text: block.texts[0]?.slice(0, 140) ?? preview(block)}, block.texts.length);
          break;
        case "dialogue": {
          add(block.speaker, {line, kind: "speak", text: block.text.slice(0, 140), expression: dialogueExpression(block.options)}, 1);
          const face = windowFace(block.options);
          if (face && face !== "none") add(block.speaker, {line, kind: "windowFace", text: block.text.slice(0, 140), expression: face});
          break;
        }
        case "narration": {
          const speaker = facts.speakerOf.get(block.id);
          if (speaker) {
            const path = names.get(unquote(speaker));
            if (path) result.get(path)!.lines += 1;
          }
          break;
        }
        case "command": {
          if (!characterCommands.has(block.name)) break;
          const who = readParam(block, "character");
          if (!who || who === "all") break;
          const kind: UsageKind = block.name === "show" ? "show" : block.name === "face" ? "face" : block.name === "hide" ? "hide"
            : block.name === "move" ? "move" : block.name === "act" ? "act" : "other";
          const expression = block.name === "show" ? readParam(block, "expression") : block.name === "face" ? readParam(block, "face") : undefined;
          add(who, {line, kind, expression, text: preview(block)});
          break;
        }
        default:
          break;
      }
    }
  }
  return result;
}

// Renames --------------------------------------------------------------------

export type Rename =
  | {kind: "character"; from: string; to: string}
  | {kind: "expression"; names: readonly string[]; from: string; to: string};

function renameSpeaker(speaker: string, rename: Rename & {kind: "character"}): string | undefined {
  return speaker === rename.from ? rename.to : undefined;
}

function renameOptions(options: StoryArg[] | null, rename: Rename & {kind: "expression"}): StoryArg[] | null {
  if (!options) return options;
  let changed = false;
  const next = options.map((arg) => {
    if (!arg.name && !positionWords.has(arg.raw.toLowerCase()) && decodeValue(arg.raw) === rename.from) {
      changed = true;
      return {...arg, raw: encodeValue(rename.to)};
    }
    if (arg.name === "face" && decodeValue(arg.raw) === rename.from) {
      changed = true;
      return {...arg, raw: encodeValue(rename.to)};
    }
    return arg;
  });
  return changed ? next : options;
}

/** Applies a rename to one Story text; returns the new text and how many places changed. */
export function renameInStory(path: string, text: string, rename: Rename): {text: string; count: number} {
  const {model} = storyFacts(path, text);
  let count = 0;
  const blocks = model.blocks.map((block): StoryBlock => {
    if (block.kind === "speaker" || block.kind === "dialogue") {
      if (rename.kind === "character") {
        const next = renameSpeaker(block.speaker, rename);
        if (next) {
          count += 1;
          return withChanges(block, {speaker: next});
        }
        return block;
      }
      if (block.kind === "dialogue" && rename.names.includes(unquote(block.speaker))) {
        const options = renameOptions(block.options, rename);
        if (options !== block.options) {
          count += 1;
          return withChanges(block, {options});
        }
      }
      return block;
    }
    if (block.kind !== "command" || !characterCommands.has(block.name)) return block;
    const who = readParam(block, "character");
    if (rename.kind === "character") {
      if (who !== rename.from) return block;
      count += 1;
      return withChanges<CommandBlock>(block, {args: writeParam(block, "character", rename.to)});
    }
    if (!who || !rename.names.includes(who)) return block;
    const param = block.name === "show" ? "expression" : block.name === "face" ? "face" : undefined;
    if (!param || readParam(block, param) !== rename.from) return block;
    count += 1;
    return withChanges<CommandBlock>(block, {args: writeParam(block, param, rename.to)});
  });
  if (count === 0) return {text, count};
  return {text: serializeStory({...model, blocks}), count};
}

export function countRenames(stories: readonly {path: string; text: string | null}[], rename: Rename): number {
  let total = 0;
  for (const story of stories) if (story.text !== null) total += renameInStory(story.path, story.text, rename).count;
  return total;
}
