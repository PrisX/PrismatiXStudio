import {useSyncExternalStore} from "react";
import type {OptionsFrom} from "../extensions/manifest.ts";
import type {PackDataSource, PackParameter} from "../packs/declarations.ts";
import type {StoryLabels} from "./sdk/story-labels.js";
import {Columns3, ListMinus, ListMusic, ListPlus, ListX, Pause, Play, Repeat, Repeat1, SkipBack, Table2, TableProperties} from "lucide-react";
import {Aperture, BellRing, Captions, Drama, Focus, Layers3, RectangleHorizontal, Snowflake, Theater} from "lucide-react";
import {cameraMoves} from "./camera-depth.ts";
import {Activity, AlignLeft, AppWindow, Asterisk, AudioWaveform, Blend, BookOpen, Braces, Camera, ChartGantt, CirclePlay, Clapperboard, CornerDownRight, Equal, Eraser, EyeOff, FileText, Film, Flag, Forward, GitBranch, GitBranchPlus, GitFork, GitMerge, Hourglass, Image, IterationCw, Layers, ListChecks, LockOpen, MessageSquare, Mic, Move, Music, Palette, PanelBottom, PanelBottomOpen, PersonStanding, Plus, ScrollText, SkipForward, Smile, Sparkle, Split, Square, TextCursorInput, type LucideIcon, Undo2, UserRoundMinus, UserRoundPlus, Variable, VolumeX, WandSparkles, Wind} from "lucide-react";

// What the Studio knows about each Story command: its family, its icon and a
// typed description of every argument, so each one gets the right control.
// Argument names, positions and ranges follow compileStory in the Authoring SDK.

export type CommandCategory = "text" | "stage" | "audio" | "flow" | "effect" | "system";

export type AssetCategory = "bg" | "rule" | "sprite" | "voice" | "bgm" | "se" | "ambience" | "video";

export type ParamKind =
  /** `builtins`: names the Player carries itself (the rule images of a wipe), offered before the project's files. */
  | {type: "asset"; category: AssetCategory; builtins?: readonly string[]}
  | {type: "resource"; extensions: string[]; filter?: string}
  /** `targets`: what else it may name besides a character (`bg`, `particles`…); left out with allowTargets, the window and the background. */
  | {type: "character"; allowAll?: boolean; allowTargets?: boolean; targets?: readonly string[]}
  /** How far from the camera: far, back, stage, near, or a number from -0.9 to 50 ([depth], engine 3072e160). */
  | {type: "depth"}
  /** A performance by name: the engine's stock ones and the project's `.pxperform` files ([perform]). */
  | {type: "performance"}
  | {type: "expression"}
  /** A named stage position; left out, the character is arranged with the others. */
  | {type: "position"}
  /** A transition style (the SDK lists them as an enum); `auto` crossfades only a layered face. */
  | {type: "transition"; allowAuto?: boolean}
  /** A loop point of a music file: a time (12.5s, 800ms) or a number of samples. */
  | {type: "loopPoint"}
  | {type: "label"}
  | {type: "scene"}
  | {type: "duration"; minMs?: number; maxMs?: number; presets?: number[]}
  /** `slider`: a bounded amount the inspector shows as a slider ([tone amount=], [particles wind=]). */
  | {type: "number"; min?: number; max?: number; step?: number; unit?: string; slider?: boolean}
  | {type: "integer"; min?: number; max?: number}
  | {type: "boolean"}
  /**
   * `look`: how the picker shows the values: tones and masks as small
   * swatches, particles as icons, a caption's place as a 3×3 grid.
   */
  | {type: "enum"; values: string[]; look?: "tone" | "particles" | "mask" | "place"}
  /** `rgba`: an extension's colour, written `[r,g,b,a]` (the built-in commands take `#RRGGBB`). */
  | {type: "color"; alpha?: boolean; format?: "rgba"}
  | {type: "condition"}
  /** A value or a calculation (`gold * 2`, `count(bag)`, text in quotes): a field that quotes text by itself (lib/story/value.ts). */
  | {type: "formula"}
  | {type: "variable"; varType?: "string" | "integer" | "number" | "boolean"}
  | {type: "text"; multiline?: boolean}
  | {type: "vec2"}
  | {type: "ease"}
  /** A project transition or Stage effect (.pxeffect) by name; `none` ends a Stage effect. */
  | {type: "effect"; allowNone?: boolean}
  | {type: "imageLayer"; allowAll?: boolean}
  | {type: "route"}
  | {type: "identifier"}
  /** An extension parameter with `optionsFrom`, or an official pack's item (lib/packs/declarations.ts): a dropdown Studio fills, any text allowed. */
  | {type: "options"; source: OptionsFrom | PackDataSource; siblings: string[]};

export interface ParamSpec {
  name: string;
  kind: ParamKind;
  /** Index among positional arguments when the short form writes it without a name. */
  positional?: number;
  required?: boolean;
  /** The value the engine uses when the argument is left out. */
  defaultValue?: string;
  /** Only ever written without its name: `[move kei right]`, never `position=`. */
  positionalOnly?: boolean;
  advanced?: boolean;
  /** Several values joined by this word: `[bgm opening then theme]`. */
  separator?: "then";
  /** Parameters that cannot stand with this one (`[tone]`'s look and its `color=`): writing it removes them, in the same step. */
  conflicts?: string[];
  /** An author command's field: what it is (`; name: words` above its `[macro]`). */
  description?: string;
  /** An author command's field: its label per language (`; name@en: words`); an extension parameter's `labels`. */
  labels?: StoryLabels;
  /** An extension parameter's description per editor language (manifest `descriptions`). */
  descriptions?: StoryLabels;
}

export interface CommandSpec {
  name: string;
  category: CommandCategory;
  icon: LucideIcon;
  params: ParamSpec[];
  /** Multi-line block commands: written with an end tag. */
  block?: "choice" | "macro" | "credits";
  /** Template inserted by the command palette (without brackets). */
  template?: string;
  /** Hidden from the insert menu (rare, or written by other forms). */
  hidden?: boolean;
  /** Display name, for commands the Studio has no translation for (extensions). */
  label?: string;
  description?: string;
  /** The .pxextension manifest that declares this command. */
  extension?: string;
  /** The Story file that defines this macro (a macro is called like a command). */
  macro?: string;
  /** A macro's body lines (`%param` in them), so the stage preview can play a call. */
  macroBody?: string[];
  /** A macro's 1-based line in its file. */
  macroLine?: number;
  /** A macro's documentation, as written above it (lines joined by "\n"). */
  macroDescription?: string;
  /** An author command's label per language (`; @en: words` above its `[macro]`); an extension command's `labels`. */
  labels?: StoryLabels;
  /** An extension command's description per editor language (manifest `descriptions`, engine 502af7c0). */
  descriptions?: StoryLabels;
  /** Written as `name=value` (`[set]`, `[var]`): its `name` and `value` parameters are that pair. */
  assignment?: boolean;
  /** An extension command that gives a value back (`-> name`): the variable's type (manifest `result`). */
  result?: "boolean" | "integer" | "number" | "string" | "list" | "table";
  /** An extension command a Preview does not run (manifest `preview` skip, or not preview-safe): what it would do there. */
  previewSkipped?: {effect?: string};
}

export const easeNames = [
  "linear", "inQuad", "outQuad", "inOutQuad", "inCubic", "outCubic", "inOutCubic", "inQuart", "outQuart",
  "inOutQuart", "inSine", "outSine", "inOutSine", "inExpo", "outExpo", "inOutExpo", "inBack", "outBack",
  "inOutBack", "inElastic", "outElastic", "inBounce", "outBounce", "smoothstep",
];

export const actorActions = [
  "hop", "jump", "startle", "yawn", "bow", "nod", "nods", "tremble", "shake-head", "sway", "float",
  "wiggle", "dip", "lift", "nudge-right", "nudge-left", "bob", "waver", "stop",
];

const duration = (extra: Partial<Extract<ParamKind, {type: "duration"}>> = {}): ParamKind => ({type: "duration", ...extra});
const num = (extra: Partial<Extract<ParamKind, {type: "number"}>> = {}): ParamKind => ({type: "number", ...extra});
const bool: ParamKind = {type: "boolean"};
const framing = (withAlpha: boolean): ParamSpec[] => [
  {name: "x", kind: num({unit: "px"}), advanced: true},
  {name: "y", kind: num({unit: "px"}), advanced: true},
  {name: "zoom", kind: num({min: 0.01, step: 0.05}), advanced: true},
  {name: "rotate", kind: num({unit: "°"}), advanced: true},
  {name: "anchor", kind: {type: "vec2"}, advanced: true},
  ...(withAlpha ? [{name: "alpha", kind: num({min: 0, max: 1, step: 0.05}), defaultValue: "1", advanced: true}] : []),
  {name: "ease", kind: {type: "ease"}, defaultValue: "outCubic", advanced: true},
  {name: "from-x", kind: num({unit: "px"}), advanced: true},
  {name: "from-y", kind: num({unit: "px"}), advanced: true},
  {name: "from-zoom", kind: num({min: 0.01, step: 0.05}), advanced: true},
  ...(withAlpha ? [{name: "from-alpha", kind: num({min: 0, max: 1, step: 0.05}), advanced: true}] : []),
];

/** The rule images every Player carries (SDK storyBuiltinRules). */
export const builtinRules = ["horizontal", "vertical", "diagonal", "iris", "blinds", "checker", "noise"] as const;

/**
 * How a change appears: the style (`transition=` on a command, the first
 * word of [transition]), its time, and what each style takes besides.
 */
const transitionParams = (options: {styleName?: string; allowAuto?: boolean; positional?: boolean; durationDefault?: string; styleDefault?: string; required?: boolean} = {}): ParamSpec[] => [
  {name: options.styleName ?? "transition", kind: {type: "transition", ...(options.allowAuto ? {allowAuto: true} : {})},
    defaultValue: options.styleDefault ?? "dissolve", ...(options.positional ? {positional: 0} : {}), ...(options.required ? {required: true} : {})},
  {name: "duration", kind: duration(), ...(options.positional ? {positional: 1} : {}), ...(options.durationDefault ? {defaultValue: options.durationDefault} : {})},
  {name: "color", kind: {type: "color", alpha: false}, defaultValue: "000000", advanced: true},
  {name: "hold", kind: duration(), advanced: true},
  {name: "rule", kind: {type: "asset", category: "rule", builtins: builtinRules}, advanced: true},
  {name: "softness", kind: num({min: 0, max: 1, step: 0.05}), defaultValue: "0.25", advanced: true},
  {name: "reverse", kind: bool, defaultValue: "false", advanced: true},
];

/** The dressing's names (SDK story-staging.ts storyToneLooks, storyParticleKinds, storyMaskKinds, storyCaptionPlaces). */
export const toneLooks = ["evening", "night", "sepia", "memory", "gray", "none"] as const;
export const particleKinds = ["snow", "rain", "petals", "dust", "embers"] as const;
export const maskKinds = ["vignette", "memory", "scope", "keyhole"] as const;
export const captionPlaces = ["top-left", "top", "top-right", "center", "bottom-left", "bottom", "bottom-right"] as const;

/** The commands the insert menu groups under 演出 (automatic direction and stage dressing). */
export const directionCommands: readonly string[] = ["direction", "particles", "tone", "mask", "letterbox", "curtain", "caption"];

/** Stage positions, left to right, then the two just outside the screen (SDK storyCharacterPositions). */
export const stagePositions = [
  "far-left", "left", "center-left", "center", "center-right", "right", "far-right", "offstage-left", "offstage-right",
] as const;

const loopPoints: ParamSpec[] = [
  {name: "loop-start", kind: {type: "loopPoint"}, advanced: true},
  {name: "loop-end", kind: {type: "loopPoint"}, advanced: true},
];

const audio = (category: AssetCategory, extra: ParamSpec[]): ParamSpec[] => [
  {name: "asset", kind: {type: "asset", category}, positional: 0, required: true},
  ...extra,
  {name: "volume", kind: num({min: 0, max: 100, step: 1, unit: "%"}), defaultValue: "100"},
];

export const commandSpecs: CommandSpec[] = [
  // Text --------------------------------------------------------------------
  {name: "say", category: "text", icon: MessageSquare, hidden: true, params: [
    {name: "speaker", kind: {type: "text"}, required: true},
    {name: "text", kind: {type: "text", multiline: true}, required: true},
    {name: "character", kind: {type: "character"}},
  ]},
  {name: "narrate", category: "text", icon: AlignLeft, hidden: true, params: [
    {name: "text", kind: {type: "text", multiline: true}, required: true},
  ]},
  {name: "nvl", category: "text", icon: FileText, params: []},
  {name: "nvl.clear", category: "text", icon: Eraser, params: []},
  {name: "adv", category: "text", icon: PanelBottom, params: []},
  {name: "credits", category: "text", icon: ScrollText, block: "credits", params: [
    {name: "duration", kind: duration({minMs: 1000, maxMs: 600000, presets: [30000, 60000, 90000]}), positional: 0, defaultValue: "30s"},
    {name: "skippable", kind: bool, defaultValue: "true"},
    {name: "size", kind: {type: "integer", min: 8, max: 200}, defaultValue: "32"},
    {name: "color", kind: {type: "color", alpha: true}},
    {name: "font", kind: {type: "resource", extensions: [".ttf", ".otf"]}},
  ]},

  // Stage -------------------------------------------------------------------
  {name: "bg", category: "stage", icon: Image, template: "bg ", params: [
    {name: "asset", kind: {type: "asset", category: "bg"}, positional: 0, required: true},
    ...transitionParams({durationDefault: "400ms"}),
    ...framing(false),
  ]},
  {name: "show", category: "stage", icon: UserRoundPlus, template: "show ", params: [
    // By place only: [show kei smile left] (the expression and the position in either order).
    {name: "character", kind: {type: "character"}, positional: 0, positionalOnly: true, required: true},
    {name: "expression", kind: {type: "expression"}, positional: 1, positionalOnly: true},
    {name: "position", kind: {type: "position"}, positional: 2, positionalOnly: true},
    // Who stands in front and which way the character faces: rarely changed, behind the disclosure.
    {name: "z", kind: {type: "integer", min: -99, max: 99}, advanced: true},
    {name: "flip", kind: bool, advanced: true},
    ...transitionParams({allowAuto: true}).map((param) => (param.name === "duration" ? {...param, advanced: true} : param)),
    {name: "x", kind: num({unit: "px"}), advanced: true},
    {name: "y", kind: num({unit: "px"}), advanced: true},
    {name: "scale", kind: num({min: 0.01, step: 0.05}), advanced: true},
    {name: "rotate", kind: num({unit: "°"}), advanced: true},
    {name: "asset", kind: {type: "asset", category: "sprite"}, advanced: true},
  ]},
  {name: "hide", category: "stage", icon: UserRoundMinus, template: "hide ", params: [
    // [hide yuki]: the character by place only (engine 21853683); `character=` is not read.
    {name: "character", kind: {type: "character", allowAll: true}, positional: 0, positionalOnly: true},
    ...transitionParams().map((param) => (param.name === "duration" ? {...param, positional: 1} : param)),
    {name: "image", kind: {type: "imageLayer", allowAll: true}, advanced: true},
  ]},
  {name: "arrange", category: "stage", icon: Columns3, template: "arrange off", params: [
    {name: "mode", kind: {type: "enum", values: ["on", "off"]}, positional: 0, required: true},
  ]},
  // Automatic direction (engine 923dc056): on unless a project says otherwise; off, or one of its parts off, from this line on.
  {name: "direction", category: "stage", icon: Focus, template: "direction off", params: [
    {name: "mode", kind: {type: "enum", values: ["on", "off"]}, positional: 0},
    {name: "focus", kind: {type: "enum", values: ["on", "off"]}},
    {name: "camera", kind: {type: "enum", values: ["on", "off"]}},
    {name: "motion", kind: {type: "enum", values: ["on", "off"]}},
  ]},
  {name: "move", category: "stage", icon: Move, template: "move ", params: [
    {name: "character", kind: {type: "character"}, positional: 0, required: true},
    {name: "position", kind: {type: "position"}, positional: 1, positionalOnly: true},
    // The time, the curve and fine offsets: behind the disclosure (the position is the move).
    {name: "duration", kind: duration({presets: [200, 400, 800, 1200]}), defaultValue: "600ms", advanced: true},
    {name: "ease", kind: {type: "ease"}, defaultValue: "outCubic", advanced: true},
    {name: "wait", kind: bool, defaultValue: "false", advanced: true},
    {name: "x", kind: num({unit: "px"}), advanced: true},
    {name: "y", kind: num({unit: "px"}), advanced: true},
    {name: "scale", kind: num({min: 0.01, step: 0.05}), advanced: true},
    {name: "rotate", kind: num({unit: "°"}), advanced: true},
  ]},
  {name: "face", category: "stage", icon: Smile, template: "face ", params: [
    {name: "character", kind: {type: "character"}, positional: 0, required: true},
    {name: "face", kind: {type: "expression"}, positional: 1, required: true},
    ...transitionParams({allowAuto: true, styleDefault: "auto"}),
  ]},
  {name: "act", category: "stage", icon: PersonStanding, template: "act ", params: [
    {name: "character", kind: {type: "character", allowTargets: true}, positional: 0},
    {name: "preset", kind: {type: "enum", values: actorActions}, positional: 1, required: true},
    {name: "size", kind: num()},
    {name: "duration", kind: duration({maxMs: 600000})},
    {name: "loop", kind: {type: "integer", min: -1, max: 1000}, defaultValue: "1"},
    {name: "ease", kind: {type: "enum", values: ["none", "in", "out", "inout", ...easeNames]}},
    {name: "image", kind: {type: "imageLayer"}, advanced: true},
  ]},
  {name: "image", category: "stage", icon: Layers, template: "image ", params: [
    {name: "name", kind: {type: "identifier"}, positional: 0, required: true},
    {name: "asset", kind: {type: "asset", category: "bg"}, positional: 1, required: true},
    {name: "duration", kind: duration()},
    {name: "z", kind: {type: "integer", min: -9999, max: 9999}},
    ...framing(true),
  ]},
  {name: "image.hide", category: "stage", icon: EyeOff, template: "image.hide ", params: [
    {name: "name", kind: {type: "imageLayer", allowAll: true}, positional: 0, required: true},
    {name: "duration", kind: duration(), positional: 1},
  ]},
  // [camera push-in koharu]: a named move (engine 3072e160) with who it is about and how big;
  // [camera x=120 zoom=1.2 focus=bg blur=0.6]: a shot by values. The Inspector shows one or the other (CameraFields.tsx).
  {name: "camera", category: "stage", icon: Camera, template: "camera ", params: [
    {name: "move", kind: {type: "enum", values: [...cameraMoves]}, positional: 0},
    {name: "target", kind: {type: "character", allowTargets: true, targets: ["bg", "particles"]}, positional: 1},
    {name: "amount", kind: num({min: 0, max: 4, step: 0.05, slider: true}), defaultValue: "1"},
    {name: "x", kind: num({unit: "px"})},
    {name: "y", kind: num({unit: "px"})},
    {name: "zoom", kind: num({min: 0.05, step: 0.05}), defaultValue: "1"},
    {name: "rotate", kind: num({min: -360, max: 360, step: 0.5, unit: "°"}), defaultValue: "0"},
    {name: "focus", kind: {type: "depth"}},
    {name: "blur", kind: num({min: 0, max: 1, step: 0.05, slider: true}), defaultValue: "0"},
    {name: "sway", kind: num({min: 0, max: 1, step: 0.05, slider: true}), defaultValue: "0"},
    {name: "duration", kind: duration({presets: [0, 300, 600, 1200]}), defaultValue: "600ms"},
    {name: "ease", kind: {type: "ease"}, defaultValue: "outCubic"},
    {name: "wait", kind: bool, defaultValue: "true"},
    {name: "image", kind: {type: "imageLayer"}, advanced: true},
    {name: "value", kind: {type: "text"}, advanced: true},
  ]},
  // [depth bg far], [depth koharu near 800ms]: how far from the camera something stands; nothing moves until the camera does.
  {name: "depth", category: "stage", icon: Layers3, template: "depth ", params: [
    {name: "target", kind: {type: "character", allowTargets: true, targets: ["bg", "particles", "particles-front", "particles-back"]}, positional: 0},
    {name: "value", kind: {type: "depth"}, positional: 1, required: true},
    {name: "duration", kind: duration({presets: [0, 400, 800, 1500]}), positional: 2, defaultValue: "0"},
    {name: "ease", kind: {type: "ease"}, defaultValue: "inOutCubic"},
    {name: "wait", kind: bool, defaultValue: "true"},
    {name: "image", kind: {type: "imageLayer"}, advanced: true},
  ]},
  // [perform impact koharu]: a named timeline of stage commands, the engine's or the project's (.pxperform).
  {name: "perform", category: "stage", icon: Drama, template: "perform ", params: [
    {name: "name", kind: {type: "performance"}, positional: 0, required: true},
    {name: "who", kind: {type: "character", allowTargets: true, targets: ["bg"]}, positional: 1},
    {name: "wait", kind: bool, defaultValue: "true"},
  ]},

  // Audio -------------------------------------------------------------------
  {name: "bgm", category: "audio", icon: Music, template: "bgm ", params: audio("bgm", [
    {name: "fade", kind: duration()},
    {name: "loop", kind: bool, defaultValue: "true"},
    ...loopPoints,
  ]).map((param) => (param.name === "asset" ? {...param, separator: "then" as const} : param))},
  {name: "bgm.queue", category: "audio", icon: ListMusic, template: "bgm.queue ", params: [
    {name: "asset", kind: {type: "asset", category: "bgm"}, positional: 0, required: true, separator: "then"},
    {name: "loop", kind: bool, defaultValue: "true"},
    ...loopPoints,
  ]},
  {name: "bgm.queue.clear", category: "audio", icon: ListX, params: []},
  {name: "bgm.next", category: "audio", icon: SkipForward, params: [{name: "fade", kind: duration(), positional: 0}]},
  {name: "bgm.pause", category: "audio", icon: Pause, params: []},
  {name: "bgm.resume", category: "audio", icon: Play, params: []},
  {name: "bgm.stop", category: "audio", icon: VolumeX, params: [{name: "duration", kind: duration(), positional: 0}]},
  {name: "se", category: "audio", icon: AudioWaveform, template: "se ", params: audio("se", [
    {name: "channel", kind: {type: "integer", min: 1, max: 64}},
    {name: "loop", kind: bool, defaultValue: "false"},
    {name: "fade", kind: duration()},
  ])},
  {name: "se.stop", category: "audio", icon: VolumeX, params: [
    {name: "duration", kind: duration(), positional: 0},
    {name: "channel", kind: {type: "integer", min: 1, max: 64}},
  ]},
  {name: "voice", category: "audio", icon: Mic, template: "voice ", params: audio("voice", [])},
  {name: "voice.stop", category: "audio", icon: VolumeX, params: []},
  {name: "ambience", category: "audio", icon: Wind, template: "ambience ", params: audio("ambience", [
    {name: "fade", kind: duration()},
    {name: "loop", kind: bool, defaultValue: "true"},
    ...loopPoints,
  ])},
  {name: "ambience.stop", category: "audio", icon: VolumeX, params: [{name: "duration", kind: duration(), positional: 0}]},

  // Flow --------------------------------------------------------------------
  {name: "choice", category: "flow", icon: Split, block: "choice", params: [
    {name: "text", kind: {type: "text"}, required: true},
    {name: "goto", kind: {type: "label"}, positional: 0},
    {name: "scene", kind: {type: "scene"}},
    {name: "if", kind: {type: "condition"}},
    {name: "else", kind: {type: "enum", values: ["hide", "disabled"]}, defaultValue: "hide"},
    {name: "reason", kind: {type: "text"}},
    {name: "duration", kind: duration({minMs: 500, maxMs: 600000})},
    {name: "default", kind: {type: "text"}},
  ]},
  {name: "jump", category: "flow", icon: Forward, template: "jump ", params: [
    {name: "target", kind: {type: "label"}, positional: 0},
    {name: "scene", kind: {type: "scene"}},
  ]},
  {name: "call", category: "flow", icon: IterationCw, template: "call ", params: [
    {name: "target", kind: {type: "label"}, positional: 0},
    {name: "scene", kind: {type: "scene"}},
  ]},
  {name: "return", category: "flow", icon: Undo2, params: [
    {name: "value", kind: {type: "formula"}, positional: 0},
  ]},
  // `[local x=0]`: a variable of one subroutine; `name` and `value` are the pair itself, as for [var].
  {name: "local", category: "flow", icon: Variable, template: "local ", assignment: true, params: [
    {name: "name", kind: {type: "identifier"}, required: true},
    {name: "value", kind: {type: "formula"}, required: true},
    {name: "type", kind: {type: "enum", values: ["boolean", "integer", "number", "string"]}},
  ]},
  {name: "while", category: "flow", icon: Repeat, template: "while ", params: [
    {name: "condition", kind: {type: "condition"}, positional: 0, required: true},
  ]},
  {name: "endwhile", category: "flow", icon: GitMerge, params: []},
  {name: "for", category: "flow", icon: Repeat1, template: "for ", params: [
    {name: "loop", kind: {type: "text"}, positional: 0, required: true},
  ]},
  {name: "endfor", category: "flow", icon: GitMerge, params: []},
  {name: "break", category: "flow", icon: SkipForward, params: []},
  {name: "continue", category: "flow", icon: SkipBack, params: []},
  {name: "end", category: "flow", icon: Flag, params: []},
  {name: "if", category: "flow", icon: GitBranch, template: "if ", params: [
    {name: "condition", kind: {type: "condition"}, positional: 0, required: true},
  ]},
  {name: "elseif", category: "flow", icon: GitBranchPlus, template: "elseif ", params: [
    {name: "condition", kind: {type: "condition"}, positional: 0, required: true},
  ]},
  {name: "else", category: "flow", icon: GitFork, params: []},
  {name: "endif", category: "flow", icon: GitMerge, params: []},
  {name: "chapter", category: "flow", icon: BookOpen, template: "chapter ", params: [
    {name: "title", kind: {type: "text"}, positional: 0, required: true},
  ]},
  {name: "wait", category: "flow", icon: Hourglass, template: "wait ", params: [
    // Left out: the story waits for a click (what is on screen stays).
    {name: "duration", kind: duration({presets: [250, 500, 1000, 2000]}), positional: 0},
  ]},
  {name: "choice.wait", category: "flow", icon: ListChecks, hidden: true, params: []},

  // Effect ------------------------------------------------------------------
  {name: "transition", category: "effect", icon: Blend, template: "transition ", params: [
    ...transitionParams({styleName: "style", positional: true, durationDefault: "500ms"}),
    {name: "wait", kind: bool, defaultValue: "true"},
    {name: "effect", kind: {type: "effect"}},
  ]},
  // The transition every later [bg] of the scene uses when it names none.
  {name: "transition.default", category: "effect", icon: Blend, template: "transition.default ", params: [
    ...transitionParams({styleName: "style", positional: true, required: true}),
  ]},
  {name: "shake", category: "effect", icon: Activity, template: "shake ", params: [
    {name: "duration", kind: duration({presets: [300, 630, 1000]}), positional: 0, required: true},
    {name: "amplitude", kind: {type: "integer", min: 0}, positional: 1, defaultValue: "12"},
    {name: "target", kind: {type: "enum", values: ["stage", "window"]}, defaultValue: "stage"},
    {name: "dir", kind: {type: "enum", values: ["h", "v", "r"]}},
    {name: "count", kind: {type: "integer", min: 1, max: 100}},
  ]},
  {name: "flash", category: "effect", icon: Sparkle, template: "flash ", params: [
    {name: "color", kind: {type: "color"}, defaultValue: "ffffff"},
    {name: "alpha", kind: num({min: 0, max: 1, step: 0.05}), defaultValue: "1"},
    {name: "duration", kind: duration({presets: [100, 200, 300, 600]}), positional: 0, defaultValue: "200ms"},
    {name: "loop", kind: {type: "integer", min: 1, max: 99}, defaultValue: "1"},
  ]},
  // Stage dressing (engine 923dc056): one line each, saved, finished at once while skipping.
  {name: "tone", category: "effect", icon: Palette, template: "tone ", params: [
    {name: "mode", kind: {type: "enum", values: [...toneLooks], look: "tone"}, positional: 0, conflicts: ["color"]},
    {name: "color", kind: {type: "color", alpha: false}, conflicts: ["mode"]},
    {name: "amount", kind: num({min: 0, max: 1, step: 0.05, slider: true}), defaultValue: "1"},
    {name: "duration", kind: duration({maxMs: 60000, presets: [0, 400, 800, 2000]}), defaultValue: "800ms"},
  ]},
  {name: "particles", category: "effect", icon: Snowflake, template: "particles ", params: [
    {name: "kind", kind: {type: "enum", values: [...particleKinds, "none"], look: "particles"}, positional: 0, required: true},
    {name: "amount", kind: {type: "enum", values: ["light", "normal", "heavy"]}, defaultValue: "normal"},
    {name: "wind", kind: num({min: -3, max: 3, step: 0.5, slider: true}), defaultValue: "0"},
    {name: "layer", kind: {type: "enum", values: ["front", "back"]}, defaultValue: "front"},
    {name: "duration", kind: duration({maxMs: 60000, presets: [0, 500, 1000, 2000]}), positional: 1, defaultValue: "1s"},
  ]},
  {name: "mask", category: "effect", icon: Aperture, template: "mask ", params: [
    {name: "kind", kind: {type: "enum", values: [...maskKinds, "none"], look: "mask"}, positional: 0, conflicts: ["image"]},
    {name: "image", kind: {type: "asset", category: "bg"}, conflicts: ["kind"]},
    {name: "amount", kind: num({min: 0, max: 1, step: 0.05, slider: true}), defaultValue: "1"},
    {name: "duration", kind: duration({maxMs: 60000, presets: [0, 400, 800, 2000]}), defaultValue: "800ms"},
  ]},
  {name: "letterbox", category: "effect", icon: RectangleHorizontal, template: "letterbox on", params: [
    {name: "mode", kind: {type: "enum", values: ["on", "off"]}, positional: 0, required: true},
    {name: "size", kind: num({min: 0, max: 0.4, step: 0.01, slider: true}), defaultValue: "0.12"},
    {name: "color", kind: {type: "color", alpha: false}, defaultValue: "000000"},
    {name: "duration", kind: duration({maxMs: 60000, presets: [0, 400, 800, 2000]}), positional: 1, defaultValue: "800ms"},
  ]},
  {name: "curtain", category: "effect", icon: Theater, template: "curtain on", params: [
    {name: "mode", kind: {type: "enum", values: ["on", "off"]}, positional: 0, required: true},
    {name: "color", kind: {type: "color", alpha: false}, defaultValue: "000000"},
    {name: "duration", kind: duration({maxMs: 60000, presets: [0, 500, 1000, 2000]}), positional: 1, defaultValue: "1s"},
  ]},
  // [caption 三年前 · 東京]: the words are the rest of the line (lib/story/edit.ts), Story text a translation translates.
  {name: "caption", category: "effect", icon: Captions, template: "caption ", params: [
    {name: "text", kind: {type: "text"}, positional: 0, required: true},
    {name: "style", kind: {type: "enum", values: ["place", "subtitle"]}, defaultValue: "place"},
    {name: "at", kind: {type: "enum", values: [...captionPlaces], look: "place"}},
    {name: "duration", kind: duration({maxMs: 60000, presets: [2000, 4000, 8000]})},
  ]},
  {name: "effect", category: "effect", icon: WandSparkles, template: "effect ", params: [
    {name: "value", kind: {type: "effect", allowNone: true}, positional: 0, required: true},
    {name: "duration", kind: duration({presets: [300, 500, 1000]}), positional: 1},
  ]},
  {name: "motion", category: "effect", icon: Clapperboard, template: "motion ", params: [
    {name: "asset", kind: {type: "resource", extensions: [".pxmotion"]}, positional: 0, required: true},
    {name: "await", kind: bool, defaultValue: "false"},
    {name: "speed", kind: num({min: 0.01, max: 16, step: 0.05}), defaultValue: "1"},
  ]},
  {name: "motion.stop", category: "effect", icon: Square, params: []},
  {name: "timeline", category: "effect", icon: ChartGantt, template: "timeline ", params: [
    {name: "timeline", kind: {type: "resource", extensions: [".pxtimeline", ".pxanim"]}, positional: 0, required: true},
    {name: "await", kind: bool, defaultValue: "false"},
    {name: "speed", kind: num({min: 0.01, step: 0.05}), defaultValue: "1"},
  ]},
  {name: "video", category: "effect", icon: Film, template: "video ", params: [
    {name: "asset", kind: {type: "asset", category: "video"}, positional: 0, required: true},
    {name: "skippable", kind: bool, defaultValue: "true"},
  ]},

  // System ------------------------------------------------------------------
  // `name` and `value` are the `name=value` pair itself (the SDK lists only [var]'s options).
  {name: "var", category: "system", icon: Variable, template: "var ", assignment: true, params: [
    {name: "name", kind: {type: "identifier"}, required: true},
    {name: "value", kind: {type: "text"}, required: true},
    {name: "type", kind: {type: "enum", values: ["boolean", "integer", "number", "string"]}},
    {name: "scope", kind: {type: "enum", values: ["session", "profile"]}, defaultValue: "session"},
    // A number's range (a meter's ends) and whether every value set stays inside it; a list's catalogue (engine febfd44c, 87a60996).
    {name: "min", kind: num()},
    {name: "max", kind: num()},
    {name: "clamp", kind: bool, defaultValue: "false"},
    {name: "catalog", kind: {type: "identifier"}},
  ]},
  {name: "set", category: "system", icon: Equal, template: "set ", assignment: true, params: [
    {name: "name", kind: {type: "variable"}},
    {name: "value", kind: {type: "formula"}},
  ]},
  // Lists and tables (`[var bag=[]]`, `[var price={}]`).
  {name: "list.add", category: "system", icon: ListPlus, template: "list.add ", params: [
    {name: "name", kind: {type: "variable"}, positional: 0, required: true},
    {name: "value", kind: {type: "formula"}, positional: 1, required: true},
  ]},
  {name: "list.remove", category: "system", icon: ListMinus, template: "list.remove ", params: [
    {name: "name", kind: {type: "variable"}, positional: 0, required: true},
    {name: "value", kind: {type: "formula"}, positional: 1, required: true},
  ]},
  {name: "list.clear", category: "system", icon: ListX, template: "list.clear ", params: [
    {name: "name", kind: {type: "variable"}, positional: 0, required: true},
  ]},
  {name: "table.set", category: "system", icon: TableProperties, template: "table.set ", params: [
    {name: "name", kind: {type: "variable"}, positional: 0, required: true},
    {name: "key", kind: {type: "formula"}, positional: 1, required: true},
    {name: "value", kind: {type: "formula"}, positional: 2, required: true},
  ]},
  {name: "table.add", category: "system", icon: Table2, template: "table.add ", params: [
    {name: "name", kind: {type: "variable"}, positional: 0, required: true},
    {name: "key", kind: {type: "formula"}, positional: 1, required: true},
    {name: "amount", kind: {type: "formula"}, positional: 2, defaultValue: "1"},
  ]},
  {name: "table.remove", category: "system", icon: Table2, template: "table.remove ", params: [
    {name: "name", kind: {type: "variable"}, positional: 0, required: true},
    {name: "key", kind: {type: "formula"}, positional: 1, required: true},
  ]},
  {name: "table.clear", category: "system", icon: ListX, template: "table.clear ", params: [
    {name: "name", kind: {type: "variable"}, positional: 0, required: true},
  ]},
  {name: "add", category: "system", icon: Plus, template: "add ", params: [
    {name: "name", kind: {type: "variable", varType: "integer"}, positional: 0, required: true},
    {name: "amount", kind: {type: "integer"}, positional: 1, required: true},
  ]},
  {name: "input", category: "system", icon: TextCursorInput, template: "input var=", params: [
    {name: "var", kind: {type: "variable", varType: "string"}, positional: 0, required: true},
    {name: "prompt", kind: {type: "text"}},
    {name: "default", kind: {type: "text"}},
    {name: "max", kind: {type: "integer", min: 1, max: 256}, defaultValue: "32"},
  ]},
  // [notice 獲得了鑰匙]: the words are the rest of the line, like [caption]'s (engine 24b49e55).
  {name: "notice", category: "system", icon: BellRing, template: "notice ", params: [
    {name: "text", kind: {type: "text"}, positional: 0, required: true},
    {name: "duration", kind: duration({minMs: 0, maxMs: 60000, presets: [1500, 2500, 4000]}), defaultValue: "2.5s"},
  ]},
  {name: "hud", category: "system", icon: PanelBottomOpen, template: "hud visible=", params: [
    {name: "visible", kind: bool, positional: 0, required: true},
    {name: "duration", kind: duration({maxMs: 10000}), positional: 1, defaultValue: "200ms"},
  ]},
  {name: "ui", category: "system", icon: AppWindow, template: "ui route=", params: [
    {name: "route", kind: {type: "route"}, positional: 0, required: true},
    {name: "operation", kind: {type: "enum", values: ["push", "replace", "modal", "back"]}, defaultValue: "push"},
  ]},
  {name: "auto", category: "system", icon: CirclePlay, template: "auto on", params: [
    {name: "mode", kind: {type: "enum", values: ["on", "off"]}, positional: 0, required: true},
    {name: "speed", kind: {type: "integer", min: 0, max: 1000}},
    {name: "wait", kind: duration({maxMs: 60000})},
    {name: "lock", kind: bool},
  ]},
  {name: "skip.stop", category: "system", icon: SkipForward, params: []},
  {name: "skip.disable", category: "system", icon: SkipForward, params: []},
  {name: "skip.enable", category: "system", icon: SkipForward, params: []},
  {name: "unlock", category: "system", icon: LockOpen, template: "unlock ", params: [
    {name: "kind", kind: {type: "identifier"}, positional: 0, required: true},
    {name: "id", kind: {type: "identifier"}, positional: 1, required: true},
  ]},
  {name: "macro", category: "system", icon: Braces, block: "macro", params: [
    {name: "name", kind: {type: "identifier"}, positional: 0, required: true},
  ]},
  {name: "endmacro", category: "system", icon: Braces, hidden: true, params: []},
  {name: "endchoice", category: "flow", icon: Split, hidden: true, params: []},
  {name: "endcredits", category: "text", icon: ScrollText, hidden: true, params: []},
];

export const labelIcon = Asterisk;
export const jumpIcon = CornerDownRight;

const byName = new Map(commandSpecs.map((spec) => [spec.name, spec]));

// Commands declared by the open project's `.pxextension` manifests.
let extensionSpecs: CommandSpec[] = [];
let extensionVersion = 0;
const extensionListeners = new Set<() => void>();

// Macros the open project defines (shared macro files and the scene's own), called like commands.
let macroSpecs: CommandSpec[] = [];

export function commandSpec(name: string): CommandSpec | undefined {
  return byName.get(name) ?? extensionSpecs.find((spec) => spec.name === name) ?? macroSpecs.find((spec) => spec.name === name);
}

/** Built-in commands followed by the project's extension commands and macros. */
export function allCommandSpecs(): CommandSpec[] {
  if (extensionSpecs.length === 0 && macroSpecs.length === 0) return commandSpecs;
  const extensions = extensionSpecs.filter((spec) => !byName.has(spec.name));
  const taken = new Set([...byName.keys(), ...extensions.map((spec) => spec.name)]);
  return [...commandSpecs, ...extensions, ...macroSpecs.filter((spec) => !taken.has(spec.name))];
}

function sameSpecs(left: readonly CommandSpec[], right: readonly CommandSpec[]): boolean {
  return left.length === right.length &&
    left.every((spec, index) => JSON.stringify({...spec, icon: undefined}) === JSON.stringify({...right[index], icon: undefined}));
}

function catalogChanged() {
  extensionVersion += 1;
  for (const listener of extensionListeners) listener();
}

export function setExtensionCommands(specs: CommandSpec[]) {
  if (sameSpecs(specs, extensionSpecs)) return;
  extensionSpecs = specs;
  catalogChanged();
}

export function setMacroCommands(specs: CommandSpec[]) {
  if (sameSpecs(specs, macroSpecs)) return;
  macroSpecs = specs;
  catalogChanged();
}

/**
 * A macro as the Studio shows it: each parameter is text (the body decides
 * what it means), in its declared order; a bare word is required, `name=value`
 * has that default. A call may pass them in order or by name.
 */
export function macroCommandSpec(name: string, params: readonly {name: string; defaultRaw?: string}[], file: string): CommandSpec {
  return {
    name,
    category: "system",
    icon: Braces,
    macro: file,
    description: file,
    params: params.map((param, index) => ({
      name: param.name,
      kind: {type: "text"},
      positional: index,
      required: param.defaultRaw === undefined,
      ...(param.defaultRaw === undefined ? {} : {defaultValue: param.defaultRaw}),
    })),
  };
}

/** Changes whenever the project's extension commands change (for memo dependencies). */
export function useCommandCatalogVersion(): number {
  return useSyncExternalStore((listener) => {
    extensionListeners.add(listener);
    return () => extensionListeners.delete(listener);
  }, () => extensionVersion);
}

export interface ExtensionParameterInput {
  name: string;
  type: string;
  required?: boolean;
  enum?: unknown[];
  default?: unknown;
  range?: {minimum?: number; maximum?: number; step?: number};
  resourceFilter?: string;
  optionsFrom?: unknown;
  editorHint?: string;
  description?: string;
  labels?: Record<string, string>;
  descriptions?: Record<string, string>;
}

function optionsSource(value: unknown): OptionsFrom | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.provider === "string") return {provider: record.provider};
  if (typeof record.parameter === "string" && typeof record.pointer === "string")
    return {parameter: record.parameter, pointer: record.pointer, ...(record.take === "values" ? {take: "values" as const} : {})};
  return undefined;
}

/** A `.pxextension` command as the Studio shows it. Extension arguments are always written by name. */
export function extensionCommandSpec(id: string, parameters: ExtensionParameterInput[],
  details: {label?: string; description?: string; extension?: string; labels?: StoryLabels; descriptions?: StoryLabels;
    result?: CommandSpec["result"]; previewSkipped?: CommandSpec["previewSkipped"]} = {},
  /** What an official pack's parameters name in its data (`tips.unlock.entry` → its entries), lib/packs/declarations.ts. */
  pack: Record<string, PackParameter> = {}): CommandSpec {
  const siblings = parameters.map((parameter) => parameter.name);
  const packKind = (name: string): ParamKind | undefined => {
    const known = pack[`${id}.${name}`];
    if (!known) return undefined;
    return known.kind === "variable" ? {type: "variable"} : {type: "options", source: known.source, siblings: siblings.filter((other) => other !== name)};
  };
  return {
    name: id,
    category: "system",
    icon: WandSparkles,
    ...details,
    params: parameters.map((parameter) => ({
      name: parameter.name,
      ...(parameter.description ? {description: parameter.description} : {}),
      ...(parameter.labels ? {labels: parameter.labels as StoryLabels} : {}),
      ...(parameter.descriptions ? {descriptions: parameter.descriptions as StoryLabels} : {}),
      required: parameter.required === true,
      defaultValue: parameter.default === undefined || typeof parameter.default === "object" ? undefined : String(parameter.default),
      kind: packKind(parameter.name) ?? (parameter.enum
        ? {type: "enum", values: parameter.enum.map(String)}
        : (parameter.type === "string" || parameter.type === "token") && optionsSource(parameter.optionsFrom)
          ? {type: "options", source: optionsSource(parameter.optionsFrom)!, siblings: siblings.filter((name) => name !== parameter.name)}
        : parameter.type === "boolean" ? {type: "boolean"}
        : parameter.type === "integer" ? {type: "integer", min: parameter.range?.minimum, max: parameter.range?.maximum}
        : parameter.type === "number" ? {type: "number", min: parameter.range?.minimum, max: parameter.range?.maximum, step: parameter.range?.step}
        : parameter.type === "color" ? {type: "color", alpha: true, format: "rgba"}
        : parameter.type === "resource" ? {type: "resource", extensions: [], ...(parameter.resourceFilter ? {filter: parameter.resourceFilter} : {})}
        // A Story label (validate checks it, PXSTORY1209): the label picker, as [jump] has.
        : parameter.editorHint === "target" && (parameter.type === "string" || parameter.type === "token") ? {type: "label"}
        : {type: "text"}),
    })),
  };
}

export const categoryOrder: CommandCategory[] = ["text", "stage", "audio", "flow", "effect", "system"];

/** Tailwind classes for a family's hue (text, soft background, border). */
export const categoryTone: Record<CommandCategory, {text: string; soft: string; border: string; dot: string}> = {
  text: {text: "text-cat-text", soft: "bg-cat-text/10", border: "border-cat-text/25", dot: "bg-cat-text"},
  stage: {text: "text-cat-stage", soft: "bg-cat-stage/10", border: "border-cat-stage/25", dot: "bg-cat-stage"},
  audio: {text: "text-cat-audio", soft: "bg-cat-audio/10", border: "border-cat-audio/25", dot: "bg-cat-audio"},
  flow: {text: "text-cat-flow", soft: "bg-cat-flow/10", border: "border-cat-flow/25", dot: "bg-cat-flow"},
  effect: {text: "text-cat-effect", soft: "bg-cat-effect/10", border: "border-cat-effect/25", dot: "bg-cat-effect"},
  system: {text: "text-cat-system", soft: "bg-cat-system/10", border: "border-cat-system/25", dot: "bg-cat-system"},
};
