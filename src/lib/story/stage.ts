import {decodeValue} from "./args";
import {readParam} from "./edit";
import type {StoryBlock} from "./model";
import {isIdentifier} from "./parse";
import {rowsLeadingTo} from "./flat";

// What the Stage shows after a run of Story blocks, replayed in reading order
// (jumps and conditions are not followed: this is the author's linear view).
// The Story editor's stage thumbnail and the Play timeline draw this state.

export interface StageCharacter {
  alias: string;
  expression?: string;
  /** `[show alias asset=...]`: an image or .pxportrait shown instead of the expression's. */
  asset?: string;
  /** 1 left, 2 center, 3 right. */
  slot: 1 | 2 | 3;
  x?: number;
  /** y and scale left out are the character's own size (`.pxcharacter` stage), as in the Player. */
  y?: number;
  scale?: number;
  rotate?: number;
}

export interface StageImage {
  name: string;
  asset: string;
  x?: number;
  y?: number;
  zoom?: number;
  alpha?: number;
  z: number;
}

export interface StageState {
  background?: {asset: string; x?: number; y?: number; zoom?: number};
  characters: StageCharacter[];
  images: StageImage[];
  bgm?: string;
  ambience?: string;
  /** The current line, if the last text block is part of the replay. */
  /** `face` is the line's `@alias[face=...]` choice (an expression alias, or "none"). */
  dialogue?: {speaker: string | null; text: string; voice?: string; face?: string};
  /** Lines collected on the current NVL page. */
  nvl: {speaker: string | null; text: string}[] | null;
  hudVisible: boolean;
  tone?: "gray" | "sepia";
  camera: {x: number; y: number; zoom: number};
  chapter?: string;
  /** Timed things that happened in the last block, for the timeline. */
  events: string[];
}

export function emptyStage(): StageState {
  return {characters: [], images: [], nvl: null, hudVisible: true, camera: {x: 0, y: 0, zoom: 1}, events: []};
}

const slots: Record<string, 1 | 2 | 3> = {left: 1, "1": 1, center: 2, centre: 2, "2": 2, right: 3, "3": 3};

function number(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function showOptions(state: StageState, alias: string, options: {expression?: string; position?: string}) {
  const existing = state.characters.find((character) => character.alias === alias);
  const slot = options.position ? slots[options.position.toLowerCase()] : undefined;
  if (existing) {
    if (options.expression) existing.expression = options.expression;
    if (slot) existing.slot = slot;
  } else state.characters.push({alias, expression: options.expression, slot: slot ?? 2});
}

/** Applies one block to `state` (mutating it). */
export function applyBlock(state: StageState, block: StoryBlock, activeSpeaker: {current: string | null}) {
  state.events = [];
  switch (block.kind) {
    case "blank":
      activeSpeaker.current = null;
      return;
    case "speaker":
      activeSpeaker.current = block.speaker;
      if (block.texts.length > 0) say(state, block.speaker, block.texts[block.texts.length - 1]!);
      return;
    case "dialogue": {
      activeSpeaker.current = null;
      const options = block.options ?? [];
      const expression = options.find((arg) => !arg.name && !slots[arg.raw.toLowerCase()])?.raw;
      const position = options.find((arg) => !arg.name && slots[arg.raw.toLowerCase()])?.raw;
      // Like [show]: the line's expression or position brings the character on stage if it is not there yet
      // (by alias; a display name only reaches a character already shown under it).
      const onStage = state.characters.some((character) => character.alias === block.speaker);
      if ((expression || position) && (onStage || isIdentifier(block.speaker))) {
        showOptions(state, block.speaker, {expression: expression && decodeValue(expression), position});
        const character = state.characters.find((item) => item.alias === block.speaker)!;
        if (expression) character.asset = undefined;
        if (position) character.x = character.y = character.scale = character.rotate = undefined;
      }
      const voice = options.find((arg) => arg.name === "voice")?.raw;
      const face = options.find((arg) => arg.name === "face")?.raw;
      say(state, block.speaker, block.text, voice ? decodeValue(voice) : undefined);
      if (face && state.dialogue) state.dialogue.face = decodeValue(face);
      return;
    }
    case "narration":
      say(state, activeSpeaker.current, block.text);
      return;
    case "choiceHead":
    case "option":
    case "choiceEnd":
      activeSpeaker.current = null;
      return;
    case "command":
      break;
    default:
      return;
  }
  const name = block.name;
  const read = (param: string) => readParam(block, param);
  switch (name) {
    case "bg": {
      const asset = read("asset");
      if (!asset) break;
      const same = state.background?.asset === asset;
      state.background = {
        asset,
        x: number(read("x")) ?? (same ? state.background?.x : undefined),
        y: number(read("y")) ?? (same ? state.background?.y : undefined),
        zoom: number(read("zoom")) ?? (same ? state.background?.zoom : undefined),
      };
      state.events.push("bg");
      break;
    }
    case "show": {
      const alias = read("character");
      if (!alias) break;
      showOptions(state, alias, {expression: read("expression"), position: read("position")});
      const character = state.characters.find((item) => item.alias === alias)!;
      const asset = read("asset") ?? block.args.find((arg) => arg.name === "sprite")?.raw;
      if (asset) character.asset = decodeValue(asset);
      else if (read("expression")) character.asset = undefined;
      if (read("position")) {
        character.x = number(read("x"));
        character.y = number(read("y"));
        character.scale = number(read("scale"));
        character.rotate = number(read("rotate"));
      } else {
        character.x = number(read("x")) ?? character.x;
        character.y = number(read("y")) ?? character.y;
        character.scale = number(read("scale")) ?? character.scale;
        character.rotate = number(read("rotate")) ?? character.rotate;
      }
      state.events.push("show");
      break;
    }
    case "face": {
      const alias = read("character");
      const face = read("face");
      const character = state.characters.find((item) => item.alias === alias);
      if (character && face) character.expression = face;
      break;
    }
    case "move": {
      const character = state.characters.find((item) => item.alias === read("character"));
      if (!character) break;
      const position = read("position");
      if (position && slots[position.toLowerCase()]) character.slot = slots[position.toLowerCase()]!;
      character.x = number(read("x")) ?? character.x;
      character.y = number(read("y")) ?? character.y;
      character.scale = number(read("scale")) ?? character.scale;
      character.rotate = number(read("rotate")) ?? character.rotate;
      state.events.push("move");
      break;
    }
    case "hide": {
      const image = block.args.find((arg) => arg.name === "image");
      if (image) {
        const layer = decodeValue(image.raw);
        state.images = layer === "all" ? [] : state.images.filter((item) => item.name !== layer);
        break;
      }
      const alias = read("character");
      state.characters = alias === "all" ? [] : state.characters.filter((character) => character.alias !== alias);
      break;
    }
    case "image": {
      const layer = read("name");
      const asset = read("asset");
      if (!layer || !asset) break;
      state.images = state.images.filter((item) => item.name !== layer);
      state.images.push({
        name: layer, asset, x: number(read("x")), y: number(read("y")), zoom: number(read("zoom")),
        alpha: number(read("alpha")), z: number(read("z")) ?? 0,
      });
      state.images.sort((a, b) => a.z - b.z);
      break;
    }
    case "image.hide": {
      const layer = read("name");
      state.images = layer === "all" ? [] : state.images.filter((item) => item.name !== layer);
      break;
    }
    case "bgm":
      state.bgm = read("asset");
      break;
    case "bgm.stop":
      state.bgm = undefined;
      break;
    case "ambience":
      state.ambience = read("asset");
      break;
    case "ambience.stop":
      state.ambience = undefined;
      break;
    case "nvl":
      state.nvl = [];
      state.dialogue = undefined;
      break;
    case "nvl.clear":
      if (state.nvl) state.nvl = [];
      break;
    case "adv":
      state.nvl = null;
      break;
    case "hud":
      state.hudVisible = read("visible") !== "false";
      break;
    case "tone": {
      const mode = read("mode");
      state.tone = mode === "gray" || mode === "sepia" ? mode : undefined;
      break;
    }
    case "camera":
      state.camera = {
        x: number(read("x")) ?? state.camera.x,
        y: number(read("y")) ?? state.camera.y,
        zoom: number(read("zoom")) ?? state.camera.zoom,
      };
      break;
    case "chapter":
      state.chapter = read("title");
      break;
    default:
      if (["shake", "flash", "transition", "se", "voice", "wait", "act", "motion", "video"].includes(name)) state.events.push(name);
      break;
  }
}

function say(state: StageState, speaker: string | null, text: string, voice?: string) {
  // `[extend]`: the line goes on in the message on screen, with its speaker (an ordinary line when none is shown).
  const extend = /^\[extend\]/u.test(text);
  if (extend) text = text.slice("[extend]".length);
  if (state.nvl) {
    const last = state.nvl[state.nvl.length - 1];
    if (extend && last) last.text += text;
    else state.nvl.push({speaker, text});
    return;
  }
  if (extend && state.dialogue) {
    state.dialogue = {...state.dialogue, text: state.dialogue.text + text, ...(voice ? {voice} : {})};
    state.hudVisible = true;
    return;
  }
  state.dialogue = {speaker, text, voice};
  state.hudVisible = true;
}

/** The stage after `blocks[0..=upTo]`, along the way the story runs there (another option's branch is not on it). */
export function simulateStage(blocks: readonly StoryBlock[], upTo: number): StageState {
  const state = emptyStage();
  const speaker = {current: null as string | null};
  if (upTo < 0) return state;
  const last = Math.min(upTo, blocks.length - 1);
  for (const index of rowsLeadingTo(blocks, last)) applyBlock(state, blocks[index]!, speaker);
  if (blocks[last]) applyBlock(state, blocks[last]!, speaker);
  return state;
}

/** Every intermediate stage, for scrubbing a timeline without replaying each time. */
export function simulateAll(blocks: readonly StoryBlock[]): StageState[] {
  const state = emptyStage();
  const speaker = {current: null as string | null};
  return blocks.map((block) => {
    applyBlock(state, block, speaker);
    return structuredClone(state);
  });
}
