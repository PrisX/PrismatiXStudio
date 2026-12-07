import type {HighlightTable} from "../../update/whats-new.ts";

// What's new, per Studio version: shown once after the Studio was updated to
// that version (components/shell/WhatsNew.tsx), and on request from the
// command palette, the Help menu and About. Whoever prepares a release adds
// its entry (docs/releasing.md): three to six short lines written for
// authors, each one something they will notice or can now do, not a
// changelog; the full notes are one click away. A version without an entry
// shows nothing. Keys are versions without the leading v.
export const whatsNew: HighlightTable = {
  "0.1.0": {
    zh: [
      "遊戲開著時，每次儲存都會自動重新載入，修改馬上看得到。",
      "在 Studio 裡直接預覽遊戲，也能從你所在的那一行開始。",
      "問題訊息改用你的語言說明，並指出該到哪裡修正。",
      "精簡模式只顯示最常用的工作區，需要時再展開全部。",
      "安裝檔已內含引擎，之後 Studio 會自己保持最新。",
      "大型專案開得更快；背景服務中斷時會自動恢復，修改不會遺失。",
    ],
    en: [
      "With the game open, every save reloads it, so you see changes right away.",
      "Preview your game inside the Studio, from the start or from the line you're on.",
      "Problems are explained in your language and point to where to fix them.",
      "Simple mode shows the workspaces you use most; More shows the rest.",
      "The installer includes the engine, and the Studio now keeps itself up to date.",
      "Large projects open faster, and the Studio recovers on its own without losing edits.",
    ],
    ja: [
      "ゲームを起動中は保存するたびに自動で再読み込みされ、変更がすぐに見られます。",
      "Studio内でゲームを直接プレビューでき、今いる行から始めることもできます。",
      "問題の説明が表示言語で表示され、どこを直せばよいかも示されます。",
      "シンプルモードではよく使うワークスペースだけを表示し、必要なときに全部を表示できます。",
      "インストーラーにエンジンが同梱され、今後はStudioが自動で最新の状態を保ちます。",
      "大きなプロジェクトがより速く開けます。バックグラウンドサービスが停止しても自動で復旧し、変更は失われません。",
    ],
    zhCN: [
      "游戏打开时，每次保存都会自动重新加载，修改马上就能看到。",
      "在 Studio 里直接预览游戏，也能从你所在的那一行开始。",
      "问题信息改用你的语言说明，并指出该去哪里修正。",
      "精简模式只显示最常用的工作区，需要时再展开全部。",
      "安装包已内置引擎，之后 Studio 会自动保持最新。",
      "大型项目打开得更快；后台服务中断时会自动恢复，修改不会丢失。",
    ],
  },
};
