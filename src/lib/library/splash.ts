// Startup (splash) screens. The PrismatiX one is also what `prismatix create`
// puts in every new project (packages/cli/src/starter.ts writes the same
// layout), so the two stay in step.

import type {JsonValue} from "../screens/model.ts";
import {node, px, say, screenDocument, show, text, type Ctx} from "./kit.ts";
import type {StudioDocument} from "../screens/model.ts";

/** Where the logo images go in a project. */
export const prismatixLogo = {
  folder: "Content/UI/PrismatiX",
  mark: "Content/UI/PrismatiX/prismatix-mark.png",
  wordmark: "Content/UI/PrismatiX/prismatix-wordmark.png",
  notice: "Content/UI/PrismatiX/NOTICE.md",
  /** Natural sizes of the shipped images. */
  markSize: [960, 880] as const,
  wordmarkSize: [1096, 203] as const,
};

// Fixed ids: the splash's enter/exit animation targets its Logo group.
const ids = {
  logo: "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b11",
  enter: "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b12",
  exit: "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b13",
  enterTrack: "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b14",
  exitTrack: "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b15",
  enterState: "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b16",
  exitState: "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b17",
  keys: ["5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b18", "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b19",
    "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b1a", "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b1b"],
};

/**
 * The `enter` and `exit` animations the Player plays on a startup screen
 * (`player.splashes` enterAnimation/exitAnimation): `target` fades in, then out.
 */
export function splashAnimations(target: string, enterSeconds = 0.6, exitSeconds = 0.7): JsonValue {
  const track = (id: string, keys: [string, number, number, string][]) => ({
    id, nodeId: target, property: "opacity",
    keys: keys.map(([key, time, value, easing]) => ({id: key, time, value, easing, interpolation: "linear"})),
  });
  return {
    clips: [
      {id: ids.enter, name: "enter", duration: enterSeconds, loop: false,
        tracks: [track(ids.enterTrack, [[ids.keys[0]!, 0, 0, "easeOut"], [ids.keys[1]!, enterSeconds, 1, "linear"]])]},
      {id: ids.exit, name: "exit", duration: exitSeconds, loop: false,
        tracks: [track(ids.exitTrack, [[ids.keys[2]!, 0, 1, "easeIn"], [ids.keys[3]!, exitSeconds, 0, "linear"]])]},
    ],
    stateMachine: {
      entryStateId: ids.enterState, parameters: [], transitions: [],
      states: [
        {id: ids.enterState, name: "enter", clipId: ids.enter, position: {x: 0, y: 0}},
        {id: ids.exitState, name: "exit", clipId: ids.exit, position: {x: 240, y: 0}},
      ],
    },
  };
}

/** The `player.splashes` entry that shows a splash route's screen. */
export function splashEntry(source: string, minimumDuration = 2.8): Record<string, JsonValue> {
  return {scene: source, minimumDuration, skippable: true, skipAllowedAfter: 0.4};
}

/**
 * "Made with PrismatiX": the faceted prism over the wordmark on near-black,
 * fading in (the mark grows slightly, the wordmark rises after it) and out.
 */
export function prismatixSplash(ctx: Ctx): StudioDocument {
  const cx = ctx.w / 2;
  const cy = ctx.h / 2;
  const markW = px(ctx, 132);
  const markH = Math.round(markW * prismatixLogo.markSize[1] / prismatixLogo.markSize[0]);
  const wordH = px(ctx, 46);
  const wordW = Math.round(wordH * prismatixLogo.wordmarkSize[0] / prismatixLogo.wordmarkSize[1]);
  const y = (value: number) => Math.round(cy + px(ctx, value));
  const children = [
    text(ctx, "Caption", {x: 0, y: y(-128), w: ctx.w, h: px(ctx, 32)}, say(ctx, {zh: "Made with", en: "Made with"}), {
      size: 22, color: "#FFFFFF61", align: "Center", valign: "Center", extra: {showTransition: show(ctx, 0.8, {delay: 0.5, ease: "cubic"})},
    }),
    node("Image", {
      name: "Mark", path: prismatixLogo.mark, position: [Math.round(cx - markW / 2), y(-74)], size: [markW, markH], scaleMode: "Fit",
      showTransition: show(ctx, 1.1, {scale: 0.9, ease: "cubic"}),
    }),
    node("Image", {
      name: "Wordmark", path: prismatixLogo.wordmark, position: [Math.round(cx - wordW / 2), y(74)], size: [wordW, wordH], scaleMode: "Fit",
      showTransition: show(ctx, 0.9, {y: 12, delay: 0.3, ease: "cubic"}),
    }),
  ];
  const logo = node("Group", {name: "Logo", id: ids.logo, fill: true}, children);
  const doc = screenDocument("Splash", ctx, "SplashRoot", [node("ColorRect", {name: "Backdrop", fill: true, color: "#08080AFF"}), logo],
    {animations: splashAnimations(ids.logo)});
  return doc;
}

/** The game's own name as a quiet studio card, for a second startup screen. */
export function studioSplash(ctx: Ctx, brand: string): StudioDocument {
  const logo = node("Group", {name: "Logo", id: "6c2a1d4f-8b5e-4f3b-8d2c-3a7e9f0b1c21", fill: true}, [
    text(ctx, "Brand", {x: 0, y: Math.round(ctx.h / 2 - px(ctx, 60)), w: ctx.w, h: px(ctx, 96)}, brand, {
      size: 64, color: "#F2F2F2FF", align: "Center", valign: "Center", extra: {showTransition: show(ctx, 1, {scale: 0.96, ease: "cubic"})},
    }),
    node("ColorRect", {name: "Rule", position: [Math.round(ctx.w / 2 - px(ctx, 28)), Math.round(ctx.h / 2 + px(ctx, 52))], size: [px(ctx, 56), Math.max(1, px(ctx, 2))],
      color: "#FFFFFF4D", showTransition: show(ctx, 0.8, {delay: 0.35, wipe: "left"})}),
    text(ctx, "Presents", {x: 0, y: Math.round(ctx.h / 2 + px(ctx, 74)), w: ctx.w, h: px(ctx, 36)}, "presents", {
      size: 24, color: "#FFFFFF73", align: "Center", valign: "Center", extra: {showTransition: show(ctx, 0.8, {delay: 0.55, ease: "cubic"})},
    }),
  ]);
  return screenDocument("StudioSplash", ctx, "SplashRoot", [node("ColorRect", {name: "Backdrop", fill: true, color: "#000000FF"}), logo], {
    animations: renameAnimation(splashAnimations("6c2a1d4f-8b5e-4f3b-8d2c-3a7e9f0b1c21"), "6c2a1d4f"),
  });
}

/** A content notice ("this is a work of fiction..."), common before a VN's title. */
export function noticeSplash(ctx: Ctx): StudioDocument {
  const id = "7d3b2e5a-9c6f-4a4c-9e3d-4b8f0a1c2d31";
  const width = Math.min(ctx.w - px(ctx, 160), px(ctx, 1100));
  const left = Math.round((ctx.w - width) / 2);
  const logo = node("Group", {name: "Logo", id, fill: true}, [
    text(ctx, "Heading", {x: left, y: Math.round(ctx.h / 2 - px(ctx, 150)), w: width, h: px(ctx, 48)},
      say(ctx, {zh: "注意事項", en: "Before you play", ja: "ご注意"}), {size: 32, color: "#F2F2F2FF", align: "Center", valign: "Center"}),
    node("ColorRect", {name: "Rule", position: [Math.round(ctx.w / 2 - px(ctx, 24)), Math.round(ctx.h / 2 - px(ctx, 84))], size: [px(ctx, 48), Math.max(1, px(ctx, 2))], color: "#FFFFFF40"}),
    text(ctx, "Body", {x: left, y: Math.round(ctx.h / 2 - px(ctx, 52)), w: width, h: px(ctx, 180)},
      say(ctx, {
        zh: "本作品純屬虛構，與真實人物、團體及事件無關。\n遊玩時請保持室內明亮，並與螢幕保持適當距離。",
        en: "This story is a work of fiction. Any resemblance to real people,\ngroups or events is coincidental. Please play in a well-lit room.",
        ja: "この物語はフィクションです。実在の人物・団体・事件とは関係ありません。\n部屋を明るくして、画面から離れてお楽しみください。",
      }), {size: 26, color: "#FFFFFFB3", align: "Center", wrap: true}),
  ]);
  return screenDocument("Notice", ctx, "SplashRoot", [node("ColorRect", {name: "Backdrop", fill: true, color: "#000000FF"}), logo], {
    animations: renameAnimation(splashAnimations(id), "7d3b2e5a"),
  });
}

/** The same animations with fresh ids (each document's ids are its own). */
function renameAnimation(value: JsonValue, prefix: string): JsonValue {
  return JSON.parse(JSON.stringify(value).replaceAll("5b1f0c3e", prefix)) as JsonValue;
}
