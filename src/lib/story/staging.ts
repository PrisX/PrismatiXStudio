import {
  isStoryTransitionStyle, storyBuiltinRules, storyCharacterPositions, storyDurationMs, storyPositionFractions,
  storyPositionSuggestion, storyTransitionStyles, type StoryCharacterPosition,
} from "./sdk/story-staging.js";
import {storyMusicTracks, isStoryMusicProblem} from "./sdk/story-music.js";
import type {StoryArg} from "./model.ts";

// Staging the way the engine does it (engine b873de50): named positions and
// automatic arrangement (StagePlacement.cpp), the transition styles and what
// each takes, music tracks joined by `then`, and the move from the older
// spellings (`transition=false`, `vague=`, a bare `rule=`, `intro=`) to the
// current ones. The names come from the Authoring SDK's browser-safe staging
// modules (src/lib/story/sdk/); the arrangement mirrors the Player, which has
// no SDK function for it. No React: node tests run it.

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

/**
 * Where `count` arranged characters stand, as fractions of the stage width:
 * evenly, in the order they came on (Stage::Arrange: width × (i+1)/(count+1)).
 */
export function arrangedFractions(count: number): number[] {
  return Array.from({length: count}, (_, index) => (index + 1) / (count + 1));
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

// Older spellings ------------------------------------------------------------------------------

export type LegacyStaging = "transitionFlag" | "vague" | "bareRule" | "intro";

const transitionCommands = new Set(["bg", "show", "hide", "face"]);

/** Softness (0–1) for an older `vague=` (0–255): the same width of the edge. */
export function softnessOfVague(vague: string): string | undefined {
  const value = Number(vague);
  if (!Number.isFinite(value)) return undefined;
  const softness = Math.max(0, Math.min(1, value / 255));
  return String(Math.round(softness * 100) / 100);
}

/** What in a line is written the way the engine no longer reads it. */
export function legacyStaging(name: string, args: readonly StoryArg[]): LegacyStaging[] {
  const found: LegacyStaging[] = [];
  const named = (key: string) => args.find((arg) => arg.name === key)?.raw;
  const transition = named("transition");
  if (transitionCommands.has(name) && (transition === "true" || transition === "false")) found.push("transitionFlag");
  if ((name === "bg" || name === "transition") && named("vague") !== undefined) found.push("vague");
  if (named("rule") !== undefined) {
    const style = name === "transition" ? transitionStyleArg(args) : transition;
    if (style === undefined || style === "dissolve" || style === "true") found.push("bareRule");
  }
  if (name === "bgm" && named("intro") !== undefined) found.push("intro");
  return found;
}

/** The style of a [transition] line: its first positional word that is not a time. */
function transitionStyleArg(args: readonly StoryArg[]): string | undefined {
  const named = args.find((arg) => arg.name === "style")?.raw;
  if (named !== undefined) return named;
  return args.find((arg) => arg.name === undefined && durationMs(arg.raw) === undefined)?.raw;
}

/**
 * The line's arguments in the current spelling (null when nothing is old):
 * `transition=false` is `none`, `transition=true` the default; `vague=` is
 * `softness=` (0–1); a `rule=` without a wipe adds `transition=wipe` (on
 * [transition], the style `wipe`); `[bgm theme intro=opening]` is
 * `[bgm opening then theme]`.
 */
export function migrateStaging(name: string, args: readonly StoryArg[]): StoryArg[] | null {
  const issues = legacyStaging(name, args);
  if (issues.length === 0) return null;
  let next: StoryArg[] = args.map((arg) => ({...arg}));
  const at = (key: string) => next.findIndex((arg) => arg.name === key);
  if (issues.includes("transitionFlag")) {
    const index = at("transition");
    const value = next[index]!.raw;
    // `true` was the command's own fade: the default now ([face]'s was a full fade, the dissolve).
    if (value === "false") next[index] = {...next[index]!, raw: "none"};
    else if (name === "face") next[index] = {...next[index]!, raw: "dissolve"};
    else next.splice(index, 1);
  }
  if (issues.includes("vague")) {
    const index = at("vague");
    const softness = softnessOfVague(next[index]!.raw);
    if (softness !== undefined && at("softness") < 0) next[index] = {name: "softness", raw: softness};
    else next.splice(index, 1);
  }
  if (issues.includes("bareRule")) {
    if (name === "transition") {
      const style = next.findIndex((arg) => arg.name === "style" || (arg.name === undefined && durationMs(arg.raw) === undefined));
      if (style >= 0) next[style] = {...next[style]!, raw: "wipe"};
      else next.unshift({raw: "wipe"});
    } else {
      const index = at("transition");
      if (index >= 0) next[index] = {...next[index]!, raw: "wipe"};
      else {
        // Beside the rule, where an author reads them together.
        next.splice(at("rule"), 0, {name: "transition", raw: "wipe"});
      }
    }
  }
  if (issues.includes("intro")) {
    const index = at("intro");
    const intro = next[index]!.raw;
    next.splice(index, 1);
    next = withTracks(next, [intro, ...trackWords(next)]);
  }
  return next;
}
