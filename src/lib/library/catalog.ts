// The preset library: every item an author can add in one click, what it
// looks like (a document drawn as a live thumbnail, or lines of Story), and
// the plan that adds it — screens written as Studio layouts with their TSX,
// images copied, routes and settings registered. `resolvePlan` turns a plan
// into concrete file writes against the project as it is; the Studio applies
// them as one undo step and the checks apply them on disk.
//
// No React or app imports (types only): node runs this to check the presets.

import type {ProjectManifest} from "../project/types.ts";
import type {JsonValue, StudioDocument, StudioNode} from "../screens/model.ts";
import {libraryFolder, makeCtx, usedFiles, withTextFit, type Ctx} from "./kit.ts";
import {backlog, chapterCard, credits, gallery, savePages, saveLoad, settings, slotsPerPage} from "./menus.ts";
import {hudNocturneCinema, hudNocturneFrame, hudPastelBalloon, hudPastelCard, hudWashiBand, hudWashiLetter} from "./hud.ts";
import {buttonSheet, card, choiceList, confirmDialog, inputPanel, namePlate, quickMenu, routeConfirmations} from "./pieces.ts";
import {
  affectionChoice, branchWithFlag, chapterOpener, endingRoll, nameEntry, reaction, reactionPresets, ruleIds, ruleTransition,
  transitionPresets, type Reaction, type RuleId, type Snippet, type Unique,
} from "./snippets.ts";
import {noticeSplash, prismatixLogo, prismatixSplash, splashEntry, studioSplash} from "./splash.ts";
import {fontLicense, serifFont, styleIds, styleInfo, styles, type StyleId} from "./styles.ts";
import {titleNocturneCrest, titleNocturneMoon, titlePastelRow, titlePastelSky, titleWashiBand, titleWashiScroll} from "./title.ts";
import {withStockPlaces} from "../screens/ui-slots.ts";

export type Category =
  | "sets" | "title" | "hud" | "save" | "settings" | "backlog" | "gallery" | "credits" | "chapter" | "splash"
  | "pieces" | "transitions" | "story";

export const categories: Category[] = ["sets", "title", "hud", "save", "settings", "backlog", "gallery", "credits", "chapter", "splash", "pieces", "transitions", "story"];

/** A text in each interface language (the shape of `Localized` in lib/i18n). */
export interface Text2 {
  zh: string;
  en: string;
  ja: string;
  zhCN: string;
}

const columns = ["zh", "en", "ja", "zhCN"] as const;
/** A Text2 built column by column. */
const each = (text: (column: keyof Text2) => string): Text2 => Object.fromEntries(columns.map((column) => [column, text(column)])) as unknown as Text2;

/** Binary files shipped with the library, by key: Content/UI/... paths relative to the library's asset folder. */
export type AssetKey = string;

export interface ScreenWrite {
  /** The route the screen is registered under; null leaves it unregistered. */
  route: string | null;
  /** Wanted file stem in Content/UI (made unique when taken). */
  stem: string;
  doc: StudioDocument;
  /** Add it to `player.splashes` (first when `first`). */
  splash?: {first?: boolean; minimumDuration?: number};
  /** Keep an existing route as it is; only add the screen when the route is free. */
  onlyIfMissing?: boolean;
}

export interface Plan {
  screens: ScreenWrite[];
  /** Library files copied into the project (kept when the file exists). */
  assets: {key: AssetKey; to: string}[];
  /** Text files written into the project (kept when the file exists). */
  texts: {path: string; text: string}[];
  /** Settings merged into the manifest: `fill` keys are added only when missing. */
  settings?: {set?: Record<string, JsonValue>; fill?: Record<string, Record<string, JsonValue>>};
  /** storyAssets folders the plan's files need (e.g. rule images). */
  storyAssets?: Record<string, string>;
  /** Lines inserted at the Story cursor. */
  snippet?: (unique: Unique) => Snippet;
  /** Nodes inserted into the screen open in Screens. */
  piece?: StudioNode[];
}

export interface Preview {
  doc?: StudioDocument;
  /** Sample-data overrides (show a dialog that is hidden until the Player opens it). */
  mock?: Record<string, JsonValue>;
  lines?: string[];
  /** A short caption under a non-visual preview. */
  caption?: Text2;
  /** A library image shown behind the lines (a rule image). */
  image?: AssetKey;
}

export interface LibraryContext {
  ctx: Ctx;
  manifest: ProjectManifest;
  /** Character aliases in the project. */
  characters: string[];
}

export interface LibraryItem {
  id: string;
  category: Category;
  style?: StyleId;
  name: Text2;
  description: Text2;
  /** Extra words search matches. */
  tags: string[];
  /** What adding does, for the button. */
  kind: "screens" | "piece" | "snippet" | "settings";
  preview(context: LibraryContext): Preview;
  plan(context: LibraryContext): Plan;
  /** Why it cannot be added to this project, if it cannot. */
  unavailable?(context: LibraryContext): Text2 | null;
}

export function libraryContext(manifest: ProjectManifest, characters: string[]): LibraryContext {
  const width = manifest.resolution?.width ?? 1920;
  const height = manifest.resolution?.height ?? 1080;
  return {ctx: makeCtx(width, height, manifest.defaultLocale ?? "zh-TW", manifest.name ?? "My Game"), manifest, characters};
}

const cap = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const named = (style: StyleId, name: Text2): Text2 => each((column) => `${name[column]} · ${styleInfo[style].name[column]}`);

const empty = (): Plan => ({screens: [], assets: [], texts: []});

/**
 * The library key of a project file the presets use: Content/UI/Library/<Skin>/x
 * comes from skins/<Skin>/x, Content/Fonts/x from fonts/x.
 */
export function libraryAssetKey(projectPath: string): AssetKey | null {
  if (projectPath.startsWith(`${libraryFolder}/`)) return `skins/${projectPath.slice(libraryFolder.length + 1)}`;
  if (projectPath === serifFont) return "fonts/NotoSerifTC-Bold.ttf";
  return null;
}

/** The library files the nodes use, as plan assets (a serif brings its licence). */
export function assetsFor(nodes: readonly StudioNode[]): Plan["assets"] {
  const files = usedFiles(nodes);
  const assets: Plan["assets"] = [];
  for (const file of files) {
    const key = libraryAssetKey(file);
    if (key) assets.push({key, to: file});
  }
  if (files.includes(serifFont)) assets.push({key: "fonts/OFL-1.1.txt", to: fontLicense});
  return assets;
}

const screensAssets = (screens: ScreenWrite[]) => assetsFor(screens.flatMap((screen) => screen.doc.nodes));

/** Save screens are laid out for six slots a page over six pages. */
const saveLayout: NonNullable<Plan["settings"]>["fill"] = {"player.saveLayout": {pages: savePages, slotsPerPage, firstSlot: 1}};

const shown = {dialog: {"dialog.visible": true}, input: {"input.visible": true, "input.prompt": "請輸入主角的名字"}} as const;

// Screens --------------------------------------------------------------------------------

interface ScreenSpec {
  id: string;
  category: Category;
  style: StyleId;
  name: Text2;
  description: Text2;
  tags: string[];
  screens(context: LibraryContext): ScreenWrite[];
  settings?: Plan["settings"];
  preview?(context: LibraryContext): Preview;
}

function screenItem(spec: ScreenSpec): LibraryItem {
  return {
    id: spec.id, category: spec.category, style: spec.style, name: spec.name, description: spec.description, tags: spec.tags, kind: "screens",
    preview: spec.preview ?? ((context) => ({doc: spec.screens(context)[0]!.doc})),
    plan: (context) => {
      const screens = spec.screens(context);
      return {...empty(), screens, assets: screensAssets(screens), settings: spec.settings};
    },
  };
}

type Build = (ctx: Ctx) => StudioDocument;

const titles: {id: string; style: StyleId; build: Build; name: Text2; description: Text2}[] = [
  {id: "title-washi-scroll", style: "washi", build: titleWashiScroll,
    name: named("washi", {zh: "標題・直書", en: "Title, vertical name", ja: "タイトル・縦書き", zhCN: "标题·竖排"}),
    description: {zh: "遊戲名以明朝體直書在右，旁有朱印與圓相；左側選單滑過時浮現墨筆。", en: "The name written down the right in serif with a seal and an ensō; the menu on the left gains a brush stroke under the pointer.",
      ja: "右側に明朝体の縦書きでタイトル、朱印と円相を添えて。左のメニューはマウスを重ねると墨の筆跡が浮かびます。",
      zhCN: "游戏名以宋体竖排在右侧，旁有朱印与圆相；鼠标移到左侧菜单上时浮现墨笔。"}},
  {id: "title-washi-band", style: "washi", build: titleWashiBand,
    name: named("washi", {zh: "標題・和紙帶", en: "Title, paper band", ja: "タイトル・和紙帯", zhCN: "标题·和纸带"}),
    description: {zh: "名稱置中於水墨山景之上，選單排在畫面下方的和紙帶裡。", en: "The name centred over ink-wash mountains, the menu along a washi band at the foot.",
      ja: "水墨の山並みの上にタイトルを中央配置。メニューは画面下の和紙の帯に並びます。",
      zhCN: "名称居中于水墨山景之上，菜单排在画面下方的和纸带里。"}},
  {id: "title-pastel-sky", style: "pastel", build: titlePastelSky,
    name: named("pastel", {zh: "標題・晴空", en: "Title, clear sky", ja: "タイトル・青空", zhCN: "标题·晴空"}),
    description: {zh: "白邊貼紙風的大標題浮在藍天，右側一列圓角卡片選單。", en: "A sticker-style logo in a blue sky, a column of rounded card buttons on the right.",
      ja: "白フチのステッカー風ロゴが青空に浮かび、右に角丸カードのメニューが縦に並びます。",
      zhCN: "白边贴纸风的大标题浮在蓝天上，右侧是一列圆角卡片菜单。"}},
  {id: "title-pastel-row", style: "pastel", build: titlePastelRow,
    name: named("pastel", {zh: "標題・橫排", en: "Title, button row", ja: "タイトル・横並び", zhCN: "标题·横排"}),
    description: {zh: "名稱置中，選單是畫面下方一排會彈跳的膠囊按鈕。", en: "The name centred, the menu a row of bouncy capsules along the bottom.",
      ja: "タイトルは中央、メニューは画面下に並ぶ弾むカプセル型ボタン。",
      zhCN: "名称居中，菜单是画面下方一排会弹跳的胶囊按钮。"}},
  {id: "title-nocturne-crest", style: "nocturne", build: titleNocturneCrest,
    name: named("nocturne", {zh: "標題・金紋", en: "Title, gold crest", ja: "タイトル・金の紋章", zhCN: "标题·金纹"}),
    description: {zh: "金色卷草紋章與明朝體標題置中，選單在下方，滑過時亮起金光。", en: "A gold filigree crest over a serif name, the menu centred below lighting up in gold.",
      ja: "金の唐草紋章と明朝体のタイトルを中央に。下のメニューはマウスを重ねると金色に光ります。",
      zhCN: "金色卷草纹章与宋体标题居中，菜单在下方，鼠标移上去时亮起金光。"}},
  {id: "title-nocturne-moon", style: "nocturne", build: titleNocturneMoon,
    name: named("nocturne", {zh: "標題・月夜", en: "Title, moonlit", ja: "タイトル・月夜", zhCN: "标题·月夜"}),
    description: {zh: "月夜之下，名稱在左下方，選單沿右側排列，四角飾以金紋。", en: "Under the moon: the name low on the left, the menu down the right, gold corners.",
      ja: "月夜の下、タイトルは左下、メニューは右側に縦並び。四隅に金の装飾。",
      zhCN: "月夜之下，名称在左下方，菜单沿右侧排列，四角饰以金纹。"}},
];

const huds: {id: string; style: StyleId; build: Build; name: Text2; description: Text2}[] = [
  {id: "hud-washi-letter", style: "washi", build: hudWashiLetter,
    name: named("washi", {zh: "對話框・信箋", en: "HUD, letter", ja: "メッセージ枠・便箋", zhCN: "对话框·信笺"}),
    description: {zh: "雙線框的和紙信箋，名字寫在墨筆筆觸上；快捷選單在框內右下。", en: "A double-ruled washi letter, the name on a sumi brush stroke; the quick menu inside at the lower right.",
      ja: "二重罫の和紙の便箋。名前は墨の筆跡の上に、クイックメニューは枠内の右下に。",
      zhCN: "双线框的和纸信笺，名字写在墨笔笔触上；快捷菜单在框内右下。"}},
  {id: "hud-washi-band", style: "washi", build: hudWashiBand,
    name: named("washi", {zh: "對話框・全幅", en: "HUD, full band", ja: "メッセージ枠・全幅", zhCN: "对话框·通栏"}),
    description: {zh: "橫跨畫面的和紙帶，說話者以朱色寫在台詞上方。", en: "A washi band across the screen; the speaker in vermilion above the line.",
      ja: "画面を横切る和紙の帯。話者名はセリフの上に朱色で。",
      zhCN: "横跨画面的和纸带，说话人以朱色写在台词上方。"}},
  {id: "hud-pastel-card", style: "pastel", build: hudPastelCard,
    name: named("pastel", {zh: "對話框・縫線卡片", en: "HUD, stitched card", ja: "メッセージ枠・ステッチ", zhCN: "对话框·缝线卡片"}),
    description: {zh: "白色縫線卡片、粉色名字膠囊，圓形圖示按鈕排在框的上緣。", en: "A white stitched card, a pink name capsule, round icon buttons along its top edge.",
      ja: "ステッチ入りの白いカードにピンクの名前カプセル。丸いアイコンボタンは枠の上辺に並びます。",
      zhCN: "白色缝线卡片、粉色名字胶囊，圆形图标按钮排在框的上沿。"}},
  {id: "hud-pastel-balloon", style: "pastel", build: hudPastelBalloon,
    name: named("pastel", {zh: "對話框・緞帶", en: "HUD, ribbon", ja: "メッセージ枠・リボン", zhCN: "对话框·缎带"}),
    description: {zh: "置中的對話框，名字在上方的緞帶上；圖示按鈕在右上角。", en: "A centred window with the name on a ribbon above; icon buttons in the top-right corner.",
      ja: "中央配置のウィンドウ。名前は上のリボンに、アイコンボタンは右上に。",
      zhCN: "居中的对话框，名字在上方的缎带上；图标按钮在右上角。"}},
  {id: "hud-nocturne-frame", style: "nocturne", build: hudNocturneFrame,
    name: named("nocturne", {zh: "對話框・金框", en: "HUD, gold frame", ja: "メッセージ枠・金枠", zhCN: "对话框·金框"}),
    description: {zh: "金色雙線框與卷草紋四角，尖角名牌；快捷選單在框底置中。", en: "A gold double frame with scrolled corners and a pointed name plaque; the quick menu centred along the foot.",
      ja: "金の二重枠に唐草模様の四隅、角の尖った名前プレート。クイックメニューは枠の下辺中央に。",
      zhCN: "金色双线框与卷草纹四角，尖角名牌；快捷菜单在框底居中。"}},
  {id: "hud-nocturne-cinema", style: "nocturne", build: hudNocturneCinema,
    name: named("nocturne", {zh: "對話框・電影", en: "HUD, cinematic", ja: "メッセージ枠・シネマ", zhCN: "对话框·电影"}),
    description: {zh: "從畫面底部升起的暗影，名字置中於金色花飾之上，台詞置中成欄。", en: "A shadow rising from the foot of the screen, the name centred over a gold flourish, the lines in a centred column.",
      ja: "画面下からせり上がる影。名前は金の飾りの上に中央配置、セリフも中央揃えで並びます。",
      zhCN: "从画面底部升起的暗影，名字居中于金色花饰之上，台词居中成栏。"}},
];

const hudWrite = (doc: StudioDocument, style: StyleId): ScreenWrite => ({route: "hud", stem: `HUD${cap(style)}`, doc});

type MenuKind = "save" | "settings" | "backlog" | "gallery" | "credits" | "chapter";
const menuKinds: MenuKind[] = ["save", "settings", "backlog", "gallery", "credits", "chapter"];

function menuScreens(context: LibraryContext, style: StyleId, which: MenuKind): ScreenWrite[] {
  const ctx = context.ctx;
  const suffix = cap(style);
  switch (which) {
    case "save": return [
      {route: "save", stem: `Save${suffix}`, doc: saveLoad(ctx, style, "save")},
      {route: "load", stem: `Load${suffix}`, doc: saveLoad(ctx, style, "load")},
    ];
    case "settings": return [{route: "settings", stem: `Settings${suffix}`, doc: settings(ctx, style)}];
    case "backlog": return [{route: "backlog", stem: `Backlog${suffix}`, doc: backlog(ctx, style)}];
    case "gallery": return [{route: "gallery", stem: `Gallery${suffix}`, doc: gallery(ctx, style)}];
    case "credits": return [{route: "credits", stem: `Credits${suffix}`, doc: credits(ctx, style)}];
    case "chapter": return [{route: "chapter", stem: `Chapter${suffix}`, doc: chapterCard(ctx, style)}];
  }
}

const menuInfo: Record<MenuKind, {category: Category; name: Text2; description: Text2; tags: string[]}> = {
  save: {category: "save", name: {zh: "存檔與讀檔", en: "Save & load", ja: "セーブ・ロード", zhCN: "存档与读档"}, tags: ["save", "load", "slots", "存檔", "讀檔"],
    description: {zh: "每頁六格存檔卡：縮圖、時間、章節與當時的台詞；六個分頁標籤，可刪除存檔，刪除與覆蓋前都會先問；存檔和讀檔兩個畫面。",
      en: "Six save cards a page with picture, time, chapter and the line on screen; six page tabs, delete, and a question before deleting or saving over; both the save and the load screen.",
      ja: "1ページ6枠のセーブカード（サムネイル・日時・章・その時の台詞）、6つのページタブ、削除と上書きの前に確認。セーブとロードの2画面。",
      zhCN: "每页六格存档卡：缩略图、时间、章节与当时的台词；六个分页标签，可删除存档，删除与覆盖前都会先问；存档和读档两个界面。"}},
  settings: {category: "settings", name: {zh: "環境設定", en: "Settings", ja: "コンフィグ", zhCN: "设置"}, tags: ["settings", "config", "volume", "設定", "音量"],
    description: {zh: "分組的音量與文字速度滑桿、快進與顯示方式選項、即時文字預覽與恢復預設。", en: "Grouped volume and text-speed sliders, skip and screen options, a live text preview and a reset.",
      ja: "グループ分けした音量と文字速度のスライダー、スキップと表示の設定、文字のライブプレビュー、初期設定に戻すボタン。",
      zhCN: "分组的音量与文字速度滑块、快进与显示方式选项、实时文字预览与恢复默认。"}},
  backlog: {category: "backlog", name: {zh: "對話回顧", en: "Backlog", ja: "バックログ", zhCN: "历史记录"}, tags: ["backlog", "log", "history", "紀錄", "回顧"],
    description: {zh: "讀過的台詞，說話者另起一行；可重播語音、回到該句。", en: "The lines read so far with the speaker set apart above each; replay the voice or jump back.",
      ja: "読んだセリフを、話者名を分けて一覧表示。ボイスの再生や、そのセリフへ戻ることもできます。",
      zhCN: "读过的台词，说话人单独一行；可重播语音、回到该句。"}},
  gallery: {category: "gallery", name: {zh: "回憶鑑賞", en: "Gallery", ja: "CG鑑賞", zhCN: "回忆鉴赏"}, tags: ["gallery", "cg", "extras", "相簿", "鑑賞"],
    description: {zh: "解鎖的 CG 裝在風格畫框裡，未解鎖的以鎖頭遮住。", en: "Unlocked CGs in the style's frames; locked ones veiled with a lock.",
      ja: "解放したCGをスタイルに合った額縁で表示。未解放のものは鍵マークで隠します。",
      zhCN: "解锁的 CG 装在风格画框里，未解锁的用锁头遮住。"}},
  credits: {category: "credits", name: {zh: "製作群", en: "Credits", ja: "スタッフロール", zhCN: "制作人员"}, tags: ["credits", "staff", "ending", "製作"],
    description: {zh: "職位與名字依序浮現（和箋為直書），最後致謝並可回到標題。", en: "Roles and names appearing in turn (set vertically in Washi), then thanks and the way back to the title.",
      ja: "役職と名前が順に浮かび上がり（和箋では縦書き）、最後に謝辞とタイトルへ戻るボタン。",
      zhCN: "职位与名字依次浮现（和笺为竖排），最后致谢并可回到标题。"}},
  chapter: {category: "chapter", name: {zh: "章節標題卡", en: "Chapter card", ja: "章タイトル", zhCN: "章节标题卡"}, tags: ["chapter", "title card", "章節"],
    description: {zh: "全畫面顯示 [chapter] 的標題，點擊繼續。Story 以 [ui route=chapter operation=push] 打開。",
      en: "The [chapter] title full-screen; a click continues. Open it from Story with [ui route=chapter operation=push].",
      ja: "[chapter]のタイトルを全画面表示し、クリックで続行。シナリオから[ui route=chapter operation=push]で開きます。",
      zhCN: "全屏显示 [chapter] 的标题，点击继续。剧本中用 [ui route=chapter operation=push] 打开。"}},
};

// Sets -----------------------------------------------------------------------------------

const setTitle: Record<StyleId, (ctx: Ctx, options?: {credits?: boolean}) => StudioDocument> = {washi: titleWashiScroll, pastel: titlePastelSky, nocturne: titleNocturneCrest};
const setHud: Record<StyleId, Build> = {washi: hudWashiLetter, pastel: hudPastelCard, nocturne: hudNocturneFrame};

function setItem(style: StyleId): LibraryItem {
  return {
    id: `set-${style}`, category: "sets", style, kind: "screens",
    name: named(style, {zh: "完整介面組", en: "Complete set", ja: "画面一式", zhCN: "完整界面组"}),
    description: {zh: `${styleInfo[style].blurb.zh}。標題、對話框（含選項、NVL、名字輸入與確認對話框）、存讀檔、設定、回顧、鑑賞、製作群與章節卡。`,
      en: `${styleInfo[style].blurb.en}. Title, HUD (with choices, NVL page, name prompt and confirmations), save and load, settings, backlog, gallery, credits and a chapter card.`,
      ja: `${styleInfo[style].blurb.ja}。タイトル、メッセージウィンドウ（選択肢、NVL、名前入力、確認ダイアログ付き）、セーブ・ロード、コンフィグ、バックログ、CG鑑賞、スタッフロール、章タイトル。`,
      zhCN: `${styleInfo[style].blurb.zhCN}。标题、对话框（含选项、NVL、名字输入与确认弹窗）、存读档、设置、历史记录、鉴赏、制作人员与章节卡。`},
    tags: ["set", "theme", "all", "全部", "主題", style],
    preview: (context) => ({doc: setTitle[style](context.ctx, {credits: true})}),
    plan: (context) => {
      const ctx = context.ctx;
      const screens: ScreenWrite[] = [
        {route: "title", stem: `Title${cap(style)}`, doc: setTitle[style](ctx, {credits: true})},
        hudWrite(setHud[style](ctx), style),
        ...menuKinds.flatMap((which) => menuScreens(context, style, which)),
      ];
      return {...empty(), screens, assets: screensAssets(screens), settings: {fill: saveLayout}};
    },
  };
}

// Splashes ---------------------------------------------------------------------------------

const logoNotice = `# PrismatiX logo

\`PrismatiXEngine_Logo.png\` is the PrismatiX Engine logo, here for the startup
screen (Content/UI/Splash.tsx), where it is shown on a black background.

You may show it unmodified in a game made with PrismatiX, replace it with your
own logo, or remove the startup screen (Screen flow, or Project settings >
Startup screens). Do not alter it or use it to suggest that PrismatiX endorses
your game.
`;

const splashItems: LibraryItem[] = [
  {
    id: "splash-prismatix", category: "splash", kind: "screens",
    name: {zh: "PrismatiX 啟動畫面", en: "PrismatiX splash", ja: "PrismatiX起動画面", zhCN: "PrismatiX 启动画面"},
    description: {zh: "PrismatiX Engine 標誌在純黑背景上淡入淡出，約 3 秒，可跳過。", en: "The PrismatiX Engine logo on pure black, fading in and out, about 3 s, skippable.",
      ja: "PrismatiX Engineのロゴが黒一色の背景にフェードイン・アウト。約3秒、スキップ可。",
      zhCN: "PrismatiX Engine 标志在纯黑背景上淡入淡出，约 3 秒，可跳过。"},
    tags: ["splash", "logo", "startup", "啟動", "標誌", "prismatix"],
    preview: (context) => ({doc: prismatixSplash(context.ctx)}),
    plan: (context) => ({
      ...empty(),
      screens: [{route: "splash", stem: "Splash", doc: prismatixSplash(context.ctx), splash: {first: true}}],
      assets: [{key: "PrismatiXEngine_Logo.png", to: prismatixLogo.path}],
      texts: [{path: prismatixLogo.notice, text: logoNotice}],
    }),
  },
  ...styleIds.map((style): LibraryItem => {
    const build = (context: LibraryContext) => studioSplash(context.ctx, context.manifest.name ?? "Studio", style);
    return {
      id: `splash-studio-${style}`, category: "splash", style, kind: "screens",
      name: named(style, {zh: "社團名稱啟動畫面", en: "Studio name splash", ja: "サークル名の起動画面", zhCN: "社团名称启动画面"}),
      description: {zh: "社團或團隊名稱與「出品」，以此風格淡入淡出。", en: "Your circle's or studio's name and \"presents\", fading in and out in this style.",
        ja: "サークル名やチーム名と「presents」を、このスタイルでフェードイン・アウト。",
        zhCN: "社团或团队名称与“出品”，以此风格淡入淡出。"},
      tags: ["splash", "studio", "brand", "presents", "啟動", "社團", style],
      preview: (context) => ({doc: build(context)}),
      plan: (context) => {
        const screens: ScreenWrite[] = [{route: "studio_splash", stem: `StudioSplash${cap(style)}`, doc: build(context), splash: {}}];
        return {...empty(), screens, assets: screensAssets(screens)};
      },
    };
  }),
  ...styleIds.map((style): LibraryItem => ({
    id: `splash-notice-${style}`, category: "splash", style, kind: "screens",
    name: named(style, {zh: "注意事項畫面", en: "Notice splash", ja: "注意書き画面", zhCN: "注意事项画面"}),
    description: {zh: "標題前的聲明：純屬虛構、請在明亮處遊玩。", en: "A notice before the title: a work of fiction, play in a well-lit room.",
      ja: "タイトル前の注意書き：フィクションであること、明るい部屋で遊ぶこと。",
      zhCN: "标题前的声明：纯属虚构、请在明亮处游玩。"},
    tags: ["splash", "notice", "warning", "disclaimer", "注意", "聲明", style],
    preview: (context) => ({doc: noticeSplash(context.ctx, style)}),
    plan: (context) => {
      const screens: ScreenWrite[] = [{route: "notice", stem: `Notice${cap(style)}`, doc: noticeSplash(context.ctx, style), splash: {minimumDuration: 4}}];
      return {...empty(), screens, assets: screensAssets(screens)};
    },
  })),
];

// Pieces -----------------------------------------------------------------------------------

function pieceItem(id: string, style: StyleId, name: Text2, description: Text2, tags: string[], build: (ctx: Ctx) => StudioNode,
  mock?: Record<string, JsonValue>): LibraryItem {
  return {
    id: `${id}-${style}`, category: "pieces", style, kind: "piece", name: named(style, name), description, tags: [...tags, "piece", "元件"],
    // Drawn over a stand-in scene, as the part sits over the game.
    preview: (context) => {
      const ctx = context.ctx;
      return {doc: {format: "PrismatiXStudioLayout", schemaRevision: 1, scene: {kind: "scene", name: "Piece", width: ctx.w, height: ctx.h},
        nodes: [{id: `${id}-root`, type: "Group", props: {name: "Root", fill: true}, children: withTextFit([build(ctx)])}]}, mock};
    },
    plan: (context) => {
      const piece = withTextFit([build(context.ctx)]);
      return {...empty(), piece, assets: assetsFor(piece)};
    },
  };
}

function pieces(style: StyleId): LibraryItem[] {
  const s = styles[style];
  return [
    pieceItem("piece-buttons", style, {zh: "按鈕樣式", en: "Button styles", ja: "ボタンスタイル", zhCN: "按钮样式"},
      {zh: "主要與一般兩種按鈕，滑過與按下各有樣子。", en: "Primary and plain buttons, each with hover and pressed looks.",
        ja: "メインと通常の2種類のボタン。ホバー時と押下時の見た目付き。", zhCN: "主要与普通两种按钮，悬停与按下各有样式。"},
      ["button", "按鈕"], (ctx) => buttonSheet(ctx, s)),
    pieceItem("piece-card", style, {zh: "面板", en: "Panel", ja: "パネル", zhCN: "面板"},
      {zh: "此風格的面板，附標題與返回按鈕。", en: "A panel in this style with a heading and a back button.",
        ja: "このスタイルのパネル。見出しと戻るボタン付き。", zhCN: "此风格的面板，附标题与返回按钮。"},
      ["panel", "card", "面板"], (ctx) => card(ctx, s)),
    pieceItem("piece-nameplate", style, {zh: "名字牌", en: "Name plate", ja: "名前プレート", zhCN: "名字牌"},
      {zh: "顯示說話者的名字牌（Speaker），旁白時隱藏。", en: "The speaker's name plate (Speaker), hidden during narration.",
        ja: "話者名を表示するプレート（Speaker）。地の文では非表示。", zhCN: "显示说话人的名字牌（Speaker），旁白时隐藏。"},
      ["name", "speaker", "nameplate", "名字"], (ctx) => namePlate(ctx, s, Math.round(ctx.w * 0.15), Math.round(ctx.h * 0.62))),
    pieceItem("piece-choices", style, {zh: "選項按鈕", en: "Choice buttons", ja: "選択肢ボタン", zhCN: "选项按钮"},
      {zh: "Story 的 [choice] 選項排列在畫面中央（ChoiceList）。", en: "Story [choice] options down the middle of the screen (ChoiceList).",
        ja: "シナリオの[choice]の選択肢を画面中央に並べます（ChoiceList）。", zhCN: "剧本的 [choice] 选项排列在画面中央（ChoiceList）。"},
      ["choice", "options", "選項"], (ctx) => choiceList(ctx, s), {}),
    pieceItem("piece-quickmenu", style, {zh: "快捷選單", en: "Quick menu", ja: "クイックメニュー", zhCN: "快捷菜单"},
      {zh: "自動、快進、回顧、存讀檔、設定與隱藏。", en: "Auto, skip, log, save, load, config and hide.",
        ja: "オート、スキップ、バックログ、セーブ、ロード、コンフィグ、非表示。", zhCN: "自动、快进、历史记录、存读档、设置与隐藏。"},
      ["quick menu", "toolbar", "快捷"], (ctx) => quickMenu(ctx, s, ctx.w - Math.round(ctx.w * 0.05), Math.round(ctx.h * 0.9))),
    pieceItem("piece-confirm", style, {zh: "確認對話框", en: "Confirmation dialog", ja: "確認ダイアログ", zhCN: "确认弹窗"},
      {zh: "player.confirmations 使用的確認對話框（ConfirmDialog）。", en: "The dialog player.confirmations opens (ConfirmDialog).",
        ja: "player.confirmationsが開く確認ダイアログ（ConfirmDialog）。", zhCN: "player.confirmations 使用的确认弹窗（ConfirmDialog）。"},
      ["confirm", "dialog", "modal", "確認"], (ctx) => confirmDialog(ctx, s), shown.dialog),
    pieceItem("piece-input", style, {zh: "名字輸入框", en: "Name input dialog", ja: "名前入力ダイアログ", zhCN: "名字输入框"},
      {zh: "Story [input] 的輸入框：放進 HUD 即可。Enter 確定、Esc 使用預設。",
        en: "The Story [input] prompt; put it in the HUD. Enter accepts, Escape takes the default.",
        ja: "シナリオの[input]の入力欄。HUDに置くだけで使えます。Enterで決定、Escで初期値。",
        zhCN: "剧本 [input] 的输入框：放进 HUD 即可。Enter 确定、Esc 使用默认值。"},
    ["input", "name", "text field", "輸入"], (ctx) => inputPanel(ctx, s), shown.input),
  ];
}

// Transitions and Story --------------------------------------------------------------------

const transitionNames: Record<keyof typeof transitionPresets, [Text2, Text2]> = {
  soft: [{zh: "柔和交錯淡化", en: "Soft crossfade", ja: "やわらかクロスフェード", zhCN: "柔和交叉淡化"},
    {zh: "畫面之間 0.35 秒交錯淡化，讀檔時較慢地淡入。", en: "0.35 s crossfades between screens, a slower fade when loading.",
      ja: "画面間を0.35秒でクロスフェード。ロード時はゆっくりフェードイン。", zhCN: "界面之间 0.35 秒交叉淡化，读档时较慢地淡入。"}],
  black: [{zh: "經過黑畫面", en: "Fade through black", ja: "暗転", zhCN: "黑场过渡"},
    {zh: "每次換畫面都先暗下再亮起，電影感。", en: "Every screen change dips to black and back, like a film cut.",
      ja: "画面が切り替わるたびに一度暗転してから明るくなる、映画のような演出。", zhCN: "每次切换画面都先暗下再亮起，有电影感。"}],
  slide: [{zh: "滑動", en: "Slide", ja: "スライド", zhCN: "滑动"},
    {zh: "選單從右側滑入，讀檔與標題用淡化。", en: "Menus slide in from the right; loading and the title fade.",
      ja: "メニューは右からスライドイン、ロードとタイトルはフェード。", zhCN: "菜单从右侧滑入，读档与标题用淡化。"}],
  snappy: [{zh: "俐落快速", en: "Quick", ja: "キビキビ", zhCN: "利落快速"},
    {zh: "0.15 秒的短淡化，操作感輕快。", en: "Short 0.15 s fades for a quick, light feel.",
      ja: "0.15秒の短いフェードで、軽快な操作感。", zhCN: "0.15 秒的短淡化，操作感轻快。"}],
};

const ruleNames: Record<RuleId, Text2> = {
  "iris-in": {zh: "圓形展開", en: "Iris", ja: "アイリス", zhCN: "圆形展开"},
  "diagonal": {zh: "斜向擦除", en: "Diagonal wipe", ja: "斜めワイプ", zhCN: "斜向擦除"},
  "blinds": {zh: "百葉窗", en: "Blinds", ja: "ブラインド", zhCN: "百叶窗"},
  "clock": {zh: "時鐘轉場", en: "Clock wipe", ja: "時計ワイプ", zhCN: "时钟转场"},
  "noise": {zh: "雜訊溶解", en: "Noise dissolve", ja: "ノイズディゾルブ", zhCN: "噪点溶解"},
  "wipe-left": {zh: "由左擦除", en: "Wipe from the left", ja: "左からワイプ", zhCN: "从左擦除"},
};

const reactionNames: Record<Reaction, Text2> = {
  hop: {zh: "輕跳", en: "Hop", ja: "小さく跳ねる", zhCN: "轻跳"},
  startle: {zh: "嚇一跳", en: "Startle", ja: "びっくり", zhCN: "吓一跳"},
  nod: {zh: "點頭", en: "Nod", ja: "うなずき", zhCN: "点头"},
  bow: {zh: "鞠躬", en: "Bow", ja: "お辞儀", zhCN: "鞠躬"},
  tremble: {zh: "發抖", en: "Tremble", ja: "震え", zhCN: "发抖"},
  jump: {zh: "開心跳起", en: "Jump for joy", ja: "喜びジャンプ", zhCN: "开心跳起"},
};

const ruleFolder = (manifest: ProjectManifest) => manifest.storyAssets?.rule?.[0] ?? "Assets/Rules";

function transitionItems(): LibraryItem[] {
  const settingsItems = (Object.keys(transitionPresets) as (keyof typeof transitionPresets)[]).map((key): LibraryItem => ({
    id: `transition-${key}`, category: "transitions", kind: "settings", name: transitionNames[key][0], description: transitionNames[key][1],
    tags: ["transition", "fade", "screen", "轉場", "淡化"],
    preview: () => ({caption: each(() => "player.presentationTransitions"),
      lines: Object.entries(transitionPresets[key]).map(([name, value]) => `${name}: ${String(value)}`)}),
    plan: () => ({...empty(), settings: {set: {"player.presentationTransitions": transitionPresets[key]}}}),
  }));
  const rules = ruleIds.map((rule): LibraryItem => ({
    id: `rule-${rule}`, category: "transitions", kind: "snippet",
    name: {zh: `規則轉場・${ruleNames[rule].zh}`, en: `Rule transition · ${ruleNames[rule].en}`, ja: `ルールトランジション・${ruleNames[rule].ja}`, zhCN: `规则转场·${ruleNames[rule].zhCN}`},
    description: {zh: "加入規則圖，並在 Story 游標處插入 [transition]：把之前以 transition=none 換好的背景與立繪，依這張圖由暗到亮一次揭開。",
      en: "Adds the rule image and, at the Story cursor, a [transition] that reveals everything staged with transition=none through it, dark areas first.",
      ja: "ルール画像を追加し、シナリオのカーソル位置に[transition]を挿入します。transition=noneで切り替えておいた背景や立ち絵を、この画像の暗い部分から順にまとめて表示します。",
      zhCN: "添加规则图，并在剧本光标处插入 [transition]：把之前用 transition=none 换好的背景与立绘，按这张图从暗到亮一次揭开。"},
    tags: ["rule", "transition", "wipe", "轉場", "規則圖"],
    preview: () => ({lines: ruleTransition(rule).lines,
      caption: {zh: `規則圖 ${rule}.png`, en: `Rule image ${rule}.png`, ja: `ルール画像 ${rule}.png`, zhCN: `规则图 ${rule}.png`}, image: `rules/${rule}.png`}),
    plan: (context) => ({...empty(), assets: [{key: `rules/${rule}.png`, to: `${ruleFolder(context.manifest)}/${rule}.png`}],
      storyAssets: {rule: ruleFolder(context.manifest)}, snippet: () => ruleTransition(rule)}),
  }));
  const acts = reactionPresets.map((preset): LibraryItem => ({
    id: `act-${preset}`, category: "transitions", kind: "snippet",
    name: {zh: `角色動作・${reactionNames[preset].zh}`, en: `Character action · ${reactionNames[preset].en}`,
      ja: `キャラクター動作・${reactionNames[preset].ja}`, zhCN: `角色动作·${reactionNames[preset].zhCN}`},
    description: {zh: `在 Story 游標處插入 [act]，讓角色做出「${reactionNames[preset].zh}」。`, en: `Inserts an [act] at the Story cursor: the character does "${reactionNames[preset].en}".`,
      ja: `シナリオのカーソル位置に[act]を挿入し、キャラクターに「${reactionNames[preset].ja}」の動きをさせます。`,
      zhCN: `在剧本光标处插入 [act]，让角色做出“${reactionNames[preset].zhCN}”。`},
    tags: ["act", "action", "character", "motion", "角色", "動作"],
    preview: (context) => ({lines: reaction(context.characters[0] ?? "guide", preset).lines}),
    plan: (context) => ({...empty(), snippet: () => reaction(context.characters[0]!, preset)}),
    unavailable: (context) => context.characters.length === 0 ? {zh: "專案裡還沒有角色。", en: "The project has no characters yet.", ja: "プロジェクトにまだキャラクターがいません。", zhCN: "项目里还没有角色。"} : null,
  }));
  return [...settingsItems, ...rules, ...acts];
}

function storyItems(): LibraryItem[] {
  const item = (id: string, name: Text2, description: Text2, tags: string[], build: (context: LibraryContext, unique: Unique) => Snippet,
    extra?: (context: LibraryContext) => Partial<Plan>): LibraryItem => ({
    id, category: "story", kind: "snippet", name, description, tags: [...tags, "story", "snippet", "故事"],
    preview: (context) => ({lines: build(context, (name) => name ? "" : "").lines}),
    plan: (context) => ({...empty(), snippet: (unique) => build(context, unique), ...extra?.(context)}),
  });
  return [
    item("story-branch", {zh: "分歧選項與旗標", en: "Branching choice with a flag", ja: "選択肢とフラグ", zhCN: "分支选项与 flag"},
      {zh: "選項設定旗標，兩條路線再會合，之後的台詞依旗標改變。", en: "A choice sets a flag, both branches meet again, and a later line changes with the flag.",
        ja: "選択肢でフラグを立て、2つのルートが合流した後のセリフがフラグで変わります。",
        zhCN: "选项立下 flag，两条路线再汇合，之后的台词随 flag 改变。"},
      ["choice", "branch", "flag", "選項", "分歧", "旗標"], (context, unique) => branchWithFlag(context.ctx, unique)),
    item("story-affection", {zh: "好感度選項", en: "Affection choice", ja: "好感度の選択肢", zhCN: "好感度选项"},
      {zh: "回答會增加好感度，之後的 [if] 讀取它。", en: "An answer adds to an affection score that a later [if] reads.",
        ja: "答えに応じて好感度が上がり、後の[if]でそれを参照します。", zhCN: "回答会增加好感度，之后的 [if] 读取它。"},
      ["affection", "points", "好感"], (context, unique) => affectionChoice(context.ctx, unique)),
    item("story-name", {zh: "輸入主角名字", en: "Name the hero", ja: "主人公の名前入力", zhCN: "输入主角名字"},
      {zh: "以 [input] 詢問名字並立刻在台詞中使用。", en: "Asks for the hero's name with [input] and uses it at once.",
        ja: "[input]で名前を尋ね、すぐにセリフで使います。", zhCN: "用 [input] 询问名字并立刻在台词中使用。"},
      ["input", "name", "名字", "輸入"], (context, unique) => nameEntry(context.ctx, unique)),
    item("story-chapter", {zh: "章節開場", en: "Chapter opener", ja: "章の始まり", zhCN: "章节开场"},
      {zh: "設定章節名稱（存檔也會顯示），並打開章節標題卡；沒有標題卡時一併加入。", en: "Sets the chapter (save slots show it) and opens the chapter card, adding the card when the project has none.",
        ja: "章名を設定し（セーブデータにも表示）、章タイトルを開きます。章タイトルがなければ一緒に追加します。",
        zhCN: "设置章节名称（存档也会显示），并打开章节标题卡；没有标题卡时一并添加。"},
      ["chapter", "opener", "章節"], (context) => chapterOpener(context.ctx),
      (context) => {
        const screens: ScreenWrite[] = [{route: "chapter", stem: "ChapterWashi", doc: chapterCard(context.ctx, "washi"), onlyIfMissing: true}];
        return {screens, assets: screensAssets(screens)};
      }),
    item("story-ending", {zh: "結局與製作名單", en: "Ending with a staff roll", ja: "エンディングとスタッフロール", zhCN: "结局与制作人员名单"},
      {zh: "隱藏 HUD、捲動製作名單，然後結束。", en: "Hides the HUD, rolls the credits, then ends.",
        ja: "HUDを隠し、スタッフロールを流して終了します。", zhCN: "隐藏 HUD、滚动制作人员名单，然后结束。"},
      ["ending", "credits", "staff roll", "結局", "名單"], (context) => endingRoll(context.ctx, context.manifest.name ?? "My Game")),
  ];
}

// The catalog ------------------------------------------------------------------------------

export const libraryItems: LibraryItem[] = [
  ...styleIds.map(setItem),
  ...titles.map((spec) => screenItem({id: spec.id, category: "title", style: spec.style, name: spec.name, description: spec.description,
    tags: ["title", "menu", "標題", spec.style], screens: (context) => [{route: "title", stem: `Title${cap(spec.style)}`, doc: spec.build(context.ctx)}]})),
  ...huds.map((spec) => screenItem({id: spec.id, category: "hud", style: spec.style, name: spec.name, description: spec.description,
    tags: ["hud", "message window", "dialogue", "對話框", "訊息框", spec.style], screens: (context) => [hudWrite(spec.build(context.ctx), spec.style)]})),
  ...menuKinds.flatMap((which) => styleIds.map((style) => {
    const info = menuInfo[which];
    return screenItem({id: `${which}-${style}`, category: info.category, style, name: named(style, info.name), description: info.description,
      tags: [...info.tags, style], screens: (context) => menuScreens(context, style, which), settings: which === "save" ? {fill: saveLayout} : undefined});
  })),
  ...splashItems,
  ...styleIds.flatMap(pieces),
  ...transitionItems(),
  ...storyItems(),
];

export function findItem(id: string): LibraryItem | undefined {
  return libraryItems.find((item) => item.id === id);
}

// Resolving a plan against the project ------------------------------------------------------

export interface ResolvedPlan {
  /** Project-relative paths. */
  screens: {route: string | null; studioPath: string; tsxPath: string; doc: StudioDocument; replaced?: string; /** The document the plan gave (before its places were added). */ source?: StudioDocument}[];
  assets: {key: AssetKey; to: string}[];
  texts: {path: string; text: string}[];
  manifest: (manifest: ProjectManifest) => ProjectManifest;
  snippet?: Plan["snippet"];
  piece?: StudioNode[];
  /** Routes that now show a new screen, with the file they showed before. */
  rerouted: {route: string; before: string}[];
}

/**
 * Picks free file names (Content/UI/<Stem>.tsx, <Stem>2.tsx...), skips files
 * that exist, and builds the manifest change: routes point at the new
 * screens, splashes and settings are added.
 */
export function resolvePlan(plan: Plan, manifest: ProjectManifest, exists: (rel: string) => boolean): ResolvedPlan {
  const taken = new Set<string>();
  const free = (stem: string) => {
    for (let index = 1; ; index += 1) {
      const name = index === 1 ? stem : `${stem}${index}`;
      const tsx = `Content/UI/${name}.tsx`;
      if (!exists(tsx) && !exists(`Content/UI/${name}.studio.json`) && !taken.has(tsx)) {
        taken.add(tsx);
        return name;
      }
    }
  };
  const routes = manifest.uiEntryPoints ?? {};
  const screens: ResolvedPlan["screens"] = [];
  const rerouted: ResolvedPlan["rerouted"] = [];
  for (const screen of plan.screens) {
    if (screen.onlyIfMissing && screen.route && routes[screen.route]) continue;
    const name = free(screen.stem);
    const before = screen.route ? routes[screen.route] : undefined;
    if (screen.route && before) rerouted.push({route: screen.route, before});
    // A HUD, title or settings screen has the places the engine's own has (hud.corner…), so controls can be added to it without code.
    screens.push({route: screen.route, studioPath: `Content/UI/${name}.studio.json`, tsxPath: `Content/UI/${name}.tsx`, doc: withStockPlaces(screen.doc, screen.route), replaced: before, source: screen.doc});
  }
  const splashes = plan.screens.map((screen, index) => ({screen, resolved: screens.find((item) => item.source === screen.doc), index}))
    .filter((entry) => entry.screen.splash && entry.resolved);
  return {
    screens,
    assets: plan.assets.filter((asset) => !exists(asset.to)),
    texts: plan.texts.filter((file) => !exists(file.path)),
    snippet: plan.snippet,
    piece: plan.piece,
    rerouted,
    manifest: (current) => {
      const next: ProjectManifest = {...current};
      const entryPoints = {...(current.uiEntryPoints ?? {})};
      for (const screen of screens) if (screen.route) entryPoints[screen.route] = screen.tsxPath;
      if (screens.some((screen) => screen.route)) next.uiEntryPoints = entryPoints;
      const settingsNow = {...(current.settings ?? {})} as Record<string, JsonValue>;
      let settingsChanged = false;
      const existing = Array.isArray(settingsNow["player.splashes"]) ? settingsNow["player.splashes"] as JsonValue[] : [];
      // A startup screen whose route now shows a new screen follows it.
      const moved = new Map(screens.filter((screen) => screen.route && screen.replaced).map((screen) => [screen.replaced!, screen.tsxPath]));
      let list = existing.map((entry) => {
        const scene = entry && typeof entry === "object" && !Array.isArray(entry) ? (entry as Record<string, JsonValue>).scene : undefined;
        return typeof scene === "string" && moved.has(scene) ? {...(entry as Record<string, JsonValue>), scene: moved.get(scene)!} : entry;
      });
      if (list.some((entry, index) => entry !== existing[index])) settingsChanged = true;
      for (const {screen, resolved} of splashes) {
        const shown = list.some((entry) => entry && typeof entry === "object" && !Array.isArray(entry) && (entry as Record<string, JsonValue>).scene === resolved!.tsxPath);
        if (shown) continue;
        const entry = splashEntry(resolved!.tsxPath, screen.splash!.minimumDuration);
        list = screen.splash!.first ? [entry, ...list] : [...list, entry];
        settingsChanged = true;
      }
      if (settingsChanged) settingsNow["player.splashes"] = list;
      for (const [key, value] of Object.entries(plan.settings?.set ?? {})) {
        settingsNow[key] = value;
        settingsChanged = true;
      }
      const fills: Record<string, Record<string, JsonValue>> = {...(plan.settings?.fill ?? {})};
      // A screen with the Player's ConfirmDialog turns on what its route asks.
      for (const screen of screens) {
        const asks = screen.route ? routeConfirmations[screen.route] : undefined;
        if (asks && hasNode(screen.doc.nodes, "ConfirmDialog")) fills["player.confirmations"] = {...asks, ...(fills["player.confirmations"] ?? {})};
      }
      for (const [key, fill] of Object.entries(fills)) {
        const existing = settingsNow[key] && typeof settingsNow[key] === "object" && !Array.isArray(settingsNow[key]) ? settingsNow[key] as Record<string, JsonValue> : {};
        const merged = {...existing};
        for (const [name, value] of Object.entries(fill)) if (!(name in merged)) merged[name] = value;
        if (Object.keys(merged).length !== Object.keys(existing).length) {
          settingsNow[key] = merged;
          settingsChanged = true;
        }
      }
      if (settingsChanged) next.settings = settingsNow;
      if (plan.storyAssets) {
        const storyAssets = {...(current.storyAssets ?? {})};
        for (const [kind, folder] of Object.entries(plan.storyAssets)) {
          const list = storyAssets[kind] ?? [];
          if (!list.includes(folder)) storyAssets[kind] = [...list, folder];
        }
        next.storyAssets = storyAssets;
      }
      return next;
    },
  };
}

/**
 * The files a route showed before an item took the route over (`rerouted`)
 * that nothing uses once `manifest` (the project's, with the item's change
 * in) is in place: no route, component or startup screen names them, and no
 * other script in `sources` (project-relative path → text) imports them.
 * Adding the item moves these to the project's trash, in its undo step
 * (components/library/apply.ts): left behind they would be screens the game
 * never shows, listed under Screens' unregistered files with nothing to say
 * where they came from. A file something still uses stays where it is.
 */
export function unusedAfter(rerouted: readonly {before: string}[], manifest: ProjectManifest, sources: Readonly<Record<string, string>>): string[] {
  const named = new Set<string>();
  for (const source of Object.values(manifest.uiEntryPoints ?? {})) if (typeof source === "string") named.add(normalized(source));
  for (const component of manifest.uiComponents ?? []) if (typeof component?.source === "string") named.add(normalized(component.source));
  const splashes = manifest.settings?.["player.splashes"];
  for (const entry of Array.isArray(splashes) ? splashes : []) {
    const scene = entry && typeof entry === "object" && !Array.isArray(entry) ? (entry as Record<string, JsonValue>).scene : undefined;
    if (typeof scene === "string") named.add(normalized(scene));
  }
  const unused: string[] = [];
  for (const {before} of rerouted) {
    const file = normalized(before);
    if (unused.includes(file) || named.has(file) || file.startsWith("../") || file.startsWith("/")) continue;
    const imported = Object.entries(sources).some(([path, text]) => normalized(path) !== file && importsFile(path, text, file));
    if (!imported) unused.push(file);
  }
  return unused;
}

const normalized = (path: string) => {
  const parts: string[] = [];
  for (const part of path.replaceAll("\\", "/").split("/")) {
    if (part === "" || part === ".") continue;
    if (part === ".." && parts.length > 0 && parts.at(-1) !== "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
};

const scriptExtension = /\.(?:tsx|ts|jsx|js|mjs)$/iu;

/** Whether the script at `path` imports (or re-exports, or loads) `file`, both project-relative. */
function importsFile(path: string, text: string, file: string): boolean {
  const target = file.replace(scriptExtension, "");
  const folder = normalized(path).split("/").slice(0, -1).join("/");
  for (const match of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"'\n]+)["']/gu)) {
    const specifier = match[1]!;
    if (!specifier.startsWith(".")) continue;
    if (normalized(`${folder}/${specifier}`).replace(scriptExtension, "") === target) return true;
  }
  return false;
}

function hasNode(nodes: readonly StudioNode[], name: string): boolean {
  return nodes.some((node) => node.props.name === name || hasNode(node.children, name));
}

/** A suffix generator over the names a Story already uses. */
export function uniqueIn(text: string): Unique {
  const used = new Set<string>();
  for (const match of text.matchAll(/^\s*\*([A-Za-z0-9_.-]+)/gmu)) used.add(match[1]!);
  for (const match of text.matchAll(/\[var\s+([A-Za-z_][A-Za-z0-9_]*)/gu)) used.add(match[1]!);
  const suffixes = new Map<string, string>();
  return (name: string) => {
    const known = suffixes.get(name);
    if (known !== undefined) return known;
    let suffix = "";
    for (let index = 2; used.has(`${name}${suffix}`); index += 1) suffix = `_${index}`;
    used.add(`${name}${suffix}`);
    suffixes.set(name, suffix);
    return suffix;
  };
}
