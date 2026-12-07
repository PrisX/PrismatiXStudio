// What the Insert panel adds: one node of each type with sensible defaults,
// and ready-made patterns (a title menu, a message window, a save grid...)
// that already carry the names and bindings the Player looks for.

import type {Locale} from "../i18n/locale.ts";
import {newId, nodeSpecs, type JsonValue, type NodeType, type Props, type StudioNode} from "./model.ts";

const words = {
  "zh-TW": {
    text: "輸入文字", rich: "一段較長的文字，可以使用 [ruby] 等標記。", button: "按鈕", field: "請輸入…",
    start: "開始遊戲", continue: "繼續遊戲", load: "讀取進度", settings: "設定", quit: "結束",
    music: "音樂", sound: "音效", voice: "語音", textSpeed: "文字速度",
    confirm: "確定要這麼做嗎？", yes: "確定", no: "取消", back: "返回",
    title: "標題", auto: "自動", skip: "略過", log: "履歷", save: "存檔", config: "設定",
    choose: "選擇", empty: "空白欄位",
  },
  "zh-CN": {
    text: "输入文字", rich: "一段较长的文字，可以使用 [ruby] 等标记。", button: "按钮", field: "请输入…",
    start: "开始游戏", continue: "继续游戏", load: "读取进度", settings: "设置", quit: "退出",
    music: "音乐", sound: "音效", voice: "语音", textSpeed: "文字速度",
    confirm: "确定要这样做吗？", yes: "确定", no: "取消", back: "返回",
    title: "标题", auto: "自动", skip: "快进", log: "历史", save: "存档", config: "设置",
    choose: "选择", empty: "空存档位",
  },
  ja: {
    text: "テキストを入力", rich: "長めの文章です。[ruby] などのタグも使えます。", button: "ボタン", field: "入力してください…",
    start: "はじめから", continue: "つづきから", load: "ロード", settings: "設定", quit: "終了",
    music: "BGM", sound: "効果音", voice: "ボイス", textSpeed: "文字速度",
    confirm: "よろしいですか？", yes: "はい", no: "いいえ", back: "戻る",
    title: "タイトル", auto: "オート", skip: "スキップ", log: "ログ", save: "セーブ", config: "コンフィグ",
    choose: "選択", empty: "空きスロット",
  },
  en: {
    text: "Type something", rich: "A longer passage of text; markup such as [ruby] works here.", button: "Button", field: "Type here…",
    start: "Start", continue: "Continue", load: "Load", settings: "Settings", quit: "Quit",
    music: "Music", sound: "Sound", voice: "Voice", textSpeed: "Text speed",
    confirm: "Are you sure?", yes: "OK", no: "Cancel", back: "Back",
    title: "Title", auto: "Auto", skip: "Skip", log: "Log", save: "Save", config: "Config",
    choose: "Choose", empty: "Empty slot",
  },
};

const node = (type: NodeType, props: Props, children: StudioNode[] = []): StudioNode => ({id: newId(), type, props, children});
const action = (id: string, args: Record<string, JsonValue> = {}): JsonValue => ({id, arguments: args});

const glass = {backgroundColor: "#0B0D14B3", cornerRadius: 16, borderWidth: 1, borderColor: "#FFFFFF1F"};
const buttonStyle = {
  backgroundColor: "#FFFFFF14", hoverBackgroundColor: "#FFFFFF29", cornerRadius: 10, borderWidth: 1,
  borderColor: "#FFFFFF33", hoverBorderColor: "#FFFFFF80", textColor: "#FFFFFFE6", hoverTextColor: "#FFFFFFFF",
};

/** One node of `type`, sized for a 1920x1080 screen and scaled to `scale`. */
export function createNode(type: NodeType, locale: Locale, scale = 1): StudioNode {
  const w = words[locale];
  const [width, height] = nodeSpecs[type].size.map((value) => Math.round(value * scale)) as [number, number];
  const s = (value: number) => Math.round(value * scale);
  const base: Props = {name: type, size: [width, height]};
  switch (type) {
    case "Group": return node(type, {...base, style: glass});
    case "VBox": return node(type, {...base, runtimeProperties: {separation: s(16)}});
    case "HBox": return node(type, {...base, runtimeProperties: {separation: s(16)}});
    case "Grid": return node(type, {...base, runtimeProperties: {columns: 3, gap: {type: "vec2", x: s(16), y: s(16)}}});
    case "Control": return node(type, base);
    case "Text": return node(type, {...base, text: w.text, fontSize: s(32), style: {textColor: "#FFFFFFFF"}});
    case "RichTextLabel": return node(type, {...base, text: w.rich, fontSize: s(28), wrap: true, style: {textColor: "#FFFFFFEB"}});
    case "Button": return node(type, {...base, text: w.button, fontSize: s(26), style: buttonStyle, focusMode: "All"});
    case "TextureButton": return node(type, {...base, text: "", focusMode: "All"});
    case "KeyBindingButton": return node(type, {...base, bindingAction: "quick-save", fontSize: s(22), style: buttonStyle});
    case "WheelBindingButton": return node(type, {...base, bindingAction: "backlog", bindingPrompt: "Scroll up or down", fontSize: s(22), style: buttonStyle});
    case "Image": return node(type, {...base, scaleMode: "Fill"});
    case "ColorRect": return node(type, {...base, color: "#000000B3"});
    case "Motion": return node(type, {...base, path: "", autoplay: true});
    case "SpriteText": return node(type, {...base, text: "123", glyphs: [], advance: 0});
    case "Slider": return node(type, {...base, minimum: 0, maximum: 100, value: 50});
    case "Toggle": return node(type, {...base, checked: "settings.muted.bgm", action: action("set.mute.bgm"), on: "", off: ""});
    case "Radio": return node(type, {...base, option: "font", value: 1, skin: "", selected: ""});
    case "TextField": return node(type, {...base, placeholder: w.field, style: {backgroundColor: "#FFFFFF14", textColor: "#FFFFFFEB", cornerRadius: 8}});
    case "ItemsGrid": return slotGrid(locale, scale);
    case "ItemsList": return backlogList(locale, scale);
    case "ItemsPlaced": return choiceList(locale, scale);
    case "Modal": return confirmDialog(locale, scale);
  }
}

function slotGrid(locale: Locale, scale: number): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  const w = words[locale];
  return node("ItemsGrid", {
    name: "Slots", size: [s(1200), s(560)],
    items: {path: "saveLoad.slots", key: "key"}, columns: 3, itemExtent: [s(384), s(168)], gap: [s(24), s(24)],
  }, [
    node("Group", {name: "Cell", size: [s(384), s(168)]}, [
      node("Button", {name: "SlotButton", fill: true, text: "", style: {...buttonStyle, cornerRadius: s(14)}, action: action("save.slot", {slot: "$key"}), focusMode: "All"}),
      node("Text", {name: "SlotNumber", position: [s(20), s(16)], size: [s(80), s(28)], fontSize: s(18), style: {textColor: "#FFFFFF80"}, bind: {text: "item.number"}}),
      node("Text", {name: "SlotTitle", position: [s(20), s(56)], size: [s(340), s(40)], fontSize: s(26), style: {textColor: "#FFFFFFF2"}, bind: {text: "item.title"}, visibleWhen: "item.occupied"}),
      node("Text", {name: "SlotEmpty", position: [s(20), s(56)], size: [s(340), s(40)], text: w.empty, fontSize: s(24), style: {textColor: "#FFFFFF59"}, visibleWhen: "!item.occupied"}),
      node("Text", {name: "SlotDate", position: [s(20), s(112)], size: [s(340), s(32)], fontSize: s(18), style: {textColor: "#FFFFFF99"}, bind: {text: "item.subtitle"}}),
    ]),
  ]);
}

function backlogList(_locale: Locale, scale: number): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  return node("ItemsList", {
    name: "Entries", size: [s(1200), s(720)], items: {path: "backlog.entries", key: "key"}, itemExtent: [s(1200), s(96)], gap: [0, s(8)],
  }, [
    node("Group", {name: "Entry", size: [s(1200), s(96)]}, [
      node("Text", {name: "EntrySpeaker", position: [0, s(8)], size: [s(220), s(36)], fontSize: s(24), style: {textColor: "#F6E6BEFF"}, bind: {text: "item.speaker"}}),
      node("Text", {name: "EntryText", position: [s(240), s(8)], size: [s(940), s(80)], fontSize: s(24), wrap: true, style: {textColor: "#FFFFFFE6"}, bind: {text: "item.text"}}),
    ]),
  ]);
}

function choiceList(_locale: Locale, scale: number): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  return node("ItemsPlaced", {
    // It covers the screen: clicks between the choices must reach the story
    // and the quick menu under it. Pass would still take them here (a passing
    // control is a hit target; it only lets the dialogue advance), so it ignores.
    name: "ChoiceList", fill: true, mouseFilter: "Ignore", items: {path: "dialogue.choices", key: "key", placement: "rect"},
    choiceLayout: {area: [s(560), s(470), s(800), s(76)], pitch: s(100), rows: {2: [-0.5, 0.5], 3: [-1, 0, 1]}},
  }, [
    // An item template must be a structural node (a group), not the button itself.
    node("Group", {name: "Choice", size: [s(800), s(76)]}, [
      node("Button", {
        name: "ChoiceButton", fill: true, fontSize: s(28), style: {...buttonStyle, backgroundColor: "#0B0D14CC", cornerRadius: s(38)},
        bind: {text: "item.text"}, action: action("choice.select", {index: "$index"}), focusMode: "All",
      }),
    ]),
  ]);
}

function confirmDialog(locale: Locale, scale: number): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  const w = words[locale];
  return node("Modal", {
    name: "ConfirmDialog", fill: true, visibleWhen: "dialog.visible",
    panel: {x: s(610), y: s(340), width: s(700), height: s(400)}, backdropColor: "#000000A6", backdropAction: action("dialog.cancel"),
  }, [
    node("Group", {name: "DialogCard", size: [s(700), s(400)], style: {...glass, cornerRadius: s(24)}}),
    node("Text", {name: "DialogPrompt", position: [s(48), s(64)], size: [s(604), s(140)], text: w.confirm, fontSize: s(32), wrap: true, horizontalAlignment: "Center", style: {textColor: "#FFFFFFF2"}}),
    node("Button", {name: "DialogNo", position: [s(48), s(288)], size: [s(290), s(72)], text: w.no, fontSize: s(26), style: buttonStyle, action: action("dialog.cancel"), focusMode: "All"}),
    node("Button", {name: "DialogYes", position: [s(362), s(288)], size: [s(290), s(72)], text: w.yes, fontSize: s(26), style: {...buttonStyle, backgroundColor: "#FFFFFFE6", hoverBackgroundColor: "#FFFFFFFF", textColor: "#101218FF", hoverTextColor: "#000000FF"}, action: action("dialog.accept"), focusMode: "All"}),
  ]);
}

/** The Story [input] prompt (TextInputPanel / TextInput): the game dims and a card asks for a name. */
export function inputPanel(locale: Locale, scale: number, width = 1920, height = 1080): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  const w = words[locale];
  const card = {w: s(760), h: s(380)};
  const x = Math.round((width - card.w) / 2);
  const y = Math.round((height - card.h) / 2);
  return node("Group", {
    name: "TextInputPanel", fill: true, style: {backgroundColor: "#000000A6"}, visible: false, bind: {visible: "input.visible"}, modalCapture: true,
  }, [
    node("Group", {name: "TextInputCard", position: [x, y], size: [card.w, card.h], style: {...glass, cornerRadius: s(24)}}, [
      node("Text", {name: "TextInputPrompt", position: [s(48), s(48)], size: [card.w - s(96), s(48)], fontSize: s(30), horizontalAlignment: "Center", style: {textColor: "#FFFFFFF2"}, bind: {text: "input.prompt"}}),
      node("TextField", {
        name: "TextInput", position: [s(48), s(124)], size: [card.w - s(96), s(72)], fontSize: s(30), placeholder: w.field,
        style: {backgroundColor: "#FFFFFF14", borderWidth: 1, borderColor: "#FFFFFF33", cornerRadius: s(12), textColor: "#FFFFFFEB", focusColor: "#FFFFFFB3"},
      }),
      node("Button", {name: "TextInputCancel", position: [s(48), s(268)], size: [s(320), s(68)], text: w.no, fontSize: s(26), style: buttonStyle, action: action("input.cancel"), focusMode: "All"}),
      node("Button", {name: "TextInputAccept", position: [card.w - s(368), s(268)], size: [s(320), s(68)], text: w.yes, fontSize: s(26), style: {...buttonStyle, backgroundColor: "#FFFFFFE6", hoverBackgroundColor: "#FFFFFFFF", textColor: "#101218FF", hoverTextColor: "#000000FF"}, action: action("input.accept"), focusMode: "All"}),
    ]),
  ]);
}

/** The Player's notice (NoticePanel): it slides in from the top when the chapter or the music changes. */
export function noticePanel(_locale: Locale, scale: number): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  const rect = {x: s(48), y: s(40), w: s(560), h: s(84)};
  return node("Control", {
    name: "NoticePanel", runtimeType: "EdgeRevealContainer", position: [rect.x, rect.y], size: [rect.w, rect.h], mouseFilter: "Ignore",
    runtimeProperties: {edge: "Top", revealTrigger: "Manual", revealDistance: rect.y + rect.h, fadeWithReveal: true},
  }, [
    node("Group", {name: "NoticeCard", fill: true, style: {...glass, cornerRadius: s(14)}, mouseFilter: "Ignore"}),
    node("Text", {name: "ChapterNotice", position: [s(24), s(10)], size: [rect.w - s(48), s(36)], fontSize: s(24), verticalAlignment: "Center", style: {textColor: "#FFFFFFF2"}}),
    node("Text", {name: "MusicNotice", position: [s(24), s(46)], size: [rect.w - s(48), s(28)], fontSize: s(18), verticalAlignment: "Center", style: {textColor: "#FFFFFFA6"}}),
  ]);
}

export type PatternId = "titleMenu" | "messageWindow" | "quickMenu" | "settingsRow" | "confirmDialog" | "saveSlots" | "choiceList" | "backlogList" | "card";

export const patternIds: PatternId[] = ["titleMenu", "messageWindow", "choiceList", "quickMenu", "settingsRow", "confirmDialog", "saveSlots", "backlogList", "card"];

export function createPattern(id: PatternId, locale: Locale, scale = 1): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  const w = words[locale];
  switch (id) {
    case "titleMenu": {
      const items: [string, string, JsonValue][] = [
        ["Start", w.start, action("game.start")], ["Continue", w.continue, action("game.continue")],
        ["Load", w.load, action("load.open")], ["Settings", w.settings, action("settings.open")], ["Quit", w.quit, action("app.quit")],
      ];
      return node("VBox", {name: "Menu", position: [s(144), s(480)], size: [s(360), s(5 * 64 + 4 * 12)], runtimeProperties: {separation: s(12)}},
        items.map(([name, text, act], index) => node("Button", {
          name, size: [s(360), s(64)], text, fontSize: s(28), horizontalAlignment: "Left",
          style: {backgroundColor: "#00000000", hoverBackgroundColor: "#FFFFFF14", cornerRadius: s(8), textColor: "#FFFFFFB3", hoverTextColor: "#FFFFFFFF"},
          action: act, focusMode: "All", accessibilityFocusOrder: index + 1,
        })));
    }
    case "messageWindow":
      return node("Group", {name: "MessageWindow", position: [s(160), s(780)], size: [s(1600), s(260)], style: {...glass, cornerRadius: s(24)}}, [
        node("Text", {name: "Speaker", position: [s(48), s(28)], size: [s(600), s(44)], fontSize: s(30), style: {textColor: "#F6E6BEFF"}, visibleWhen: "dialogue.hasSpeaker"}),
        node("RichTextLabel", {name: "Dialogue", position: [s(48), s(84)], size: [s(1504), s(150)], fontSize: s(32), wrap: true, style: {textColor: "#FFFFFFF2"}}),
        node("Text", {name: "WaitGlyph", position: [s(1528), s(208)], size: [s(28), s(28)], text: "▼", fontSize: s(18), style: {textColor: "#FFFFFFB3"}, visibleWhen: "dialogue.waiting",
          showTransition: {seconds: 0.3, offset: [0, s(-6)]}}),
      ]);
    case "quickMenu": {
      const items: [string, string, JsonValue][] = [
        ["QuickAuto", w.auto, action("mode.auto")], ["QuickSkip", w.skip, action("mode.skip")], ["QuickLog", w.log, action("backlog.open")],
        ["QuickSave", w.save, action("save.open")], ["QuickLoad", w.load, action("load.open")], ["QuickConfig", w.config, action("settings.open")],
      ];
      return node("HBox", {name: "QuickMenu", position: [s(1100), s(1030)], size: [s(6 * 100 + 5 * 8), s(40)], runtimeProperties: {separation: s(8)}},
        items.map(([name, text, act]) => node("Button", {
          name, size: [s(100), s(40)], text, fontSize: s(18),
          style: {backgroundColor: "#00000000", hoverBackgroundColor: "#FFFFFF1A", cornerRadius: s(6), textColor: "#FFFFFF99", hoverTextColor: "#FFFFFFFF"},
          action: act, focusMode: "All",
        })));
    }
    case "settingsRow":
      return node("Group", {name: "BGMRow", position: [s(160), s(240)], size: [s(900), s(56)]}, [
        node("Text", {name: "BGMLabel", position: [0, s(10)], size: [s(220), s(36)], text: w.music, fontSize: s(26), style: {textColor: "#FFFFFFCC"}}),
        node("Slider", {name: "BGM", position: [s(240), s(12)], size: [s(600), s(32)], minimum: 0, maximum: 100, value: 80}),
      ]);
    case "confirmDialog": return confirmDialog(locale, scale);
    case "saveSlots": return slotGrid(locale, scale);
    case "choiceList": return choiceList(locale, scale);
    case "backlogList": return backlogList(locale, scale);
    case "card":
      return node("Group", {name: "Card", position: [s(560), s(240)], size: [s(800), s(600)], style: {...glass, cornerRadius: s(28), shadowColor: "#00000080", shadowBlur: s(40), shadowOffsetX: 0, shadowOffsetY: s(16)}}, [
        node("Text", {name: "CardTitle", position: [s(56), s(48)], size: [s(688), s(56)], text: w.title, fontSize: s(40), style: {textColor: "#FFFFFFFF"}}),
        node("Button", {name: "Close", position: [s(560), s(500)], size: [s(184), s(60)], text: w.back, fontSize: s(24), style: buttonStyle, action: action("overlay.close"), focusMode: "All"}),
      ]);
  }
}
