// Help → How do I…?: the dozen things a first-time author asks, each one
// sentence and a "Take me there" that opens the right place and points at
// the control. Searched in either language (Chinese queries match the
// Chinese words, not only the English ones). No React: node tests run it.

import type {WorkspaceId} from "./workspace-tiers";

export type HelpGo =
  | {kind: "workspace"; workspace: WorkspaceId; item?: string}
  | {kind: "dialog"; dialog: "backup" | "preferences"}
  /** The Library, opened on one category (its list entry is what is pointed at). */
  | {kind: "library"; category?: string};

export interface HelpTask {
  id: string;
  zh: {title: string; text: string};
  en: {title: string; text: string};
  /** Extra words people search with, both languages: synonyms, other names, what people call it. */
  keywords: string;
  go: HelpGo;
  /**
   * The control to point at once there (`[data-help=…]`, `[data-tour=…]`,
   * `[data-setting=…]`). Several: the first one shown wins (a character's
   * Add expressions, else a character, else New character). A control that a
   * narrow toolbar moved into its ⋯ menu is reached through that menu
   * (`data-help-more` on the menu button; components/shell/HowTo.tsx).
   */
  highlight?: string | readonly string[];
}

export const helpTasks: readonly HelpTask[] = [
  {
    id: "music",
    zh: {title: "加音樂", text: "在「素材」的背景音樂裡匯入音樂檔，再到劇本插入「播放音樂」。"},
    en: {title: "Add music", text: "Import a music file under Assets → Music, then insert Play music in the story."},
    keywords: "bgm 背景音樂 配樂 音樂 歌 歌曲 主題曲 音效 sound song songs soundtrack background music audio mp3 ogg",
    go: {kind: "workspace", workspace: "assets", item: "bgm"},
    highlight: "[data-help=assets-import]",
  },
  {
    id: "background",
    zh: {title: "加背景", text: "在「素材」匯入背景圖片，再到劇本插入「背景」。"},
    en: {title: "Add a background", text: "Import a picture under Assets → Backgrounds, then insert Background in the story."},
    keywords: "bg 背景圖 圖片 場景圖 風景 picture image scene backdrop",
    go: {kind: "workspace", workspace: "assets", item: "bg"},
    highlight: "[data-help=assets-import]",
  },
  {
    id: "character",
    zh: {title: "加角色", text: "在「角色」按「新角色」，取名字並放一張立繪。"},
    en: {title: "Add a character", text: "In Cast press New character, give a name and add a picture."},
    keywords: "角色 人物 新角色 名字 改名 登場 character person new cast name",
    go: {kind: "workspace", workspace: "cast"},
    highlight: "[data-help=cast-new]",
  },
  {
    id: "expression",
    zh: {title: "讓角色換表情", text: "在「角色」幫角色加表情圖片，再在台詞的表情晶片選一個。"},
    en: {title: "Change a character's expression", text: "Add expression pictures to the character in Cast, then pick one on the line's expression chip."},
    keywords: "表情 立繪 差分 笑 生氣 衣服 服裝 換裝 face sprite smile outfit portrait",
    go: {kind: "workspace", workspace: "cast"},
    // A character open: its Add expressions; else a character to open; with none yet, New character.
    highlight: ["[data-help=cast-expressions]", "[data-help=cast-character]", "[data-help=cast-new]"],
  },
  {
    id: "choice",
    zh: {title: "做選項分支", text: "在劇本按「插入」選「選項」，每個選項在目標欄選「＋ 新增標籤」。"},
    en: {title: "Make a choice that branches", text: "In Story press Insert and pick Choice; for each option pick “+ New label” in its target."},
    keywords: "選項 分支 選擇 路線 結局 多結局 branch branches menu route routes ending endings",
    go: {kind: "workspace", workspace: "story"},
    highlight: "[data-help=story-insert]",
  },
  {
    id: "undo",
    zh: {title: "復原剛才的修改", text: "在劇本按「復原」或 Ctrl＋Z；Ctrl＋Shift＋Z 重做。"},
    en: {title: "Undo a change", text: "In Story press Undo or Ctrl+Z; Ctrl+Shift+Z redoes it."},
    keywords: "復原 還原 撤銷 上一步 改錯 undo redo revert mistake",
    go: {kind: "workspace", workspace: "story"},
    highlight: "[data-help=story-undo]",
  },
  {
    id: "title",
    zh: {title: "改標題畫面", text: "打開「範本庫」挑一套標題畫面，套用後就能再細調。"},
    en: {title: "Change the title screen", text: "Open the Library, pick a title screen and apply it; adjust it from there."},
    keywords: "標題 主選單 主畫面 封面 開始畫面 title screen main menu cover start",
    go: {kind: "library", category: "title"},
    highlight: "[data-help=library-title]",
  },
  {
    id: "textbox",
    zh: {title: "換對話框外觀", text: "在「範本庫」選一套對話框樣式，整個遊戲的對話框會一起換。"},
    en: {title: "Change the text box look", text: "Pick a text box style in the Library; every dialogue box in the game changes with it."},
    keywords: "對話框 文字框 訊息框 介面 外觀 hud dialogue dialog box text box message window skin ui",
    go: {kind: "library", category: "hud"},
    highlight: "[data-help=library-hud]",
  },
  {
    id: "saves",
    zh: {title: "改存讀檔畫面", text: "在「範本庫」的存檔與讀檔挑一套畫面套用；玩家的存檔會自動保留。"},
    en: {title: "Change the save and load screen", text: "Pick a screen under Save & load in the Library and apply it; players' saves are kept."},
    keywords: "存檔 讀檔 存讀檔 存檔畫面 快速存檔 save load saves slot slots",
    go: {kind: "library", category: "save"},
    highlight: "[data-help=library-save]",
  },
  {
    id: "gallery",
    zh: {title: "做 CG 回憶相簿", text: "在「範本庫」的回憶相簿挑一套畫面套用，玩家看過的 CG 會收進去。"},
    en: {title: "Add a CG gallery", text: "Pick a screen under Gallery in the Library and apply it; CGs the player has seen are collected there."},
    keywords: "cg 回憶 相簿 鑑賞 畫廊 圖鑑 收集 gallery album extras unlock",
    go: {kind: "library", category: "gallery"},
    highlight: "[data-help=library-gallery]",
  },
  {
    id: "voice",
    zh: {title: "加語音", text: "在「素材」匯入語音檔，再在台詞的語音晶片選它。"},
    en: {title: "Add voice", text: "Import voice files under Assets → Voice, then pick one on the line's voice chip."},
    keywords: "語音 配音 聲優 聲音 對白 voice voices acting dub dubbing vo",
    go: {kind: "workspace", workspace: "assets", item: "voice"},
    highlight: "[data-help=assets-import]",
  },
  {
    id: "fonts",
    zh: {title: "換遊戲字體", text: "把字型檔放進專案，在「專案 → 播放器」的字型選它。"},
    en: {title: "Change the game's font", text: "Add a font file to the project, then pick it under Project → Player → Fonts."},
    keywords: "字體 字型 字形 字 文字 font fonts typeface ttf otf",
    go: {kind: "workspace", workspace: "project", item: "player"},
    highlight: "[data-setting='player.uiFont']",
  },
  {
    id: "window",
    zh: {title: "設定視窗大小與全螢幕", text: "在「專案 → 一般」選遊戲解析度；玩家在遊戲的設定畫面切換全螢幕。"},
    en: {title: "Set the window size and fullscreen", text: "Pick the game's resolution in Project → General; players switch fullscreen in the game's Settings screen."},
    keywords: "全螢幕 視窗 解析度 畫面大小 尺寸 1080p 720p fullscreen full screen window windowed resolution size",
    go: {kind: "workspace", workspace: "project", item: "general"},
    highlight: "[data-setting=resolution]",
  },
  {
    id: "translate",
    zh: {title: "翻譯成其他語言", text: "在「專案 → 在地化」加一種語言，再把每句台詞翻譯進去。"},
    en: {title: "Translate the game", text: "Add a language in Project → Localization, then translate each line into it."},
    keywords: "翻譯 多語 多語言 語系 在地化 日文 英文版 translate translation localize localization language languages",
    go: {kind: "workspace", workspace: "project", item: "localization"},
    highlight: ["[data-help=l10n-locales]:not(:empty)", "[data-help=l10n-tabs]"],
  },
  {
    id: "backup",
    zh: {title: "存檔與備份", text: "Studio 會自動儲存；要留一份備份，用專案選單的「備份專案…」存成一個 zip。"},
    en: {title: "Saving and backups", text: "The Studio saves as you go; for a copy to keep, use Back up project… in the project menu."},
    keywords: "備份 儲存 存檔 zip 複製 保存 backup save copy",
    go: {kind: "dialog", dialog: "backup"},
  },
  {
    id: "share",
    zh: {title: "分享給朋友試玩", text: "在「發佈」按「一鍵發佈」，把做好的資料夾壓縮後傳給朋友。"},
    en: {title: "Share with a friend to play", text: "In Ship press Release, then zip the folder it makes and send it."},
    keywords: "分享 朋友 試玩 傳 送 給人玩 share friend friends test send playtest",
    go: {kind: "workspace", workspace: "ship", item: "release"},
    highlight: "[data-help=ship-release]",
  },
  {
    id: "export",
    zh: {title: "發佈成 Windows／網頁版", text: "在「發佈」的平台頁選 Windows 或網頁，再按發佈。"},
    en: {title: "Publish for Windows or the web", text: "In Ship open Platforms, pick Windows or Web, then release."},
    keywords: "發佈 發行 匯出 輸出 打包 上架 exe 電腦版 網頁 web windows mac linux steam itch export publish release build package",
    go: {kind: "workspace", workspace: "ship", item: "targets"},
    highlight: "[data-help=ship-desktop]",
  },
  {
    id: "phone",
    zh: {title: "做手機版（Android）", text: "在「發佈」的平台頁設定 Android，再按發佈；iOS 版要在 Mac 上打包。"},
    en: {title: "Make a phone version (Android)", text: "Set up Android in Ship → Platforms, then release; an iOS build is packed on a Mac."},
    keywords: "手機 手機版 安卓 平板 行動 apk android ios iphone ipad phone mobile tablet",
    go: {kind: "workspace", workspace: "ship", item: "targets"},
    highlight: "[data-help=ship-android]",
  },
  {
    id: "english",
    zh: {title: "把介面改成英文", text: "點左上角的專案名稱，選「Switch to English」。"},
    en: {title: "Switch the interface to Chinese or English", text: "Click the project name at the top left and choose 切換為繁體中文."},
    keywords: "語言 英文 中文 介面語言 language english chinese interface",
    go: {kind: "workspace", workspace: "story"},
    highlight: "[data-help=project-menu]",
  },
  {
    id: "bigger",
    zh: {title: "把字放大", text: "在「偏好設定」的介面大小選 125% 或 150%；Ctrl＋＝ 也可以。"},
    en: {title: "Make the text bigger", text: "In Preferences set Interface size to 125% or 150%; Ctrl+= works too."},
    keywords: "字 放大 太小 看不清楚 大小 縮放 介面大小 size zoom bigger larger scale",
    go: {kind: "dialog", dialog: "preferences"},
    highlight: "[data-help=ui-scale]",
  },
];

/** Words that say nothing about the task ("how do I", "the"): they never pick a task on their own. */
const filler = new Set(["a", "an", "the", "to", "of", "in", "on", "for", "my", "do", "i", "how", "can", "is", "it", "and", "or", "with", "make", "我", "的", "怎麼", "如何", "要", "想", "可以"]);

/** A query's words, lower case and width-folded (ＢＧＭ = bgm), without the filler. */
function wordsOf(query: string): string[] {
  return query.normalize("NFKC").toLowerCase().split(/[\s,，、。?？!！]+/u).filter((word) => word !== "" && !filler.has(word));
}

/**
 * The tasks matching `query` (all of them for an empty query), best first;
 * Chinese and English alike. Any word may match (a query need not match a
 * task in every word): a task ranks by how many of the words it matches, then
 * by where (the title, a synonym, the sentence), and a task whose synonyms
 * hold the whole query ("background music") comes first.
 */
export function searchHelp(query: string, tasks: readonly HelpTask[] = helpTasks): HelpTask[] {
  const words = wordsOf(query);
  if (words.length === 0) return query.trim() === "" ? [...tasks] : [];
  const phrase = words.join(" ");
  const scored = tasks.map((task, order) => {
    const title = `${task.zh.title} ${task.en.title}`.normalize("NFKC").toLowerCase();
    const keywords = task.keywords.normalize("NFKC").toLowerCase();
    const synonyms = new Set(keywords.split(/\s+/u));
    const body = `${task.zh.text} ${task.en.text}`.normalize("NFKC").toLowerCase();
    let score = words.length > 1 && keywords.includes(phrase) ? 6 : 0;
    let matched = 0;
    for (const word of words) {
      let points = synonyms.has(word) || title.includes(word) ? 3
        : keywords.includes(word) ? 2
        : body.includes(word) ? 1 : 0;
      // A Chinese query without spaces ("加背景音樂"): any of its two-character pieces counts.
      if (points === 0 && /\p{Script=Han}/u.test(word) && word.length > 2) {
        for (let at = 0; at + 2 <= word.length; at += 1) {
          const piece = word.slice(at, at + 2);
          if (filler.has(piece)) continue;
          if (title.includes(piece) || synonyms.has(piece)) points += 1;
          else if (keywords.includes(piece) || body.includes(piece)) points += 0.5;
        }
      }
      if (points > 0) matched += 1;
      score += points;
    }
    return {task, score, matched, order};
  });
  return scored
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.matched - a.matched || b.score - a.score || a.order - b.order)
    .map((entry) => entry.task);
}

/** The controls a task points at, best first. */
export function highlightsOf(task: Pick<HelpTask, "highlight">): string[] {
  return task.highlight === undefined ? [] : typeof task.highlight === "string" ? [task.highlight] : [...task.highlight];
}
