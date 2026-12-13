import {defineMessages} from "@/lib/i18n";

// Story editor words added for writers who never open the source view:
// 換表情 as its own command, and dragging the camera on a stage picture.
export const storyEditing = defineMessages({
  zh: {
    "expression.title": "換表情",
    "expression.hint": "舞台上的角色換個表情，位置不變",
    "camera.pad": "拖曳取景",
    "camera.padTip": "拖曳框框決定鏡頭看哪裡；方向鍵微調，Shift 加大步距。",
    "camera.padLabel": "鏡頭取景：X {x}、Y {y}",
    "camera.reset": "置中",
  },
  en: {
    "expression.title": "Change expression",
    "expression.hint": "A character on stage changes expression and stays in place",
    "camera.pad": "Drag to frame",
    "camera.padTip": "Drag the frame to aim the camera; arrow keys nudge it, Shift for larger steps.",
    "camera.padLabel": "Camera framing: X {x}, Y {y}",
    "camera.reset": "Center",
  },
  ja: {
    "expression.title": "表情を変える",
    "expression.hint": "ステージ上のキャラクターの表情だけを変え、位置はそのまま",
    "camera.pad": "ドラッグで構図",
    "camera.padTip": "枠をドラッグしてカメラの向きを決めます。矢印キーで微調整、Shift で大きく。",
    "camera.padLabel": "カメラの構図：X {x}、Y {y}",
    "camera.reset": "中央",
  },
  zhCN: {
    "expression.title": "换表情",
    "expression.hint": "舞台上的角色换个表情，位置不变",
    "camera.pad": "拖拽取景",
    "camera.padTip": "拖拽框决定镜头看哪里；方向键微调，Shift 加大步距。",
    "camera.padLabel": "镜头取景：X {x}、Y {y}",
    "camera.reset": "居中",
  },
});

export type StoryEditingKey = keyof typeof storyEditing.zh;
