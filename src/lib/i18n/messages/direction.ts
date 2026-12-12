import {defineMessages} from "@/lib/i18n";

// Automatic direction and the stage dressing (engine 923dc056): the project
// setting, a line's option, and working on the Story stage directly
// (workspaces/story/stage-drag.tsx).

export const direction = defineMessages({
  zh: {
    "line.direction": "自動演出",
    "line.direction.follow": "跟隨",
    "line.direction.hold": "不換焦點",
    "line.direction.hint": "選「不換焦點」時，這一行不把焦點移到說話的人身上。",

    "settings.title": "自動演出",
    "settings.description": "沒寫演出的場景也有演出：說話的人聚焦、角色依站位進退場、鏡頭輕輕推移。",
    "settings.all": "自動演出",
    "settings.all.hint": "關閉後只照劇本寫的演出。玩家開啟「減少動態」時只保留聚焦。",
    "settings.focus": "聚焦",
    "settings.focus.hint": "兩人以上在場時，說話的人照常顯示，其他人稍暗、稍小。",
    "settings.camera": "運鏡",
    "settings.camera.hint": "換背景時畫面緩緩落定；有人加入時鏡頭輕輕靠近。",
    "settings.motion": "進退場",
    "settings.motion.hint": "角色從所站的一側滑入、滑出，其他人從容讓位。",
  },
  en: {
    "line.direction": "Auto direction",
    "line.direction.follow": "Follow",
    "line.direction.hold": "Hold focus",
    "line.direction.hint": "Hold focus: this line does not move the focus to its speaker.",

    "settings.title": "Auto direction",
    "settings.description": "Scenes are directed even where nothing is written: the speaker in focus, entrances by side, a gentle camera.",
    "settings.all": "Auto direction",
    "settings.all.hint": "Off: only the staging the Story writes. Players who reduce motion keep only the focus.",
    "settings.focus": "Focus",
    "settings.focus.hint": "With two or more on stage, the speaker as usual and the others a little dimmer and smaller.",
    "settings.camera": "Camera",
    "settings.camera.hint": "A new background settles in; the camera leans in gently when someone joins.",
    "settings.motion": "Entrances",
    "settings.motion.hint": "Characters slide in and out by the side they stand on; the others make room unhurried.",
  },
  ja: {
    "line.direction": "オート演出",
    "line.direction.follow": "通常",
    "line.direction.hold": "フォーカス維持",
    "line.direction.hint": "「フォーカス維持」にすると、この行では話している人にフォーカスを移しません。",

    "settings.title": "オート演出",
    "settings.description": "演出を書いていない場面にも演出が付きます。話している人へのフォーカス、立ち位置からの入退場、ゆるやかなカメラ。",
    "settings.all": "オート演出",
    "settings.all.hint": "オフにするとシナリオに書いた演出だけになります。プレイヤーが「動きを減らす」にするとフォーカスだけが残ります。",
    "settings.focus": "フォーカス",
    "settings.focus.hint": "2人以上いるとき、話している人はそのまま、ほかの人を少し暗く小さくします。",
    "settings.camera": "カメラワーク",
    "settings.camera.hint": "背景が変わると画面がゆっくり落ち着き、誰かが加わるとカメラが少し寄ります。",
    "settings.motion": "入退場",
    "settings.motion.hint": "キャラクターが立ち位置の側から入退場し、ほかの人はゆったり場所を空けます。",
  },
  zhCN: {
    "line.direction": "自动演出",
    "line.direction.follow": "跟随",
    "line.direction.hold": "不换焦点",
    "line.direction.hint": "选“不换焦点”时，这一句不把焦点移到说话的人身上。",

    "settings.title": "自动演出",
    "settings.description": "没写演出的场景也有演出：说话的人聚焦、角色按站位进退场、镜头轻轻推移。",
    "settings.all": "自动演出",
    "settings.all.hint": "关闭后只按剧本写的演出。玩家开启“减少动态”时只保留聚焦。",
    "settings.focus": "聚焦",
    "settings.focus.hint": "两人以上在场时，说话的人照常显示，其他人稍暗、稍小。",
    "settings.camera": "运镜",
    "settings.camera.hint": "换背景时画面缓缓落定；有人加入时镜头轻轻靠近。",
    "settings.motion": "进退场",
    "settings.motion.hint": "角色从所站的一侧滑入、滑出，其他人从容让位。",
  },
});
