// Story snippets and Motion presets of the library: lines inserted at the
// Story cursor, Player transition settings, rule-image transitions and
// character reactions. Everything here is something the Player plays.

import type {JsonValue} from "../screens/model.ts";
import {say, type Ctx} from "./kit.ts";

/** Names in a snippet that must not clash with the scene's own labels and variables. */
export interface Unique {
  /** A suffix that makes `name` unused in the scene ("" when it already is). */
  (name: string): string;
}

export interface Snippet {
  lines: string[];
}

/** A crossroads: a choice sets a flag, both branches meet again, and the flag changes a later line. */
export function branchWithFlag(ctx: Ctx, unique: Unique): Snippet {
  const flag = `went_roof${unique("went_roof")}`;
  const point = `crossroads${unique("crossroads")}`;
  const roof = `roof${unique("roof")}`;
  const room = `classroom${unique("classroom")}`;
  const after = `after_school${unique("after_school")}`;
  const t = (zh: string, en: string, ja: string) => say(ctx, {zh, en, ja});
  return {lines: [
    `[var ${flag}=false]`,
    `*${point}`,
    t("放學的鐘聲響了。要去哪裡呢？", "The last bell rings. Where to?", "放課後のチャイムが鳴った。どこへ行こう？"),
    "[choice]",
    `- ${t("去屋頂看看", "Go up to the roof", "屋上へ行く")} -> ${roof}`,
    `- ${t("留在教室", "Stay in the classroom", "教室に残る")} -> ${room}`,
    "[endchoice]",
    `*${roof}`,
    `[set ${flag}=true]`,
    t("屋頂的風很大，整座城市都在腳下。", "The wind is strong up here; the whole town lies below.", "屋上の風は強く、街全体が足元に広がっている。"),
    `[jump ${after}]`,
    `*${room}`,
    t("教室裡只剩下夕陽和粉筆的味道。", "Only the sunset and the smell of chalk remain.", "教室には夕日とチョークの匂いだけが残っていた。"),
    `*${after}`,
    `[if ${flag}]`,
    t("（耳邊好像還留著屋頂上的風聲。）", "(The roof's wind still seems to ring in your ears.)", "（屋上の風の音が、まだ耳に残っている気がする。）"),
    "[else]",
    t("（今天就這樣靜靜地結束了。）", "(The day ends quietly.)", "（今日は静かに終わっていく。）"),
    "[endif]",
  ]};
}

/** Affection points: each answer adds to a score that a later [if] reads. */
export function affectionChoice(ctx: Ctx, unique: Unique): Snippet {
  const score = `affection${unique("affection")}`;
  const kind = `kind_answer${unique("kind_answer")}`;
  const cold = `cold_answer${unique("cold_answer")}`;
  const next = `answered${unique("answered")}`;
  const t = (zh: string, en: string, ja: string) => say(ctx, {zh, en, ja});
  return {lines: [
    `[var ${score}=0]`,
    t("「明天……也能一起回家嗎？」", "\"Can we walk home together tomorrow too?\"", "「明日も……一緒に帰れる？」"),
    "[choice]",
    `- ${t("當然可以", "Of course", "もちろん")} -> ${kind}`,
    `- ${t("看情況吧", "We'll see", "どうかな")} -> ${cold}`,
    "[endchoice]",
    `*${kind}`,
    `[add ${score} 1]`,
    t("她的笑容一下子亮了起來。", "Her face lights up.", "彼女の表情がぱっと明るくなった。"),
    `[jump ${next}]`,
    `*${cold}`,
    t("她低下頭，沒有再說什麼。", "She looks down and says nothing more.", "彼女はうつむいて、それ以上何も言わなかった。"),
    `*${next}`,
    `[if ${score} > 0]`,
    t("（下次見面，一定要早一點到。）", "(Next time, be there early.)", "（次は、もっと早く行こう。）"),
    "[endif]",
  ]};
}

/** Asks the player for the hero's name and uses it at once. */
export function nameEntry(ctx: Ctx, unique: Unique): Snippet {
  const name = `hero${unique("hero")}`;
  const fallback = say(ctx, {zh: "直哉", en: "Alex", ja: "直哉"});
  return {lines: [
    `[var ${name}="${fallback}"]`,
    `[input var=${name} prompt="${say(ctx, {zh: "請輸入主角的名字", en: "What is your name?", ja: "主人公の名前を入力してください"})}" default=${fallback} max=8]`,
    say(ctx, {zh: "「……我叫{name}。」", en: "\"...My name is {name}.\"", ja: "「……{name}だ。」"}).replace("{name}", `{${name}}`),
  ]};
}

/** A chapter opener: sets the chapter (save slots show it) and shows the chapter card. */
export function chapterOpener(ctx: Ctx): Snippet {
  return {lines: [
    `[chapter ${say(ctx, {zh: "第一章　初光", en: "Chapter One: First Light", ja: "第一章　はじまりの光"})}]`,
    "[ui route=chapter operation=push]",
  ]};
}

/** An ending: hide the HUD, roll the credits, return the HUD and end. */
export function endingRoll(ctx: Ctx, game: string): Snippet {
  return {lines: [
    "[hud visible=false]",
    "[credits duration=40s size=32]",
    `# ${game}`,
    "",
    `# ${say(ctx, {zh: "劇本", en: "Story", ja: "シナリオ"})}`,
    say(ctx, {zh: "你的名字", en: "Your Name", ja: "あなたの名前"}),
    "",
    `# ${say(ctx, {zh: "製作", en: "Made with", ja: "制作"})}`,
    "PrismatiX",
    "[endcredits]",
    "[hud visible=true]",
    "[end]",
  ]};
}

// Transitions ------------------------------------------------------------------------

/** `player.presentationTransitions` presets: how every screen change and load looks. */
export const transitionPresets: Record<string, Record<string, JsonValue>> = {
  soft: {routePreset: "crossfade", routeDuration: 0.35, loadPreset: "fade", loadDuration: 0.9, titlePreset: "crossfade", titleDuration: 0.8, splashPreset: "crossfade", splashDuration: 0.6},
  black: {routePreset: "fade", routeDuration: 0.5, loadPreset: "fade", loadDuration: 1.2, titlePreset: "fade", titleDuration: 1.2, splashPreset: "fade", splashDuration: 1},
  slide: {routePreset: "slide-left", routeDuration: 0.4, loadPreset: "fade", loadDuration: 0.8, titlePreset: "crossfade", titleDuration: 0.7, splashPreset: "crossfade", splashDuration: 0.6},
  snappy: {routePreset: "crossfade", routeDuration: 0.15, loadPreset: "crossfade", loadDuration: 0.3, titlePreset: "crossfade", titleDuration: 0.3, splashPreset: "crossfade", splashDuration: 0.3},
};

/** Rule images shipped with the library (grayscale; dark changes first). */
export const ruleIds = ["iris-in", "diagonal", "blinds", "clock", "noise", "wipe-left"] as const;
export type RuleId = (typeof ruleIds)[number];

/** A whole-screen transition through a rule image. */
export function ruleTransition(rule: RuleId, seconds = 1.2, vague = 64): Snippet {
  return {lines: [`[transition ${seconds}s rule=${rule} vague=${vague}]`]};
}

/** Character reactions with the engine's [act] presets (one runs at a time per character). */
export const reactionPresets = ["hop", "startle", "nod", "bow", "tremble", "jump"] as const;
export type Reaction = (typeof reactionPresets)[number];

export function reaction(alias: string, preset: Reaction): Snippet {
  return {lines: [`[act ${alias} ${preset}]`]};
}
