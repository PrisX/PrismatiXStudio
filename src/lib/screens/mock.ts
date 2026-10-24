// Sample data for previewing a screen: what the Player would publish while a
// game runs (a speaker, a line, three choices, save slots...). The author can
// override any path in the Preview panel; `player.uiData` from the manifest is
// used as-is because it is the game's own initial data.

import type {JsonValue} from "./model.ts";

export interface MockState {
  values: Record<string, JsonValue>;
  lists: Record<string, Record<string, JsonValue>[]>;
}

export interface MockLocale {
  speaker: string;
  line: string;
  nvl: string;
  choices: string[];
  chapter: string;
  music: string;
  prompt: string;
  slotTitle: string;
  backlog: {speaker: string; text: string}[];
  preview: string;
}

export const mockText: Record<"zh-TW" | "en", MockLocale> = {
  "zh-TW": {
    speaker: "小光",
    line: "今天的天空好像特別清澈呢。要不要一起去山丘上看星星？",
    nvl: "夜風輕輕吹過草地。\n遠方的城市燈火一盞一盞亮起，像是另一片落在地上的星空。",
    choices: ["一起去看星星", "留在房間聊天", "改天再說吧"],
    chapter: "第一章　初光",
    music: "♪ 黃昏的約定",
    prompt: "請輸入主角的名字",
    slotTitle: "第一章　初光",
    backlog: [
      {speaker: "小光", text: "你終於來了！我等了好久喔。"},
      {speaker: "", text: "她笑著朝我揮手，夕陽把影子拉得好長。"},
      {speaker: "我", text: "抱歉，路上耽擱了一下。"},
      {speaker: "小光", text: "那今天就罰你陪我看完所有的星星。"},
      {speaker: "", text: "山丘上的風帶著青草的味道。"},
      {speaker: "小光", text: "你看，第一顆星星亮起來了。"},
    ],
    preview: "文字會以這個速度出現。",
  },
  en: {
    speaker: "Hikari",
    line: "The sky looks especially clear today. Want to watch the stars on the hill together?",
    nvl: "A night breeze moved across the grass.\nOne by one the city lights came on, like a second sky fallen to the ground.",
    choices: ["Watch the stars together", "Stay in and talk", "Maybe another day"],
    chapter: "Chapter 1  First Light",
    music: "♪ A Promise at Dusk",
    prompt: "Enter the hero's name",
    slotTitle: "Chapter 1  First Light",
    backlog: [
      {speaker: "Hikari", text: "You finally made it! I've been waiting forever."},
      {speaker: "", text: "She waved, smiling, the sunset stretching her shadow long."},
      {speaker: "Me", text: "Sorry, I got held up on the way."},
      {speaker: "Hikari", text: "Then as punishment, you have to watch every star with me."},
      {speaker: "", text: "The wind on the hill smelled of grass."},
      {speaker: "Hikari", text: "Look, the first star is out."},
    ],
    preview: "Text appears at this speed.",
  },
};

/** Paths the Player publishes that hide things by default while previewing. */
const falseByDefault = [
  "input.visible", "dialog.visible", "dialog.skipNext", "saveLoad.pending.visible", "saveLoad.pending.copy", "saveLoad.pending.move",
  "saveLoad.comment.visible", "saveLoad.error.visible", "saveLoad.confirm.visible", "title.confirm.visible", "system.confirm.visible",
  "hud.auto", "hud.skip", "dialogue.nvl", "settings.muted.master", "settings.muted.bgm", "settings.muted.se", "settings.muted.voice",
  "platform.touch", "platform.mobile", "settings.previewWaiting", "item.pending",
];

export function defaultMock(locale: "zh-TW" | "en", uiData: Record<string, JsonValue> = {}): MockState {
  const text = mockText[locale];
  const values: Record<string, JsonValue> = {
    "dialogue.speaker": text.speaker,
    "dialogue.text": text.line,
    "dialogue.nvlText": text.nvl,
    "dialogue.hasSpeaker": true,
    // The speaking character's own name plate (nameStyle.plate), when it has one.
    "dialogue.speakerPlate": "",
    "dialogue.hasSpeakerPlate": false,
    "dialogue.waiting": true,
    "chapter.title": text.chapter,
    "chapter.number": "1",
    "music.title": text.music,
    "input.prompt": text.prompt,
    "settings.preview": text.preview,
    "settings.masterValue": 100, "settings.bgmValue": 80, "settings.seValue": 100, "settings.voiceValue": 100, "settings.textSpeedValue": 60,
    "hud.dockShown": true,
    "hud.modeState": "",
    "platform.desktop": true,
    "platform.os": "windows",
    "saveLoad.page1": true,
    "settings.page1": true,
  };
  for (const path of falseByDefault) values[path] = false;
  const lists: MockState["lists"] = {
    "dialogue.choices": text.choices.map((label, index) => ({key: `c${index}`, text: label, index})),
    "saveLoad.slots": Array.from({length: 9}, (_, index) => ({
      key: index, number: index + 1, argument: String(index), occupied: index < 4,
      title: index < 4 ? text.slotTitle : "", subtitle: index < 4 ? `2026/10/${String(17 - index).padStart(2, "0")} 21:${String(10 + index * 7).padStart(2, "0")}` : "",
      comment: index === 0 ? (locale === "en" ? "Before the hill" : "上山前") : "", pending: false, enabled: true, image: "",
    })),
    "backlog.entries": text.backlog.map((entry, index) => ({key: index, speaker: entry.speaker, text: entry.text, voice: index % 3 === 0, choice: false})),
    "gallery.items": Array.from({length: 8}, (_, index) => ({key: `cg${index}`, title: `CG ${index + 1}`, image: "", enabled: index < 5, locked: index >= 5})),
  };
  for (const [path, value] of Object.entries(uiData)) {
    if (Array.isArray(value)) lists[path] = value.filter((item): item is Record<string, JsonValue> => !!item && typeof item === "object" && !Array.isArray(item));
    else values[path] = value;
  }
  return {values, lists};
}

/** Player-filled controls found by name, and the data the Player puts in them. */
export const namedTextPaths: Record<string, string> = {
  Speaker: "dialogue.speaker",
  Dialogue: "dialogue.text",
  NVLText: "dialogue.nvlText",
  ModeState: "hud.modeState",
  ChapterNotice: "chapter.title",
  MusicNotice: "music.title",
  FlowSelectedHeading: "chapter.title",
};

/** Named panels the Player shows or hides itself. */
export const namedVisibility: Record<string, string> = {
  NVLPanel: "dialogue.nvl",
  ADVPanel: "!dialogue.nvl",
  NVLText: "dialogue.nvl",
};

/** Player-filled lists without an authored item template. */
export const namedLists: Record<string, {path: string; kind: "slots" | "entries" | "choices" | "gallery"}> = {
  Slots: {path: "saveLoad.slots", kind: "slots"},
  Entries: {path: "backlog.entries", kind: "entries"},
  Choices: {path: "dialogue.choices", kind: "choices"},
  Items: {path: "gallery.items", kind: "gallery"},
};

export function lookup(state: MockState, path: string, item?: Record<string, JsonValue>): JsonValue | undefined {
  if (path.startsWith("item.") && item) return item[path.slice(5)];
  return state.values[path];
}

/** A visibleWhen/enabledWhen condition under the mock data. Unknown paths count as true. */
export function condition(state: MockState, expression: string, item?: Record<string, JsonValue>): boolean {
  const negate = expression.startsWith("!");
  const path = negate ? expression.slice(1) : expression;
  const value = lookup(state, path, item);
  const truthy = value === undefined ? true : value === true || (typeof value === "number" && value !== 0) || (typeof value === "string" && value !== "");
  return negate ? !truthy : truthy;
}
