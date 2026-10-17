import type {BindingKind} from "./timeline.ts";

// What a .pxtimeline / .pxanim track can bind to in the Player
// (RuntimeSession's timeline binding and Stage::ApplyAnimationProperty), so
// the editor offers names the engine actually animates instead of free text.

export interface BindingSuggestion {
  value: string;
  /** Message key suffix describing the value, when it needs one. */
  hint?: string;
}

const cameraProperties: BindingSuggestion[] = [
  {value: "x", hint: "px"}, {value: "y", hint: "px"}, {value: "zoom", hint: "scale"},
  {value: "pan", hint: "0-1"}, {value: "shake", hint: "0-1"}, {value: "flash", hint: "0-1"}, {value: "fade", hint: "0-1"},
  {value: "blur", hint: "gpu"}, {value: "vignette", hint: "gpu"}, {value: "color-grade", hint: "gpu"}, {value: "grayscale", hint: "gpu"},
];

const characterProperties: BindingSuggestion[] = [
  {value: "x", hint: "px"}, {value: "y", hint: "px"}, {value: "scale", hint: "scale"}, {value: "alpha", hint: "0-255"},
  {value: "fade", hint: "0-1"}, {value: "enter-left", hint: "0-1"}, {value: "enter-right", hint: "0-1"},
  {value: "exit-left", hint: "0-1"}, {value: "exit-right", hint: "0-1"}, {value: "hop", hint: "0-1"}, {value: "shake", hint: "0-1"},
  {value: "breathing", hint: "0-1"}, {value: "blink", hint: "0-1"},
];

const layerProperties: BindingSuggestion[] = [
  {value: "x", hint: "px"}, {value: "y", hint: "px"}, {value: "scale", hint: "scale"}, {value: "scaleY", hint: "scale"},
  {value: "rotation", hint: "deg"}, {value: "opacity", hint: "0-1"}, {value: "alpha", hint: "0-255"},
];

export const audioBuses = ["main", "music", "voice", "sfx", "ambience"];

// UI tracks act on a named control of the screen on show (or `$root`): the
// presets, or any property its UI type declares; text tracks run text effects.
const uiProperties: BindingSuggestion[] = ["panel-slide", "panel-fade", "panel-scale", "modal-open", "modal-close", "button-hover", "button-press"]
  .map((value) => ({value, hint: "0-1"}));
const textProperties: BindingSuggestion[] = ["typewriter", "fade", "slide", "pop", "shake", "wave", "rainbow", "glitch"]
  .map((value) => ({value, hint: "0-1"}));

/** Targets the Player resolves for a binding kind. */
export function bindingTargets(kind: BindingKind, characters: string[]): BindingSuggestion[] {
  switch (kind) {
    case "camera": return [{value: "main"}];
    case "shader": return [{value: "stage"}];
    case "audio": return audioBuses.map((value) => ({value}));
    // A character alias, or the name an [image] gave a layer.
    case "stage": return characters.map((value) => ({value, hint: "character"}));
    case "ui":
    case "text": return [{value: "$root"}];
    default: return [];
  }
}

/** Properties the Player animates for a binding; project Stage effects ride the camera and shader kinds. */
export function bindingProperties(kind: BindingKind, target: string, characters: string[], stageEffects: string[]): BindingSuggestion[] {
  const effects = stageEffects.map((value) => ({value, hint: "effect"}));
  switch (kind) {
    case "camera":
    case "shader": return [...cameraProperties, ...effects];
    case "audio": return [{value: "volume", hint: "0-1"}];
    case "stage": return characters.includes(target) ? characterProperties : layerProperties;
    case "ui": return uiProperties;
    case "text": return textProperties;
    default: return [];
  }
}
