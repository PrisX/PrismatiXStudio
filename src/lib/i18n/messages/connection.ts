import {defineMessages} from "@/lib/i18n";

// The Studio's connection to its background service (the bridge): restarting,
// back, or not coming back; and an open project whose file changes are no
// longer seen.
export const connection = defineMessages({
  zh: {
    "reconnecting": "正在重新連線…",
    "reconnecting.hint": "背景服務正在重新啟動，你的修改都會保留。",
    "reconnected": "已重新連線",
    "failed": "背景服務無法重新啟動",
    "failed.hint": "你的修改仍在，但要等連線恢復才能儲存。",
    "retry": "重試",
    "watch.lost": "暫時偵測不到專案檔案的變更",
    "watch.lost.hint": "專案資料夾可能被移動或刪除，恢復後會自動繼續。",
    "watch.stopped": "已停止偵測專案檔案的變更",
    "watch.stopped.hint": "重新開啟專案即可恢復。",
  },
  en: {
    "reconnecting": "Reconnecting…",
    "reconnecting.hint": "The Studio's background service is restarting. Your edits are kept.",
    "reconnected": "Reconnected",
    "failed": "The background service couldn't restart",
    "failed.hint": "Your edits are still here, but they can't be saved until it's back.",
    "retry": "Try again",
    "watch.lost": "Not seeing this project's file changes",
    "watch.lost.hint": "The project folder may have been moved or removed. This resumes once it's back.",
    "watch.stopped": "Stopped watching this project's files",
    "watch.stopped.hint": "Reopen the project to resume.",
  },
});
