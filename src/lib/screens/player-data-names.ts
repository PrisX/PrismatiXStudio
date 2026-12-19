import type {Locale} from "../i18n/locale.ts";

// The Player's own data a screen binds (`backlog.entries`, `chapter.title`,
// …), named for people and grouped by what it is for, in the four interface
// languages. The paths are the engine's (authoring-sdk player-ui-contract.ts,
// playerUiDataPaths): tests/screens/player-data-names.test.ts fails when the
// engine publishes one with no name here. No React: node tests run it.

/** zh-TW, en, ja, zh-CN. */
type Words = readonly [string, string, string, string];

const at: Record<Locale, number> = {"zh-TW": 0, en: 1, ja: 2, "zh-CN": 3};

export type PlayerDataGroup = "dialogue" | "choices" | "story" | "play" | "saveLoad" | "settings" | "system" | "gallery" | "words" | "global" | "options" | "strings";

const groups: Record<PlayerDataGroup, Words> = {
  dialogue: ["對話", "Dialogue", "会話", "对话"],
  choices: ["選項", "Choices", "選択肢", "选项"],
  story: ["劇情與舞台", "Story and stage", "ストーリーとステージ", "剧情与舞台"],
  play: ["遊戲中", "In play", "プレイ中", "游戏中"],
  saveLoad: ["存檔與讀檔", "Save and load", "セーブとロード", "存档与读档"],
  settings: ["設定", "Settings", "設定", "设置"],
  system: ["系統", "System", "システム", "系统"],
  gallery: ["鑑賞與履歷", "Gallery and backlog", "鑑賞とバックログ", "鉴赏与履历"],
  words: ["內建文字", "Built-in words", "標準の文言", "内置文字"],
  global: ["全域變數", "Global variables", "グローバル変数", "全局变量"],
  options: ["玩家選項", "Player options", "プレイヤーオプション", "玩家选项"],
  strings: ["語言文字", "Language strings", "言語の文字列", "语言文字"],
};

const fixed: Record<string, readonly [PlayerDataGroup, ...Words]> = {
  "dialogue.speaker": ["dialogue", "說話者名字", "Speaker's name", "話者の名前", "说话者名字"],
  "dialogue.text": ["dialogue", "台詞", "Line text", "台詞", "台词"],
  "dialogue.nvl": ["dialogue", "NVL 模式中", "In NVL mode", "NVL モード中", "NVL 模式中"],
  "dialogue.face": ["dialogue", "說話者頭像", "Speaker's face", "話者の顔", "说话者头像"],
  "dialogue.hasSpeaker": ["dialogue", "有說話者", "Has a speaker", "話者あり", "有说话者"],
  "dialogue.waiting": ["dialogue", "等待點擊", "Waiting for a click", "クリック待ち", "等待点击"],
  "dialogue.speakerPlate": ["dialogue", "名字牌圖片", "Name plate picture", "ネームプレート画像", "名字牌图片"],
  "dialogue.hasSpeakerPlate": ["dialogue", "有名字牌圖片", "Has a name plate", "ネームプレートあり", "有名字牌图片"],
  "dialogue.choices": ["choices", "選項清單", "Choices", "選択肢の一覧", "选项列表"],
  "dialogue.choiceTimed": ["choices", "限時選項中", "Timed choice", "時間制限つき選択肢", "限时选项中"],
  "dialogue.choiceTimeLeft": ["choices", "剩餘時間", "Time left", "残り時間", "剩余时间"],
  "dialogue.choiceTimePercent": ["choices", "剩餘時間比例", "Share of time left", "残り時間の割合", "剩余时间比例"],
  "dialogue.choiceSecondsLeft": ["choices", "剩餘秒數", "Seconds left", "残り秒数", "剩余秒数"],
  "settings.timedChoices": ["choices", "限時選項開啟", "Timed choices on", "時間制限つき選択肢オン", "限时选项开启"],
  "chapter.title": ["story", "章節標題", "Chapter title", "章タイトル", "章节标题"],
  "music.title": ["story", "曲名", "Music title", "曲名", "曲名"],
  "notice.text": ["story", "通知文字", "Notice text", "お知らせの文字", "通知文字"],
  "stage.letterbox": ["story", "黑邊高度", "Letterbox size", "レターボックスの高さ", "黑边高度"],
  "stage.letterboxOn": ["story", "黑邊顯示中", "Letterbox on", "レターボックス表示中", "黑边显示中"],
  "stage.caption": ["story", "畫面字幕", "Caption on screen", "画面のキャプション", "画面字幕"],
  "hud.auto": ["play", "自動播放中", "Auto on", "オート中", "自动播放中"],
  "hud.skip": ["play", "快進中", "Skip on", "スキップ中", "快进中"],
  "input.visible": ["play", "輸入框顯示中", "Text input shown", "入力欄表示中", "输入框显示中"],
  "input.prompt": ["play", "輸入提示", "Input prompt", "入力の案内", "输入提示"],
  "saveLoad.slots": ["saveLoad", "存檔格", "Save slots", "セーブスロット", "存档格"],
  "saveLoad.confirm.visible": ["saveLoad", "確認框顯示中", "Confirm box shown", "確認表示中", "确认框显示中"],
  "saveLoad.confirm.save": ["saveLoad", "確認中：存檔", "Confirming: save", "確認中：セーブ", "确认中：存档"],
  "saveLoad.confirm.load": ["saveLoad", "確認中：讀檔", "Confirming: load", "確認中：ロード", "确认中：读档"],
  "saveLoad.confirm.overwrite": ["saveLoad", "確認中：覆蓋", "Confirming: overwrite", "確認中：上書き", "确认中：覆盖"],
  "saveLoad.confirm.delete": ["saveLoad", "確認中：刪除", "Confirming: delete", "確認中：削除", "确认中：删除"],
  "saveLoad.error.visible": ["saveLoad", "錯誤訊息顯示中", "Error shown", "エラー表示中", "错误信息显示中"],
  "saveLoad.deleteMode": ["saveLoad", "刪除模式", "Delete mode", "削除モード", "删除模式"],
  "saveLoad.pageText": ["saveLoad", "頁碼", "Page number", "ページ番号", "页码"],
  "saveLoad.pending.visible": ["saveLoad", "複製或移動中", "Copying or moving", "コピー・移動中", "复制或移动中"],
  "saveLoad.pending.copy": ["saveLoad", "正在複製", "Copying", "コピー中", "正在复制"],
  "saveLoad.pending.move": ["saveLoad", "正在移動", "Moving", "移動中", "正在移动"],
  "saveLoad.pending.slot": ["saveLoad", "來源存檔格", "Source slot", "元のスロット", "来源存档格"],
  "saveLoad.comment.visible": ["saveLoad", "備註輸入中", "Editing a note", "メモ入力中", "备注输入中"],
  "saveLoad.comment.slot": ["saveLoad", "備註的存檔格", "Note's slot", "メモのスロット", "备注的存档格"],
  "settings.fullscreen": ["settings", "全螢幕", "Full screen", "フルスクリーン", "全屏"],
  "settings.windowed": ["settings", "視窗", "Windowed", "ウィンドウ", "窗口"],
  "settings.skipReadOnly": ["settings", "只快進已讀", "Skip read text only", "既読のみスキップ", "只快进已读"],
  "settings.skipAll": ["settings", "全部快進", "Skip all", "すべてスキップ", "全部快进"],
  "settings.masterValue": ["settings", "總音量", "Master volume", "マスター音量", "总音量"],
  "settings.bgmValue": ["settings", "音樂音量", "Music volume", "BGM 音量", "音乐音量"],
  "settings.seValue": ["settings", "音效音量", "Sound volume", "効果音の音量", "音效音量"],
  "settings.voiceValue": ["settings", "語音音量", "Voice volume", "ボイス音量", "语音音量"],
  "settings.textSpeedValue": ["settings", "文字速度", "Text speed", "文字速度", "文字速度"],
  "settings.textScaleValue": ["settings", "文字大小", "Text size", "文字サイズ", "文字大小"],
  "settings.duckOn": ["settings", "語音時降低音樂：開", "Lower music for voice: on", "ボイス中は BGM を下げる：オン", "语音时降低音乐：开"],
  "settings.duckOff": ["settings", "語音時降低音樂：關", "Lower music for voice: off", "ボイス中は BGM を下げる：オフ", "语音时降低音乐：关"],
  "settings.voiceCarryOn": ["settings", "語音延續：開", "Voice carries on: on", "ボイス継続：オン", "语音延续：开"],
  "settings.voiceCarryOff": ["settings", "語音延續：關", "Voice carries on: off", "ボイス継続：オフ", "语音延续：关"],
  "settings.preview": ["settings", "文字速度預覽", "Text speed preview", "文字速度のプレビュー", "文字速度预览"],
  "settings.previewWaiting": ["settings", "預覽等待中", "Preview waiting", "プレビュー待機中", "预览等待中"],
  "title.confirm.visible": ["system", "標題畫面確認框顯示中", "Title confirm shown", "タイトルの確認表示中", "标题画面确认框显示中"],
  "system.confirm.visible": ["system", "確認框顯示中", "Confirm box shown", "確認表示中", "确认框显示中"],
  "system.confirm.reset": ["system", "確認中：恢復預設", "Confirming: reset", "確認中：初期化", "确认中：恢复默认"],
  "system.confirm.exit": ["system", "確認中：離開", "Confirming: quit", "確認中：終了", "确认中：离开"],
  "system.crashReport": ["system", "當機回報提示", "Crash report offer", "クラッシュ報告の案内", "崩溃报告提示"],
  "logs.exported": ["system", "紀錄已匯出", "Logs exported", "ログ書き出し済み", "日志已导出"],
  "logs.message": ["system", "匯出紀錄的訊息", "Log export message", "ログ書き出しのメッセージ", "导出日志的信息"],
  "dialog.visible": ["system", "系統對話框顯示中", "System dialog shown", "システムダイアログ表示中", "系统对话框显示中"],
  "dialog.skipNext": ["system", "下次不再詢問", "Don't ask again", "次回から確認しない", "下次不再询问"],
  "platform.touch": ["system", "觸控裝置", "Touch device", "タッチ端末", "触控设备"],
  "platform.os": ["system", "作業系統", "Operating system", "OS", "操作系统"],
  "platform.mobile": ["system", "手機", "Mobile", "モバイル", "手机"],
  "platform.desktop": ["system", "桌面", "Desktop", "デスクトップ", "桌面"],
  "ui.locale": ["system", "玩家的語言", "Player's language", "プレイヤーの言語", "玩家的语言"],
  "gallery.items": ["gallery", "CG 清單", "Gallery pictures", "CG 一覧", "CG 列表"],
  "backlog.entries": ["gallery", "對話履歷", "Backlog lines", "バックログ", "对话履历"],
  "stockText.title.start": ["words", "開始遊戲", "Start", "はじめから", "开始游戏"],
  "stockText.title.continue": ["words", "繼續遊戲", "Continue", "つづきから", "继续游戏"],
  "stockText.title.load": ["words", "讀取進度", "Load", "ロード", "读取进度"],
  "stockText.title.gallery": ["words", "鑑賞", "Gallery", "鑑賞", "鉴赏"],
  "stockText.title.settings": ["words", "設定", "Settings", "設定", "设置"],
  "stockText.title.quit": ["words", "離開遊戲", "Quit", "終了", "退出游戏"],
  "stockText.licenses.title": ["words", "授權資訊", "Licenses", "ライセンス表記", "许可信息"],
  "stockText.back": ["words", "返回", "Back", "戻る", "返回"],
  "stockText.save.title": ["words", "存檔（標題）", "Save (title)", "セーブ（見出し）", "存档（标题）"],
  "stockText.load.title": ["words", "讀檔（標題）", "Load (title)", "ロード（見出し）", "读档（标题）"],
  "stockText.settings.title": ["words", "設定（標題）", "Settings (title)", "設定（見出し）", "设置（标题）"],
  "stockText.backlog.title": ["words", "對話履歷（標題）", "Backlog (title)", "バックログ（見出し）", "对话履历（标题）"],
  "stockText.gallery.title": ["words", "鑑賞（標題）", "Gallery (title)", "鑑賞（見出し）", "鉴赏（标题）"],
  "stockText.logs.export": ["words", "匯出紀錄", "Export logs", "ログを書き出す", "导出日志"],
  "stockText.crash.message": ["words", "當機訊息", "Crash message", "クラッシュのメッセージ", "崩溃信息"],
  "stockText.crash.save": ["words", "當機時存檔", "Save after a crash", "クラッシュ時にセーブ", "崩溃时存档"],
  "stockText.crash.dismiss": ["words", "關閉當機訊息", "Dismiss the crash message", "クラッシュの案内を閉じる", "关闭崩溃信息"],
};

const buses: Record<string, Words> = {
  master: ["總音量", "Master", "マスター", "总音量"],
  bgm: ["音樂", "Music", "BGM", "音乐"],
  se: ["音效", "Sound", "効果音", "音效"],
  voice: ["語音", "Voice", "ボイス", "语音"],
};

// The Player's confirmations: a dialog kind is the operation's name unless the project names its own.
const operations: Record<string, Words> = {
  quickSave: ["快速存檔", "Quick save", "クイックセーブ", "快速存档"],
  quickLoad: ["快速讀檔", "Quick load", "クイックロード", "快速读档"],
  save: ["存檔", "Save", "セーブ", "存档"],
  overwrite: ["覆蓋存檔", "Overwrite", "上書き", "覆盖存档"],
  load: ["讀檔", "Load", "ロード", "读档"],
  returnToTitle: ["回到標題", "Back to title", "タイトルへ戻る", "回到标题"],
  exit: ["離開遊戲", "Quit", "終了", "退出游戏"],
  backlogJump: ["從履歷跳回", "Jump from backlog", "バックログからジャンプ", "从履历跳回"],
  previousChoice: ["回到上個選項", "Previous choice", "前の選択肢へ", "回到上个选项"],
  nextChoice: ["前往下個選項", "Next choice", "次の選択肢へ", "前往下个选项"],
  resetSettings: ["恢復預設設定", "Reset settings", "設定を初期化", "恢复默认设置"],
  deleteSave: ["刪除存檔", "Delete save", "セーブを削除", "删除存档"],
  copySave: ["複製存檔", "Copy save", "セーブをコピー", "复制存档"],
  moveSave: ["移動存檔", "Move save", "セーブを移動", "移动存档"],
};

/** `{x}` in a pattern's words is the path's own part (a number, a track, a name the author gave). */
const patterns: readonly {pattern: RegExp; group: PlayerDataGroup; words: Words}[] = [
  {pattern: /^settings\.page(\d+)$/u, group: "settings", words: ["在設定第 {x} 頁", "On settings page {x}", "設定 {x} ページ目を表示中", "在设置第 {x} 页"]},
  {pattern: /^saveLoad\.page(\d+)$/u, group: "saveLoad", words: ["在存檔第 {x} 頁", "On save page {x}", "セーブ {x} ページ目を表示中", "在存档第 {x} 页"]},
  {pattern: /^replay\.page(\d+)$/u, group: "gallery", words: ["在回憶第 {x} 頁", "On replay page {x}", "回想 {x} ページ目を表示中", "在回忆第 {x} 页"]},
  {pattern: /^sceneUnlocked\.scene(\d+)$/u, group: "gallery", words: ["回憶場景 {x} 已解鎖", "Replay scene {x} unlocked", "回想シーン {x} 解放済み", "回忆场景 {x} 已解锁"]},
  {pattern: /^musicUnlocked\.(.+)$/u, group: "gallery", words: ["「{x}」已解鎖", "“{x}” unlocked", "「{x}」解放済み", "“{x}”已解锁"]},
  {pattern: /^settings\.profileMuted\.(.+)$/u, group: "settings", words: ["「{x}」語音靜音", "“{x}” voice muted", "「{x}」のボイスをミュート", "“{x}”语音静音"]},
  {pattern: /^dialog\.kind\.(.+)$/u, group: "system", words: ["確認：{x}", "Confirm: {x}", "確認：{x}", "确认：{x}"]},
  {pattern: /^profileFlags\.(.+)$/u, group: "global", words: ["{x}", "{x}", "{x}", "{x}"]},
  {pattern: /^options\.([^.]+)\.is(-?\d+)$/u, group: "options", words: ["{x} 是 {y}", "{x} is {y}", "{x} が {y}", "{x} 是 {y}"]},
  {pattern: /^options\.([^.]+)$/u, group: "options", words: ["{x}", "{x}", "{x}", "{x}"]},
  {pattern: /^strings\.(.+)$/u, group: "strings", words: ["{x}", "{x}", "{x}", "{x}"]},
];

/** The groups in the order a picker lists them: what a screen most often shows first. */
export const playerDataGroupOrder: readonly PlayerDataGroup[] = ["dialogue", "choices", "play", "story", "saveLoad", "settings", "gallery", "system", "words", "global", "options", "strings"];

export interface PlayerDataName {
  group: PlayerDataGroup;
  /** The group's name in the interface language. */
  groupLabel: string;
  label: string;
}

/** The Player data path's name and group, or null for a path that is not the Player's own (a Story variable, the author's data). */
export function playerDataName(path: string, locale: Locale): PlayerDataName | null {
  const index = at[locale] ?? 1;
  const named = (group: PlayerDataGroup, label: string): PlayerDataName => ({group, groupLabel: groups[group][index]!, label});
  const entry = fixed[path];
  if (entry) return named(entry[0], entry[1 + index]!);
  const muted = /^settings\.muted\.(\w+)$/u.exec(path);
  if (muted && buses[muted[1]!]) {
    const bus = buses[muted[1]!]![index]!;
    return named("settings", [`${bus}靜音`, `${bus} muted`, `${bus}ミュート`, `${bus}静音`][index]!);
  }
  const dialog = /^dialog\.kind\.(.+)$/u.exec(path);
  if (dialog && operations[dialog[1]!]) return named("system", [`確認：${operations[dialog[1]!]![0]}`, `Confirm: ${operations[dialog[1]!]![1]}`, `確認：${operations[dialog[1]!]![2]}`, `确认：${operations[dialog[1]!]![3]}`][index]!);
  for (const {pattern, group, words} of patterns) {
    const match = pattern.exec(path);
    // A number reads as one (scene01 → 1); a name stays as written.
    const part = /^\d+$/u.test(match?.[1] ?? "") ? String(Number(match![1])) : match?.[1];
    if (match) return named(group, words[index]!.replace("{x}", part!).replace("{y}", match[2] ?? ""));
  }
  return null;
}
