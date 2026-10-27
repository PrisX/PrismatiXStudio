import {defineMessages} from "@/lib/i18n";

// Saving open documents: a save that failed (and is retried), a file that
// changed on disk while it had unsaved edits, and closing the window with
// edits that could not be saved.
export const saving = defineMessages({
  zh: {
    "error.title": "無法儲存 {name}",
    "error.titleMany": "{count} 個檔案無法儲存",
    "error.locked": "檔案正被其他程式使用，稍後自動重試。",
    "error.retrying": "稍後自動重試。",
    "error.retry": "重試",

    "conflict.title": "{name} 在磁碟上被修改",
    "conflict.titleMany": "{count} 個檔案在磁碟上被修改",
    "conflict.body": "你有未儲存的修改，已暫停自動儲存。",
    "conflict.banner": "檔案在磁碟上被修改 · 已暫停自動儲存",
    "conflict.review": "檢視",
    "conflict.compare": "比較",
    "conflict.keepMine": "保留我的版本",
    "conflict.keepMine.hint": "用編輯器的內容覆蓋磁碟上的檔案",
    "conflict.loadDisk": "載入磁碟版本",
    "conflict.loadDisk.hint": "捨棄未儲存的修改",
    "conflict.dialogTitle": "比較 {name}",
    "conflict.legend": "− 磁碟版本　+ 我的版本",
    "conflict.same": "兩個版本相同。",
    "conflict.gone": "磁碟上的檔案已不存在。",
    "conflict.skipped": "{count} 行相同",

    "close.saving": "關閉前儲存中…",
    "close.title": "有修改尚未儲存",
    "close.body": "{count} 個檔案無法儲存，關閉會遺失這些修改。",
    "close.anyway": "仍要關閉",
    "close.cancel": "取消",
  },
  en: {
    "error.title": "Couldn't save {name}",
    "error.titleMany": "{count} files couldn't be saved",
    "error.locked": "Another program is using the file. Retrying shortly.",
    "error.retrying": "Retrying shortly.",
    "error.retry": "Retry",

    "conflict.title": "{name} changed on disk",
    "conflict.titleMany": "{count} files changed on disk",
    "conflict.body": "You have unsaved edits, so autosave is paused.",
    "conflict.banner": "Changed on disk · autosave paused",
    "conflict.review": "Review",
    "conflict.compare": "Compare",
    "conflict.keepMine": "Keep mine",
    "conflict.keepMine.hint": "Overwrite the file on disk with the editor's text",
    "conflict.loadDisk": "Load disk version",
    "conflict.loadDisk.hint": "Discard your unsaved edits",
    "conflict.dialogTitle": "Compare {name}",
    "conflict.legend": "− on disk   + mine",
    "conflict.same": "Both versions are the same.",
    "conflict.gone": "The file is no longer on disk.",
    "conflict.skipped": "{count} unchanged lines",

    "close.saving": "Saving before closing…",
    "close.title": "Some edits aren't saved",
    "close.body": "{count} files couldn't be saved. Closing loses those edits.",
    "close.anyway": "Close anyway",
    "close.cancel": "Cancel",
  },
});
