// Help → How do I…?: the dozen things a first-time author asks, each one
// sentence and a "Take me there" that opens the right place and points at
// the control. Searched in either language (Chinese queries match the
// Chinese words, not only the English ones). No React: node tests run it.

import type {WorkspaceId} from "./workspace-tiers";

export type HelpGo =
  | {kind: "workspace"; workspace: WorkspaceId; item?: string}
  | {kind: "dialog"; dialog: "backup" | "preferences"}
  | {kind: "library"};

export interface HelpTask {
  id: string;
  zh: {title: string; text: string};
  en: {title: string; text: string};
  /** Extra words people search with, both languages. */
  keywords: string;
  go: HelpGo;
  /** The control to point at once there (`[data-help=…]` or `[data-tour=…]`). */
  highlight?: string;
}

export const helpTasks: readonly HelpTask[] = [
  {
    id: "music",
    zh: {title: "加音樂", text: "在「素材」的背景音樂裡匯入音樂檔，再到劇本插入「播放音樂」。"},
    en: {title: "Add music", text: "Import a music file under Assets → Music, then insert Play music in the story."},
    keywords: "bgm 背景音樂 配樂 歌 音效 sound song audio mp3 ogg",
    go: {kind: "workspace", workspace: "assets", item: "bgm"},
    highlight: "[data-help=assets-import]",
  },
  {
    id: "background",
    zh: {title: "加背景", text: "在「素材」匯入背景圖片，再到劇本插入「背景」。"},
    en: {title: "Add a background", text: "Import a picture under Assets → Backgrounds, then insert Background in the story."},
    keywords: "bg 圖片 場景圖 picture image scene",
    go: {kind: "workspace", workspace: "assets", item: "bg"},
    highlight: "[data-help=assets-import]",
  },
  {
    id: "expression",
    zh: {title: "讓角色換表情", text: "在「角色」幫角色加表情圖片，再在台詞的表情晶片選一個。"},
    en: {title: "Change a character's expression", text: "Add expression pictures to the character in Cast, then pick one on the line's expression chip."},
    keywords: "表情 立繪 笑 生氣 face sprite smile",
    go: {kind: "workspace", workspace: "cast"},
    highlight: "[data-help=cast-new]",
  },
  {
    id: "choice",
    zh: {title: "做選項分支", text: "在劇本按「插入」選「選項」，每個選項在目標欄選「＋ 新增標籤」。"},
    en: {title: "Make a choice that branches", text: "In Story press Insert and pick Choice; for each option pick “+ New label” in its target."},
    keywords: "選項 分支 選擇 路線 結局 branch menu route ending",
    go: {kind: "workspace", workspace: "story"},
    highlight: "[data-help=story-insert]",
  },
  {
    id: "title",
    zh: {title: "改標題畫面", text: "打開「範本庫」挑一套標題畫面，套用後就能再細調。"},
    en: {title: "Change the title screen", text: "Open the Library, pick a title screen and apply it; adjust it from there."},
    keywords: "標題 主選單 封面 title screen main menu cover",
    go: {kind: "library"},
    highlight: "[data-tour=library]",
  },
  {
    id: "textbox",
    zh: {title: "換對話框外觀", text: "在「範本庫」選一套對話框樣式，整個遊戲的對話框會一起換。"},
    en: {title: "Change the text box look", text: "Pick a text box style in the Library; every dialogue box in the game changes with it."},
    keywords: "對話框 文字框 介面 外觀 dialogue box window skin ui",
    go: {kind: "library"},
    highlight: "[data-tour=library]",
  },
  {
    id: "voice",
    zh: {title: "加語音", text: "在「素材」匯入語音檔，再在台詞的語音晶片選它。"},
    en: {title: "Add voice", text: "Import voice files under Assets → Voice, then pick one on the line's voice chip."},
    keywords: "語音 配音 聲音 voice acting",
    go: {kind: "workspace", workspace: "assets", item: "voice"},
    highlight: "[data-help=assets-import]",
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
    keywords: "分享 朋友 試玩 傳 share friend test",
    go: {kind: "workspace", workspace: "ship", item: "release"},
  },
  {
    id: "export",
    zh: {title: "發佈成 Windows／網頁版", text: "在「發佈」的平台頁選 Windows 或網頁，再按發佈。"},
    en: {title: "Publish for Windows or the web", text: "In Ship open Platforms, pick Windows or Web, then release."},
    keywords: "發佈 輸出 打包 exe 網頁 web windows mac android export publish build",
    go: {kind: "workspace", workspace: "ship", item: "targets"},
  },
  {
    id: "english",
    zh: {title: "把介面改成英文", text: "點左上角的專案名稱，選「Switch to English」。"},
    en: {title: "Switch the interface to Chinese or English", text: "Click the project name at the top left and choose 切換為繁體中文."},
    keywords: "語言 英文 中文 language english chinese 介面",
    go: {kind: "workspace", workspace: "story"},
    highlight: "[data-help=project-menu]",
  },
  {
    id: "bigger",
    zh: {title: "把字放大", text: "在「偏好設定」的介面大小選 125% 或 150%；Ctrl＋＝ 也可以。"},
    en: {title: "Make the text bigger", text: "In Preferences set Interface size to 125% or 150%; Ctrl+= works too."},
    keywords: "字 放大 太小 大小 縮放 font size zoom bigger larger",
    go: {kind: "dialog", dialog: "preferences"},
    highlight: "[data-help=ui-scale]",
  },
];

/** The tasks matching `query` (all of them for an empty query), best first; Chinese and English alike. */
export function searchHelp(query: string, tasks: readonly HelpTask[] = helpTasks): HelpTask[] {
  const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return [...tasks];
  const scored = tasks.map((task) => {
    const title = `${task.zh.title} ${task.en.title}`.toLowerCase();
    const body = `${task.zh.text} ${task.en.text} ${task.keywords}`.toLowerCase();
    let score = 0;
    for (const word of words) {
      if (title.includes(word)) score += 3;
      else if (body.includes(word)) score += 1;
      // A Chinese query without spaces ("加背景音樂"): any of its two-character pieces counts.
      else if (/\p{Script=Han}/u.test(word) && word.length > 2) {
        for (let at = 0; at + 2 <= word.length; at += 1) {
          const piece = word.slice(at, at + 2);
          if (title.includes(piece)) score += 1;
          else if (body.includes(piece)) score += 0.5;
        }
      } else return {task, score: 0};
    }
    return {task, score};
  });
  return scored.filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score).map((entry) => entry.task);
}
