import {checks, fixedUndeclared, labels, variables, type Check, type TutorialWorld} from "./checks.ts";

// The Story tutorial's lessons: each a list of steps the author does in the
// practice scene, checked as they type (checks.ts). Edit the words here;
// `{speaker}`, `{alias}`, `{bg}`… are filled from the open project (see
// `placeholders`), and `code` in backticks is shown as syntax. Each step's
// `keys` are drawn as keycaps, written the way ShortcutKeys reads them
// ("mod+k"); keep them in step with the real bindings (src/App.tsx,
// src/workspaces/story/commands.ts, LineEditor.tsx, InlineEditors.tsx).

export interface Text {
  zh: string;
  en: string;
}

export interface TutorialStep {
  id: string;
  title: Text;
  body: Text;
  /** Said instead of `body` when the project has no characters yet. */
  bodyNoCast?: Text;
  /** The syntax to type, one line each. */
  example?: string[];
  keys?: string[];
  /** `[data-tour]` names to spotlight; the first one on screen wins. */
  target?: string[];
  /** Passes when the step is done; without one the step waits for Continue. */
  check?: Check;
  /** Shown after a while, or when asked. */
  hint?: Text;
  /** "Show me": lines written into the practice scene, or a command run for the author. */
  answer?: {lines: string[]} | {command: string};
  /** Lines put at the end of the practice scene when the step starts. */
  setup?: string[];
}

export interface Lesson {
  id: string;
  title: Text;
  summary: Text;
  steps: TutorialStep[];
}

const editor = ["story-line", "story-editor"];

export const lessons: Lesson[] = [
  {
    id: "first",
    title: {zh: "寫第一段", en: "Your first lines"},
    summary: {zh: "旁白、角色對白、標籤與 [end]", en: "Narration, dialogue, a label and [end]"},
    steps: [
      {
        id: "welcome",
        title: {zh: "這是你的練習場景", en: "This is your practice scene"},
        body: {
          zh: "教學會在「練習」場景裡進行，不會動到你的其他場景。每一步照著做，完成時會自動打勾，接著進下一步。",
          en: "The tutorial happens in the Practice scene and never touches your other scenes. Do each step; it ticks itself off when done and moves on.",
        },
        target: ["story-editor"],
      },
      {
        id: "narration",
        title: {zh: "寫一句旁白", en: "Write a line of narration"},
        body: {
          zh: "編輯區已經開了一行給你。直接打字就是旁白：描述一下場景，再按 Enter 寫下去。",
          en: "The editor has a line open for you. Plain text is narration: describe the scene, then press Enter.",
        },
        example: ["午後的大街，蟬聲不斷。"],
        keys: ["enter"],
        target: editor,
        check: checks.narration,
        hint: {zh: "看不到輸入框？點一下編輯區最下面的空白處，再按 Enter。", en: "No line to type in? Click the empty space at the bottom of the editor, then press Enter."},
        answer: {lines: ["午後的大街，蟬聲不斷。"]},
      },
      {
        id: "dialogue",
        title: {zh: "讓角色說話", en: "Let a character speak"},
        body: {
          zh: "在行首輸入 `@` 會列出角色。打幾個字篩選，或用 ↓ 選 {speaker}，按 Enter；接著打台詞，再按 Enter。",
          en: "Type `@` at the start of a line to list the characters. Type to filter, or press ↓ to pick {speaker}, then Enter; type the line and press Enter.",
        },
        bodyNoCast: {
          zh: "這個專案還沒有角色。可以到「角色」工作區新增，或直接寫 `@名字 台詞`：沒有登記的名字會當成名牌顯示。",
          en: "This project has no characters yet. Add one in Cast, or write `@name text` directly: an unregistered name is shown as a plain name plate.",
        },
        example: ["@{speaker} 你來了。"],
        keys: ["@", "arrowdown", "enter"],
        target: ["story-speaker-menu", ...editor],
        check: checks.dialogue,
        hint: {zh: "清單第一項是「旁白」，要先按 ↓ 或打字篩選才會選到角色。", en: "The list starts with Narration: press ↓ or type a few letters to reach a character."},
        answer: {lines: ["@{alias} 你來了。"]},
      },
      {
        id: "label",
        title: {zh: "加一個標籤", en: "Add a label"},
        body: {
          zh: "標籤是跳轉和選項的目的地。在空白的一行輸入 `*`，打上名字（不能有空格），按 Enter。",
          en: "A label is where jumps and choices land. On an empty line type `*`, give it a name (no spaces) and press Enter.",
        },
        example: ["*morning"],
        keys: ["*", "enter"],
        target: editor,
        check: checks.label,
        hint: {zh: "輸入 * 後會出現 new_label，直接打字就會取代它。", en: "Typing * writes new_label already selected: just type over it."},
        answer: {lines: ["*morning"]},
      },
      {
        id: "end",
        title: {zh: "用 [end] 收尾", en: "Finish with [end]"},
        body: {
          zh: "在新的一行輸入 `[end]` 按 Enter，故事就在這裡結束。指令都寫在方括號裡。",
          en: "On a new line type `[end]` and press Enter: the story stops here. Commands are written in square brackets.",
        },
        example: ["[end]"],
        keys: ["enter"],
        target: editor,
        check: checks.end,
        hint: {zh: "記得兩邊的方括號：[end]。也可以打 / 再搜尋「結束」。", en: "Both brackets count: [end]. You can also type / and search for End."},
        answer: {lines: ["[end]"]},
      },
      {
        id: "source",
        title: {zh: "看看原始文字", en: "See the source text"},
        body: {
          zh: "剛才寫的每一行都存成純文字。按 Ctrl+E 切換到原始碼模式看看。",
          en: "Every line you wrote is stored as plain text. Press Ctrl+E to switch to source mode and look.",
        },
        keys: ["mod+e"],
        target: ["story-mode"],
        check: checks.sourceMode,
        answer: {command: "story.source"},
      },
      {
        id: "blocks",
        title: {zh: "回到區塊模式", en: "Back to blocks"},
        body: {
          zh: "原始碼模式也能直接編輯。再按一次 Ctrl+E 回到區塊模式，後面的課程都在這裡寫。",
          en: "Source mode is editable too. Press Ctrl+E again to go back to blocks, where the next lessons happen.",
        },
        keys: ["mod+e"],
        target: ["story-mode"],
        check: checks.blocksMode,
        answer: {command: "story.source"},
      },
      {
        id: "problems",
        title: {zh: "右上角的問題數", en: "The problem count"},
        body: {
          zh: "編輯器右上角的數字是這個場景的問題數。綠色的 0 表示沒有問題；紅色是錯誤，黃色是提醒（例如剛寫、還沒存檔的行）。點開會看到怎麼修，點一下就跳到那一行。",
          en: "The number at the editor's top right counts this scene's problems. A green 0 means none; red is an error, yellow a warning (such as a line written but not saved yet). Open it to see how to fix each one, and click one to go to its line.",
        },
        target: ["story-problems"],
      },
    ],
  },
  {
    id: "stage",
    title: {zh: "舞台", en: "The stage"},
    summary: {zh: "[bg]、[show]、[move]、[hide] 與自動完成", en: "[bg], [show], [move], [hide] and suggestions"},
    steps: [
      {
        id: "bg",
        title: {zh: "換背景", en: "Set a background"},
        body: {
          zh: "在新的一行輸入 `/bg`，按 Enter 插入「背景」。參數欄會列出專案裡的圖片：打 {bg} 的前幾個字篩選（或用 ↓ 選），Enter 填入，再按 Enter 直到這一行完成。",
          en: "On a new line type `/bg` and press Enter to insert Background. The field lists the project's images: type the start of {bg} to filter (or press ↓), Enter to take it, then Enter until the line is done.",
        },
        example: ["[bg {bg}]"],
        keys: ["/", "arrowdown", "enter"],
        target: ["story-suggestions", "story-insert-menu", ...editor],
        check: checks.background,
        hint: {zh: "也可以直接打出整行 [bg {bg}] 再按 Enter。", en: "You can also type the whole line [bg {bg}] and press Enter."},
        answer: {lines: ["[bg {bg}]"]},
      },
      {
        id: "show",
        title: {zh: "讓角色登場", en: "Bring a character on"},
        body: {
          zh: "輸入 `/show` 插入「顯示角色」：從清單選角色，Tab 到表情、再 Tab 到位置（left、center、right），各自從清單選；後面的參數可以留空，在空的參數按 Enter 就完成。",
          en: "Type `/show` to insert Show character: pick the character from the list, Tab to the expression, Tab to the position (left, center, right), pick each; the parameters after it can stay empty: press Enter on an empty one to finish.",
        },
        example: ["[show {alias} {expression} left]"],
        keys: ["/", "tab", "enter"],
        target: ["story-suggestions", "story-insert-menu", ...editor],
        check: checks.show,
        hint: {zh: "位置一定要寫：left、center 或 right。右邊的舞台預覽會立刻顯示。", en: "Give a position: left, center or right. The stage preview on the right shows it at once."},
        answer: {lines: ["[show {alias} {expression} left]"]},
      },
      {
        id: "move",
        title: {zh: "移動角色", en: "Move the character"},
        body: {
          zh: "指令也可以整行打出來。在新的一行輸入 `[move {alias} position=right]` 再按 Enter；加上 `duration=600ms` 可以調整速度。",
          en: "Commands can be typed out in full. On a new line type `[move {alias} position=right]` and press Enter; add `duration=600ms` to set the speed.",
        },
        example: ["[move {alias} position=right duration=600ms]"],
        keys: ["enter"],
        target: editor,
        check: checks.move,
        hint: {zh: "position= 後面接 left、center 或 right，等號兩邊不要空格。", en: "position= takes left, center or right, with no spaces around the =."},
        answer: {lines: ["[move {alias} position=right duration=600ms]"]},
      },
      {
        id: "stage",
        title: {zh: "舞台預覽", en: "The stage preview"},
        body: {
          zh: "右邊的舞台預覽顯示游標所在那一行的畫面。點上面幾行看看背景和角色怎麼變。",
          en: "The stage preview on the right shows the scene as of the line you are on. Click the lines above and watch the background and character change.",
        },
        target: ["story-stage"],
      },
      {
        id: "hide",
        title: {zh: "讓角色退場", en: "Take the character off"},
        body: {
          zh: "輸入 `[hide {alias}]` 讓角色退場；`[hide all]` 會讓所有角色一起退場。",
          en: "Type `[hide {alias}]` to take the character off; `[hide all]` takes everyone off.",
        },
        example: ["[hide {alias}]"],
        keys: ["enter"],
        target: editor,
        check: checks.hide,
        answer: {lines: ["[hide {alias}]"]},
      },
    ],
  },
  {
    id: "choices",
    title: {zh: "選項與分支", en: "Choices and branches"},
    summary: {zh: "選項與它底下的內容、長分支用標籤", en: "A choice and each option's lines; labels for long branches"},
    steps: [
      {
        id: "choice-bodies",
        title: {zh: "寫一組選項和它們的內容", en: "Write a choice and what each option does"},
        body: {
          zh: "按 / 選「選項」。寫好第一個選項的文字，按 Enter 就在它底下寫內容，寫兩句。內容最後留空按 Enter，會出現下一個選項；第二個選項也寫兩句。空白的選項再按一次 Enter 就結束選項。",
          en: "Press / and pick Choice. Write the first option's text and press Enter to write what it does under it: two lines. Enter on an empty line at the end gives the next option; give it two lines too. Enter on an empty option ends the choice.",
        },
        example: ["[choice]", "- 去公園", "  公園裡很安靜。", "  鳥在樹上叫。", "- 回家", "  還是回家吧。", "  晚餐的香味飄出來。", "[endchoice]"],
        keys: ["/", "enter"],
        target: editor,
        check: checks.choiceBodies,
        hint: {zh: "選項底下縮排的句子就是它的內容；選完演完內容，故事會接著選項後面往下。", en: "The indented lines under an option are what it does; after them the story goes on below the choice."},
        answer: {lines: ["[choice]", "- 去公園", "  公園裡很安靜。", "  鳥在樹上叫。", "- 回家", "  還是回家吧。", "  晚餐的香味飄出來。", "[endchoice]"]},
      },
      {
        id: "targets",
        title: {zh: "很長的分支：放到標籤", en: "A long branch: give it a label"},
        body: {
          zh: "分支很長、或好幾個選項要去同一個地方時，可以用標籤。寫一組新的選項，在選項上按 Tab 到「跳轉到標籤」，輸入新名字再選「＋ 新增標籤」：標籤和跳回來的那一行都會自動寫好。",
          en: "For a long branch, or several options going to one place, use a label. In a new choice, press Tab on an option to reach its target, type a new name and pick “+ New label”: the label and the jump back are written for you.",
        },
        example: ["[choice]", "- 去海邊 -> 海邊", "- 回家 -> 回家", "[endchoice]", "*海邊", "海風好舒服。", "*回家", "還是回家吧。"],
        keys: ["*", "enter"],
        target: ["story-problems", ...editor],
        check: checks.choiceLabels,
        hint: {zh: "標籤名字可以用中文；要和選項跳去的名字一模一樣。", en: "Labels may be written in any language; it has to match the option's target exactly."},
        answer: {lines: ["[choice]", "- 去海邊 -> 海邊", "- 回家 -> 回家", "[endchoice]", "*海邊", "海風好舒服。", "*回家", "還是回家吧。"]},
      },
      {
        id: "jump",
        title: {zh: "用 [jump] 跳轉", en: "Jump with [jump]"},
        body: {
          zh: "故事會一路往下讀，第一個分支結束時要跳開，免得接著讀到第二個分支。在第一個分支最後輸入 `[jump 標籤]`，例如跳回 {label}。",
          en: "The story reads straight down, so the first branch has to jump away before it runs into the second. At the end of the first branch type `[jump label]`, for example back to {label}.",
        },
        example: ["[jump {label}]"],
        keys: ["enter"],
        target: editor,
        check: checks.jump,
        hint: {zh: "跳轉的標籤必須存在於這個場景。輸入 /jump 時，參數欄會列出所有標籤。", en: "The label has to exist in this scene. With /jump the field lists every label."},
        answer: {lines: ["[jump {label}]"]},
      },
    ],
  },
  {
    id: "variables",
    title: {zh: "變數", en: "Variables"},
    summary: {zh: "[var]、[set]、[if]…[else]…[endif]", en: "[var], [set], [if]…[else]…[endif]"},
    steps: [
      {
        id: "var",
        title: {zh: "宣告變數", en: "Declare a variable"},
        body: {
          zh: "變數記住玩家做過的事。輸入 `[var 信任=0]` 宣告一個從 0 開始的變數（名稱可以用任何語言，不能有空格或標點）。",
          en: "Variables remember what the player did. Type `[var trust=0]` to declare one starting at 0 (a name in any language, without spaces or punctuation).",
        },
        example: ["[var 信任=0]"],
        keys: ["enter"],
        target: editor,
        check: checks.declare,
        hint: {zh: "格式是 名稱=初始值，中間不要空格；true／false 也可以當初始值。", en: "The form is name=value with no spaces; true or false work as values too."},
        answer: {lines: ["[var trust=0]"]},
      },
      {
        id: "set",
        title: {zh: "改變變數", en: "Change it"},
        body: {
          zh: "用 `[set 名稱=值]` 改變變數，例如在一個選項的分支裡寫 `[set {var}=1]`。",
          en: "Change a variable with `[set name=value]`, for example `[set {var}=1]` in one of the branches.",
        },
        example: ["[set {var}=1]"],
        keys: ["enter"],
        target: editor,
        check: checks.assign,
        hint: {zh: "名稱要和 [var] 宣告的一樣。", en: "Use the name you declared with [var]."},
        answer: {lines: ["[set {var}=1]"]},
      },
      {
        id: "if",
        title: {zh: "依變數走不同的路", en: "Branch on it"},
        body: {
          zh: "`[if 條件]` 之後的內容只在條件成立時出現，`[else]` 之後是不成立時，最後用 `[endif]` 收尾。每一行打完按 Enter。",
          en: "What follows `[if condition]` plays only when it holds, what follows `[else]` when it does not, and `[endif]` closes it. Press Enter after each line.",
        },
        example: ["[if {var} >= 1]", "{speaker}笑了。", "[else]", "{speaker}別過頭去。", "[endif]"],
        keys: ["enter"],
        target: editor,
        check: checks.branch,
        hint: {
          zh: "[if] 和 [else] 之間、[else] 和 [endif] 之間都至少要有一行。寫完一句對白後，下一行會沿用說話者：在空行按 Backspace 先回到旁白，再打 [else]。",
          en: "Put at least one line between [if] and [else], and between [else] and [endif]. After a line of dialogue the next line keeps its speaker: press Backspace on the empty line to go back to narration before typing [else].",
        },
        answer: {lines: ["[if {var} >= 1]", "{speaker}笑了。", "[else]", "{speaker}別過頭去。", "[endif]"]},
      },
    ],
  },
  {
    id: "tools",
    title: {zh: "快捷鍵與工具", en: "Shortcuts and tools"},
    summary: {zh: "存檔、指令面板、註解、自動完成、跳到標籤、修正問題、從這行預覽", en: "Save, the palette, comments, suggestions, labels, fixes and preview"},
    steps: [
      {
        id: "save",
        title: {zh: "存檔", en: "Save"},
        body: {
          zh: "Studio 會在你停下來時自動存檔；想立刻存就按 Ctrl+S。",
          en: "The Studio saves on its own when you pause; press Ctrl+S to save right now.",
        },
        keys: ["mod+s"],
        check: checks.saved,
        answer: {command: "project.save"},
      },
      {
        id: "palette",
        title: {zh: "指令面板", en: "The command palette"},
        body: {
          zh: "按 Ctrl+K 打開指令面板：每個動作、場景和角色都能在這裡搜尋。看一下，再按 Esc 關閉。",
          en: "Press Ctrl+K for the command palette: every action, scene and character can be searched there. Have a look, then press Esc.",
        },
        keys: ["mod+k"],
        target: ["palette"],
        check: checks.palette,
        answer: {command: "palette.open"},
      },
      {
        id: "comment",
        title: {zh: "切換註解", en: "Toggle a comment"},
        body: {
          zh: "點一行選取它，按 Ctrl+/ 變成註解（只給作者看，遊戲裡不會出現）；再按一次就還原。",
          en: "Click a line to select it and press Ctrl+/ to turn it into a comment (for authors only, never shown in the game); press it again to restore it.",
        },
        keys: ["mod+/"],
        target: editor,
        check: checks.comment,
        answer: {command: "story.comment"},
      },
      {
        id: "insert",
        title: {zh: "插入選單", en: "The insert menu"},
        body: {
          zh: "Ctrl+Space 會在下面開一行並打開插入選單，和在行首打 `/` 一樣。按 Esc 關閉。",
          en: "Ctrl+Space opens a line below with the insert menu, the same as typing `/` at the start of a line. Press Esc to close it.",
        },
        keys: ["mod+space"],
        target: ["story-insert-menu", ...editor],
        check: checks.insertMenu,
        answer: {command: "story.insert"},
      },
      {
        id: "browse",
        title: {zh: "列出所有建議", en: "List every suggestion"},
        body: {
          zh: "在參數欄裡按 Ctrl+Space 會列出所有可填的值。輸入 `/jump` 插入「跳轉」，在「目標」欄按 Ctrl+Space，用 ↓ 選一個標籤，按 Enter 填入，再按 Enter 完成。",
          en: "In a parameter field, Ctrl+Space lists every value it takes. Type `/jump` to insert Jump, press Ctrl+Space in its target field, pick a label with ↓, Enter to take it and Enter again to finish.",
        },
        keys: ["/", "mod+space", "enter"],
        target: ["story-suggestions", "story-insert-menu", ...editor],
        check: checks.browse,
        hint: {zh: "游標要在參數欄（藍框）裡，Ctrl+Space 才會列出建議。", en: "The caret has to be in the parameter field (the blue box) for Ctrl+Space to list suggestions."},
      },
      {
        id: "jumpTo",
        title: {zh: "跳到標籤", en: "Go to a label"},
        body: {
          zh: "場景變長以後，按 Ctrl+L 輸入標籤名字，Enter 就會跳過去。",
          en: "Once a scene gets long, press Ctrl+L, type a label's name and press Enter to go there.",
        },
        keys: ["mod+l"],
        check: checks.jumpDialog,
        answer: {command: "story.jump"},
      },
      {
        id: "fix",
        title: {zh: "修正一個問題", en: "Fix a problem"},
        body: {
          zh: "我們在練習場景最後加了一行 `[set mood=1]`，但 mood 還沒宣告。點右上角的問題數，點那一項跳過去，再按 Ctrl+. 自動宣告這個變數。",
          en: "We added `[set mood=1]` at the end of the practice scene, but mood is not declared. Click the problem count at the top right, click the problem to go to its line, then press Ctrl+. to declare the variable.",
        },
        keys: ["mod+."],
        target: ["story-problems"],
        setup: ["[set mood=1]"],
        check: fixedUndeclared("mood"),
        hint: {zh: "Ctrl+. 修正的是選取中的那一行；也可以自己寫一行 [var mood=0]。", en: "Ctrl+. fixes the selected line; writing [var mood=0] yourself works too."},
        answer: {lines: ["[var mood=0]"]},
      },
      {
        id: "play",
        title: {zh: "從這一行預覽", en: "Preview from this line"},
        body: {
          zh: "點選想看的那一行，按 Shift+F5 從那裡開始預覽（F5 則是從標題畫面開始玩）。",
          en: "Select the line you want to see and press Shift+F5 to preview from there (F5 plays from the title screen).",
        },
        keys: ["shift+f5"],
        target: ["story-play-here", "play"],
        check: checks.playHere,
        answer: {command: "play.fromCursor"},
      },
      {
        id: "cheatsheet",
        title: {zh: "所有快捷鍵", en: "Every shortcut"},
        body: {
          zh: "忘了按鍵也沒關係：按 F1 列出目前能用的所有快捷鍵。",
          en: "Forgot a key? Press F1 to list every shortcut you can use here.",
        },
        keys: ["f1"],
        check: checks.cheatsheet,
        answer: {command: "help.shortcuts"},
      },
    ],
  },
];

/** Values for `{…}` in the lessons, from the project and the practice scene. */
export function placeholders(world: TutorialWorld): Record<string, string> {
  const first = world.characters[0];
  const declared = variables(world);
  const label = [...labels(world)].find((name) => name !== "new_label");
  return {
    speaker: first?.displayName ?? "白音",
    alias: first?.alias ?? first?.displayName ?? "白音",
    expression: first?.expressions[0] ?? "normal",
    bg: world.backgrounds[0] ?? "street",
    label: label ?? "morning",
    var: declared[0] ?? "trust",
  };
}

export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/gu, (match, name: string) => values[name] ?? match);
}
