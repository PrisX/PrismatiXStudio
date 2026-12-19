// The Screens editor's sample data as the engine's WASM Preview reads it
// (PrismatiXUiSampleData version 1, docs/studio-preview.md "One screen" in the
// engine): the same speaker, line, options, save slots, backlog and gallery
// the sketch draws (mock.ts, as the author picked them beside 範例資料), and
// which screen of the Player it is. Pure, so tests can check the mapping.

import type {JsonValue} from "./model.ts";
import type {MockState} from "./mock.ts";
import type {HudState} from "./hud-states.ts";

export const uiSampleDataFormat = "PrismatiXUiSampleData";
export const uiSampleDataVersion = 1;

export interface UiSampleData {
  format: typeof uiSampleDataFormat;
  version: number;
  locale?: string;
  background?: string;
  saves?: {page?: number; pages?: number; slots: SampleSlot[]};
  backlog?: {speaker?: string; text: string; voice?: boolean; choice?: boolean}[];
  choices?: {options: string[]; timed?: boolean};
  dialogue?: {speaker?: string; text?: string; nvl?: boolean; nvlLines?: {text: string}[]};
  /** The `[input]` panel (the `input` HUD state): its prompt and the name typed so far. */
  input?: {prompt?: string; value?: string};
  /** What the Player asks before (the `confirm` HUD state): exit, returnToTitle, resetSettings or a `player.confirmations` key. */
  confirm?: {operation: string};
  settings?: Record<string, JsonValue>;
  gallery?: {title?: string; image?: string; locked?: boolean}[];
  /** Story variables by the name the Story declares, each a value of its kind (engine acaab5c8); the rest show their declared default. */
  variables?: Record<string, JsonValue>;
  /** Extension data by its `ext.` path, for paths no loaded extension publishes. */
  data?: Record<string, JsonValue>;
}

/**
 * A save slot: an empty one, or one with its chapter, time (`date`, which the
 * engine shows as the Player does and keeps whole as the slot's `date` since
 * 186c9cba; or `subtitle` as it is), comment, picture, the line on screen and
 * who said it, and its group (the quick or auto save: their tags).
 */
export type SampleSlot = {slot: number; empty: true} | {
  slot: number; chapter: string; date?: string; subtitle?: string; comment: string; image: string;
  line?: string; speaker?: string; group?: "quick" | "auto";
};

/** The Player's screens the engine shows by name; any other route is the project's own. */
const engineScreens = new Set(["title", "hud", "dialogue", "choice", "nvl", "save", "load", "backlog", "gallery", "settings", "licenses"]);

/** The HUD states the engine shows by name since b9676d33 (an older module refuses them: it gets `engineScreenFallback`). */
export const hudStateScreens = ["input", "confirm", "auto", "skip", "hidden"] as const;

/**
 * The screen to ask the engine for: a route of the Player or of the project;
 * the HUD in the state being previewed: hidden, a confirmation, the name
 * input, a choice, skip or auto on, else the dialogue or NVL. A screen without
 * a route (a component, a scene not registered yet) has none: the engine shows
 * it as before, as the title.
 */
export function engineScreenOf(route: string | undefined, hud: HudState | null): string | undefined {
  if (!route || !/^[A-Za-z0-9._-]{1,128}$/u.test(route)) return undefined;
  if (route === "hud" || (hud && !engineScreens.has(route))) {
    if (!hud) return "hud";
    const has = (overlay: HudState["overlays"][number]) => hud.overlays.includes(overlay);
    if (has("hidden")) return "hidden";
    if (has("confirm")) return "confirm";
    if (has("input")) return "input";
    if (has("choices")) return "choice";
    if (has("skip")) return "skip";
    if (has("auto")) return "auto";
    return hud.mode === "nvl" ? "nvl" : "dialogue";
  }
  return route;
}

/** The screen a module without the HUD state screens is asked for instead (the dialogue, NVL or a choice). */
export function engineScreenFallback(route: string | undefined, hud: HudState | null): string | undefined {
  const screen = engineScreenOf(route, hud);
  if (!hud || !screen || !(hudStateScreens as readonly string[]).includes(screen)) return screen;
  return engineScreenOf(route, {mode: hud.mode, overlays: hud.overlays.filter((overlay) => overlay === "choices")});
}

const text = (value: JsonValue | undefined): string | undefined => (typeof value === "string" ? value : typeof value === "number" ? String(value) : undefined);
const flag = (value: JsonValue | undefined): boolean | undefined => (typeof value === "boolean" ? value : undefined);
const percent = (value: JsonValue | undefined): number | undefined =>
  (typeof value === "number" && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : undefined);

/** A slot's time as the engine reads it ("2026/10/17 21:10" → "2026-10-17T21:10"); null when it is not a date. */
export function saveDate(subtitle: string): string | null {
  const match = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})[ T](\d{1,2}):(\d{2})$/u.exec(subtitle.trim());
  if (!match) return null;
  const two = (part: string) => part.padStart(2, "0");
  return `${match[1]}-${two(match[2]!)}-${two(match[3]!)}T${two(match[4]!)}:${match[5]}`;
}

/** The sample data the sketch draws, as the engine reads it. */
export function engineSampleData(mock: MockState, input: {locale: string; languages: readonly string[]; nvl?: boolean; confirm?: string;
  variables?: Readonly<Record<string, JsonValue>>}): UiSampleData {
  const values = mock.values;
  const lists = mock.lists;
  const slots = (lists["saveLoad.slots"] ?? []).map((slot, index): SampleSlot => {
    const number = typeof slot.number === "number" ? slot.number - 1 : index;
    if (slot.occupied === false) return {slot: number, empty: true};
    const subtitle = text(slot.subtitle) ?? "";
    const date = saveDate(subtitle);
    return {
      slot: number,
      chapter: text(slot.title) ?? "",
      ...(date ? {date} : subtitle ? {subtitle} : {}),
      comment: text(slot.comment) ?? "",
      // "": no picture (as the sketch shows it); left out, the engine would pick one.
      image: text(slot.image) ?? "",
      ...(text(slot.line) ? {line: text(slot.line)} : {}),
      ...(text(slot.speaker) ? {speaker: text(slot.speaker)} : {}),
      ...(slot.group === "quick" || slot.group === "auto" ? {group: slot.group} : {}),
    };
  });
  // Extension data the sample sets (a pack's `uiData` sample, or a value typed under 進階): `ext.` paths only, as the engine takes them.
  const data: Record<string, JsonValue> = {};
  for (const [path, value] of Object.entries(values)) if (/^ext\.[^.]+\.[^.]/u.test(path) && value !== null && value !== undefined) data[path] = value;
  const nvlText = text(values["dialogue.nvlText"]) ?? "";
  const nvl = input.nvl ?? values["dialogue.nvl"] === true;
  const hasSpeaker = values["dialogue.hasSpeaker"] !== false;
  const languages = input.languages.length > 0 ? [...input.languages] : [input.locale];
  const settings: Record<string, JsonValue> = {language: input.locale, languages};
  for (const [field, path] of [["master", "settings.masterValue"], ["bgm", "settings.bgmValue"], ["se", "settings.seValue"], ["voice", "settings.voiceValue"]] as const) {
    const value = percent(values[path]);
    if (value !== undefined) settings[field] = value;
  }
  const speed = values["settings.textSpeedValue"];
  if (typeof speed === "number" && Number.isFinite(speed)) settings.textSpeed = Math.min(120, Math.max(0, speed));
  return {
    format: uiSampleDataFormat,
    version: uiSampleDataVersion,
    locale: input.locale,
    saves: {page: 1, slots},
    backlog: (lists["backlog.entries"] ?? []).map((entry) => ({
      ...(text(entry.speaker) ? {speaker: text(entry.speaker)} : {}),
      text: text(entry.text) ?? "",
      ...(flag(entry.voice) ? {voice: true} : {}),
      ...(flag(entry.choice) ? {choice: true} : {}),
    })),
    choices: {options: (lists["dialogue.choices"] ?? []).map((choice) => text(choice.text) ?? "").filter((option) => option !== ""), timed: false},
    dialogue: {
      speaker: hasSpeaker && !nvl ? text(values["dialogue.speaker"]) ?? "" : "",
      text: text(values["dialogue.text"]) ?? "",
      nvl,
      nvlLines: nvlText.split("\n").filter((line) => line.trim() !== "").map((line) => ({text: line})),
    },
    ...(text(values["input.prompt"]) !== undefined || text(values["input.value"]) !== undefined ? {input: {
      ...(text(values["input.prompt"]) !== undefined ? {prompt: text(values["input.prompt"])} : {}),
      ...(text(values["input.value"]) !== undefined ? {value: text(values["input.value"])} : {}),
    }} : {}),
    ...(input.confirm ? {confirm: {operation: input.confirm}} : {}),
    settings,
    gallery: (lists["gallery.items"] ?? []).map((item) => ({
      title: text(item.title) ?? "",
      image: text(item.image) ?? "",
      locked: item.locked === true,
    })),
    ...(input.variables && Object.keys(input.variables).length > 0 ? {variables: {...input.variables}} : {}),
    ...(Object.keys(data).length > 0 ? {data} : {}),
  };
}
