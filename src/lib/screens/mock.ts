// Sample data for previewing a screen: what the Player would publish while a
// game runs (a speaker, a line, three choices, save slots...). The author can
// override any path in the Preview panel; `player.uiData` from the manifest is
// used as-is because it is the game's own initial data.

import {evaluateCondition} from "./conditions.ts";
import type {JsonValue} from "./model.ts";
import {stockLanguageOf, stockStringKey, stockTexts, stockLanguages, type StockLanguage} from "./stock-text.ts";

export interface MockState {
  values: Record<string, JsonValue>;
  lists: Record<string, Record<string, JsonValue>[]>;
}

export interface MockLocale {
  speaker: string;
  /** A long name, for checking that name plates and slots hold one. */
  longSpeaker: string;
  line: string;
  nvl: string;
  /** Four options; a preview shows two to four of them. */
  choices: string[];
  /** Longer options, for checking that a menu holds them. */
  longChoices: string[];
  chapter: string;
  longChapter: string;
  music: string;
  prompt: string;
  slotTitle: string;
  backlog: {speaker: string; text: string}[];
  preview: string;
}

/** The sample languages: the ones the Player has its own words in. */
export type MockLanguage = StockLanguage;

export const mockText: Record<MockLanguage, MockLocale> = {
  "zh-TW": {
    speaker: "小光",
    longSpeaker: "艾莉西亞・馮・羅森堡",
    line: "今天的天空好像特別清澈呢。要不要一起去山丘上看星星？",
    nvl: "夜風輕輕吹過草地。\n遠方的城市燈火一盞一盞亮起，像是另一片落在地上的星空。",
    choices: ["一起去看星星", "留在房間聊天", "改天再說吧", "什麼也不說"],
    longChoices: ["帶著望遠鏡和熱可可，一起爬上山丘看星星", "留在溫暖的房間裡，聊一整晚彼此的事", "今天好像有點累了，改天再約她出來吧", "什麼也不說，只是靜靜地陪在她身邊"],
    chapter: "第一章　初光",
    longChapter: "第十二章　在星光落下的山丘上，我們許下的約定",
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
  "zh-CN": {
    speaker: "小光",
    longSpeaker: "艾莉西亚・冯・罗森堡",
    line: "今天的天空好像特别清澈呢。要不要一起去山丘上看星星？",
    nvl: "夜风轻轻吹过草地。\n远方的城市灯火一盏一盏亮起，像是另一片落在地上的星空。",
    choices: ["一起去看星星", "留在房间聊天", "改天再说吧", "什么也不说"],
    longChoices: ["带着望远镜和热可可，一起爬上山丘看星星", "留在温暖的房间里，聊一整晚彼此的事", "今天好像有点累了，改天再约她出来吧", "什么也不说，只是静静地陪在她身边"],
    chapter: "第一章　初光",
    longChapter: "第十二章　在星光落下的山丘上，我们许下的约定",
    music: "♪ 黄昏的约定",
    prompt: "请输入主角的名字",
    slotTitle: "第一章　初光",
    backlog: [
      {speaker: "小光", text: "你终于来了！我等了好久哦。"},
      {speaker: "", text: "她笑着朝我挥手，夕阳把影子拉得好长。"},
      {speaker: "我", text: "抱歉，路上耽搁了一下。"},
      {speaker: "小光", text: "那今天就罚你陪我看完所有的星星。"},
      {speaker: "", text: "山丘上的风带着青草的味道。"},
      {speaker: "小光", text: "你看，第一颗星星亮起来了。"},
    ],
    preview: "文字会以这个速度出现。",
  },
  ja: {
    speaker: "ひかり",
    longSpeaker: "アレクサンドラ・フォン・ローゼンベルク",
    line: "今日の空、なんだか特別に澄んでるね。一緒に丘の上で星を見ない？",
    nvl: "夜風がそっと草原を渡っていく。\n遠くの街の灯りがひとつ、またひとつと灯り、地上に落ちたもうひとつの星空のようだった。",
    choices: ["一緒に星を見に行く", "部屋で話をする", "また今度にしよう", "何も言わない"],
    longChoices: ["望遠鏡とココアを持って、一緒に丘の上まで星を見に行く", "暖かい部屋に残って、お互いのことを一晩中話す", "今日は少し疲れたから、また今度誘うことにする", "何も言わずに、ただ静かに彼女のそばにいる"],
    chapter: "第一章　はじまりの光",
    longChapter: "第十二章　星の降る丘で、ふたりが交わした約束",
    music: "♪ 黄昏の約束",
    prompt: "主人公の名前を入力してください",
    slotTitle: "第一章　はじまりの光",
    backlog: [
      {speaker: "ひかり", text: "やっと来た！ずっと待ってたんだよ。"},
      {speaker: "", text: "彼女は笑って手を振った。夕日が影を長く伸ばしている。"},
      {speaker: "僕", text: "ごめん、途中で少し遅れちゃって。"},
      {speaker: "ひかり", text: "じゃあ罰として、今日は全部の星を一緒に見てもらうからね。"},
      {speaker: "", text: "丘を渡る風は草の匂いがした。"},
      {speaker: "ひかり", text: "見て、一番星が出たよ。"},
    ],
    preview: "文字はこの速さで表示されます。",
  },
  en: {
    speaker: "Hikari",
    longSpeaker: "Alexandria Wintermoor-Valentine",
    line: "The sky looks especially clear today. Want to watch the stars on the hill together?",
    nvl: "A night breeze moved across the grass.\nOne by one the city lights came on, like a second sky fallen to the ground.",
    choices: ["Watch the stars together", "Stay in and talk", "Maybe another day", "Say nothing"],
    longChoices: ["Take the telescope and hot cocoa up the hill to watch the stars", "Stay in the warm room and talk about each other all night", "I'm a little tired today, so ask her out another time", "Say nothing at all, and simply stay quietly by her side"],
    chapter: "Chapter 1  First Light",
    longChapter: "Chapter 12  The Promise We Made on the Hill Where the Stars Fell",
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
export const falseByDefault: readonly string[] = [
  "input.visible", "dialog.visible", "dialog.skipNext", "saveLoad.pending.visible", "saveLoad.pending.copy", "saveLoad.pending.move",
  "saveLoad.comment.visible", "saveLoad.error.visible", "saveLoad.confirm.visible", "saveLoad.deleteMode", "title.confirm.visible", "system.confirm.visible",
  "hud.auto", "hud.skip", "dialogue.nvl", "settings.muted.master", "settings.muted.bgm", "settings.muted.se", "settings.muted.voice",
  "platform.touch", "platform.mobile", "settings.previewWaiting", "item.pending",
  // A timed choice's timer: the sample's choices are not timed (engine-sample.ts), as in the engine's frame.
  "dialogue.choiceTimed",
];

/**
 * How the sample data is filled in, so an author can check a screen against
 * what players will see: the language, short or long names, two to four
 * options and save slots with or without pictures.
 */
export interface SampleOptions {
  /** A locale id of the project (zh-TW, ja, en-US...); the Player's words follow its language. */
  language?: string;
  names?: "short" | "long";
  choices?: 2 | 3 | 4;
  /** Project pictures shown as the save slots' and gallery's pictures; none: empty pictures. */
  pictures?: readonly string[];
  /** The project's own locale strings for `language` (they replace the Player's words: ui.<key>). */
  strings?: Readonly<Record<string, string>>;
}

export const defaultSample = {names: "short", choices: 3} as const;

/** The sample language for a locale id (the Player's word table: zh-TW, zh-CN, ja, else en). */
export function mockLanguage(locale: string): MockLanguage {
  return stockLanguageOf(locale);
}

/** The Player's own words (stockText.<key>) in `locale`, as a project's `ui.<key>` strings replace them. */
export function stockTextValues(locale: string, strings: Readonly<Record<string, string>> = {}): Record<string, string> {
  const column = stockLanguages.indexOf(stockLanguageOf(locale));
  const values: Record<string, string> = {};
  for (const [key, words] of stockTexts) values[`stockText.${key}`] = strings[stockStringKey(key)] ?? words[column]!;
  return values;
}

export function defaultMock(locale: string, uiData: Record<string, JsonValue> = {}, sample: SampleOptions = {}): MockState {
  const language = mockLanguage(sample.language ?? locale);
  const text = mockText[language];
  const long = sample.names === "long";
  const speaker = long ? text.longSpeaker : text.speaker;
  const chapter = long ? text.longChapter : text.chapter;
  const choiceCount = sample.choices ?? defaultSample.choices;
  const choices = (long ? text.longChoices : text.choices).slice(0, Math.min(4, Math.max(2, choiceCount)));
  const pictures = sample.pictures ?? [];
  const picture = (index: number) => (pictures.length > 0 ? pictures[index % pictures.length]! : "");
  const values: Record<string, JsonValue> = {
    ...stockTextValues(sample.language ?? locale, sample.strings),
    "dialogue.speaker": speaker,
    "dialogue.text": text.line,
    "dialogue.nvlText": text.nvl,
    "dialogue.hasSpeaker": true,
    // The speaking character's own name plate (nameStyle.plate), when it has one.
    "dialogue.speakerPlate": "",
    "dialogue.hasSpeakerPlate": false,
    "dialogue.waiting": true,
    "chapter.title": chapter,
    "chapter.number": long ? "12" : "1",
    "music.title": text.music,
    "input.prompt": text.prompt,
    "settings.preview": text.preview,
    "settings.masterValue": 100, "settings.bgmValue": 80, "settings.seValue": 100, "settings.voiceValue": 100, "settings.textSpeedValue": 60,
    "hud.dockShown": true,
    "hud.modeState": "",
    "platform.desktop": true,
    "platform.os": "windows",
    "saveLoad.page1": true,
    "saveLoad.pageText": "1 / 6",
    "settings.page1": true,
  };
  for (const path of falseByDefault) values[path] = false;
  const comment = language === "en" ? "Before the hill" : language === "ja" ? "丘に行く前" : language === "zh-CN" ? "上山前" : "上山前";
  const lists: MockState["lists"] = {
    "dialogue.choices": choices.map((label, index) => ({key: `c${index}`, text: label, index})),
    // Four saves, the first the quick save, then empty slots; each save with when it was made, its
    // chapter and the line on screen (saveLoad.slots as the Player fills it, engine bd2abc4d).
    "saveLoad.slots": Array.from({length: 9}, (_, index) => {
      const occupied = index < 4;
      const said = text.backlog[(text.backlog.length - 1 - index * 2 + text.backlog.length * 4) % text.backlog.length]!;
      const date = `2026/10/${String(17 - index).padStart(2, "0")} 21:${String(10 + index * 7).padStart(2, "0")}`;
      const chapter = occupied ? (long && index % 2 === 0 ? text.longChapter : text.slotTitle) : "";
      return {
        key: index, number: String(index), argument: String(index), occupied,
        title: chapter, subtitle: occupied ? date : "",
        comment: index === 0 ? comment : "", pending: false, enabled: true, image: occupied ? picture(index) : "",
        date: occupied ? date : "", chapter,
        line: occupied ? said.text : "", speaker: occupied ? (long && said.speaker === text.speaker ? text.longSpeaker : said.speaker) : "",
        // The quick save first, then an auto save: their tags (groupLabel, in the player's language) and
        // the true-or-false fields conditions use (engine 84843b8b).
        group: index === 0 ? "quick" : index === 1 ? "auto" : "",
        isQuick: index === 0, isAuto: index === 1,
        groupLabel: index === 0 ? String(values["stockText.save.quick"] ?? "QUICK") : index === 1 ? String(values["stockText.save.auto"] ?? "AUTO") : "",
      };
    }),
    "backlog.entries": text.backlog.map((entry, index) => ({key: index, speaker: long && entry.speaker === text.speaker ? text.longSpeaker : entry.speaker, text: entry.text, voice: index % 3 === 0, choice: false})),
    "gallery.items": Array.from({length: 8}, (_, index) => ({key: `cg${index}`, title: `CG ${index + 1}`, image: index < 5 ? picture(index) : "", enabled: index < 5, locked: index >= 5})),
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
  if (path.startsWith("item.") && item) {
    // A nested field (a catalogue's own, item.fields.price) as the Player reads it.
    let value: JsonValue | undefined = item;
    for (const part of path.slice(5).split(".")) value = value !== null && typeof value === "object" && !Array.isArray(value) ? value[part] : undefined;
    return value;
  }
  return state.values[path];
}

/** A visibleWhen/enabledWhen condition under the mock data, as the Player decides it (conditions.ts). Unknown paths count as true. */
export function condition(state: MockState, expression: string, item?: Record<string, JsonValue>): boolean {
  return evaluateCondition(expression, (path) => lookup(state, path, item));
}
