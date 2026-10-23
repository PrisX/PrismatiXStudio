import {defineMessages} from "@/lib/i18n";

// The Studio side of extensions: the consent prompt, the Extensions
// workspace's list of Studio sides, contributed inspectors in Assets and
// parameter option dropdowns.
export const studioExtensions = defineMessages({
  zh: {
    "consent.title": "要在 Studio 中執行這個擴充嗎？",
    "consent.description": "{id} {version} 想在 Studio 裡執行自己的程式碼。",
    "consent.installed": "已安裝的套件 · {path}",
    "consent.local": "專案內的擴充 · {path}",
    "consent.permissions": "它要求的權限",
    "consent.noPermissions": "不要求任何權限：它不能讀取或修改專案的檔案。",
    "consent.adds": "它會加入",
    "consent.sandbox": "它在沙盒中執行：不能連網、不能碰專案以外的檔案，也碰不到 Studio 本身。你的回答只記在這台電腦，之後可在擴充工作區更改；遊戲不受影響。",
    "consent.allow": "允許",
    "consent.decline": "不允許",
    "consent.more": "還有 {count} 個擴充等待你的回答。",

    "perm.project.read": "讀取專案內的檔案",
    "perm.project.write": "建立或覆寫專案內的檔案",
    "contrib.assetTypes": "素材類型",
    "contrib.inspectors": "素材檢視器",
    "contrib.parameterOptions": "參數選項",

    "list.group": "Studio 擴充",
    "list.group.hint": "擴充為 Studio 加入的素材類型、檢視器與參數選項",
    "list.open": "Studio 端",

    "view.title": "Studio 擴充",
    "view.description": "擴充的 Studio 端在 Studio 的沙盒中執行，只能用清單宣告的權限存取這個專案，不會進入遊戲。每位使用者第一次載入時都會被詢問，回答記在自己的電腦上。",
    "view.empty": "這個專案沒有擴充帶有 Studio 端。",
    "view.studio": "Studio {version}",

    "status.loaded": "已載入",
    "status.loading": "載入中",
    "status.asking": "等待你的回答",
    "status.notAllowed": "未允許",
    "status.incompatible": "Studio 版本不相容",
    "status.error": "錯誤",

    "side.incompatible": "需要 Studio {range}，目前是 {version}。",
    "side.notAllowed": "你沒有允許它在這台電腦上執行；打開開關會再次詢問。",
    "side.switch": "在 Studio 中執行",
    "side.reload": "重新載入",
    "side.open": "開啟擴充",
    "side.studioOnly": "只擴充 Studio",
    "side.alsoGame": "也有遊戲端",
    "side.installed": "已安裝的套件",
    "side.permissions": "權限",
    "side.none": "無",
    "side.contributes": "加入",
    "side.lastError": "錯誤",

    "inspector.loading": "載入檢視器…",
    "inspector.notLoaded": "{extension} 的 Studio 端未載入（{status}）。",
    "inspector.failed": "檢視器出錯：{message}",
    "inspector.openExtensions": "在擴充工作區查看",

    "assets.types": "擴充的素材類型",

    "options.loading": "載入選項…",
    "options.choose": "選擇…",
    "options.needResource": "先選擇 {name}，才能列出選項。",
    "options.unavailable": "無法載入選項：{message}",
    "options.empty": "{name} 裡沒有選項。",
  },
  en: {
    "consent.title": "Run this extension in Studio?",
    "consent.description": "{id} {version} wants to run its own code in Studio.",
    "consent.installed": "Installed package · {path}",
    "consent.local": "Project extension · {path}",
    "consent.permissions": "It asks to",
    "consent.noPermissions": "It asks for no permissions: it cannot read or change the project's files.",
    "consent.adds": "It adds",
    "consent.sandbox": "It runs in a sandbox: no network, no files outside the project, no access to Studio itself. Your answer is kept on this computer only and can be changed in Extensions; the game is not affected.",
    "consent.allow": "Allow",
    "consent.decline": "Don't allow",
    "consent.more": "{count} more extension(s) are waiting for an answer.",

    "perm.project.read": "Read files inside the project",
    "perm.project.write": "Create or overwrite files inside the project",
    "contrib.assetTypes": "Asset types",
    "contrib.inspectors": "Asset inspectors",
    "contrib.parameterOptions": "Parameter options",

    "list.group": "Studio extensions",
    "list.group.hint": "Asset types, inspectors and parameter options extensions add to Studio",
    "list.open": "Studio sides",

    "view.title": "Studio extensions",
    "view.description": "An extension's Studio side runs in Studio's sandbox, reaches this project only through the permissions its manifest declares, and never goes into the game. Each user is asked the first time it loads; the answer stays on their computer.",
    "view.empty": "No extension of this project has a Studio side.",
    "view.studio": "Studio {version}",

    "status.loaded": "Loaded",
    "status.loading": "Loading",
    "status.asking": "Waiting for your answer",
    "status.notAllowed": "Not allowed",
    "status.incompatible": "Incompatible Studio version",
    "status.error": "Error",

    "side.incompatible": "Needs Studio {range}; this is {version}.",
    "side.notAllowed": "You did not allow it to run on this computer; turning the switch on asks again.",
    "side.switch": "Run in Studio",
    "side.reload": "Reload",
    "side.open": "Open extension",
    "side.studioOnly": "Studio only",
    "side.alsoGame": "Also a game side",
    "side.installed": "Installed package",
    "side.permissions": "Permissions",
    "side.none": "None",
    "side.contributes": "Adds",
    "side.lastError": "Error",

    "inspector.loading": "Loading the inspector…",
    "inspector.notLoaded": "The Studio side of {extension} is not loaded ({status}).",
    "inspector.failed": "The inspector failed: {message}",
    "inspector.openExtensions": "Show in Extensions",

    "assets.types": "Extension asset types",

    "options.loading": "Loading options…",
    "options.choose": "Choose…",
    "options.needResource": "Choose {name} first to list the options.",
    "options.unavailable": "Options unavailable: {message}",
    "options.empty": "{name} has no options here.",
  },
});
