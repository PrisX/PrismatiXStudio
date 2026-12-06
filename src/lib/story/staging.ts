import {
  isStoryTransitionStyle, storyBuiltinRules, storyCharacterPositions, storyDurationMs, storyPositionFractions,
  storyPositionSuggestion, storyTransitionStyles, type StoryCharacterPosition,
} from "./sdk/story-staging.js";
import {storyMusicTracks, isStoryMusicProblem} from "./sdk/story-music.js";
import type {StoryArg} from "./model.ts";

// Staging the way the engine does it: named positions, the transition styles
// and what each takes, and music tracks joined by `then`. The names come from
// the Authoring SDK's browser-safe staging modules (src/lib/story/sdk/); where
// the Player puts characters is the SDK's arrangeStoryStage (stage.ts). No
// React: node tests run it.

export {storyBuiltinRules as builtinRuleNames, storyTransitionStyles as transitionStyles};
export type StagePosition = StoryCharacterPosition;

/** The nine positions, left to right, the two offstage ones last. */
export const stagePositionNames: readonly StagePosition[] = storyCharacterPositions;
/** The seven positions on the stage itself. */
export const onStagePositions = stagePositionNames.filter((position) => !position.startsWith("offstage")) as Exclude<StagePosition, "offstage-left" | "offstage-right">[];

/** The position a word names, as the engine reads it (only the nine names), or undefined. */
export function positionName(word: string | undefined): StagePosition | undefined {
  if (word === undefined) return undefined;
  const key = word.trim().toLowerCase();
  return (stagePositionNames as readonly string[]).includes(key) ? key as StagePosition : undefined;
}

/** A word that means a position, including the spellings the engine answers with "did you mean" (`centre`, `1`). */
export function isPositionWord(word: string): boolean {
  return storyPositionSuggestion(word) !== undefined;
}

/** The fraction of the stage width a named position stands at; undefined offstage (it depends on the picture's width). */
export function positionFraction(position: string | undefined): number | undefined {
  const name = positionName(position);
  return name !== undefined && name in storyPositionFractions ? storyPositionFractions[name as keyof typeof storyPositionFractions] : undefined;
}

/** The named position nearest a fraction of the stage width (dragging snaps to it). */
export function nearestPosition(fraction: number, includeOffstage = false): StagePosition {
  if (includeOffstage && fraction < 0) return "offstage-left";
  if (includeOffstage && fraction > 1) return "offstage-right";
  let best: StagePosition = "center";
  let distance = Infinity;
  for (const position of onStagePositions) {
    const away = Math.abs(positionFraction(position)! - fraction);
    if (away < distance) {
      best = position;
      distance = away;
    }
  }
  return best;
}

// Transitions --------------------------------------------------------------------------------

export type TransitionFamily = "dissolve" | "fade" | "slide" | "push" | "wipe-edge" | "wipe" | "pixellate" | "none" | "auto";
export type TransitionDirection = "left" | "right" | "up" | "down";

/** The family and direction of a style (`push-left` is push, left). */
export function transitionParts(style: string | undefined): {family: TransitionFamily; direction?: TransitionDirection} {
  const value = (style ?? "dissolve").toLowerCase();
  const directed = /^(slide|push|wipe)-(left|right|up|down)$/u.exec(value);
  if (directed) return {family: directed[1] === "wipe" ? "wipe-edge" : directed[1] as "slide" | "push", direction: directed[2] as TransitionDirection};
  if (value === "auto" || value === "fade" || value === "wipe" || value === "pixellate" || value === "none" || value === "dissolve") return {family: value};
  return {family: "dissolve"};
}

/** The style a family and direction write. */
export function transitionStyle(family: TransitionFamily, direction: TransitionDirection = "left"): string {
  if (family === "slide" || family === "push") return `${family}-${direction}`;
  if (family === "wipe-edge") return `wipe-${direction}`;
  return family;
}

/** The families an author picks from, in the order the picker shows them. */
export const transitionFamilies: readonly TransitionFamily[] = ["dissolve", "fade", "slide", "push", "wipe-edge", "wipe", "pixellate", "none"];

export function isTransitionStyle(value: string | undefined): boolean {
  return isStoryTransitionStyle(value);
}

/** The arguments each style takes besides duration (SDK story-staging.ts styleArguments). */
export function transitionArguments(style: string | undefined): readonly string[] {
  const {family} = transitionParts(style);
  if (family === "fade") return ["color", "hold"];
  if (family === "wipe") return ["rule", "softness", "reverse"];
  if (family === "wipe-edge") return ["softness"];
  return [];
}

/**
 * Whether a change with this style holds the story until it ends: on [bg],
 * [show], [hide] and [face] a dissolve is the command's own fade and the
 * story goes on; every other style plays over the whole screen and waits.
 */
export function transitionHolds(style: string | undefined): boolean {
  const {family} = transitionParts(style);
  return family !== "dissolve" && family !== "none" && family !== "auto";
}

/** Milliseconds of `500ms`, `1.5s` or a bare number (milliseconds), or undefined. */
export function durationMs(value: string | undefined): number | undefined {
  return value === undefined ? undefined : storyDurationMs(value.trim());
}

// Music --------------------------------------------------------------------------------------

/** The tracks of `[bgm a then b]` as written (the positional words), or [] when they do not read as tracks. */
export function trackWords(args: readonly StoryArg[]): string[] {
  const words = args.filter((arg) => arg.name === undefined).map((arg) => arg.raw);
  const named = args.find((arg) => arg.name === "asset");
  if (named) words.unshift(named.raw);
  if (words.length === 0) return [];
  const tracks = storyMusicTracks(words, "bgm");
  return isStoryMusicProblem(tracks) ? words.filter((word) => word !== "then") : [...tracks];
}

/** The arguments with the tracks replaced: written first, joined by `then`. */
export function withTracks(args: readonly StoryArg[], tracks: readonly string[]): StoryArg[] {
  const rest = args.filter((arg) => arg.name !== undefined && arg.name !== "asset").map((arg) => ({...arg}));
  const words: StoryArg[] = [];
  tracks.filter((track) => track.trim() !== "").forEach((track, index) => {
    if (index > 0) words.push({raw: "then"});
    words.push({raw: track});
  });
  return [...words, ...rest];
}
