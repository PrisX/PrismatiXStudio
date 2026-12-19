// The states the stock Player's HUD can be in, as the data it publishes for
// each (GalgameUI::RefreshHUD, PlayerApp::PublishDialog, BeginTextInput):
//
//   ADV / NVL        dialogue.nvl; dialogue.hasSpeaker is false in NVL
//   choices showing  dialogue.choices filled, dialogue.waiting false
//   name input       input.visible, input.prompt (the story waits: [input])
//   confirm dialog   dialog.visible (player.confirmations asks first)
//   auto / skip      hud.auto / hud.skip, and the ModeState label's text
//   HUD hidden       nothing of the HUD is drawn; a click shows it again
//
// The preview picks one mode and any compatible overlays; each state is the
// sample data the canvas draws from, plus what the Player does with a click
// (hit-test.ts). No React or app imports, so node can run it in tests.

import {conditionPaths} from "./conditions.ts";
import {mockLanguage, mockText, type MockState} from "./mock.ts";
import {record, str, walk, type JsonValue, type StudioDocument} from "./model.ts";

export type HudMode = "adv" | "nvl";
export type HudOverlay = "choices" | "input" | "confirm" | "auto" | "skip" | "hidden";

export interface HudState {
  mode: HudMode;
  overlays: HudOverlay[];
}

export const hudOverlays: readonly HudOverlay[] = ["choices", "input", "confirm", "auto", "skip", "hidden"];
export const defaultHudState: HudState = {mode: "adv", overlays: []};

/**
 * Overlays the Player never shows together; turning one on turns these off.
 * The story waits on one choice or one prompt at a time, and both stop auto and skip; skip and auto exclude each
 * other; choices bring a hidden message window back; a confirmation cannot
 * open over a hidden HUD.
 */
const excludes: Record<HudOverlay, HudOverlay[]> = {
  choices: ["input", "auto", "skip", "hidden"],
  input: ["choices", "auto", "skip", "hidden"],
  confirm: ["hidden"],
  auto: ["skip", "choices", "input"],
  skip: ["auto", "choices", "input"],
  hidden: ["choices", "confirm", "input"],
};

export function toggleOverlay(state: HudState, overlay: HudOverlay, on: boolean): HudState {
  const rest = state.overlays.filter((item) => item !== overlay && (!on || !excludes[overlay].includes(item)));
  return {mode: state.mode, overlays: on ? hudOverlays.filter((item) => item === overlay || rest.includes(item)) : rest};
}

export function sameHudState(a: HudState, b: HudState): boolean {
  return a.mode === b.mode && a.overlays.length === b.overlays.length && a.overlays.every((item) => b.overlays.includes(item));
}

/** What the Player's input handling depends on in a state. */
export interface HudFlags {
  /** The story waits on a choice: a click elsewhere does not advance. */
  choice: boolean;
  /** [input] is open: only input.accept / input.cancel / app.quit run. */
  input: boolean;
  /** A confirmation is open: the story waits behind it. */
  dialog: boolean;
  /** The HUD is hidden: nothing is drawn and a click shows it again. */
  hidden: boolean;
}

export function hudFlags(state: HudState): HudFlags {
  const has = (overlay: HudOverlay) => state.overlays.includes(overlay);
  return {choice: has("choices"), input: has("input"), dialog: has("confirm"), hidden: has("hidden")};
}

/** Paths a state sets; picking a state drops the author's overrides of them. */
export const hudStatePaths = [
  "dialogue.nvl", "dialogue.hasSpeaker", "dialogue.hasSpeakerPlate", "dialogue.waiting", "dialogue.choices", "input.visible", "dialog.visible", "dialog.skipNext",
  "hud.auto", "hud.skip", "hud.modeState",
];

/** The sample data for `state`, on top of the screen's base preview data. */
export function applyHudState(base: MockState, state: HudState, locale: string): MockState {
  const has = (overlay: HudOverlay) => state.overlays.includes(overlay);
  const nvl = state.mode === "nvl";
  const auto = has("auto");
  const skip = has("skip");
  const speaker = base.values["dialogue.speaker"];
  const plate = base.values["dialogue.speakerPlate"];
  const hasSpeaker = !nvl && typeof speaker === "string" && speaker !== "";
  const sample = base.lists["dialogue.choices"]?.length ? base.lists["dialogue.choices"] : mockText[mockLanguage(locale)].choices.slice(0, 3).map((text, index) => ({key: `c${index}`, text, index}));
  const values: Record<string, JsonValue> = {
    ...base.values,
    "dialogue.nvl": nvl,
    "dialogue.hasSpeaker": hasSpeaker,
    // A speaker's own plate shows only while someone speaks.
    "dialogue.hasSpeakerPlate": hasSpeaker && typeof plate === "string" && plate !== "",
    // The click-wait mark shows while a line waits for a click.
    "dialogue.waiting": !has("choices") && !has("input"),
    "input.visible": has("input"),
    "dialog.visible": has("confirm"),
    "dialog.skipNext": false,
    "hud.auto": auto,
    "hud.skip": skip,
    // The text the Player writes into a label named ModeState.
    "hud.modeState": `${auto ? "● AUTO  " : ""}${skip ? "▶▶ SKIP" : ""}`,
  };
  if (has("choices")) values["hud.dockShown"] = true;
  return {values, lists: {...base.lists, "dialogue.choices": has("choices") ? sample : []}};
}

/** The single states a screen is checked in (combinations only add blocking). */
export const checkedHudStates: HudState[] = [
  defaultHudState,
  {mode: "nvl", overlays: []},
  {mode: "adv", overlays: ["choices"]},
  {mode: "adv", overlays: ["input"]},
  {mode: "adv", overlays: ["confirm"]},
  {mode: "adv", overlays: ["auto"]},
  {mode: "adv", overlays: ["skip"]},
];

const hudPaths = /^(dialogue\.|input\.visible|dialog\.visible|hud\.(auto|skip|modeState))/u;
const hudNames = new Set(["Speaker", "Dialogue", "NVLText", "NVLPanel", "ADVPanel", "MessageWindow", "ChoiceList", "Choices", "TextInput", "ModeState"]);

/**
 * Whether the screen shows the Player's HUD states: the HUD route, or a
 * screen that reads the data or names the controls the HUD is driven by.
 */
export function isHudScreen(doc: StudioDocument, route: string | undefined): boolean {
  if (route === "hud") return true;
  let found = false;
  walk(doc.nodes, (node) => {
    if (found) return false;
    const props = node.props;
    const bind = record(props.bind) ?? {};
    const paths = [str(props.visibleWhen), str(props.enabledWhen), str(record(props.items)?.path),
      ...Object.values(bind).map((value) => (typeof value === "string" ? value : str(record(value)?.path)))];
    if (paths.flatMap((path) => conditionPaths(path)).some((path) => hudPaths.test(path)) || hudNames.has(str(props.name) ?? "")) found = true;
  });
  return found;
}
