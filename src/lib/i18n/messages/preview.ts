import {defineMessages} from "@/lib/i18n";

// The engine view (src/components/preview): the engine's own WASM Preview
// drawing a line, the live Play panel or a screen.

export const preview = defineMessages({
  zh: {
    "engine": "引擎畫面",
    "engine.hint": "由遊戲引擎本身繪製，和遊戲中看到的一致",
    "sketch": "示意畫面",
    "sketch.hint": "引擎畫面載入前先顯示的示意",

    "loading.runtime": "載入引擎…",
    "loading.build": "編譯遊戲…",
    "loading.files": "載入素材…",
    "loading.apply": "繪製中…",

    "error.title": "引擎畫面無法顯示",
    "error.build": "遊戲沒有編譯成功，修正問題後存檔即可重試",
    "error.retry": "重試",
    "error.details": "詳細",

    "problem.missing": "找不到引擎畫面元件",
    "unavailable.plain": "這裡是示意畫面；完整的遊戲畫面請按「試玩」。",
    "problem.missing.hint": "這個引擎還沒有建置 WASM Preview。在引擎資料夾執行 pnpm run build:wasm-preview，或使用內含引擎的 Studio。",
    "problem.version": "引擎畫面是 {preview} 版，專案使用 {project} 版",
    "problem.version.hint": "版本不同時畫面可能不準。請建置相同版本的 WASM Preview，或更新專案的 @prisx/prismatix-cli。",
    "problem.protocol": "引擎畫面的協定是第 {preview} 版，這個 Studio 使用第 {studio} 版",
    "problem.protocol.hint": "請更新 Studio 或重新建置引擎的 WASM Preview。",
    "problem.surface": "這個 WASM Preview 不支援在 Studio 內繪製",
    "problem.surface.hint": "請用較新的引擎重新建置 WASM Preview。",

    "seek.missed": "引擎無法快轉到這一行",
    "buildProblems": "最新的修改沒有編譯成功，畫面仍是上一版",

    "live.title": "即時預覽",
    "live.hint": "在 Studio 裡用引擎直接試玩；存檔後自動重新載入。完整功能（存讀檔、設定）請用「試玩遊戲」。",
    "live.fromStart": "從頭播放",
    "live.fromCursor": "從游標處播放",
    "live.next": "下一句",
    "live.pause": "暫停",
    "live.resume": "繼續",
    "live.reload": "重新載入",
    "live.choices": "選項",
    "live.log": "紀錄",
    "live.logEmpty": "引擎的輸出、警告與錯誤會出現在這裡",
    "live.clickHint": "點畫面前進，點選項做選擇",
    "live.at": "第 {line} 行",

    "screen.engine": "引擎畫面",
    "screen.engineHint": "疊上引擎實際繪製的這個畫面（存檔後更新）；編輯框仍可操作",
    "screen.dom": "編輯畫面",
  },
  en: {
    "engine": "Engine view",
    "engine.hint": "Drawn by the game engine itself, as players will see it",
    "sketch": "Sketch",
    "sketch.hint": "A quick sketch shown until the engine view loads",

    "loading.runtime": "Loading the engine…",
    "loading.build": "Compiling the game…",
    "loading.files": "Loading assets…",
    "loading.apply": "Drawing…",

    "error.title": "The engine view could not be shown",
    "error.build": "The game did not compile; fix the problems and save to try again",
    "error.retry": "Retry",
    "error.details": "Details",

    "problem.missing": "No engine view component found",
    "unavailable.plain": "This is a sketch; press Play to see the real game.",
    "problem.missing.hint": "This engine has no WASM Preview built. Run pnpm run build:wasm-preview in the engine folder, or use a Studio with the engine inside.",
    "problem.version": "The engine view is version {preview}; this project uses {project}",
    "problem.version.hint": "With different versions the picture may be wrong. Build the WASM Preview of the same version, or update the project's @prisx/prismatix-cli.",
    "problem.protocol": "The engine view speaks protocol {preview}; this Studio speaks {studio}",
    "problem.protocol.hint": "Update the Studio or rebuild the engine's WASM Preview.",
    "problem.surface": "This WASM Preview cannot draw inside the Studio",
    "problem.surface.hint": "Rebuild the WASM Preview with a newer engine.",

    "seek.missed": "The engine could not fast-forward to this line",
    "buildProblems": "The latest change did not compile; this is the previous version",

    "live.title": "Live preview",
    "live.hint": "Play with the engine right in the Studio; it reloads when you save. For everything (saves, settings), use Play game.",
    "live.fromStart": "Play from start",
    "live.fromCursor": "Play from cursor",
    "live.next": "Next line",
    "live.pause": "Pause",
    "live.resume": "Resume",
    "live.reload": "Reload",
    "live.choices": "Choices",
    "live.log": "Log",
    "live.logEmpty": "The engine's output, warnings and errors appear here",
    "live.clickHint": "Click the picture to advance, or a choice to pick it",
    "live.at": "Line {line}",

    "screen.engine": "Engine view",
    "screen.engineHint": "Overlay what the engine draws for this screen (updates on save); the edit handles still work",
    "screen.dom": "Edit view",
  },
});
