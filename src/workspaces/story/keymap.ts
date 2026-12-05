// The Story editor's keys that are handled in place (inside a line, a field
// or a list) rather than registered as commands, for the Studio-wide
// cheatsheet. Commands with a `shortcut` (commands.ts) are listed there on
// their own, so they are not repeated here. Each `keys` entry is one
// alternative, written the way ShortcutKeys renders it ("mod+b", "shift+tab").
// Keep this in step with LineEditor.tsx, InlineEditors.tsx and the menus.

export interface KeyHint {
  keys: string[];
  label: {zh: string; en: string};
}

export interface KeyGroup {
  title: {zh: string; en: string};
  items: KeyHint[];
}

export const storyKeymap: KeyGroup[] = [
  {
    title: {zh: "寫作", en: "Writing"},
    items: [
      {keys: ["enter"], label: {zh: "寫完這一句，接著寫下一句（沿用說話者）", en: "Finish the line and start the next (same speaker)"}},
      {keys: ["enter"], label: {zh: "游標在句中：從這裡分成兩句；在句首：在上方插入一句", en: "Mid-line: split the line here; at the start: add a line above"}},
      {keys: ["shift+enter"], label: {zh: "同一句內換行", en: "Line break inside the line"}},
      {keys: ["shift+enter"], label: {zh: "在單句對話（@名字 台詞）的結尾：改成說話區塊，接著在區塊內寫下一句（帶 [表情] 等選項的那句保留原樣，區塊從下一句開始）", en: "At the end of a one-line @name text: make it a speaker block and keep writing inside it (a line with @name[…] options stays, the block starts below it)"}},
      {keys: ["enter"], label: {zh: "空白的一句：先結束說話者，再按一次插入空行", en: "On an empty line: end the speaker first, then add a blank line"}},
      {keys: ["backspace"], label: {zh: "在句首：與上一句合併（同一位說話者時）", en: "At the start of a line: join it to the line above (same speaker)"}},
      {keys: ["backspace"], label: {zh: "空白的一句：先移除說話者，再回到上一句", en: "On an empty line: drop the speaker, then go back to the line above"}},
      {keys: ["mod+b"], label: {zh: "選取的文字加粗", en: "Bold the selected text"}},
      {keys: ["mod+i"], label: {zh: "選取的文字斜體", en: "Italicize the selected text"}},
      {keys: ["mod+u"], label: {zh: "選取的文字加底線", en: "Underline the selected text"}},
      {keys: ["alt+w"], label: {zh: "在游標處等待點擊", en: "Wait for a click at the caret"}},
      {keys: ["alt+i"], label: {zh: "在游標處插入值（變數、數量或計算）", en: "Insert a value at the caret (a variable, a count or a calculation)"}},
      {keys: ["backspace"], label: {zh: "緊接在標記後：整個標記一起刪除（成對的標記兩端一起）", en: "Right after a mark: the whole mark goes (both halves of a pair)"}},
      {keys: ["tab"], label: {zh: "文字是一行的最後一欄：寫完這一句，到下一句", en: "The text is a line's last field: finish it and go to the next line"}},
      {keys: ["shift+tab"], label: {zh: "回到前一欄：角色台詞的表情，或說話者", en: "Back to the field before: a character line's expression, or its speaker"}},
      {keys: ["escape"], label: {zh: "結束編輯（內容會保留），回到區塊選取", en: "Stop editing (the text is kept) and select the block"}},
    ],
  },
  {
    title: {zh: "說話者", en: "Speakers"},
    items: [
      {keys: ["@"], label: {zh: "在行首輸入：列出說話者，繼續輸入可篩選", en: "At the start of a line: list speakers; keep typing to filter"}},
      {keys: ["arrowdown", "arrowup"], label: {zh: "在說話者清單中移動", en: "Move through the speaker list"}},
      {keys: ["enter"], label: {zh: "選定說話者（只說這一句），接著寫台詞", en: "Pick the speaker (for this one line) and write the text"}},
      {keys: ["tab"], label: {zh: "選定說話者，到下一欄：表情（Tab 跳過、Shift+Tab 回說話者）", en: "Pick the speaker and go on to its expression (Tab skips, Shift+Tab goes back)"}},
      {keys: ["shift+enter"], label: {zh: "選定說話者並開一段說話區塊（@名字 獨立一行，接著寫區塊內的第一句）", en: "Pick the speaker as a block (@name on its own line, then its first line)"}},
      {keys: ["escape"], label: {zh: "關閉清單，保留 @名字（@名字 台詞 會照語法寫成對話）", en: "Close the list and keep @name (@name text is written as dialogue)"}},
      {keys: ["backspace"], label: {zh: "刪掉 @ 也會關閉清單", en: "Deleting the @ closes the list too"}},
      {keys: ["alt+1"], label: {zh: "Alt+1…9：最近的說話者；Alt+0：旁白（清單開著時直接選定）", en: "Alt+1…9: a recent speaker; Alt+0: narration (picks while the list is open)"}},
    ],
  },
  {
    title: {zh: "這一行的表情、動作、位置與語音", en: "A line's expression, action, position and voice"},
    items: [
      {keys: ["alt+e"], label: {zh: "表情（寫作中、編輯中或選取台詞時）", en: "Expression (while writing, editing or with a line selected)"}},
      {keys: ["alt+a"], label: {zh: "動作（點頭、小跳…）", en: "Action (nod, hop…)"}},
      {keys: ["alt+p"], label: {zh: "位置（左／中／右）", en: "Position (left / center / right)"}},
      {keys: ["alt+v"], label: {zh: "語音", en: "Voice"}},
      {keys: ["arrowdown", "arrowup"], label: {zh: "在選單中移動（表情格狀排列時，左右鍵也可以）", en: "Move through the picker (Left/Right too in the expression grid)"}},
      {keys: ["enter"], label: {zh: "選定；位置選單中也可以直接按 1／2／3", en: "Pick; in the position picker 1 / 2 / 3 pick directly"}},
      {keys: ["tab"], label: {zh: "選了（方向鍵或輸入）就選定，否則不變；接著到台詞", en: "Takes the highlight once you chose one (arrows or typing), else keeps the value; then on to the text"}},
      {keys: ["delete"], label: {zh: "移除這一行的這個選項", en: "Remove this option from the line"}},
      {keys: ["escape"], label: {zh: "關閉選單，回到這一行", en: "Close the picker and return to the line"}},
    ],
  },
  {
    title: {zh: "指令與邏輯", en: "Commands and logic"},
    items: [
      {keys: ["/"], label: {zh: "在行首輸入：插入指令、標籤、選項、條件、跳轉、變數", en: "At the start of a line: insert a command, label, choice, condition, jump or variable"}},
      {keys: ["mod+shift+space"], label: {zh: "插入指令（任何輸入法都可用，等同 /）", en: "Insert a command (works with any input method, like /)"}},
      {keys: ["mod+shift+2"], label: {zh: "選說話者（任何輸入法都可用，等同 @）", en: "Pick a speaker (works with any input method, like @)"}},
      {keys: ["#", ";"], label: {zh: "在空行輸入：寫一行註解（不會出現在遊戲裡）", en: "On an empty line: write a comment (never shown in the game)"}},
      {keys: ["*"], label: {zh: "在空行輸入：新增標籤（跳轉與選項的目的地）", en: "On an empty line: add a label (a target for jumps and choices)"}},
      {keys: ["arrowdown", "arrowup"], label: {zh: "在插入選單中移動", en: "Move through the insert menu"}},
      {keys: ["enter", "tab"], label: {zh: "插入選到的項目", en: "Insert the highlighted item"}},
      {keys: ["escape"], label: {zh: "關閉選單，保留 / 文字", en: "Close the menu and keep the / text"}},
      {keys: ["tab"], label: {zh: "下一個參數（必填的在前，選填的留空也會停）；最後一個之後離開指令", en: "Next parameter (required first; an empty optional one is a stop too); after the last, leave the command"}},
      {keys: ["tab"], label: {zh: "進階參數（位移、起始值…）在最後的「+ 更多」：選一個就成為下一站", en: "Advanced parameters (offsets, from-values…) wait in the last “+ More” stop: pick one and it becomes a stop"}},
      {keys: ["tab"], label: {zh: "選項中：文字 → 跳到的標籤 → 條件 → 下一個選項", en: "In a choice: text → target label → condition → next option"}},
      {keys: ["shift+tab"], label: {zh: "上一個參數或欄位", en: "Previous parameter or field"}},
      {keys: ["enter"], label: {zh: "參數有值：到下一個；留空：完成並繼續寫下一句", en: "Parameter with a value: go on; left empty: finish and keep writing"}},
      {keys: ["enter"], label: {zh: "選項文字寫完：接著寫這個選項的內容（台詞、指令、另一個選項都可以）", en: "After an option's text: write what the option does (lines, commands, even another choice)"}},
      {keys: ["enter"], label: {zh: "選項內容最後的空白一句：下一個選項；空白的選項再按一次：結束選項，接著寫後面的故事", en: "On an empty line at the end of an option's lines: the next option; on an empty option: end the choice and go on below it"}},
      {keys: ["alt+arrowup", "alt+arrowdown"], label: {zh: "移動選取的句子：可以移進、移出選項的內容；選項連同內容一起移動", en: "Move the selected lines, also into and out of an option's lines; an option moves with its lines"}},
      {keys: ["arrowdown", "arrowup"], label: {zh: "參數的選單（角色、表情、素材、標籤、時間…）在聚焦時就打開：移動選取；格狀選單左右鍵也可以", en: "A parameter's picker (characters, expressions, assets, labels, durations…) opens on focus: move the highlight; Left/Right too in a grid"}},
      {keys: ["enter"], label: {zh: "選單中有選到的值：填入，留在欄位；再按一次才繼續", en: "With a value highlighted: take it and stay; press again to go on"}},
      {keys: ["tab"], label: {zh: "選單中有選到的值：填入並到下一個參數", en: "With a value highlighted: take it and go to the next parameter"}},
      {keys: ["arrowup", "arrowdown"], label: {zh: "數字參數：加減一步；Shift 十步（範圍顯示在下方）", en: "Number parameters: one step up or down; Shift for ten (the range shows below)"}},
      {keys: ["space"], label: {zh: "是／否參數：切換", en: "Yes/no parameters: toggle"}},
      {keys: ["shift+space"], label: {zh: "音訊素材：試聽選到的聲音", en: "Audio assets: play the highlighted sound"}},
      {keys: ["mod+space"], label: {zh: "在參數欄位中：列出所有建議", en: "In a parameter field: list every suggestion"}},
      {keys: ["escape"], label: {zh: "先關閉選單（輸入的內容會保留），再結束編輯", en: "Close the picker (what you typed is kept), then stop editing"}},
      {keys: ["*"], label: {zh: "新的一行輸入 *名稱 再按 Enter：成為標籤（跳轉與選項的目的地）", en: "Type *name on a new line and press Enter: a label (where jumps and choices land)"}},
      {keys: [";"], label: {zh: "以 ; 開頭：只給作者看的註解", en: "Start with ;: a comment for authors only"}},
      {keys: ["["], label: {zh: "直接輸入 [if affection >= 3]、[jump 標籤]、[set affection=1] 等語法再按 Enter", en: "Type syntax such as [if trust >= 3], [jump label] or [set trust=1] and press Enter"}},
    ],
  },
  {
    title: {zh: "移動", en: "Moving around"},
    items: [
      {keys: ["arrowup", "arrowdown"], label: {zh: "在一句的第一／最後一行：移到上一句／下一句", en: "On the first or last line of a line: go to the line above or below"}},
      {keys: ["arrowleft", "arrowright"], label: {zh: "在句首／句尾：移到上一句的結尾／下一句的開頭", en: "At the very start or end: go to the end of the line above or the start of the next"}},
      {keys: ["escape"], label: {zh: "一次退一層：清單 → 編輯 → 區塊選取 → 單一區塊", en: "Steps out one level: list → editing → block selection → one block"}},
    ],
  },
  {
    title: {zh: "選取與區塊", en: "Selection and blocks"},
    items: [
      {keys: ["enter"], label: {zh: "選取區塊時：在下方新增一句（編輯這一句用 F2、雙擊或直接打字）", en: "With a block selected: add a line below (edit it with F2, a double click or by typing)"}},
      {keys: ["/"], label: {zh: "選取區塊時：在下方新增一句並開啟插入選單", en: "With a block selected: add a line below and open the insert menu"}},
      {keys: ["@"], label: {zh: "選取區塊時：在下方新增一句並選說話者", en: "With a block selected: add a line below and pick its speaker"}},
      {keys: ["delete"], label: {zh: "場景列表中：刪除選到的場景（會先確認，可復原）", en: "In the scene list: delete the focused scene (asks first; undoable)"}},
    ],
  },
];
