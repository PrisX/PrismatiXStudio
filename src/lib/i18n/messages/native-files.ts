import {defineMessages} from "@/lib/i18n";

// Files a native extension needs that the game's maker supplies: the
// extension's list of them, choosing a file, and the dialog Play and Ship
// show before a build that would fail without them.
export const nativeFiles = defineMessages({
  zh: {
    "section.title": "需要自備的檔案",
    "section.description": "這個擴充的原生程式庫需要你自己取得的檔案，通常是不能再散布的廠商執行環境。它們不在套件裡，也不在簽章保護範圍內。Studio 和打包時找的地方一樣：先找 PRISMATIX_NATIVE_USER_FILES 的資料夾，再找專案的 NativeUserFiles/。",
    "section.host": "這台電腦 · {platform}",
    "section.hostNote": "在這台電腦試玩與打包需要",
    "section.notHere": "這台電腦（{platform}）不需要自備檔案。",
    "section.others": "其他平台",
    "section.othersNote": "發佈到這些平台時才需要",
    "section.openFolder": "開啟資料夾",
    "section.license": "授權不允許散布時，請別把 NativeUserFiles/ 提交到版本控制。",
    "section.checking": "檢查中…",

    "status.found": "已找到",
    "status.missing": "缺少",
    "status.mismatch": "版本不符",
    "status.using": "使用 {path}",
    "status.goesIn": "會放到 {path}",
    "status.notAccepted": "{path} 不是這個擴充接受的版本（SHA-256 {sha}…）",
    "status.environment": "來自 PRISMATIX_NATIVE_USER_FILES",
    "status.versions": "只接受 {count} 個經過測試的版本（比對 SHA-256）",

    "choose": "選擇檔案…",
    "replace": "更換…",
    "pick.title": "選擇 {name}",
    "supplied": "已放入 {path}",
    "refused.sha256": "這個檔案不是 {extension} 接受的 {name} 版本（SHA-256 {sha}…）。請取得作者測試過的版本。",
    "refused.blocked": "PRISMATIX_NATIVE_USER_FILES 裡的 {path} 會先被找到，專案裡的檔案不會被使用。請在那裡更換或移除它。",
    "failed": "無法放入檔案：{message}",

    "list.missing": "這台電腦缺少 {count} 個需要自備的檔案",

    "gate.title.play": "試玩前還需要一些檔案",
    "gate.title.ship": "打包前還需要一些檔案",
    "gate.description.play": "這些擴充的原生程式庫需要你自己取得的檔案，缺少時遊戲無法建置。補上之後就能繼續。",
    "gate.description.ship": "打包 {platforms} 時，這些擴充的原生程式庫需要你自己取得的檔案，缺少時打包會失敗。補上之後就能繼續。",
    "gate.remaining": "還缺 {count} 個檔案",
    "gate.ready": "都備齊了",
    "gate.continue.play": "繼續試玩",
    "gate.continue.ship": "繼續打包",
    "gate.cancel": "取消",
  },
  en: {
    "section.title": "Files you supply",
    "section.description": "This extension's native library needs files you get yourself, usually a vendor runtime that may not be redistributed. They are not in the package and not covered by its signature. Studio looks where packing does: the folders in PRISMATIX_NATIVE_USER_FILES first, then the project's NativeUserFiles/.",
    "section.host": "This computer · {platform}",
    "section.hostNote": "Needed to play and build here",
    "section.notHere": "This computer ({platform}) needs no files you supply.",
    "section.others": "Other platforms",
    "section.othersNote": "Needed only when you ship to them",
    "section.openFolder": "Open folder",
    "section.license": "When the vendor's license forbids sharing the file, keep NativeUserFiles/ out of version control.",
    "section.checking": "Checking…",

    "status.found": "Found",
    "status.missing": "Missing",
    "status.mismatch": "Wrong version",
    "status.using": "Using {path}",
    "status.goesIn": "Goes in {path}",
    "status.notAccepted": "{path} is not a version this extension accepts (SHA-256 {sha}…)",
    "status.environment": "From PRISMATIX_NATIVE_USER_FILES",
    "status.versions": "Only {count} tested version(s) are accepted (checked by SHA-256)",

    "choose": "Choose file…",
    "replace": "Replace…",
    "pick.title": "Choose {name}",
    "supplied": "Added {path}",
    "refused.sha256": "This is not a version of {name} that {extension} accepts (SHA-256 {sha}…). Get a version the author tested.",
    "refused.blocked": "{path} in PRISMATIX_NATIVE_USER_FILES is found first, so a file in the project would not be used. Replace or remove it there.",
    "failed": "Could not add the file: {message}",

    "list.missing": "{count} file(s) you supply are missing for this computer",

    "gate.title.play": "A few files are needed before playing",
    "gate.title.ship": "A few files are needed before building",
    "gate.description.play": "These extensions' native libraries need files you get yourself; the game cannot be built without them. Add them and continue.",
    "gate.description.ship": "Building for {platforms}, these extensions' native libraries need files you get yourself; packing fails without them. Add them and continue.",
    "gate.remaining": "{count} file(s) still missing",
    "gate.ready": "Everything is in place",
    "gate.continue.play": "Continue playing",
    "gate.continue.ship": "Continue building",
    "gate.cancel": "Cancel",
  },
});
