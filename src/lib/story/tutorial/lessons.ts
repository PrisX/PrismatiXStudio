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
  ja: string;
  zhCN: string;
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
    title: {zh: "寫第一段", en: "Your first lines", ja: "はじめての数行", zhCN: "写第一段"},
    summary: {zh: "旁白、角色對白、標籤與 [end]", en: "Narration, dialogue, a label and [end]", ja: "地の文、セリフ、ラベルと[end]", zhCN: "旁白、角色对白、标签与 [end]"},
    steps: [
      {
        id: "welcome",
        title: {zh: "這是你的練習場景", en: "This is your practice scene", ja: "ここが練習シーン", zhCN: "这是你的练习场景"},
        body: {
          zh: "教學會在「練習」場景裡進行，不會動到你的其他場景。每一步照著做，完成時會自動打勾，接著進下一步。",
          en: "The tutorial happens in the Practice scene and never touches your other scenes. Do each step; it ticks itself off when done and moves on.",
          ja: "チュートリアルは「練習」シーンで進むので、ほかのシーンには影響しません。各ステップをこなすと自動でチェックが付き、次へ進みます。",
          zhCN: "教程在“练习”场景中进行，不会改动你的其他场景。每一步照着做，完成后会自动打勾并进入下一步。",
        },
        target: ["story-editor"],
      },
      {
        id: "narration",
        title: {zh: "寫一句旁白", en: "Write a line of narration", ja: "地の文を書く", zhCN: "写一句旁白"},
        body: {
          zh: "編輯區已經開了一行給你。直接打字就是旁白：描述一下場景，再按 Enter 寫下去。",
          en: "The editor has a line open for you. Plain text is narration: describe the scene, then press Enter.",
          ja: "エディターに入力行が開いています。そのまま打てば地の文です。情景を書いて、Enterで続けます。",
          zhCN: "编辑区已经为你开好了一行。直接打字就是旁白：描述一下场景，再按 Enter 继续写。",
        },
        example: ["午後的大街，蟬聲不斷。"],
        keys: ["enter"],
        target: editor,
        check: checks.narration,
        hint: {zh: "看不到輸入框？點一下編輯區最下面的空白處，再按 Enter。", en: "No line to type in? Click the empty space at the bottom of the editor, then press Enter.", ja: "入力欄が見えないときは、エディター下部の空白をクリックしてからEnterを押します。", zhCN: "看不到输入框？点一下编辑区最下面的空白处，再按 Enter。"},
        answer: {lines: ["午後的大街，蟬聲不斷。"]},
      },
      {
        id: "dialogue",
        title: {zh: "讓角色說話", en: "Let a character speak", ja: "キャラクターにしゃべらせる", zhCN: "让角色说话"},
        body: {
          zh: "在行首輸入 `@` 會列出角色。打幾個字篩選，或用 ↓ 選 {speaker}，按 Enter；接著打台詞，再按 Enter。",
          en: "Type `@` at the start of a line to list the characters. Type to filter, or press ↓ to pick {speaker}, then Enter; type the line and press Enter.",
          ja: "行頭で`@`を入力するとキャラクター一覧が出ます。数文字打って絞り込むか、↓で{speaker}を選んでEnter。続けてセリフを打ち、Enterを押します。",
          zhCN: "在行首输入 `@` 会列出角色。打几个字筛选，或用 ↓ 选 {speaker}，按 Enter；接着输入台词，再按 Enter。",
        },
        bodyNoCast: {
          zh: "這個專案還沒有角色。可以到「角色」工作區新增，或直接寫 `@名字 台詞`：沒有登記的名字會當成名牌顯示。",
          en: "This project has no characters yet. Add one in Cast, or write `@name text` directly: an unregistered name is shown as a plain name plate.",
          ja: "このプロジェクトにはまだキャラクターがいません。「キャラクター」ワークスペースで追加するか、`@名前 セリフ`と直接書きます。未登録の名前はそのまま名前欄に表示されます。",
          zhCN: "这个项目还没有角色。可以到“角色”工作区添加，或直接写 `@名字 台词`：没有登记的名字会当作名牌显示。",
        },
        example: ["@{speaker} 你來了。"],
        keys: ["@", "arrowdown", "enter"],
        target: ["story-speaker-menu", ...editor],
        check: checks.dialogue,
        hint: {zh: "清單第一項是「旁白」，要先按 ↓ 或打字篩選才會選到角色。", en: "The list starts with Narration: press ↓ or type a few letters to reach a character.", ja: "一覧の先頭は「地の文」です。↓を押すか文字を打って絞り込むと、キャラクターを選べます。", zhCN: "列表第一项是“旁白”，要先按 ↓ 或打字筛选才能选到角色。"},
        answer: {lines: ["@{alias} 你來了。"]},
      },
      {
        id: "label",
        title: {zh: "加一個標籤", en: "Add a label", ja: "ラベルを追加", zhCN: "添加一个标签"},
        body: {
          zh: "標籤是跳轉和選項的目的地。在空白的一行輸入 `*`，打上名字（不能有空格），按 Enter。",
          en: "A label is where jumps and choices land. On an empty line type `*`, give it a name (no spaces) and press Enter.",
          ja: "ラベルはジャンプや選択肢の行き先です。空行で`*`を入力し、名前（スペースなし）を付けてEnterを押します。",
          zhCN: "标签是跳转和选项的目的地。在空行输入 `*`，写上名字（不能有空格），按 Enter。",
        },
        example: ["*morning"],
        keys: ["*", "enter"],
        target: editor,
        check: checks.label,
        hint: {zh: "輸入 * 後會出現 new_label，直接打字就會取代它。", en: "Typing * writes new_label already selected: just type over it.", ja: "*を入力するとnew_labelが選択された状態で入るので、そのまま上書きします。", zhCN: "输入 * 后会出现 new_label，直接打字就会替换它。"},
        answer: {lines: ["*morning"]},
      },
      {
        id: "end",
        title: {zh: "用 [end] 收尾", en: "Finish with [end]", ja: "[end]で締めくくる", zhCN: "用 [end] 收尾"},
        body: {
          zh: "在新的一行輸入 `[end]` 按 Enter，故事就在這裡結束。指令都寫在方括號裡。",
          en: "On a new line type `[end]` and press Enter: the story stops here. Commands are written in square brackets.",
          ja: "新しい行に`[end]`と入力してEnterを押すと、物語はここで終わります。コマンドは角括弧で囲んで書きます。",
          zhCN: "在新的一行输入 `[end]` 按 Enter，故事就在这里结束。指令都写在方括号里。",
        },
        example: ["[end]"],
        keys: ["enter"],
        target: editor,
        check: checks.end,
        hint: {zh: "記得兩邊的方括號：[end]。也可以打 / 再搜尋「結束」。", en: "Both brackets count: [end]. You can also type / and search for End.", ja: "角括弧は両側に必要です：[end]。/を打って「終了」を検索しても入れられます。", zhCN: "别忘了两边的方括号：[end]。也可以输入 / 再搜索“结束”。"},
        answer: {lines: ["[end]"]},
      },
      {
        id: "source",
        title: {zh: "看看原始文字", en: "See the source text", ja: "ソースを見る", zhCN: "看看原始文本"},
        body: {
          zh: "剛才寫的每一行都存成純文字。按 Ctrl+E 切換到原始碼模式看看。",
          en: "Every line you wrote is stored as plain text. Press Ctrl+E to switch to source mode and look.",
          ja: "書いた行はすべてプレーンテキストで保存されています。Ctrl+Eでソースモードに切り替えてみましょう。",
          zhCN: "刚才写的每一行都保存为纯文本。按 Ctrl+E 切换到源码模式看看。",
        },
        keys: ["mod+e"],
        target: ["story-mode"],
        check: checks.sourceMode,
        answer: {command: "story.source"},
      },
      {
        id: "blocks",
        title: {zh: "回到區塊模式", en: "Back to blocks", ja: "ブロックモードに戻る", zhCN: "回到区块模式"},
        body: {
          zh: "原始碼模式也能直接編輯。再按一次 Ctrl+E 回到區塊模式，後面的課程都在這裡寫。",
          en: "Source mode is editable too. Press Ctrl+E again to go back to blocks, where the next lessons happen.",
          ja: "ソースモードでも直接編集できます。もう一度Ctrl+Eでブロックモードに戻ります。この先のレッスンはここで進めます。",
          zhCN: "源码模式也能直接编辑。再按一次 Ctrl+E 回到区块模式，后面的课程都在这里写。",
        },
        keys: ["mod+e"],
        target: ["story-mode"],
        check: checks.blocksMode,
        answer: {command: "story.source"},
      },
      {
        id: "problems",
        title: {zh: "右上角的問題數", en: "The problem count", ja: "右上の問題数", zhCN: "右上角的问题数"},
        body: {
          zh: "編輯器右上角的數字是這個場景的問題數。綠色的 0 表示沒有問題；紅色是錯誤，黃色是提醒（例如剛寫、還沒存檔的行）。點開會看到怎麼修，點一下就跳到那一行。",
          en: "The number at the editor's top right counts this scene's problems. A green 0 means none; red is an error, yellow a warning (such as a line written but not saved yet). Open it to see how to fix each one, and click one to go to its line.",
          ja: "エディター右上の数字は、このシーンの問題数です。緑の0なら問題なし、赤はエラー、黄色は警告（書いたばかりで未保存の行など）。開くと直し方が表示され、クリックするとその行へジャンプします。",
          zhCN: "编辑器右上角的数字是这个场景的问题数。绿色的 0 表示没有问题；红色是错误，黄色是提醒（例如刚写、还没保存的行）。点开会看到怎么修，点一下就跳到那一行。",
        },
        target: ["story-problems"],
      },
    ],
  },
  {
    id: "stage",
    title: {zh: "舞台", en: "The stage", ja: "ステージ", zhCN: "舞台"},
    summary: {zh: "[bg]、[show]、[move]、[hide] 與自動完成", en: "[bg], [show], [move], [hide] and suggestions", ja: "[bg]、[show]、[move]、[hide]と入力候補", zhCN: "[bg]、[show]、[move]、[hide] 与自动补全"},
    steps: [
      {
        id: "bg",
        title: {zh: "換背景", en: "Set a background", ja: "背景を変える", zhCN: "换背景"},
        body: {
          zh: "在新的一行輸入 `/bg`，按 Enter 插入「背景」。參數欄會列出專案裡的圖片：打 {bg} 的前幾個字篩選（或用 ↓ 選），Enter 填入，再按 Enter 直到這一行完成。",
          en: "On a new line type `/bg` and press Enter to insert Background. The field lists the project's images: type the start of {bg} to filter (or press ↓), Enter to take it, then Enter until the line is done.",
          ja: "新しい行で`/bg`と入力し、Enterで「背景」を挿入します。パラメーター欄にプロジェクトの画像が並ぶので、{bg}の先頭数文字で絞り込み（または↓で選択）、Enterで入力。行が完成するまでEnterを押します。",
          zhCN: "在新的一行输入 `/bg`，按 Enter 插入“背景”。参数栏会列出项目里的图片：输入 {bg} 的前几个字筛选（或用 ↓ 选），按 Enter 填入，再按 Enter 直到这一行完成。",
        },
        example: ["[bg {bg}]"],
        keys: ["/", "arrowdown", "enter"],
        target: ["story-suggestions", "story-insert-menu", ...editor],
        check: checks.background,
        hint: {zh: "也可以直接打出整行 [bg {bg}] 再按 Enter。", en: "You can also type the whole line [bg {bg}] and press Enter.", ja: "[bg {bg}]と1行まるごと打ってEnterでもかまいません。", zhCN: "也可以直接输入整行 [bg {bg}] 再按 Enter。"},
        answer: {lines: ["[bg {bg}]"]},
      },
      {
        id: "show",
        title: {zh: "讓角色登場", en: "Bring a character on", ja: "キャラクターを登場させる", zhCN: "让角色登场"},
        body: {
          zh: "輸入 `/show` 插入「顯示角色」：從清單選角色，Tab 到表情、再 Tab 到位置（left、center、right），各自從清單選；後面的參數可以留空，在空的參數按 Enter 就完成。",
          en: "Type `/show` to insert Show character: pick the character from the list, Tab to the expression, Tab to the position (left, center, right), pick each; the parameters after it can stay empty: press Enter on an empty one to finish.",
          ja: "`/show`で「立ち絵を表示」を挿入します。一覧からキャラクターを選び、Tabで表情、もう一度Tabで位置（left、center、right）へ移ってそれぞれ選びます。残りのパラメーターは空のままでよく、空の欄でEnterを押せば完了です。",
          zhCN: "输入 `/show` 插入“显示立绘”：从列表选角色，Tab 到表情，再 Tab 到位置（left、center、right），分别从列表中选；后面的参数可以留空，在空参数上按 Enter 即可完成。",
        },
        example: ["[show {alias} {expression} left]"],
        keys: ["/", "tab", "enter"],
        target: ["story-suggestions", "story-insert-menu", ...editor],
        check: checks.show,
        hint: {zh: "位置一定要寫：left、center 或 right。右邊的舞台預覽會立刻顯示。", en: "Give a position: left, center or right. The stage preview on the right shows it at once.", ja: "位置は必須です（left、center、rightのいずれか）。右のステージプレビューにすぐ反映されます。", zhCN: "位置一定要写：left、center 或 right。右边的舞台预览会立刻显示。"},
        answer: {lines: ["[show {alias} {expression} left]"]},
      },
      {
        id: "move",
        title: {zh: "移動角色", en: "Move the character", ja: "キャラクターを動かす", zhCN: "移动角色"},
        body: {
          zh: "指令也可以整行打出來。在新的一行輸入 `[move {alias} right]` 再按 Enter；加上 `duration=600ms` 可以調整速度。",
          en: "Commands can be typed out in full. On a new line type `[move {alias} right]` and press Enter; add `duration=600ms` to set the speed.",
          ja: "コマンドは1行まるごと打っても書けます。新しい行に`[move {alias} right]`と入力してEnter。`duration=600ms`を付けると速さを変えられます。",
          zhCN: "指令也可以整行输入。在新的一行输入 `[move {alias} right]` 再按 Enter；加上 `duration=600ms` 可以调整速度。",
        },
        example: ["[move {alias} right duration=600ms]"],
        keys: ["enter"],
        target: editor,
        check: checks.move,
        hint: {zh: "角色後面接位置：left、center 或 right。", en: "Put the position after the character: left, center or right.", ja: "キャラクターの後に位置を書きます：left、center、right。", zhCN: "角色后面接位置：left、center 或 right。"},
        answer: {lines: ["[move {alias} right duration=600ms]"]},
      },
      {
        id: "stage",
        title: {zh: "舞台預覽", en: "The stage preview", ja: "ステージプレビュー", zhCN: "舞台预览"},
        body: {
          zh: "右邊的舞台預覽顯示游標所在那一行的畫面。點上面幾行看看背景和角色怎麼變。",
          en: "The stage preview on the right shows the scene as of the line you are on. Click the lines above and watch the background and character change.",
          ja: "右のステージプレビューには、カーソルのある行の時点の画面が映ります。上の行をクリックして、背景やキャラクターの変化を見てみましょう。",
          zhCN: "右边的舞台预览显示光标所在那一行的画面。点一点上面几行，看看背景和角色怎么变。",
        },
        target: ["story-stage"],
      },
      {
        id: "hide",
        title: {zh: "讓角色退場", en: "Take the character off", ja: "キャラクターを退場させる", zhCN: "让角色退场"},
        body: {
          zh: "輸入 `[hide {alias}]` 讓角色退場；`[hide all]` 會讓所有角色一起退場。",
          en: "Type `[hide {alias}]` to take the character off; `[hide all]` takes everyone off.",
          ja: "`[hide {alias}]`でキャラクターが退場します。`[hide all]`なら全員まとめて退場します。",
          zhCN: "输入 `[hide {alias}]` 让角色退场；`[hide all]` 会让所有角色一起退场。",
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
    title: {zh: "選項與分支", en: "Choices and branches", ja: "選択肢と分岐", zhCN: "选项与分支"},
    summary: {zh: "選項與它底下的內容、長分支用標籤", en: "A choice and each option's lines; labels for long branches", ja: "選択肢とその中身、長い分岐はラベルで", zhCN: "选项与它下面的内容、长分支用标签"},
    steps: [
      {
        id: "choice-bodies",
        title: {zh: "寫一組選項和它們的內容", en: "Write a choice and what each option does", ja: "選択肢とその中身を書く", zhCN: "写一组选项和它们的内容"},
        body: {
          zh: "按 / 選「選項」。寫好第一個選項的文字，按 Enter 就在它底下寫內容，寫兩句。內容最後留空按 Enter，會出現下一個選項；第二個選項也寫兩句。空白的選項再按一次 Enter 就結束選項。",
          en: "Press / and pick Choice. Write the first option's text and press Enter to write what it does under it: two lines. Enter on an empty line at the end gives the next option; give it two lines too. Enter on an empty option ends the choice.",
          ja: "/を押して「選択肢」を選びます。1つ目の選択肢の文を書いてEnterを押すと、その下に中身を書けます。2行書きましょう。中身の最後の空行でEnterを押すと次の選択肢が出るので、2つ目にも2行書きます。空の選択肢でもう一度Enterを押すと選択肢が閉じます。",
          zhCN: "按 / 选“选项”。写好第一个选项的文字，按 Enter 就在它下面写内容，写两句。内容最后留空按 Enter，会出现下一个选项；第二个选项也写两句。在空白选项上再按一次 Enter 就结束选项。",
        },
        example: ["[choice]", "- 去公園", "  公園裡很安靜。", "  鳥在樹上叫。", "- 回家", "  還是回家吧。", "  晚餐的香味飄出來。", "[endchoice]"],
        keys: ["/", "enter"],
        target: editor,
        check: checks.choiceBodies,
        hint: {zh: "選項底下縮排的句子就是它的內容；選完演完內容，故事會接著選項後面往下。", en: "The indented lines under an option are what it does; after them the story goes on below the choice.", ja: "選択肢の下に字下げされた行がその中身です。中身を再生し終えると、物語は選択肢の後ろへ続きます。", zhCN: "选项下面缩进的句子就是它的内容；选完并演完内容后，故事会从选项后面接着往下。"},
        answer: {lines: ["[choice]", "- 去公園", "  公園裡很安靜。", "  鳥在樹上叫。", "- 回家", "  還是回家吧。", "  晚餐的香味飄出來。", "[endchoice]"]},
      },
      {
        id: "targets",
        title: {zh: "很長的分支：放到標籤", en: "A long branch: give it a label", ja: "長い分岐はラベルへ", zhCN: "很长的分支：放到标签"},
        body: {
          zh: "分支很長、或好幾個選項要去同一個地方時，可以用標籤。寫一組新的選項，在選項上按 Tab 到「跳轉到標籤」，輸入新名字再選「＋ 新增標籤」：標籤和跳回來的那一行都會自動寫好。",
          en: "For a long branch, or several options going to one place, use a label. In a new choice, press Tab on an option to reach its target, type a new name and pick “+ New label”: the label and the jump back are written for you.",
          ja: "分岐が長いときや、複数の選択肢を同じ場所へ飛ばしたいときはラベルを使います。新しい選択肢を書き、選択肢の上でTabを押して「ラベルへジャンプ」へ移り、新しい名前を入れて「＋ 新しいラベル」を選びます。ラベルと戻りのジャンプ行は自動で書き込まれます。",
          zhCN: "分支很长，或好几个选项要去同一个地方时，可以用标签。写一组新的选项，在选项上按 Tab 到“跳转到标签”，输入新名字再选“＋ 新建标签”：标签和跳回来的那一行都会自动写好。",
        },
        example: ["[choice]", "- 去海邊 -> 海邊", "- 回家 -> 回家", "[endchoice]", "*海邊", "海風好舒服。", "*回家", "還是回家吧。"],
        keys: ["*", "enter"],
        target: ["story-problems", ...editor],
        check: checks.choiceLabels,
        hint: {zh: "標籤名字可以用中文；要和選項跳去的名字一模一樣。", en: "Labels may be written in any language; it has to match the option's target exactly.", ja: "ラベル名は日本語でもかまいません。選択肢の飛び先とまったく同じ名前にします。", zhCN: "标签名字可以用中文；要和选项跳转的名字完全一样。"},
        answer: {lines: ["[choice]", "- 去海邊 -> 海邊", "- 回家 -> 回家", "[endchoice]", "*海邊", "海風好舒服。", "*回家", "還是回家吧。"]},
      },
      {
        id: "jump",
        title: {zh: "用 [jump] 跳轉", en: "Jump with [jump]", ja: "[jump]でジャンプ", zhCN: "用 [jump] 跳转"},
        body: {
          zh: "故事會一路往下讀，第一個分支結束時要跳開，免得接著讀到第二個分支。在第一個分支最後輸入 `[jump 標籤]`，例如跳回 {label}。",
          en: "The story reads straight down, so the first branch has to jump away before it runs into the second. At the end of the first branch type `[jump label]`, for example back to {label}.",
          ja: "物語は上から順に読まれるため、1つ目の分岐の終わりでジャンプしないと、2つ目の分岐まで続けて読んでしまいます。1つ目の分岐の最後に`[jump ラベル]`を入力します（例：{label}へ戻る）。",
          zhCN: "故事会一路往下读，第一个分支结束时要跳走，免得接着读到第二个分支。在第一个分支最后输入 `[jump 标签]`，例如跳回 {label}。",
        },
        example: ["[jump {label}]"],
        keys: ["enter"],
        target: editor,
        check: checks.jump,
        hint: {zh: "跳轉的標籤必須存在於這個場景。輸入 /jump 時，參數欄會列出所有標籤。", en: "The label has to exist in this scene. With /jump the field lists every label.", ja: "ジャンプ先のラベルは、このシーンにある必要があります。/jumpと入力すると、パラメーター欄にすべてのラベルが並びます。", zhCN: "跳转的标签必须在这个场景里。输入 /jump 时，参数栏会列出所有标签。"},
        answer: {lines: ["[jump {label}]"]},
      },
    ],
  },
  {
    id: "variables",
    title: {zh: "變數", en: "Variables", ja: "変数", zhCN: "变量"},
    summary: {zh: "[var]、[set]、[if]…[else]…[endif]", en: "[var], [set], [if]…[else]…[endif]", ja: "[var]、[set]、[if]…[else]…[endif]", zhCN: "[var]、[set]、[if]…[else]…[endif]"},
    steps: [
      {
        id: "var",
        title: {zh: "宣告變數", en: "Declare a variable", ja: "変数を宣言する", zhCN: "声明变量"},
        body: {
          zh: "變數記住玩家做過的事。輸入 `[var 信任=0]` 宣告一個從 0 開始的變數（名稱可以用任何語言，不能有空格或標點）。",
          en: "Variables remember what the player did. Type `[var trust=0]` to declare one starting at 0 (a name in any language, without spaces or punctuation).",
          ja: "変数はプレイヤーの行動を覚えておくものです。`[var 信頼=0]`と入力して、0から始まる変数を宣言します（名前はどの言語でもよく、スペースや記号は使えません）。",
          zhCN: "变量用来记住玩家做过的事。输入 `[var 信任=0]` 声明一个从 0 开始的变量（名称可以用任何语言，不能有空格或标点）。",
        },
        example: ["[var 信任=0]"],
        keys: ["enter"],
        target: editor,
        check: checks.declare,
        hint: {zh: "格式是 名稱=初始值，中間不要空格；true／false 也可以當初始值。", en: "The form is name=value with no spaces; true or false work as values too.", ja: "書式は「名前=初期値」で、間にスペースは入れません。true／falseも初期値にできます。", zhCN: "格式是 名称=初始值，中间不要空格；true／false 也可以作为初始值。"},
        answer: {lines: ["[var trust=0]"]},
      },
      {
        id: "set",
        title: {zh: "改變變數", en: "Change it", ja: "変数を変える", zhCN: "改变变量"},
        body: {
          zh: "用 `[set 名稱=值]` 改變變數，例如在一個選項的分支裡寫 `[set {var}=1]`。",
          en: "Change a variable with `[set name=value]`, for example `[set {var}=1]` in one of the branches.",
          ja: "`[set 名前=値]`で変数を変えます。たとえば選択肢の分岐の中に`[set {var}=1]`と書きます。",
          zhCN: "用 `[set 名称=值]` 改变变量，例如在某个选项的分支里写 `[set {var}=1]`。",
        },
        example: ["[set {var}=1]"],
        keys: ["enter"],
        target: editor,
        check: checks.assign,
        hint: {zh: "名稱要和 [var] 宣告的一樣。", en: "Use the name you declared with [var].", ja: "名前は[var]で宣言したものと同じにします。", zhCN: "名称要和 [var] 声明的一样。"},
        answer: {lines: ["[set {var}=1]"]},
      },
      {
        id: "if",
        title: {zh: "依變數走不同的路", en: "Branch on it", ja: "変数で分岐する", zhCN: "根据变量走不同的路"},
        body: {
          zh: "`[if 條件]` 之後的內容只在條件成立時出現，`[else]` 之後是不成立時，最後用 `[endif]` 收尾。每一行打完按 Enter。",
          en: "What follows `[if condition]` plays only when it holds, what follows `[else]` when it does not, and `[endif]` closes it. Press Enter after each line.",
          ja: "`[if 条件]`の後は条件を満たすときだけ、`[else]`の後は満たさないときに再生され、`[endif]`で閉じます。1行打つごとにEnterを押します。",
          zhCN: "`[if 条件]` 之后的内容只在条件成立时出现，`[else]` 之后是不成立时，最后用 `[endif]` 收尾。每一行输入完按 Enter。",
        },
        example: ["[if {var} >= 1]", "{speaker}笑了。", "[else]", "{speaker}別過頭去。", "[endif]"],
        keys: ["enter"],
        target: editor,
        check: checks.branch,
        hint: {
          zh: "[if] 和 [else] 之間、[else] 和 [endif] 之間都至少要有一行。寫完一句對白後，下一行會沿用說話者：在空行按 Backspace 先回到旁白，再打 [else]。",
          en: "Put at least one line between [if] and [else], and between [else] and [endif]. After a line of dialogue the next line keeps its speaker: press Backspace on the empty line to go back to narration before typing [else].",
          ja: "[if]と[else]の間、[else]と[endif]の間には、それぞれ1行以上必要です。セリフの次の行は話者が引き継がれるので、空行でBackspaceを押して地の文に戻してから[else]を打ちます。",
          zhCN: "[if] 和 [else] 之间、[else] 和 [endif] 之间都至少要有一行。写完一句对白后，下一行会沿用说话人：在空行按 Backspace 先回到旁白，再输入 [else]。",
        },
        answer: {lines: ["[if {var} >= 1]", "{speaker}笑了。", "[else]", "{speaker}別過頭去。", "[endif]"]},
      },
    ],
  },
  {
    id: "tools",
    title: {zh: "快捷鍵與工具", en: "Shortcuts and tools", ja: "ショートカットとツール", zhCN: "快捷键与工具"},
    summary: {zh: "存檔、指令面板、註解、自動完成、跳到標籤、修正問題、從這行預覽", en: "Save, the palette, comments, suggestions, labels, fixes and preview", ja: "保存、コマンドパレット、コメント、入力候補、ラベル移動、修正、この行からプレビュー", zhCN: "保存、命令面板、注释、自动补全、跳到标签、修复问题、从这行预览"},
    steps: [
      {
        id: "save",
        title: {zh: "存檔", en: "Save", ja: "保存", zhCN: "保存"},
        body: {
          zh: "Studio 會在你停下來時自動存檔；想立刻存就按 Ctrl+S。",
          en: "The Studio saves on its own when you pause; press Ctrl+S to save right now.",
          ja: "Studioは手を止めたときに自動で保存します。すぐ保存したいときはCtrl+Sを押します。",
          zhCN: "Studio 会在你停下来时自动保存；想立刻保存就按 Ctrl+S。",
        },
        keys: ["mod+s"],
        check: checks.saved,
        answer: {command: "project.save"},
      },
      {
        id: "palette",
        title: {zh: "指令面板", en: "The command palette", ja: "コマンドパレット", zhCN: "命令面板"},
        body: {
          zh: "按 Ctrl+K 打開指令面板：每個動作、場景和角色都能在這裡搜尋。看一下，再按 Esc 關閉。",
          en: "Press Ctrl+K for the command palette: every action, scene and character can be searched there. Have a look, then press Esc.",
          ja: "Ctrl+Kでコマンドパレットを開きます。すべての操作、シーン、キャラクターをここで検索できます。眺めたらEscで閉じます。",
          zhCN: "按 Ctrl+K 打开命令面板：每个操作、场景和角色都能在这里搜索。看一下，再按 Esc 关闭。",
        },
        keys: ["mod+k"],
        target: ["palette"],
        check: checks.palette,
        answer: {command: "palette.open"},
      },
      {
        id: "comment",
        title: {zh: "切換註解", en: "Toggle a comment", ja: "コメントの切り替え", zhCN: "切换注释"},
        body: {
          zh: "點一行選取它，按 Ctrl+/ 變成註解（只給作者看，遊戲裡不會出現）；再按一次就還原。",
          en: "Click a line to select it and press Ctrl+/ to turn it into a comment (for authors only, never shown in the game); press it again to restore it.",
          ja: "行をクリックして選択し、Ctrl+/でコメントにします（作者向けのメモで、ゲームには出ません）。もう一度押すと元に戻ります。",
          zhCN: "点一行选中它，按 Ctrl+/ 变成注释（只给作者看，游戏里不会出现）；再按一次就还原。",
        },
        keys: ["mod+/"],
        target: editor,
        check: checks.comment,
        answer: {command: "story.comment"},
      },
      {
        id: "insert",
        title: {zh: "插入選單", en: "The insert menu", ja: "挿入メニュー", zhCN: "插入菜单"},
        body: {
          zh: "Ctrl+Space 會在下面開一行並打開插入選單，和在行首打 `/` 一樣。按 Esc 關閉。",
          en: "Ctrl+Space opens a line below with the insert menu, the same as typing `/` at the start of a line. Press Esc to close it.",
          ja: "Ctrl+Spaceで下に行が開き、挿入メニューが出ます。行頭で`/`を打つのと同じです。Escで閉じます。",
          zhCN: "Ctrl+Space 会在下面新开一行并打开插入菜单，和在行首输入 `/` 一样。按 Esc 关闭。",
        },
        keys: ["mod+space"],
        target: ["story-insert-menu", ...editor],
        check: checks.insertMenu,
        answer: {command: "story.insert"},
      },
      {
        id: "browse",
        title: {zh: "列出所有建議", en: "List every suggestion", ja: "候補をすべて表示", zhCN: "列出所有建议"},
        body: {
          zh: "在參數欄裡按 Ctrl+Space 會列出所有可填的值。輸入 `/jump` 插入「跳轉」，在「目標」欄按 Ctrl+Space，用 ↓ 選一個標籤，按 Enter 填入，再按 Enter 完成。",
          en: "In a parameter field, Ctrl+Space lists every value it takes. Type `/jump` to insert Jump, press Ctrl+Space in its target field, pick a label with ↓, Enter to take it and Enter again to finish.",
          ja: "パラメーター欄でCtrl+Spaceを押すと、入力できる値がすべて並びます。`/jump`で「ジャンプ」を挿入し、「対象ラベル」欄でCtrl+Space。↓でラベルを選んでEnterで入力し、もう一度Enterで完了です。",
          zhCN: "在参数栏里按 Ctrl+Space 会列出所有可填的值。输入 `/jump` 插入“跳转”，在“目标”栏按 Ctrl+Space，用 ↓ 选一个标签，按 Enter 填入，再按 Enter 完成。",
        },
        keys: ["/", "mod+space", "enter"],
        target: ["story-suggestions", "story-insert-menu", ...editor],
        check: checks.browse,
        hint: {zh: "游標要在參數欄（藍框）裡，Ctrl+Space 才會列出建議。", en: "The caret has to be in the parameter field (the blue box) for Ctrl+Space to list suggestions.", ja: "カーソルがパラメーター欄（青い枠）の中にあるときだけ、Ctrl+Spaceで候補が出ます。", zhCN: "光标要在参数栏（蓝框）里，Ctrl+Space 才会列出建议。"},
      },
      {
        id: "jumpTo",
        title: {zh: "跳到標籤", en: "Go to a label", ja: "ラベルへ移動", zhCN: "跳到标签"},
        body: {
          zh: "場景變長以後，按 Ctrl+L 輸入標籤名字，Enter 就會跳過去。",
          en: "Once a scene gets long, press Ctrl+L, type a label's name and press Enter to go there.",
          ja: "シーンが長くなったら、Ctrl+Lでラベル名を入力してEnter。そこへ移動します。",
          zhCN: "场景变长以后，按 Ctrl+L 输入标签名字，按 Enter 就会跳过去。",
        },
        keys: ["mod+l"],
        check: checks.jumpDialog,
        answer: {command: "story.jump"},
      },
      {
        id: "fix",
        title: {zh: "修正一個問題", en: "Fix a problem", ja: "問題を1つ直す", zhCN: "修复一个问题"},
        body: {
          zh: "我們在練習場景最後加了一行 `[set mood=1]`，但 mood 還沒宣告。點右上角的問題數，點那一項跳過去，再按 Ctrl+. 自動宣告這個變數。",
          en: "We added `[set mood=1]` at the end of the practice scene, but mood is not declared. Click the problem count at the top right, click the problem to go to its line, then press Ctrl+. to declare the variable.",
          ja: "練習シーンの最後に`[set mood=1]`を追加しましたが、moodはまだ宣言されていません。右上の問題数をクリックし、その項目をクリックして該当行へ移動したら、Ctrl+.で変数を自動で宣言します。",
          zhCN: "我们在练习场景最后加了一行 `[set mood=1]`，但 mood 还没声明。点右上角的问题数，点那一项跳过去，再按 Ctrl+. 自动声明这个变量。",
        },
        keys: ["mod+."],
        target: ["story-problems"],
        setup: ["[set mood=1]"],
        check: fixedUndeclared("mood"),
        hint: {zh: "Ctrl+. 修正的是選取中的那一行；也可以自己寫一行 [var mood=0]。", en: "Ctrl+. fixes the selected line; writing [var mood=0] yourself works too.", ja: "Ctrl+.が直すのは選択中の行です。[var mood=0]を自分で書いてもかまいません。", zhCN: "Ctrl+. 修复的是当前选中的那一行；也可以自己写一行 [var mood=0]。"},
        answer: {lines: ["[var mood=0]"]},
      },
      {
        id: "play",
        title: {zh: "從這一行預覽", en: "Preview from this line", ja: "この行からプレビュー", zhCN: "从这一行预览"},
        body: {
          zh: "點選想看的那一行，按 Shift+F5 從那裡開始預覽（F5 則是從標題畫面開始玩）。",
          en: "Select the line you want to see and press Shift+F5 to preview from there (F5 plays from the title screen).",
          ja: "見たい行を選んでShift+F5を押すと、そこからプレビューします（F5はタイトル画面から開始）。",
          zhCN: "选中想看的那一行，按 Shift+F5 从那里开始预览（F5 则是从标题界面开始玩）。",
        },
        keys: ["shift+f5"],
        target: ["story-play-here", "play"],
        check: checks.playHere,
        answer: {command: "play.fromCursor"},
      },
      {
        id: "cheatsheet",
        title: {zh: "所有快捷鍵", en: "Every shortcut", ja: "ショートカット一覧", zhCN: "所有快捷键"},
        body: {
          zh: "忘了按鍵也沒關係：按 F1 列出目前能用的所有快捷鍵。",
          en: "Forgot a key? Press F1 to list every shortcut you can use here.",
          ja: "キーを忘れても大丈夫。F1で今使えるショートカットをすべて表示します。",
          zhCN: "忘了按键也没关系：按 F1 列出当前能用的所有快捷键。",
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
