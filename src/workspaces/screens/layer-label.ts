// A layer's name as the layers panel shows it. A name the author gave stays as
// written. A name the Studio or a library screen gave (an English identifier
// such as StatText1, QuickAuto or SlotConfirmAccept, which the Player may
// also look the element up by, so it stays in the file) is shown in words:
// a text's own words, a meter's or list's variable, a button's action, or
// the identifier's words in the Studio's language. The identifier stays in
// the row's tooltip.

import {translate, useLocale, type Locale} from "../../lib/i18n/index.ts";
import {screens} from "../../lib/i18n/messages/screens.ts";
import {record, type StudioNode} from "../../lib/screens/model.ts";
import {templateTokens} from "../../lib/variables/format.ts";
import {actionLabel} from "./action-labels.ts";
import {placeOfName, stockUiSlots} from "../../lib/screens/ui-slots.ts";

/** Words of library and Studio layer names: zh-TW, en, ja, zh-CN. */
const words: Record<string, readonly [string, string, string, string]> = {
  ADV: ["ADV", "ADV", "ADV", "ADV"], NVL: ["NVL", "NVL", "NVL", "NVL"], HUD: ["介面", "HUD", "HUD", "界面"],
  Accept: ["確定", "OK", "OK", "确定"], All: ["全部", "all", "すべて", "全部"], Art: ["圖", "art", "画像", "图"],
  Ask: ["詢問", "ask", "確認", "询问"], Auto: ["自動", "auto", "オート", "自动"], BGM: ["音樂", "music", "BGM", "音乐"],
  BL: ["左下", "bottom left", "左下", "左下"], BR: ["右下", "bottom right", "右下", "右下"], TL: ["左上", "top left", "左上", "左上"], TR: ["右上", "top right", "右上", "右上"],
  Back: ["返回", "back", "戻る", "返回"], Backdrop: ["背景", "backdrop", "背景", "背景"], Backlog: ["履歷", "backlog", "バックログ", "履历"],
  Button: ["按鈕", "button", "ボタン", "按钮"], Cancel: ["取消", "cancel", "キャンセル", "取消"], Card: ["卡片", "card", "カード", "卡片"],
  Cell: ["格", "cell", "セル", "格"], Chapter: ["章節", "chapter", "章", "章节"], Choice: ["選項", "choice", "選択肢", "选项"],
  Close: ["關閉", "close", "閉じる", "关闭"], Config: ["設定", "settings", "コンフィグ", "设置"], Confirm: ["確認", "confirm", "確認", "确认"],
  Continue: ["繼續", "continue", "つづきから", "继续"], Copyright: ["版權", "copyright", "著作権表示", "版权"], Corner: ["角落", "corner", "角", "角落"],
  Credits: ["製作名單", "credits", "クレジット", "制作名单"], Crest: ["徽章", "crest", "紋章", "徽章"], Custom: ["自訂", "custom", "カスタム", "自定义"],
  Date: ["日期", "date", "日付", "日期"], Delete: ["刪除", "delete", "削除", "删除"], Description: ["說明", "description", "説明", "说明"],
  Dialog: ["對話框", "dialog", "ダイアログ", "对话框"], Dialogue: ["台詞", "dialogue", "セリフ", "台词"], Dismiss: ["關閉", "dismiss", "閉じる", "关闭"],
  Display: ["顯示", "display", "表示", "显示"], Divider: ["分隔線", "divider", "区切り線", "分隔线"], Empty: ["空", "empty", "空", "空"],
  Entries: ["項目", "entries", "項目", "项目"], Entry: ["項目", "entry", "項目", "项目"], Frame: ["框", "frame", "枠", "框"],
  Full: ["全螢幕", "fullscreen", "フルスクリーン", "全屏"], Gallery: ["CG 鑑賞", "gallery", "CG ギャラリー", "CG 鉴赏"], Game: ["遊戲", "game", "ゲーム", "游戏"],
  Glyph: ["記號", "glyph", "記号", "记号"], Heading: ["標題", "heading", "見出し", "标题"], Hint: ["提示", "hint", "ヒント", "提示"],
  Hit: ["點擊區", "hit area", "クリック範囲", "点击区"], Image: ["圖片", "image", "画像", "图片"], Info: ["資訊", "info", "情報", "信息"],
  Input: ["輸入", "input", "入力", "输入"], Inventory: ["道具欄", "inventory", "持ち物", "道具栏"], Item: ["項目", "item", "アイテム", "项目"],
  Items: ["清單", "items", "一覧", "列表"], Jump: ["跳轉", "jump", "ジャンプ", "跳转"], Label: ["文字", "label", "ラベル", "文字"],
  Licenses: ["授權", "licences", "ライセンス", "授权"], Line: ["線", "line", "線", "线"], List: ["清單", "list", "リスト", "列表"],
  Load: ["讀檔", "load", "ロード", "读档"], Lock: ["鎖", "lock", "ロック", "锁"], Locked: ["未解鎖", "locked", "未解放", "未解锁"],
  Log: ["履歷", "log", "ログ", "履历"], Mark: ["標記", "mark", "マーク", "标记"], Menu: ["選單", "menu", "メニュー", "菜单"],
  Message: ["訊息", "message", "メッセージ", "消息"], Meter: ["數值條", "meter", "ゲージ", "数值条"], Mode: ["模式", "mode", "モード", "模式"],
  Music: ["音樂", "music", "音楽", "音乐"], Name: ["名字", "name", "名前", "名字"], Night: ["夜晚", "night", "夜", "夜晚"],
  No: ["否", "no", "いいえ", "否"], Notice: ["通知", "notice", "通知", "通知"], Number: ["編號", "number", "番号", "编号"],
  Off: ["關", "off", "オフ", "关"], On: ["開", "on", "オン", "开"], Open: ["開啟", "open", "開く", "打开"],
  Overwrite: ["覆寫", "overwrite", "上書き", "覆盖"], Page: ["頁", "page", "ページ", "页"], Panel: ["面板", "panel", "パネル", "面板"],
  Paper: ["底紙", "paper", "台紙", "底纸"], Picture: ["圖片", "picture", "画像", "图片"], Plate: ["牌", "plate", "プレート", "牌"],
  Portrait: ["立繪", "portrait", "立ち絵", "立绘"], Preview: ["預覽", "preview", "プレビュー", "预览"], Prompt: ["提問", "prompt", "メッセージ", "提问"],
  Quick: ["快捷", "quick", "クイック", "快捷"], Quit: ["結束", "quit", "終了", "结束"], Read: ["已讀", "read", "既読", "已读"],
  Reset: ["重設", "reset", "リセット", "重置"], Role: ["職務", "role", "担当", "职务"], Root: ["根", "root", "ルート", "根"],
  Rule: ["線", "rule", "線", "线"], SE: ["音效", "sound", "効果音", "音效"], Save: ["存檔", "save", "セーブ", "存档"],
  Section: ["區塊", "section", "セクション", "区块"], Settings: ["設定", "settings", "設定", "设置"], Shade: ["遮罩", "shade", "影", "遮罩"],
  Sheet: ["底板", "sheet", "シート", "底板"], Skip: ["快轉", "skip", "スキップ", "快进"], Slot: ["欄位", "slot", "スロット", "栏位"],
  Slots: ["欄位", "slots", "スロット", "栏位"], Sound: ["聲音", "sound", "サウンド", "声音"], Speaker: ["說話者", "speaker", "話者", "说话者"],
  Speed: ["速度", "speed", "速度", "速度"], Stamina: ["體力", "stamina", "体力", "体力"], Star: ["星", "star", "星", "星"],
  Start: ["開始", "start", "はじめから", "开始"], Stat: ["數值", "stat", "ステータス", "数值"], State: ["狀態", "state", "状態", "状态"],
  Status: ["狀態頁", "status", "ステータス", "状态页"], Study: ["學力", "study", "学力", "学力"], Tabs: ["分頁", "tabs", "タブ", "分页"],
  Tag: ["標籤", "tag", "タグ", "标签"], Text: ["文字", "text", "テキスト", "文字"], Thanks: ["致謝", "thanks", "謝辞", "致谢"],
  Thumb: ["縮圖", "thumbnail", "サムネイル", "缩略图"], Thumbnail: ["縮圖", "thumbnail", "サムネイル", "缩略图"], Title: ["標題", "title", "タイトル", "标题"],
  To: ["到", "to", "へ", "到"], Unless: ["除非", "unless", "以外", "除非"], Value: ["數值", "value", "値", "数值"],
  Voice: ["語音", "voice", "ボイス", "语音"], Wait: ["等待", "wait", "待機", "等待"], Well: ["底框", "well", "枠", "底框"],
  Window: ["視窗", "window", "ウィンドウ", "窗口"], Words: ["內文", "words", "本文", "内文"], Yes: ["是", "yes", "はい", "是"],
};

const column = (locale: Locale) => (locale === "en" ? 1 : locale === "ja" ? 2 : locale === "zh-CN" ? 3 : 0);

/** A name the Studio or a library gave: an English identifier (an author's own name is kept as written). */
export function isGivenName(name: string): boolean {
  return /^[A-Z][A-Za-z]*\d*$/u.test(name);
}

/** An identifier's words in a language ("SlotConfirmAccept" → "欄位 確認 確定"); null when a word is not known. */
export function identifierWords(name: string, locale: Locale): string | null {
  const parts = name.match(/[A-Z]+(?=[A-Z][a-z]|\d|$)|[A-Z][a-z]+|\d+/gu);
  if (!parts || parts.join("") !== name) return null;
  const out: string[] = [];
  for (const part of parts) {
    if (/^\d+$/u.test(part)) {
      out.push(part);
      continue;
    }
    const word = words[part];
    if (!word) return null;
    out.push(word[column(locale)]);
  }
  if (locale === "en") {
    const text = out.join(" ");
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
  // Chinese and Japanese words run together; a space only beside a Latin word or a number (ADV パネル, 頁 2).
  const latin = /[A-Za-z0-9]/u;
  return out.reduce((text, word) => (text && (latin.test(text.at(-1)!) || latin.test(word[0]!)) ? `${text} ${word}` : text + word), "");
}

/** A node type's name ("Text" → 文字), or null. */
function typeWord(type: string, locale: Locale): string | null {
  const key = `type.${type}`;
  const text = translate(screens, locale, key as never);
  return text === key ? null : text;
}

/**
 * A layer's shown name and, when it is not the stored name, the stored one (for the tooltip).
 * `places`: the screen's route and the names the author gave their own places (settings["studio.placeNames"], by slot).
 */
export function layerLabel(node: StudioNode, locale: Locale, places?: {route?: string; names: Readonly<Record<string, string>>}): {label: string; stored?: string} {
  const name = typeof node.props.name === "string" && node.props.name ? node.props.name : node.type;
  // A place for controls (slot:<place>): its name, as Places lists it.
  const place = placeOfName(name);
  if (place) {
    const stock = stockUiSlots.find((item) => item.container === name);
    const own = places?.route ? places.names[`${places.route}.${place}`] : undefined;
    const words = stock ? stock.labels[locale === "zh-CN" || locale === "ja" || locale === "en" ? locale : "zh-TW"] : own?.trim() || place.replaceAll("-", " ");
    return {label: `${translate(screens, locale, "layers.place" as never)} · ${words}`, stored: name};
  }
  if (!isGivenName(name)) return {label: name};
  const shown = (label: string | null | undefined) => (label && label.trim() ? {label: label.replace(/\s+/gu, " ").trim(), stored: name} : null);
  // A text's own words; a text with variables in it shows the variables' names where they go.
  if (typeof node.props.template === "string") {
    const words = templateTokens(node.props.template).map((token) => token.written === undefined ? token.text ?? "" : token.variable ?? token.written.replace(/^\{|\}$/gu, "").split(/[.:]/u).at(-1) ?? "").join("");
    const found = shown(words);
    if (found) return found;
  }
  if (typeof node.props.text === "string") {
    const found = shown(node.props.text);
    if (found) return found;
  }
  const editor = node.editor ?? {};
  if (typeof editor.meter === "string" && editor.meter) return {label: `${editor.meter} · ${translate(screens, locale, "layers.kind.meter" as never)}`, stored: name};
  if (typeof editor.list === "string" && editor.list) return {label: `${editor.list} · ${translate(screens, locale, "layers.kind.list" as never)}`, stored: name};
  // A button with no words of its own: what it does.
  const action = record(node.props.action);
  if (action && typeof action.id === "string") {
    const label = actionLabel(locale, action.id);
    if (label !== action.id) return {label, stored: name};
  }
  // A default name: the type's name and its number ("Text2" → 文字 2).
  const numbered = /^([A-Za-z]+?)(\d*)$/u.exec(name);
  if (numbered && numbered[1] === node.type) {
    const type = typeWord(node.type, locale);
    if (type) return {label: numbered[2] ? `${type} ${numbered[2]}` : type, stored: name};
  }
  const composed = identifierWords(name, locale);
  return composed ? {label: composed, stored: name} : {label: name};
}

/** A layer's shown name in the Studio's current language (see layerLabel). */
export function shownName(node: StudioNode, locale: Locale = useLocale.getState().locale): string {
  return layerLabel(node, locale).label;
}
