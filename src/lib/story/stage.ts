import {decodeValue} from "./args.ts";
import {readParam} from "./edit.ts";
import type {StoryBlock} from "./model.ts";
import {isIdentifier} from "./parse.ts";
import {rowsLeadingTo} from "./flat.ts";
import {commandSpec} from "./catalog.ts";
import {expandCall} from "./macros.ts";
import {isPositionWord, positionFraction, positionName, transitionHolds, type StagePosition} from "./staging.ts";
import {arrangeStoryStage} from "./sdk/story-stage-placement.js";
import {cameraAfterMove, depthValue, isCameraMove, type CameraState} from "./camera-depth.ts";

// What the Stage shows after a run of Story blocks, replayed in reading order
// (jumps and conditions are not followed: this is the author's linear view).
// The Story editor's stage thumbnail and the Play timeline draw this state.

export interface StageCharacter {
  alias: string;
  expression?: string;
  /** `[show alias asset=...]`: an image or .pxportrait shown instead of the expression's. */
  asset?: string;
  /** The named position it was given; undefined: arranged with the others (with arrangement off, the centre). */
  position?: StagePosition;
  /**
   * Where its anchor point stands, as a fraction of the stage width (the
   * Player's target x): its position's fraction, or its share of the
   * arranged stage. Offstage positions depend on the picture's width:
   * `offstage` says which side, and `at` is 0 or 1.
   */
  at: number;
  offstage?: "left" | "right";
  /** The order it came on stage (the Player's node order), for arranging. */
  order: number;
  /** In front of characters with a lower z (−99 to 99). */
  z?: number;
  /** Mirrored to face the other way. */
  flip?: boolean;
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
  /** `[arrange off]` turned automatic arrangement off (it holds across scenes, as in the Player). */
  arrange: boolean;
  /** The order the next character to come on stage gets. */
  nextOrder: number;
  /** The scene's `[transition.default]` style, what a later `[bg]` without one uses. */
  defaultTransition?: string;
  /** The last change holds the story with a whole-screen transition (not a dissolve): its style. */
  holding?: string;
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
  /** Automatic direction as [direction] lines set it (effectiveDirection adds the project's). */
  direction: StageDirection;
  /** Who spoke last, whom automatic direction focuses (as written: an alias or a name); null after narration. */
  focus: string | null;
  /** What [particles], [tone], [mask], [letterbox], [curtain] and [caption] put on the stage. */
  dressing: StageDressing;
  /**
   * Where the camera ends up at this line: a shot's values, or where a named
   * move leaves it (lib/story/camera-depth.ts). Roll, focus, blur and sway
   * (engine 3072e160) are left out at rest.
   */
  camera: {x: number; y: number; zoom: number} & Partial<Omit<CameraState, "x" | "y" | "zoom">>;
  /** [depth]: how far each target stands from the camera, as written (`bg`, an alias, a layer); 0 is left out. */
  depths?: Record<string, number>;
  chapter?: string;
  /** Timed things that happened in the last block, for the timeline. */
  events: string[];
}

/**
 * [direction]'s parts as the Story set them: left out, the project's
 * (`player.direction`, effectiveDirection); [direction off] turns all three off,
 * [direction on] returns to the project's, a part on its own sets that part.
 */
export interface StageDirection {
  focus?: boolean;
  camera?: boolean;
  motion?: boolean;
}

/** What automatic direction does at a line: the Story's parts over the project's (player.direction: true, false or {part: false}). */
export function effectiveDirection(direction: StageDirection, project: unknown): Required<StageDirection> {
  const base = project === false ? {focus: false, camera: false, motion: false}
    : project !== null && typeof project === "object"
      ? {focus: (project as Record<string, unknown>).focus !== false, camera: (project as Record<string, unknown>).camera !== false, motion: (project as Record<string, unknown>).motion !== false}
      : {focus: true, camera: true, motion: true};
  return {focus: direction.focus ?? base.focus, camera: direction.camera ?? base.camera, motion: direction.motion ?? base.motion};
}

export interface StageParticles {
  kind: string;
  /** The field's density: 0.5 light, 1 normal, 1.8 heavy (SDK storyParticleAmounts). */
  amount: number;
  /** -3 (to the left) to 3. */
  wind: number;
}

export interface StageDressing {
  tone?: {look?: string; color?: string; amount: number};
  particles: {front?: StageParticles; back?: StageParticles};
  mask?: {kind?: string; image?: string; amount: number};
  letterbox?: {size: number; color: string};
  curtain?: {color: string};
  /** A place card leaves by itself after its time; it is shown on the line that writes it and the lines after it until then. */
  caption?: {text: string; style: "place" | "subtitle"; at?: string; lines: number};
}

export function emptyStage(): StageState {
  return {
    characters: [], images: [], nvl: null, hudVisible: true, camera: {x: 0, y: 0, zoom: 1}, events: [], arrange: true, nextOrder: 1,
    direction: {}, focus: null, dressing: {particles: {}},
  };
}

/** Places a character at a named position (the anchor's fraction, or offstage). */
function placeAt(character: StageCharacter, position: StagePosition | undefined) {
  character.position = position;
  character.offstage = position === "offstage-left" ? "left" : position === "offstage-right" ? "right" : undefined;
  if (position !== undefined) character.at = positionFraction(position) ?? (character.offstage === "left" ? 0 : 1);
}

/**
 * Where the Player puts the arranged characters (no named position), by the
 * Authoring SDK's arrangeStoryStage (StagePlacement.cpp) on a stage one wide:
 * they share it evenly in the order they came on. With arrangement off a
 * newcomer stands at the centre and nobody moves for others.
 */
export function arrange(state: StageState, entering?: string) {
  const placed = arrangeStoryStage(1, state.characters.map((item) => ({
    id: item.alias, order: item.order, x: item.at, ...(item.position === undefined ? {} : {position: item.position}),
  })), {autoArrange: state.arrange, ...(entering === undefined ? {} : {entering})});
  placed.forEach((placement, index) => {
    const character = state.characters[index]!;
    if (character.position === undefined) character.at = placement.targetX;
  });
}

/** Where everyone stands if `alias` left the arranged characters (the ghosts while dragging it). */
export function arrangedWithout(state: StageState, alias: string): Map<string, number> {
  const copy: StageState = {...state, characters: state.characters.map((item) => ({...item}))};
  const moved = copy.characters.find((item) => item.alias === alias);
  if (moved) moved.position = "center";
  arrange(copy);
  return new Map(copy.characters.filter((item) => item.alias !== alias).map((item) => [item.alias, item.at]));
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** A 0–1 amount, or undefined when it is not one. */
function unit(value: string | undefined): number | undefined {
  const parsed = number(value);
  return parsed === undefined ? undefined : clamp(parsed, 0, 1);
}

/** [particles amount=] as the Player multiplies the field (SDK storyParticleAmounts). */
const particleAmounts: Record<string, number> = {light: 0.5, normal: 1, heavy: 1.8};

/** The camera with every part (the sketch's state leaves the resting ones out). */
function fullCamera(camera: StageState["camera"]): CameraState {
  return {x: camera.x, y: camera.y, zoom: camera.zoom, rotation: camera.rotation ?? 0, focus: camera.focus ?? 0, blur: camera.blur ?? 0, sway: camera.sway ?? 0};
}

/** A target's depth as [depth] set it: by what was written, or the character it names. */
export function depthOf(state: Pick<StageState, "depths" | "characters">, target: string): number {
  const depths = state.depths ?? {};
  if (Object.hasOwn(depths, target)) return depths[target]!;
  if (target === "particles" && Object.hasOwn(depths, "particles-front")) return depths["particles-front"]!;
  return 0;
}

/** The stage size of the simulation running now (simulateStage's `size`): camera moves are in its pixels. */
let stageSize = {width: 1920, height: 1080};

/** What a named move needs to know of the stage: its size, the characters' rough middles. */
function moveContext(state: StageState) {
  const {width, height} = stageSize;
  return {
    width, height,
    depthOf: (who: string) => depthOf(state, who),
    centreOf: (who: string) => {
      if (who === "bg") return {x: width / 2, y: height / 2};
      const character = state.characters.find((item) => item.alias === who);
      return character ? {x: width * character.at + (character.x ?? 0), y: height * 0.55 - (character.y ?? 0)} : undefined;
    },
  };
}

function number(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** [show]: a newcomer comes on (arranged without a position); a visible character keeps its place unless one is given. */
function showOptions(state: StageState, alias: string, options: {expression?: string; position?: string}) {
  const existing = state.characters.find((character) => character.alias === alias);
  const position = positionName(options.position);
  if (existing) {
    if (options.expression) existing.expression = options.expression;
    if (position) placeAt(existing, position);
    arrange(state);
    return;
  }
  const character: StageCharacter = {alias, expression: options.expression, at: 0.5, order: state.nextOrder++};
  placeAt(character, position);
  state.characters.push(character);
  arrange(state, alias);
}

/** How deep the macro calls being played are (a macro may call macros; 16 as the SDK). */
let macroDepth = 0;

/** Applies one block to `state` (mutating it). */
export function applyBlock(state: StageState, block: StoryBlock, activeSpeaker: {current: string | null}) {
  state.events = [];
  switch (block.kind) {
    case "blank":
      activeSpeaker.current = null;
      return;
    case "speaker":
      activeSpeaker.current = block.speaker;
      if (block.texts.length > 0) {
        state.focus = block.speaker;
        say(state, block.speaker, block.texts[block.texts.length - 1]!);
      }
      return;
    case "dialogue": {
      activeSpeaker.current = null;
      const options = block.options ?? [];
      const expression = options.find((arg) => !arg.name && !isPositionWord(arg.raw))?.raw;
      const position = options.find((arg) => !arg.name && isPositionWord(arg.raw))?.raw;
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
      // `@name[direction=off]`: this line leaves the focus where it is.
      if (options.find((arg) => arg.name === "direction")?.raw !== "off") state.focus = block.speaker;
      say(state, block.speaker, block.text, voice ? decodeValue(voice) : undefined);
      if (face && state.dialogue) state.dialogue.face = decodeValue(face);
      return;
    }
    case "narration":
      // Narration lights everyone; a line in a speaker's block is theirs.
      state.focus = activeSpeaker.current;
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
  state.holding = undefined;
  // A whole-screen transition on the change holds the story (a dissolve does not).
  if (name === "bg" || name === "show" || name === "hide" || name === "face") {
    const style = read("transition") ?? (name === "bg" ? state.defaultTransition : undefined);
    if (transitionHolds(style)) state.holding = style;
  }
  switch (name) {
    case "transition.default":
      state.defaultTransition = read("style");
      break;
    case "arrange":
      state.arrange = read("mode") !== "off";
      if (state.arrange) arrange(state);
      break;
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
      const z = number(read("z"));
      if (z !== undefined) character.z = Math.max(-99, Math.min(99, Math.round(z)));
      if (read("flip") !== undefined) character.flip = read("flip") === "true";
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
      const position = positionName(read("position"));
      if (position) {
        placeAt(character, position);
        // Stage::MoveCharacter: leaving (or joining) the arranged ones moves the others.
        arrange(state);
      }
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
      // The others close up while it fades where it stood.
      if (alias !== "all") arrange(state);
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
    case "direction": {
      // As the VM: off is none of it, on the project's; a part written sets that part.
      const mode = read("mode");
      const next: StageDirection = mode === "off" ? {focus: false, camera: false, motion: false} : mode === "on" ? {} : {...state.direction};
      for (const part of ["focus", "camera", "motion"] as const) {
        const value = read(part);
        if (value === "on" || value === "off") next[part] = value === "on";
      }
      state.direction = next;
      break;
    }
    case "tone": {
      const mode = read("mode");
      const color = read("color");
      const amount = unit(read("amount")) ?? 1;
      state.dressing.tone = mode === "none" || (mode === undefined && color === undefined) ? undefined
        : {...(mode !== undefined ? {look: mode} : {color: color!.replace(/^#/u, "")}), amount};
      state.events.push(name);
      break;
    }
    case "particles": {
      const kind = read("kind");
      const layer = read("layer") === "back" ? "back" : "front";
      if (!kind) break;
      state.dressing.particles = {...state.dressing.particles};
      // [particles none] without a layer clears both (Stage::ClearWeather).
      if (kind === "none" && read("layer") === undefined) state.dressing.particles = {};
      else if (kind === "none") delete state.dressing.particles[layer];
      else state.dressing.particles[layer] = {kind, amount: particleAmounts[read("amount") ?? "normal"] ?? 1, wind: clamp(number(read("wind")) ?? 0, -3, 3)};
      state.events.push(name);
      break;
    }
    case "mask": {
      const kind = read("kind");
      const image = read("image");
      const amount = unit(read("amount")) ?? 1;
      state.dressing.mask = kind === "none" || (kind === undefined && image === undefined) ? undefined
        : kind !== undefined ? {kind, amount} : {image: image!, amount};
      state.events.push(name);
      break;
    }
    case "letterbox":
      state.dressing.letterbox = read("mode") === "on"
        ? {size: clamp(number(read("size")) ?? 0.12, 0, 0.4), color: (read("color") ?? "000000").replace(/^#/u, "")} : undefined;
      state.events.push(name);
      break;
    case "curtain":
      state.dressing.curtain = read("mode") === "on" ? {color: (read("color") ?? "000000").replace(/^#/u, "")} : undefined;
      state.events.push(name);
      break;
    case "caption": {
      const text = read("text");
      if (text === undefined) break;
      state.dressing.caption = text === "none" ? undefined
        : {text, style: read("style") === "subtitle" ? "subtitle" : "place", ...(read("at") ? {at: read("at")} : {}), lines: 0};
      state.events.push(name);
      break;
    }
    case "camera": {
      const move = read("move");
      if (isCameraMove(move)) {
        state.camera = cameraAfterMove(fullCamera(state.camera), move, read("target") ?? read("image"), number(read("amount")) ?? 1, moveContext(state));
        state.events.push("camera");
        break;
      }
      const focus = read("focus");
      const focusDepth = focus === undefined ? undefined : depthValue(focus) ?? depthOf(state, focus);
      state.camera = {
        ...state.camera,
        x: number(read("x")) ?? state.camera.x,
        y: number(read("y")) ?? state.camera.y,
        zoom: number(read("zoom")) ?? state.camera.zoom,
        ...(read("rotate") !== undefined ? {rotation: number(read("rotate")) ?? state.camera.rotation} : {}),
        ...(focusDepth !== undefined ? {focus: focusDepth} : {}),
        ...(read("blur") !== undefined ? {blur: number(read("blur")) ?? state.camera.blur} : {}),
        ...(read("sway") !== undefined ? {sway: number(read("sway")) ?? state.camera.sway} : {}),
      };
      break;
    }
    case "depth": {
      const target = read("target") ?? read("image");
      const value = depthValue(read("value"));
      if (target === undefined || value === undefined) break;
      const depths = {...state.depths};
      if (value === 0) delete depths[target];
      else depths[target] = value;
      state.depths = depths;
      state.events.push("depth");
      break;
    }
    case "chapter":
      state.chapter = read("title");
      // The Player shows the title on its notice plate as the line runs (the stage's stock HUD draws it).
      state.events.push("chapter");
      break;
    case "transition": {
      // [transition] waits for itself (any style but none) unless wait=false.
      const style = read("style") ?? "dissolve";
      if (read("wait") !== "false" && style !== "none") state.holding = read("effect") !== undefined ? "effect" : style;
      state.events.push(name);
      break;
    }
    default: {
      // An author-defined command plays its lines (the Player expands it the same way).
      const expanded = macroDepth < 16 ? expandCall(block, commandSpec(name)) : null;
      if (expanded) {
        macroDepth += 1;
        try {
          const events: string[] = [];
          let holding: string | undefined;
          for (const inner of expanded) {
            applyBlock(state, inner, activeSpeaker);
            events.push(...state.events);
            holding ??= state.holding;
          }
          state.events = events;
          state.holding = holding;
        } finally {
          macroDepth -= 1;
        }
        break;
      }
      if (["shake", "flash", "se", "voice", "wait", "act", "motion", "video"].includes(name)) state.events.push(name);
      break;
    }
  }
}

function say(state: StageState, speaker: string | null, text: string, voice?: string) {
  // A place card leaves by itself (4 s): it is drawn on its line and the next one, a subtitle until the next caption.
  const caption = state.dressing.caption;
  if (caption?.style === "place" && (caption.lines += 1) > 1) state.dressing.caption = undefined;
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
export function simulateStage(blocks: readonly StoryBlock[], upTo: number, size: {width: number; height: number} = {width: 1920, height: 1080}): StageState {
  stageSize = size;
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
