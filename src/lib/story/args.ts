import {decodeStoryArgValue, encodeStoryArgValue, formatStoryArgs, storyArgs, tokenizeStoryCommand} from "./sdk/story-syntax.js";
import type {StoryArg} from "./model.ts";

// Command arguments, split exactly as the Authoring SDK splits them (its Story
// syntax, src/lib/story/sdk/): by ASCII whitespace outside quotes, `[...]`
// and `{...}`.

export function tokenize(value: string): {tokens: string[]; error?: string} {
  const result = tokenizeStoryCommand(value);
  const tokens = result.tokens.map((token) => token.raw);
  return result.error === undefined ? {tokens} : {tokens, error: result.error};
}

export function parseArgs(tokens: readonly string[], named = true): StoryArg[] {
  return storyArgs(tokens.map((raw) => ({raw})), named);
}

/** The value an argument means: quotes removed and escapes resolved. */
export const decodeValue = decodeStoryArgValue;

/** Writes a value so it reads back as one argument. */
export const encodeValue = encodeStoryArgValue;

export const formatArgs = formatStoryArgs;

export function findNamed(args: readonly StoryArg[], name: string): StoryArg | undefined {
  return args.find((arg) => arg.name === name);
}

export function positionals(args: readonly StoryArg[]): StoryArg[] {
  return args.filter((arg) => arg.name === undefined);
}
