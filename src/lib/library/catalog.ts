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
import {libraryFolder, makeCtx, usedFiles, type Ctx} from "./kit.ts";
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

export type Category =
  | "sets" | "title" | "hud" | "save" | "settings" | "backlog" | "gallery" | "credits" | "chapter" | "splash"
  | "pieces" | "transitions" | "story";

export const categories: Category[] = ["sets", "title", "hud", "save", "settings", "backlog", "gallery", "credits", "chapter", "splash", "pieces", "transitions", "story"];

export interface Text2 {
  zh: string;
  en: string;
}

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
const named = (style: StyleId, zh: string, en: string): Text2 => ({zh: `${zh} · ${styleInfo[style].name.zh}`, en: `${en} · ${styleInfo[style].name.en}`});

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
  {id: "title-washi-scroll", style: "washi", build: titleWashiScroll, name: named("washi", "標題・直書", "Title, vertical name"),
    description: {zh: "遊戲名以明朝體直書在右，旁有朱印與圓相；左側選單滑過時浮現墨筆。", en: "The name written down the right in serif with a seal and an ensō; the menu on the left gains a brush stroke under the pointer."}},
  {id: "title-washi-band", style: "washi", build: titleWashiBand, name: named("washi", "標題・和紙帶", "Title, paper band"),
    description: {zh: "名稱置中於水墨山景之上，選單排在畫面下方的和紙帶裡。", en: "The name centred over ink-wash mountains, the menu along a washi band at the foot."}},
  {id: "title-pastel-sky", style: "pastel", build: titlePastelSky, name: named("pastel", "標題・晴空", "Title, clear sky"),
    description: {zh: "白邊貼紙風的大標題浮在藍天，右側一列圓角卡片選單。", en: "A sticker-style logo in a blue sky, a column of rounded card buttons on the right."}},
  {id: "title-pastel-row", style: "pastel", build: titlePastelRow, name: named("pastel", "標題・橫排", "Title, button row"),
    description: {zh: "名稱置中，選單是畫面下方一排會彈跳的膠囊按鈕。", en: "The name centred, the menu a row of bouncy capsules along the bottom."}},
  {id: "title-nocturne-crest", style: "nocturne", build: titleNocturneCrest, name: named("nocturne", "標題・金紋", "Title, gold crest"),
    description: {zh: "金色卷草紋章與明朝體標題置中，選單在下方，滑過時亮起金光。", en: "A gold filigree crest over a serif name, the menu centred below lighting up in gold."}},
  {id: "title-nocturne-moon", style: "nocturne", build: titleNocturneMoon, name: named("nocturne", "標題・月夜", "Title, moonlit"),
    description: {zh: "月夜之下，名稱在左下方，選單沿右側排列，四角飾以金紋。", en: "Under the moon: the name low on the left, the menu down the right, gold corners."}},
];

const huds: {id: string; style: StyleId; build: Build; name: Text2; description: Text2}[] = [
  {id: "hud-washi-letter", style: "washi", build: hudWashiLetter, name: named("washi", "對話框・信箋", "HUD, letter"),
    description: {zh: "雙線框的和紙信箋，名字寫在墨筆筆觸上；快捷選單在框內右下。", en: "A double-ruled washi letter, the name on a sumi brush stroke; the quick menu inside at the lower right."}},
  {id: "hud-washi-band", style: "washi", build: hudWashiBand, name: named("washi", "對話框・全幅", "HUD, full band"),
    description: {zh: "橫跨畫面的和紙帶，說話者以朱色寫在台詞上方。", en: "A washi band across the screen; the speaker in vermilion above the line."}},
  {id: "hud-pastel-card", style: "pastel", build: hudPastelCard, name: named("pastel", "對話框・縫線卡片", "HUD, stitched card"),
    description: {zh: "白色縫線卡片、粉色名字膠囊，圓形圖示按鈕排在框的上緣。", en: "A white stitched card, a pink name capsule, round icon buttons along its top edge."}},
  {id: "hud-pastel-balloon", style: "pastel", build: hudPastelBalloon, name: named("pastel", "對話框・緞帶", "HUD, ribbon"),
    description: {zh: "置中的對話框，名字在上方的緞帶上；圖示按鈕在右上角。", en: "A centred window with the name on a ribbon above; icon buttons in the top-right corner."}},
  {id: "hud-nocturne-frame", style: "nocturne", build: hudNocturneFrame, name: named("nocturne", "對話框・金框", "HUD, gold frame"),
    description: {zh: "金色雙線框與卷草紋四角，尖角名牌；快捷選單在框底置中。", en: "A gold double frame with scrolled corners and a pointed name plaque; the quick menu centred along the foot."}},
  {id: "hud-nocturne-cinema", style: "nocturne", build: hudNocturneCinema, name: named("nocturne", "對話框・電影", "HUD, cinematic"),
    description: {zh: "從畫面底部升起的暗影，名字置中於金色花飾之上，台詞置中成欄。", en: "A shadow rising from the foot of the screen, the name centred over a gold flourish, the lines in a centred column."}},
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

const menuInfo: Record<MenuKind, {category: Category; name: [string, string]; description: Text2; tags: string[]}> = {
  save: {category: "save", name: ["存檔與讀檔", "Save & load"], tags: ["save", "load", "slots", "存檔", "讀檔"],
    description: {zh: "每頁六格附縮圖、章節與日期的存檔卡，六個分頁標籤，可回到標題；存檔和讀檔兩個畫面。",
      en: "Six slot cards a page with thumbnail, chapter and date, six page tabs and a way back to the title; both the save and the load screen."}},
  settings: {category: "settings", name: ["環境設定", "Settings"], tags: ["settings", "config", "volume", "設定", "音量"],
    description: {zh: "分組的音量與文字速度滑桿、快進與顯示方式選項、即時文字預覽與恢復預設。", en: "Grouped volume and text-speed sliders, skip and screen options, a live text preview and a reset."}},
  backlog: {category: "backlog", name: ["對話回顧", "Backlog"], tags: ["backlog", "log", "history", "紀錄", "回顧"],
    description: {zh: "讀過的台詞，說話者另起一行；可重播語音、回到該句。", en: "The lines read so far with the speaker set apart above each; replay the voice or jump back."}},
  gallery: {category: "gallery", name: ["回憶鑑賞", "Gallery"], tags: ["gallery", "cg", "extras", "相簿", "鑑賞"],
    description: {zh: "解鎖的 CG 裝在風格畫框裡，未解鎖的以鎖頭遮住。", en: "Unlocked CGs in the style's frames; locked ones veiled with a lock."}},
  credits: {category: "credits", name: ["製作群", "Credits"], tags: ["credits", "staff", "ending", "製作"],
    description: {zh: "職位與名字依序浮現（和箋為直書），最後致謝並可回到標題。", en: "Roles and names appearing in turn (set vertically in Washi), then thanks and the way back to the title."}},
  chapter: {category: "chapter", name: ["章節標題卡", "Chapter card"], tags: ["chapter", "title card", "章節"],
    description: {zh: "全畫面顯示 [chapter] 的標題，點擊繼續。Story 以 [ui route=chapter operation=push] 打開。",
      en: "The [chapter] title full-screen; a click continues. Open it from Story with [ui route=chapter operation=push]."}},
};

// Sets -----------------------------------------------------------------------------------

const setTitle: Record<StyleId, (ctx: Ctx, options?: {credits?: boolean}) => StudioDocument> = {washi: titleWashiScroll, pastel: titlePastelSky, nocturne: titleNocturneCrest};
const setHud: Record<StyleId, Build> = {washi: hudWashiLetter, pastel: hudPastelCard, nocturne: hudNocturneFrame};

function setItem(style: StyleId): LibraryItem {
  return {
    id: `set-${style}`, category: "sets", style, kind: "screens",
    name: {zh: `完整介面組 · ${styleInfo[style].name.zh}`, en: `Complete set · ${styleInfo[style].name.en}`},
    description: {zh: `${styleInfo[style].blurb.zh}。標題、對話框（含選項、NVL、名字輸入與確認對話框）、存讀檔、設定、回顧、鑑賞、製作群與章節卡。`,
      en: `${styleInfo[style].blurb.en}. Title, HUD (with choices, NVL page, name prompt and confirmations), save and load, settings, backlog, gallery, credits and a chapter card.`},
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
    name: {zh: "PrismatiX 啟動畫面", en: "PrismatiX splash"},
    description: {zh: "PrismatiX Engine 標誌在純黑背景上淡入淡出，約 3 秒，可跳過。", en: "The PrismatiX Engine logo on pure black, fading in and out, about 3 s, skippable."},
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
      name: named(style, "社團名稱啟動畫面", "Studio name splash"),
      description: {zh: "社團或團隊名稱與「出品」，以此風格淡入淡出。", en: "Your circle's or studio's name and \"presents\", fading in and out in this style."},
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
    name: named(style, "注意事項畫面", "Notice splash"),
    description: {zh: "標題前的聲明：純屬虛構、請在明亮處遊玩。", en: "A notice before the title: a work of fiction, play in a well-lit room."},
    tags: ["splash", "notice", "warning", "disclaimer", "注意", "聲明", style],
    preview: (context) => ({doc: noticeSplash(context.ctx, style)}),
    plan: (context) => {
      const screens: ScreenWrite[] = [{route: "notice", stem: `Notice${cap(style)}`, doc: noticeSplash(context.ctx, style), splash: {minimumDuration: 4}}];
      return {...empty(), screens, assets: screensAssets(screens)};
    },
  })),
];

// Pieces -----------------------------------------------------------------------------------

function pieceItem(id: string, style: StyleId, name: [string, string], description: Text2, tags: string[], build: (ctx: Ctx) => StudioNode,
  mock?: Record<string, JsonValue>): LibraryItem {
  return {
    id: `${id}-${style}`, category: "pieces", style, kind: "piece", name: named(style, name[0], name[1]), description, tags: [...tags, "piece", "元件"],
    // Drawn over a stand-in scene, as the part sits over the game.
    preview: (context) => {
      const ctx = context.ctx;
      return {doc: {format: "PrismatiXStudioLayout", schemaRevision: 1, scene: {kind: "scene", name: "Piece", width: ctx.w, height: ctx.h},
        nodes: [{id: `${id}-root`, type: "Group", props: {name: "Root", fill: true}, children: [build(ctx)]}]}, mock};
    },
    plan: (context) => {
      const piece = [build(context.ctx)];
      return {...empty(), piece, assets: assetsFor(piece)};
    },
  };
}

function pieces(style: StyleId): LibraryItem[] {
  const s = styles[style];
  return [
    pieceItem("piece-buttons", style, ["按鈕樣式", "Button styles"], {zh: "主要與一般兩種按鈕，滑過與按下各有樣子。", en: "Primary and plain buttons, each with hover and pressed looks."},
      ["button", "按鈕"], (ctx) => buttonSheet(ctx, s)),
    pieceItem("piece-card", style, ["面板", "Panel"], {zh: "此風格的面板，附標題與返回按鈕。", en: "A panel in this style with a heading and a back button."},
      ["panel", "card", "面板"], (ctx) => card(ctx, s)),
    pieceItem("piece-nameplate", style, ["名字牌", "Name plate"], {zh: "顯示說話者的名字牌（Speaker），旁白時隱藏。", en: "The speaker's name plate (Speaker), hidden during narration."},
      ["name", "speaker", "nameplate", "名字"], (ctx) => namePlate(ctx, s, Math.round(ctx.w * 0.15), Math.round(ctx.h * 0.62))),
    pieceItem("piece-choices", style, ["選項按鈕", "Choice buttons"], {zh: "Story 的 [choice] 選項排列在畫面中央（ChoiceList）。", en: "Story [choice] options down the middle of the screen (ChoiceList)."},
      ["choice", "options", "選項"], (ctx) => choiceList(ctx, s), {}),
    pieceItem("piece-quickmenu", style, ["快捷選單", "Quick menu"], {zh: "自動、快進、回顧、存讀檔、設定與隱藏。", en: "Auto, skip, log, save, load, config and hide."},
      ["quick menu", "toolbar", "快捷"], (ctx) => quickMenu(ctx, s, ctx.w - Math.round(ctx.w * 0.05), Math.round(ctx.h * 0.9))),
    pieceItem("piece-confirm", style, ["確認對話框", "Confirmation dialog"], {zh: "player.confirmations 使用的確認對話框（ConfirmDialog）。", en: "The dialog player.confirmations opens (ConfirmDialog)."},
      ["confirm", "dialog", "modal", "確認"], (ctx) => confirmDialog(ctx, s), shown.dialog),
    pieceItem("piece-input", style, ["名字輸入框", "Name input dialog"], {zh: "Story [input] 的輸入框：放進 HUD 即可。Enter 確定、Esc 使用預設。",
      en: "The Story [input] prompt; put it in the HUD. Enter accepts, Escape takes the default."},
    ["input", "name", "text field", "輸入"], (ctx) => inputPanel(ctx, s), shown.input),
  ];
}

// Transitions and Story --------------------------------------------------------------------

const transitionNames: Record<keyof typeof transitionPresets, [Text2, Text2]> = {
  soft: [{zh: "柔和交錯淡化", en: "Soft crossfade"}, {zh: "畫面之間 0.35 秒交錯淡化，讀檔時較慢地淡入。", en: "0.35 s crossfades between screens, a slower fade when loading."}],
  black: [{zh: "經過黑畫面", en: "Fade through black"}, {zh: "每次換畫面都先暗下再亮起，電影感。", en: "Every screen change dips to black and back, like a film cut."}],
  slide: [{zh: "滑動", en: "Slide"}, {zh: "選單從右側滑入，讀檔與標題用淡化。", en: "Menus slide in from the right; loading and the title fade."}],
  snappy: [{zh: "俐落快速", en: "Quick"}, {zh: "0.15 秒的短淡化，操作感輕快。", en: "Short 0.15 s fades for a quick, light feel."}],
};

const ruleNames: Record<RuleId, Text2> = {
  "iris-in": {zh: "圓形展開", en: "Iris"}, "diagonal": {zh: "斜向擦除", en: "Diagonal wipe"}, "blinds": {zh: "百葉窗", en: "Blinds"},
  "clock": {zh: "時鐘轉場", en: "Clock wipe"}, "noise": {zh: "雜訊溶解", en: "Noise dissolve"}, "wipe-left": {zh: "由左擦除", en: "Wipe from the left"},
};

const reactionNames: Record<Reaction, Text2> = {
  hop: {zh: "輕跳", en: "Hop"}, startle: {zh: "嚇一跳", en: "Startle"}, nod: {zh: "點頭", en: "Nod"}, bow: {zh: "鞠躬", en: "Bow"},
  tremble: {zh: "發抖", en: "Tremble"}, jump: {zh: "開心跳起", en: "Jump for joy"},
};

const ruleFolder = (manifest: ProjectManifest) => manifest.storyAssets?.rule?.[0] ?? "Assets/Rules";

function transitionItems(): LibraryItem[] {
  const settingsItems = (Object.keys(transitionPresets) as (keyof typeof transitionPresets)[]).map((key): LibraryItem => ({
    id: `transition-${key}`, category: "transitions", kind: "settings", name: transitionNames[key][0], description: transitionNames[key][1],
    tags: ["transition", "fade", "screen", "轉場", "淡化"],
    preview: () => ({caption: {zh: "player.presentationTransitions", en: "player.presentationTransitions"},
      lines: Object.entries(transitionPresets[key]).map(([name, value]) => `${name}: ${String(value)}`)}),
    plan: () => ({...empty(), settings: {set: {"player.presentationTransitions": transitionPresets[key]}}}),
  }));
  const rules = ruleIds.map((rule): LibraryItem => ({
    id: `rule-${rule}`, category: "transitions", kind: "snippet", name: {zh: `規則轉場・${ruleNames[rule].zh}`, en: `Rule transition · ${ruleNames[rule].en}`},
    description: {zh: "加入規則圖，並在 Story 游標處插入 [transition]：把之前以 transition=none 換好的背景與立繪，依這張圖由暗到亮一次揭開。",
      en: "Adds the rule image and, at the Story cursor, a [transition] that reveals everything staged with transition=none through it, dark areas first."},
    tags: ["rule", "transition", "wipe", "轉場", "規則圖"],
    preview: () => ({lines: ruleTransition(rule).lines, caption: {zh: `規則圖 ${rule}.png`, en: `Rule image ${rule}.png`}, image: `rules/${rule}.png`}),
    plan: (context) => ({...empty(), assets: [{key: `rules/${rule}.png`, to: `${ruleFolder(context.manifest)}/${rule}.png`}],
      storyAssets: {rule: ruleFolder(context.manifest)}, snippet: () => ruleTransition(rule)}),
  }));
  const acts = reactionPresets.map((preset): LibraryItem => ({
    id: `act-${preset}`, category: "transitions", kind: "snippet", name: {zh: `角色動作・${reactionNames[preset].zh}`, en: `Character action · ${reactionNames[preset].en}`},
    description: {zh: `在 Story 游標處插入 [act]，讓角色做出「${reactionNames[preset].zh}」。`, en: `Inserts an [act] at the Story cursor: the character does "${reactionNames[preset].en}".`},
    tags: ["act", "action", "character", "motion", "角色", "動作"],
    preview: (context) => ({lines: reaction(context.characters[0] ?? "guide", preset).lines}),
    plan: (context) => ({...empty(), snippet: () => reaction(context.characters[0]!, preset)}),
    unavailable: (context) => context.characters.length === 0 ? {zh: "專案裡還沒有角色。", en: "The project has no characters yet."} : null,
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
    item("story-branch", {zh: "分歧選項與旗標", en: "Branching choice with a flag"},
      {zh: "選項設定旗標，兩條路線再會合，之後的台詞依旗標改變。", en: "A choice sets a flag, both branches meet again, and a later line changes with the flag."},
      ["choice", "branch", "flag", "選項", "分歧", "旗標"], (context, unique) => branchWithFlag(context.ctx, unique)),
    item("story-affection", {zh: "好感度選項", en: "Affection choice"},
      {zh: "回答會增加好感度，之後的 [if] 讀取它。", en: "An answer adds to an affection score that a later [if] reads."},
      ["affection", "points", "好感"], (context, unique) => affectionChoice(context.ctx, unique)),
    item("story-name", {zh: "輸入主角名字", en: "Name the hero"},
      {zh: "以 [input] 詢問名字並立刻在台詞中使用。", en: "Asks for the hero's name with [input] and uses it at once."},
      ["input", "name", "名字", "輸入"], (context, unique) => nameEntry(context.ctx, unique)),
    item("story-chapter", {zh: "章節開場", en: "Chapter opener"},
      {zh: "設定章節名稱（存檔也會顯示），並打開章節標題卡；沒有標題卡時一併加入。", en: "Sets the chapter (save slots show it) and opens the chapter card, adding the card when the project has none."},
      ["chapter", "opener", "章節"], (context) => chapterOpener(context.ctx),
      (context) => {
        const screens: ScreenWrite[] = [{route: "chapter", stem: "ChapterWashi", doc: chapterCard(context.ctx, "washi"), onlyIfMissing: true}];
        return {screens, assets: screensAssets(screens)};
      }),
    item("story-ending", {zh: "結局與製作名單", en: "Ending with a staff roll"},
      {zh: "隱藏 HUD、捲動製作名單，然後結束。", en: "Hides the HUD, rolls the credits, then ends."},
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
    return screenItem({id: `${which}-${style}`, category: info.category, style, name: named(style, info.name[0], info.name[1]), description: info.description,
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
  screens: {route: string | null; studioPath: string; tsxPath: string; doc: StudioDocument; replaced?: string}[];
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
    screens.push({route: screen.route, studioPath: `Content/UI/${name}.studio.json`, tsxPath: `Content/UI/${name}.tsx`, doc: screen.doc, replaced: before});
  }
  const splashes = plan.screens.map((screen, index) => ({screen, resolved: screens.find((item) => item.doc === screen.doc), index}))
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
