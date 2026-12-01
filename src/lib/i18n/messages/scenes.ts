import {defineMessages} from "@/lib/i18n";

// Deleting a scene, from Story or the Story map.

export const sceneMessages = defineMessages({
  zh: {
    "delete.action": "刪除場景",
    "delete.title": "刪除場景「{title}」？",
    "delete.body": "劇本檔會移到專案的垃圾桶（.prismatix-studio/trash），並從故事索引移除。按 Ctrl+Z 可以復原。",
    "delete.files": "移到垃圾桶",
    "delete.incoming": "有 {count} 個地方會跳到這個場景，刪除後它們會出錯：",
    "delete.continues": "接在前一個場景的 [jump scene=next] 之後；刪除後會改接下一個場景",
    "delete.entry": "這是故事的起始場景；刪除後起始場景會改成「{next}」。",
    "delete.only": "故事至少要有一個場景，最後一個場景不能刪除。",
    "delete.noIndex": "這個專案沒有故事索引，無法刪除場景。",
    "delete.confirm": "刪除場景",
    "delete.cancel": "取消",
    "delete.done": "已刪除場景 {id}",
    "delete.undo": "復原",
    "delete.failed": "無法刪除場景：{message}",
    "delete.line": "第 {line} 行",
    "delete.loading": "正在找出會跳到這裡的地方…",
  },
  en: {
    "delete.action": "Delete scene",
    "delete.title": "Delete scene “{title}”?",
    "delete.body": "Its Story files move to the project trash (.prismatix-studio/trash) and it leaves the story index. Ctrl+Z brings it back.",
    "delete.files": "Moved to the trash",
    "delete.incoming": "{count, one {# place goes} other {# places go}} to this scene and will break:",
    "delete.continues": "follows the previous scene's [jump scene=next]; it will continue with the next scene instead",
    "delete.entry": "This is the story's entry scene; the story will start at “{next}” instead.",
    "delete.only": "A story needs at least one scene; the last one cannot be deleted.",
    "delete.noIndex": "This project has no story index, so its scene cannot be deleted.",
    "delete.confirm": "Delete scene",
    "delete.cancel": "Cancel",
    "delete.done": "Deleted scene {id}",
    "delete.undo": "Undo",
    "delete.failed": "Could not delete the scene: {message}",
    "delete.line": "line {line}",
    "delete.loading": "Finding what goes to this scene…",
  },
});
