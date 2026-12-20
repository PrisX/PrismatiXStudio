// Screen text of the library's presets in the project's language, worded the
// way a game speaks to its player rather than an app.

import {say, type Ctx} from "./kit.ts";

const table = {
  start: {zh: "開始遊戲", zhCN: "开始游戏", en: "New Game", ja: "はじめから"},
  continue: {zh: "繼續遊戲", zhCN: "继续游戏", en: "Continue", ja: "つづきから"},
  load: {zh: "讀取進度", zhCN: "读取进度", en: "Load", ja: "ロード"},
  gallery: {zh: "回憶鑑賞", zhCN: "回忆鉴赏", en: "Gallery", ja: "鑑賞モード"},
  settings: {zh: "環境設定", zhCN: "环境设置", en: "Settings", ja: "環境設定"},
  credits: {zh: "製作群", zhCN: "制作人员", en: "Credits", ja: "スタッフ"},
  quit: {zh: "離開遊戲", zhCN: "退出游戏", en: "Quit", ja: "ゲーム終了"},
  save: {zh: "存檔", zhCN: "存档", en: "Save", ja: "セーブ"},
  loadTitle: {zh: "讀檔", zhCN: "读档", en: "Load", ja: "ロード"},
  backlog: {zh: "對話回顧", zhCN: "对话回顾", en: "Backlog", ja: "バックログ"},
  back: {zh: "返回", zhCN: "返回", en: "Back", ja: "戻る"},
  title: {zh: "回到標題", zhCN: "回到标题", en: "To Title", ja: "タイトルへ"},
  auto: {zh: "自動", zhCN: "自动", en: "Auto", ja: "オート"},
  skip: {zh: "快進", zhCN: "快进", en: "Skip", ja: "スキップ"},
  log: {zh: "回顧", zhCN: "回顾", en: "Log", ja: "ログ"},
  qsave: {zh: "快存", zhCN: "快存", en: "Q.Save", ja: "Qセーブ"},
  qload: {zh: "快讀", zhCN: "快读", en: "Q.Load", ja: "Qロード"},
  config: {zh: "設定", zhCN: "设置", en: "Config", ja: "設定"},
  hide: {zh: "隱藏", zhCN: "隐藏", en: "Hide", ja: "消す"},
  empty: {zh: "尚無紀錄", zhCN: "暂无记录", en: "No data", ja: "NO DATA"},
  deleteSave: {zh: "刪除", zhCN: "删除", en: "Delete", ja: "削除"},
  deleteHint: {zh: "選擇要刪除的存檔", zhCN: "选择要删除的存档", en: "Choose a save to delete", ja: "削除するデータを選んでください"},
  overwriteAsk: {zh: "要覆蓋這個存檔嗎？", zhCN: "要覆盖这个存档吗？", en: "Save over this save?", ja: "このデータに上書きしますか？"},
  overwrite: {zh: "覆蓋", zhCN: "覆盖", en: "Save over", ja: "上書き"},
  deleteAsk: {zh: "要刪除這個存檔嗎？\n刪除後無法復原。", zhCN: "要删除这个存档吗？\n删除后无法恢复。", en: "Delete this save?\nThis cannot be undone.", ja: "このデータを削除しますか？\n元には戻せません。"},
  sound: {zh: "聲音", zhCN: "声音", en: "Sound", ja: "サウンド"},
  text: {zh: "文字", zhCN: "文字", en: "Text", ja: "テキスト"},
  display: {zh: "畫面", zhCN: "画面", en: "Display", ja: "画面"},
  music: {zh: "音樂", zhCN: "音乐", en: "Music", ja: "BGM"},
  effects: {zh: "音效", zhCN: "音效", en: "Sound FX", ja: "効果音"},
  voice: {zh: "語音", zhCN: "语音", en: "Voice", ja: "ボイス"},
  textSpeed: {zh: "文字速度", zhCN: "文字速度", en: "Text speed", ja: "文字速度"},
  window: {zh: "視窗", zhCN: "窗口", en: "Window", ja: "ウィンドウ"},
  fullscreen: {zh: "全螢幕", zhCN: "全屏", en: "Full screen", ja: "フルスクリーン"},
  screenMode: {zh: "顯示方式", zhCN: "显示方式", en: "Screen", ja: "画面モード"},
  skipMode: {zh: "快進範圍", zhCN: "快进范围", en: "Skip", ja: "スキップ"},
  readOnly: {zh: "僅已讀", zhCN: "仅已读", en: "Read text", ja: "既読のみ"},
  all: {zh: "全部", zhCN: "全部", en: "All text", ja: "すべて"},
  reset: {zh: "恢復預設", zhCN: "恢复默认", en: "Reset", ja: "初期設定"},
  licenses: {zh: "授權資訊", zhCN: "授权信息", en: "Licenses", ja: "ライセンス"},
  preview: {zh: "文字預覽", zhCN: "文字预览", en: "Text preview", ja: "テキストプレビュー"},
  ok: {zh: "確定", zhCN: "确定", en: "OK", ja: "決定"},
  cancel: {zh: "取消", zhCN: "取消", en: "Cancel", ja: "キャンセル"},
  yes: {zh: "是", zhCN: "是", en: "Yes", ja: "はい"},
  no: {zh: "否", zhCN: "否", en: "No", ja: "いいえ"},
  confirm: {zh: "確定要這麼做嗎？", zhCN: "确定要这么做吗？", en: "Are you sure?", ja: "よろしいですか？"},
  locked: {zh: "尚未解鎖", zhCN: "尚未解锁", en: "Not yet seen", ja: "未開放"},
  continueHint: {zh: "點擊繼續", zhCN: "点击继续", en: "Click to continue", ja: "クリックで進む"},
  thanks: {zh: "感謝您的遊玩", zhCN: "感谢您的游玩", en: "Thank you for playing", ja: "ご購入ありがとうございました"},
  inputHint: {zh: "Enter 確定　Esc 使用預設名字", zhCN: "Enter 确定　Esc 使用默认名字", en: "Enter to confirm, Esc for the default name", ja: "Enter で決定　Esc で既定の名前"},
  presents: {zh: "出品", zhCN: "出品", en: "presents", ja: "presents"},
} as const;

export type Word = keyof typeof table;

export const word = (ctx: Ctx, key: Word): string => say(ctx, table[key]);

/** Page numerals for save tabs in the style's own manner. */
export function pageLabel(style: "washi" | "pastel" | "nocturne", page: number): string {
  if (style === "washi") return "一二三四五六七八九十"[page - 1] ?? String(page);
  if (style === "nocturne") return ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"][page - 1] ?? String(page);
  return String(page);
}
