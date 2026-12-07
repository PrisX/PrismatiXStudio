// The Story editor's keys that are handled in place (inside a line, a field
// or a list) rather than registered as commands, for the Studio-wide
// cheatsheet. Commands with a `shortcut` (commands.ts) are listed there on
// their own, so they are not repeated here. Each `keys` entry is one
// alternative, written the way ShortcutKeys renders it ("mod+b", "shift+tab").
// Keep this in step with LineEditor.tsx, InlineEditors.tsx and the menus.

import type {Localized} from "@/lib/i18n";

export interface KeyHint {
  keys: string[];
  label: Localized;
}

export interface KeyGroup {
  title: Localized;
  items: KeyHint[];
}

export const storyKeymap: KeyGroup[] = [
  {
    title: {zh: "寫作", en: "Writing", ja: "執筆", zhCN: "写作"},
    items: [
      {keys: ["enter"], label: {zh: "寫完這一句，接著寫下一句（沿用說話者）", en: "Finish the line and start the next (same speaker)", ja: "この行を確定して次の行へ（話者はそのまま）", zhCN: "写完这一句，接着写下一句（沿用说话人）"}},
      {keys: ["enter"], label: {zh: "游標在句中：從這裡分成兩句；在句首：在上方插入一句", en: "Mid-line: split the line here; at the start: add a line above", ja: "行の途中：ここで2行に分割／行頭：上に1行挿入", zhCN: "光标在句中：从这里分成两句；在句首：在上方插入一句"}},
      {keys: ["shift+enter"], label: {zh: "同一句內換行", en: "Line break inside the line", ja: "行内で改行", zhCN: "在同一句内换行"}},
      {keys: ["shift+enter"], label: {zh: "在單句對話（@名字 台詞）的結尾：改成說話區塊，接著在區塊內寫下一句（帶 [表情] 等選項的那句保留原樣，區塊從下一句開始）", en: "At the end of a one-line @name text: make it a speaker block and keep writing inside it (a line with @name[…] options stays, the block starts below it)", ja: "1行のセリフ（@名前 セリフ）の末尾：話者ブロックにして、ブロック内で次の行を書く（[表情] などのオプション付きの行はそのまま残り、ブロックは次の行から始まる）", zhCN: "在单句对话（@名字 台词）的末尾：改成说话人区块，接着在区块内写下一句（带 [表情] 等选项的那句保持原样，区块从下一句开始）"}},
      {keys: ["enter"], label: {zh: "空白的一句：先結束說話者，再按一次插入空行", en: "On an empty line: end the speaker first, then add a blank line", ja: "空の行：まず話者を終了し、もう一度押すと空行を挿入", zhCN: "空白的一句：先结束说话人，再按一次插入空行"}},
      {keys: ["backspace"], label: {zh: "在句首：與上一句合併（同一位說話者時）", en: "At the start of a line: join it to the line above (same speaker)", ja: "行頭：上の行と結合（同じ話者のとき）", zhCN: "在句首：与上一句合并（同一个说话人时）"}},
      {keys: ["backspace"], label: {zh: "空白的一句：先移除說話者，再回到上一句", en: "On an empty line: drop the speaker, then go back to the line above", ja: "空の行：まず話者を外し、次に上の行へ戻る", zhCN: "空白的一句：先移除说话人，再回到上一句"}},
      {keys: ["mod+b"], label: {zh: "選取的文字加粗", en: "Bold the selected text", ja: "選択した文字を太字に", zhCN: "选中的文字加粗"}},
      {keys: ["mod+i"], label: {zh: "選取的文字斜體", en: "Italicize the selected text", ja: "選択した文字を斜体に", zhCN: "选中的文字设为斜体"}},
      {keys: ["mod+u"], label: {zh: "選取的文字加底線", en: "Underline the selected text", ja: "選択した文字に下線", zhCN: "选中的文字加下划线"}},
      {keys: ["alt+w"], label: {zh: "在游標處等待點擊", en: "Wait for a click at the caret", ja: "カーソル位置でクリック待ち", zhCN: "在光标处等待点击"}},
      {keys: ["alt+i"], label: {zh: "在游標處插入值（變數、數量或計算）", en: "Insert a value at the caret (a variable, a count or a calculation)", ja: "カーソル位置に値を挿入（変数・個数・計算）", zhCN: "在光标处插入值（变量、数量或计算）"}},
      {keys: ["backspace"], label: {zh: "緊接在標記後：整個標記一起刪除（成對的標記兩端一起）", en: "Right after a mark: the whole mark goes (both halves of a pair)", ja: "タグの直後：タグ全体を削除（対になったタグは両方とも）", zhCN: "紧接在标记后：整个标记一起删除（成对的标记两端一起）"}},
      {keys: ["tab"], label: {zh: "文字是一行的最後一欄：寫完這一句，到下一句", en: "The text is a line's last field: finish it and go to the next line", ja: "本文が行の最後の欄のとき：この行を確定して次の行へ", zhCN: "文字是一行的最后一栏：写完这一句，到下一句"}},
      {keys: ["shift+tab"], label: {zh: "回到前一欄：角色台詞的表情，或說話者", en: "Back to the field before: a character line's expression, or its speaker", ja: "前の欄へ戻る：キャラクターのセリフの表情、または話者", zhCN: "回到前一栏：角色台词的表情，或说话人"}},
      {keys: ["escape"], label: {zh: "結束編輯（內容會保留），回到區塊選取", en: "Stop editing (the text is kept) and select the block", ja: "編集を終了（内容は残る）し、ブロックを選択", zhCN: "结束编辑（内容会保留），回到区块选中"}},
    ],
  },
  {
    title: {zh: "說話者", en: "Speakers", ja: "話者", zhCN: "说话人"},
    items: [
      {keys: ["@"], label: {zh: "在行首輸入：列出說話者，繼續輸入可篩選", en: "At the start of a line: list speakers; keep typing to filter", ja: "行頭で入力：話者の一覧を表示、続けて入力すると絞り込み", zhCN: "在行首输入：列出说话人，继续输入可筛选"}},
      {keys: ["arrowdown", "arrowup"], label: {zh: "在說話者清單中移動", en: "Move through the speaker list", ja: "話者の一覧内を移動", zhCN: "在说话人列表中移动"}},
      {keys: ["enter"], label: {zh: "選定說話者（只說這一句），接著寫台詞", en: "Pick the speaker (for this one line) and write the text", ja: "話者を決定（この1行のみ）してセリフを書く", zhCN: "选定说话人（只说这一句），接着写台词"}},
      {keys: ["tab"], label: {zh: "選定說話者，到下一欄：表情（Tab 跳過、Shift+Tab 回說話者）", en: "Pick the speaker and go on to its expression (Tab skips, Shift+Tab goes back)", ja: "話者を決定して次の欄の表情へ（Tabでスキップ、Shift+Tabで話者に戻る）", zhCN: "选定说话人，到下一栏：表情（Tab 跳过、Shift+Tab 回到说话人）"}},
      {keys: ["shift+enter"], label: {zh: "選定說話者並開一段說話區塊（@名字 獨立一行，接著寫區塊內的第一句）", en: "Pick the speaker as a block (@name on its own line, then its first line)", ja: "話者を決定して話者ブロックを開始（@名前を単独の行にし、続けてブロック内の最初の行を書く）", zhCN: "选定说话人并开一段说话人区块（@名字 单独一行，接着写区块内的第一句）"}},
      {keys: ["escape"], label: {zh: "關閉清單，保留 @名字（@名字 台詞 會照語法寫成對話）", en: "Close the list and keep @name (@name text is written as dialogue)", ja: "一覧を閉じて@名前を残す（@名前 セリフは構文どおり会話になる）", zhCN: "关闭列表，保留 @名字（@名字 台词 会按语法写成对话）"}},
      {keys: ["backspace"], label: {zh: "刪掉 @ 也會關閉清單", en: "Deleting the @ closes the list too", ja: "@を消しても一覧が閉じる", zhCN: "删掉 @ 也会关闭列表"}},
      {keys: ["alt+1"], label: {zh: "Alt+1…9：最近的說話者；Alt+0：旁白（清單開著時直接選定）", en: "Alt+1…9: a recent speaker; Alt+0: narration (picks while the list is open)", ja: "Alt+1…9：最近の話者／Alt+0：地の文（一覧を開いているときはそのまま決定）", zhCN: "Alt+1…9：最近的说话人；Alt+0：旁白（列表打开时直接选定）"}},
    ],
  },
  {
    title: {zh: "這一行的表情、動作、位置與語音", en: "A line's expression, action, position and voice", ja: "行の表情・動作・位置・ボイス", zhCN: "这一行的表情、动作、位置与语音"},
    items: [
      {keys: ["alt+e"], label: {zh: "表情（寫作中、編輯中或選取台詞時）", en: "Expression (while writing, editing or with a line selected)", ja: "表情（執筆中・編集中、またはセリフ選択時）", zhCN: "表情（写作中、编辑中或选中台词时）"}},
      {keys: ["alt+a"], label: {zh: "動作（點頭、小跳…）", en: "Action (nod, hop…)", ja: "動作（うなずき、小さくジャンプ…）", zhCN: "动作（点头、小跳…）"}},
      {keys: ["alt+p"], label: {zh: "位置（左／中／右）", en: "Position (left / center / right)", ja: "位置（左／中央／右）", zhCN: "位置（左／中／右）"}},
      {keys: ["alt+v"], label: {zh: "語音", en: "Voice", ja: "ボイス", zhCN: "语音"}},
      {keys: ["arrowdown", "arrowup"], label: {zh: "在選單中移動（表情格狀排列時，左右鍵也可以）", en: "Move through the picker (Left/Right too in the expression grid)", ja: "メニュー内を移動（表情がグリッド表示のときは左右キーも可）", zhCN: "在菜单中移动（表情按网格排列时，左右键也可以）"}},
      {keys: ["enter"], label: {zh: "選定；位置選單中也可以直接按 1／2／3", en: "Pick; in the position picker 1 / 2 / 3 pick directly", ja: "決定。位置メニューでは1／2／3で直接決定も可", zhCN: "选定；位置菜单中也可以直接按 1／2／3"}},
      {keys: ["tab"], label: {zh: "選了（方向鍵或輸入）就選定，否則不變；接著到台詞", en: "Takes the highlight once you chose one (arrows or typing), else keeps the value; then on to the text", ja: "選んでいれば（矢印キーか入力で）決定、なければそのまま。続けてセリフへ", zhCN: "选了（方向键或输入）就选定，否则不变；接着到台词"}},
      {keys: ["delete"], label: {zh: "移除這一行的這個選項", en: "Remove this option from the line", ja: "この行からこのオプションを削除", zhCN: "移除这一行的这个选项"}},
      {keys: ["escape"], label: {zh: "關閉選單，回到這一行", en: "Close the picker and return to the line", ja: "メニューを閉じて行に戻る", zhCN: "关闭菜单，回到这一行"}},
    ],
  },
  {
    title: {zh: "指令與邏輯", en: "Commands and logic", ja: "コマンドとロジック", zhCN: "指令与逻辑"},
    items: [
      {keys: ["/"], label: {zh: "在行首輸入：插入指令、標籤、選項、條件、跳轉、變數", en: "At the start of a line: insert a command, label, choice, condition, jump or variable", ja: "行頭で入力：コマンド・ラベル・選択肢・条件・ジャンプ・変数を挿入", zhCN: "在行首输入：插入指令、标签、选项、条件、跳转、变量"}},
      {keys: ["mod+shift+space"], label: {zh: "插入指令（任何輸入法都可用，等同 /）", en: "Insert a command (works with any input method, like /)", ja: "コマンドを挿入（どのIMEでも使える。/と同じ）", zhCN: "插入指令（任何输入法都可用，等同 /）"}},
      {keys: ["mod+shift+2"], label: {zh: "選說話者（任何輸入法都可用，等同 @）", en: "Pick a speaker (works with any input method, like @)", ja: "話者を選ぶ（どのIMEでも使える。@と同じ）", zhCN: "选说话人（任何输入法都可用，等同 @）"}},
      {keys: ["#", ";"], label: {zh: "在空行輸入：寫一行註解（不會出現在遊戲裡）", en: "On an empty line: write a comment (never shown in the game)", ja: "空行で入力：コメントを書く（ゲームには表示されない）", zhCN: "在空行输入：写一行注释（不会出现在游戏里）"}},
      {keys: ["*"], label: {zh: "在空行輸入：新增標籤（跳轉與選項的目的地）", en: "On an empty line: add a label (a target for jumps and choices)", ja: "空行で入力：ラベルを追加（ジャンプや選択肢の移動先）", zhCN: "在空行输入：添加标签（跳转与选项的目的地）"}},
      {keys: ["arrowdown", "arrowup"], label: {zh: "在插入選單中移動", en: "Move through the insert menu", ja: "挿入メニュー内を移動", zhCN: "在插入菜单中移动"}},
      {keys: ["enter", "tab"], label: {zh: "插入選到的項目", en: "Insert the highlighted item", ja: "選んだ項目を挿入", zhCN: "插入选中的项目"}},
      {keys: ["escape"], label: {zh: "關閉選單，保留 / 文字", en: "Close the menu and keep the / text", ja: "メニューを閉じて/の文字を残す", zhCN: "关闭菜单，保留 / 文字"}},
      {keys: ["tab"], label: {zh: "下一個參數（必填的在前，選填的留空也會停）；最後一個之後離開指令", en: "Next parameter (required first; an empty optional one is a stop too); after the last, leave the command", ja: "次のパラメーターへ（必須が先、空の任意項目でも止まる）。最後の次はコマンドを抜ける", zhCN: "下一个参数（必填的在前，选填的留空也会停）；最后一个之后离开指令"}},
      {keys: ["tab"], label: {zh: "進階參數（位移、起始值…）在最後的「+ 更多」：選一個就成為下一站", en: "Advanced parameters (offsets, from-values…) wait in the last “+ More” stop: pick one and it becomes a stop", ja: "詳細パラメーター（オフセット、開始値…）は最後の「+ その他」に。選ぶと次の移動先になる", zhCN: "高级参数（位移、起始值…）在最后的“+ 更多”：选一个就成为下一站"}},
      {keys: ["tab"], label: {zh: "選項中：文字 → 跳到的標籤 → 條件 → 下一個選項", en: "In a choice: text → target label → condition → next option", ja: "選択肢内：テキスト → ジャンプ先のラベル → 条件 → 次の選択肢", zhCN: "选项中：文字 → 跳转到的标签 → 条件 → 下一个选项"}},
      {keys: ["shift+tab"], label: {zh: "上一個參數或欄位", en: "Previous parameter or field", ja: "前のパラメーターまたは欄", zhCN: "上一个参数或栏"}},
      {keys: ["enter"], label: {zh: "參數有值：到下一個；留空：完成並繼續寫下一句", en: "Parameter with a value: go on; left empty: finish and keep writing", ja: "値があるパラメーター：次へ／空のまま：確定して次の行を書く", zhCN: "参数有值：到下一个；留空：完成并继续写下一句"}},
      {keys: ["enter"], label: {zh: "選項文字寫完：接著寫這個選項的內容（台詞、指令、另一個選項都可以）", en: "After an option's text: write what the option does (lines, commands, even another choice)", ja: "選択肢のテキストの後：その選択肢の内容を書く（セリフ、コマンド、別の選択肢も可）", zhCN: "选项文字写完：接着写这个选项的内容（台词、指令、另一个选项都可以）"}},
      {keys: ["enter"], label: {zh: "選項內容最後的空白一句：下一個選項；空白的選項再按一次：結束選項，接著寫後面的故事", en: "On an empty line at the end of an option's lines: the next option; on an empty option: end the choice and go on below it", ja: "選択肢の内容の最後の空行：次の選択肢へ／空の選択肢でもう一度：選択肢を終えて続きを書く", zhCN: "选项内容最后的空白一句：下一个选项；空白的选项再按一次：结束选项，接着写后面的故事"}},
      {keys: ["alt+arrowup", "alt+arrowdown"], label: {zh: "移動選取的句子：可以移進、移出選項的內容；選項連同內容一起移動", en: "Move the selected lines, also into and out of an option's lines; an option moves with its lines", ja: "選択した行を移動（選択肢の内容への出し入れも可）。選択肢は内容ごと移動", zhCN: "移动选中的句子：可以移进、移出选项的内容；选项连同内容一起移动"}},
      {keys: ["arrowdown", "arrowup"], label: {zh: "參數的選單（角色、表情、素材、標籤、時間…）在聚焦時就打開：移動選取；格狀選單左右鍵也可以", en: "A parameter's picker (characters, expressions, assets, labels, durations…) opens on focus: move the highlight; Left/Right too in a grid", ja: "パラメーターのメニュー（キャラクター・表情・素材・ラベル・時間…）はフォーカスで開く：選択を移動。グリッドでは左右キーも可", zhCN: "参数的菜单（角色、表情、素材、标签、时间…）在获得焦点时就打开：移动选中项；网格菜单左右键也可以"}},
      {keys: ["enter"], label: {zh: "選單中有選到的值：填入，留在欄位；再按一次才繼續", en: "With a value highlighted: take it and stay; press again to go on", ja: "メニューで値を選んでいるとき：入力して欄に留まる。もう一度押すと次へ", zhCN: "菜单中有选中的值：填入，留在当前栏；再按一次才继续"}},
      {keys: ["tab"], label: {zh: "選單中有選到的值：填入並到下一個參數", en: "With a value highlighted: take it and go to the next parameter", ja: "メニューで値を選んでいるとき：入力して次のパラメーターへ", zhCN: "菜单中有选中的值：填入并到下一个参数"}},
      {keys: ["arrowup", "arrowdown"], label: {zh: "數字參數：加減一步；Shift 十步（範圍顯示在下方）", en: "Number parameters: one step up or down; Shift for ten (the range shows below)", ja: "数値パラメーター：1ずつ増減、Shiftで10ずつ（範囲は下に表示）", zhCN: "数字参数：加减一步；Shift 十步（范围显示在下方）"}},
      {keys: ["space"], label: {zh: "是／否參數：切換", en: "Yes/no parameters: toggle", ja: "はい／いいえのパラメーター：切り替え", zhCN: "是／否参数：切换"}},
      {keys: ["shift+space"], label: {zh: "音訊素材：試聽選到的聲音", en: "Audio assets: play the highlighted sound", ja: "音声素材：選んだ音を試聴", zhCN: "音频素材：试听选中的声音"}},
      {keys: ["mod+space"], label: {zh: "在參數欄位中：列出所有建議", en: "In a parameter field: list every suggestion", ja: "パラメーター欄で：候補をすべて表示", zhCN: "在参数栏中：列出所有建议"}},
      {keys: ["escape"], label: {zh: "先關閉選單（輸入的內容會保留），再結束編輯", en: "Close the picker (what you typed is kept), then stop editing", ja: "まずメニューを閉じ（入力内容は残る）、次に編集を終了", zhCN: "先关闭菜单（输入的内容会保留），再结束编辑"}},
      {keys: ["*"], label: {zh: "新的一行輸入 *名稱 再按 Enter：成為標籤（跳轉與選項的目的地）", en: "Type *name on a new line and press Enter: a label (where jumps and choices land)", ja: "新しい行で*名前を入力してEnter：ラベルになる（ジャンプや選択肢の移動先）", zhCN: "在新的一行输入 *名称 再按 Enter：成为标签（跳转与选项的目的地）"}},
      {keys: [";"], label: {zh: "以 ; 開頭：只給作者看的註解", en: "Start with ;: a comment for authors only", ja: ";で始める：作者だけが見るコメント", zhCN: "以 ; 开头：只给作者看的注释"}},
      {keys: ["["], label: {zh: "直接輸入 [if affection >= 3]、[jump 標籤]、[set affection=1] 等語法再按 Enter", en: "Type syntax such as [if trust >= 3], [jump label] or [set trust=1] and press Enter", ja: "[if affection >= 3]、[jump ラベル]、[set affection=1] などの構文を直接入力してEnter", zhCN: "直接输入 [if affection >= 3]、[jump 标签]、[set affection=1] 等语法再按 Enter"}},
    ],
  },
  {
    title: {zh: "移動", en: "Moving around", ja: "移動", zhCN: "移动"},
    items: [
      {keys: ["arrowup", "arrowdown"], label: {zh: "在一句的第一／最後一行：移到上一句／下一句", en: "On the first or last line of a line: go to the line above or below", ja: "セリフの最初／最後の行で：前／次のセリフへ移動", zhCN: "在一句的第一／最后一行：移到上一句／下一句"}},
      {keys: ["arrowleft", "arrowright"], label: {zh: "在句首／句尾：移到上一句的結尾／下一句的開頭", en: "At the very start or end: go to the end of the line above or the start of the next", ja: "行頭／行末で：前の行の末尾／次の行の先頭へ移動", zhCN: "在句首／句尾：移到上一句的结尾／下一句的开头"}},
      {keys: ["escape"], label: {zh: "一次退一層：清單 → 編輯 → 區塊選取 → 單一區塊", en: "Steps out one level: list → editing → block selection → one block", ja: "1段階ずつ戻る：一覧 → 編集 → ブロック選択 → 単一ブロック", zhCN: "一次退一层：列表 → 编辑 → 区块选中 → 单个区块"}},
    ],
  },
  {
    title: {zh: "選取與區塊", en: "Selection and blocks", ja: "選択とブロック", zhCN: "选中与区块"},
    items: [
      {keys: ["enter"], label: {zh: "選取區塊時：在下方新增一句（編輯這一句用 F2、雙擊或直接打字）", en: "With a block selected: add a line below (edit it with F2, a double click or by typing)", ja: "ブロック選択時：下に1行追加（F2、ダブルクリック、または直接入力で編集）", zhCN: "选中区块时：在下方添加一句（编辑这一句用 F2、双击或直接打字）"}},
      {keys: ["/"], label: {zh: "選取區塊時：在下方新增一句並開啟插入選單", en: "With a block selected: add a line below and open the insert menu", ja: "ブロック選択時：下に1行追加して挿入メニューを開く", zhCN: "选中区块时：在下方添加一句并打开插入菜单"}},
      {keys: ["@"], label: {zh: "選取區塊時：在下方新增一句並選說話者", en: "With a block selected: add a line below and pick its speaker", ja: "ブロック選択時：下に1行追加して話者を選ぶ", zhCN: "选中区块时：在下方添加一句并选说话人"}},
      {keys: ["delete"], label: {zh: "場景列表中：刪除選到的場景（會先確認，可復原）", en: "In the scene list: delete the focused scene (asks first; undoable)", ja: "シーン一覧で：選んだシーンを削除（確認あり、元に戻せる）", zhCN: "场景列表中：删除选中的场景（会先确认，可撤销）"}},
    ],
  },
];
