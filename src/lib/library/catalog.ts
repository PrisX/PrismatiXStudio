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
import {makeCtx, type Ctx} from "./kit.ts";
import {backlog, chapterCard, credits, gallery, saveLoad, settings, skinFolder, sliderSkinFiles} from "./menus.ts";
import {hudGlass, hudNoirBand, hudNoirCard, hudPaper} from "./hud.ts";
import {
  buttonSheet, card, choiceList, confirmDialog, inputPanel, namePlate, quickMenu, routeConfirmations,
} from "./pieces.ts";
import {
  affectionChoice, branchWithFlag, chapterOpener, endingRoll, nameEntry, reaction, reactionPresets, ruleIds, ruleTransition,
  transitionPresets, type Reaction, type RuleId, type Snippet, type Unique,
} from "./snippets.ts";
import {noticeSplash, prismatixLogo, prismatixSplash, splashEntry, studioSplash} from "./splash.ts";
import {styles, type StyleId} from "./styles.ts";
import {titleGlassCard, titleGlassDock, titleNoirCentered, titleNoirLeft, titlePaper} from "./title.ts";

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

const styleName: Record<StyleId, Text2> = {
  noir: {zh: "墨夜", en: "Noir"},
  paper: {zh: "紙箋", en: "Paper"},
  glass: {zh: "琉璃", en: "Glass"},
};
const styleBlurb: Record<StyleId, Text2> = {
  noir: {zh: "簡潔深色，白字與細線", en: "Clean and dark: white type, hairlines"},
  paper: {zh: "柔和淺色，紙張與墨色", en: "Soft and light: paper, ink, sepia"},
  glass: {zh: "通透玻璃，稜鏡色光", en: "Glassy and modern: frosted panels, prism light"},
};
const cap = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const named = (style: StyleId, zh: string, en: string): Text2 => ({zh: `${zh} · ${styleName[style].zh}`, en: `${en} · ${styleName[style].en}`});

const empty = (): Plan => ({screens: [], assets: [], texts: []});

function skins(style: StyleId): Plan["assets"] {
  return sliderSkinFiles.map((file) => ({key: `skins/${styles[style].skin}/${file}`, to: `${skinFolder(styles[style])}/${file}`}));
}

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
  needsSkins?: boolean;
  preview?(context: LibraryContext): Preview;
}

function screenItem(spec: ScreenSpec): LibraryItem {
  return {
    id: spec.id, category: spec.category, style: spec.style, name: spec.name, description: spec.description, tags: spec.tags, kind: "screens",
    preview: spec.preview ?? ((context) => ({doc: spec.screens(context)[0]!.doc})),
    plan: (context) => ({...empty(), screens: spec.screens(context), assets: spec.needsSkins ? skins(spec.style) : [], settings: spec.settings}),
  };
}

const titles: {id: string; style: StyleId; build: (ctx: Ctx) => StudioDocument; name: Text2; description: Text2}[] = [
  {id: "title-noir-left", style: "noir", build: titleNoirLeft, name: named("noir", "標題・左側選單", "Title, left menu"),
    description: {zh: "名稱與直排選單靠左，右半留給主視覺。", en: "Name and a vertical menu on the left; the right half is left for key art."}},
  {id: "title-noir-center", style: "noir", build: titleNoirCentered, name: named("noir", "標題・置中", "Title, centred"),
    description: {zh: "名稱置中，選單排成一列在下方。", en: "The name centred, the menu as one row beneath it."}},
  {id: "title-paper", style: "paper", build: titlePaper, name: named("paper", "標題・書頁", "Title, title page"),
    description: {zh: "像書的扉頁：裝飾、名稱與一列圓角按鈕。", en: "Like a book's title page: an ornament, the name, a column of pill buttons."}},
  {id: "title-glass-card", style: "glass", build: titleGlassCard, name: named("glass", "標題・玻璃卡片", "Title, glass card"),
    description: {zh: "名稱在左下，選單在右側的磨砂玻璃卡片裡。", en: "The name low on the left, the menu in a frosted card on the right."}},
  {id: "title-glass-dock", style: "glass", build: titleGlassDock, name: named("glass", "標題・底部浮動列", "Title, floating dock"),
    description: {zh: "名稱置中於光暈，選單浮在底部的玻璃列上。", en: "The name centred in a glow, the menu on a floating glass dock."}},
];

const huds: {id: string; style: StyleId; build: (ctx: Ctx) => StudioDocument; name: Text2; description: Text2}[] = [
  {id: "hud-noir-band", style: "noir", build: hudNoirBand, name: named("noir", "對話框・底部漸層", "HUD, bottom band"),
    description: {zh: "從畫面底部浮起的深色漸層，文字直接疊在上面。", en: "A dark band fades up from the bottom; the words float on it."}},
  {id: "hud-noir-card", style: "noir", build: hudNoirCard, name: named("noir", "對話框・卡片", "HUD, card"),
    description: {zh: "浮動的深色卡片，名字牌在左上角。", en: "A floating dark card with a light name tab at its corner."}},
  {id: "hud-paper", style: "paper", build: hudPaper, name: named("paper", "對話框・信紙", "HUD, letter"),
    description: {zh: "柔和的米色紙張，棕色名字牌。", en: "A soft cream sheet with a sepia name tab."}},
  {id: "hud-glass", style: "glass", build: hudGlass, name: named("glass", "對話框・浮動玻璃", "HUD, floating glass"),
    description: {zh: "磨砂玻璃視窗與稜鏡漸層名字牌。", en: "A frosted window and a prism-gradient name pill."}},
];

const hudWrite = (doc: StudioDocument, style: StyleId): ScreenWrite => ({route: "hud", stem: `HUD${cap(style)}`, doc});

function menuScreens(context: LibraryContext, style: StyleId, which: "save" | "settings" | "backlog" | "gallery" | "credits" | "chapter"): ScreenWrite[] {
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

const menuInfo: Record<"save" | "settings" | "backlog" | "gallery" | "credits" | "chapter", {category: Category; name: [string, string]; description: Text2; tags: string[]}> = {
  save: {category: "save", name: ["存檔與讀檔", "Save & load"], tags: ["save", "load", "slots", "存檔", "讀檔"],
    description: {zh: "兩欄存檔卡片：縮圖、章節與日期；存檔和讀檔兩個畫面。", en: "Two columns of slot cards with thumbnail, chapter and date; both the save and the load screen."}},
  settings: {category: "settings", name: ["設定", "Settings"], tags: ["settings", "config", "volume", "設定", "音量"],
    description: {zh: "音量、文字速度、全螢幕與快進範圍，附即時文字預覽。", en: "Volumes, text speed, full screen and skipping, with a live text preview."}},
  backlog: {category: "backlog", name: ["對話紀錄", "History"], tags: ["backlog", "log", "history", "紀錄"],
    description: {zh: "讀過的台詞與說話者，可重播語音、跳回該句。", en: "Lines read so far with their speakers; replay voice or jump back."}},
  gallery: {category: "gallery", name: ["回憶相簿", "Gallery"], tags: ["gallery", "cg", "extras", "相簿"],
    description: {zh: "解鎖的 CG 以縮圖排列，未解鎖的顯示為鎖定。", en: "Unlocked CGs as framed thumbnails; locked ones as quiet placeholders."}},
  credits: {category: "credits", name: ["製作人員", "Credits"], tags: ["credits", "staff", "ending", "製作"],
    description: {zh: "職位與名字左右對齊，依序浮現；可回到標題。", en: "Roles and names in two columns, rising in one after another; back to the title."}},
  chapter: {category: "chapter", name: ["章節標題卡", "Chapter card"], tags: ["chapter", "title card", "章節"],
    description: {zh: "全畫面顯示 [chapter] 的標題，點擊繼續。Story 以 [ui route=chapter operation=push] 打開。",
      en: "The [chapter] title full-screen; a click continues. Open it from Story with [ui route=chapter operation=push]."}},
};

// Sets -----------------------------------------------------------------------------------

const setTitle: Record<StyleId, (ctx: Ctx, options?: {credits?: boolean}) => StudioDocument> = {noir: titleNoirLeft, paper: titlePaper, glass: titleGlassCard};
const setHud: Record<StyleId, (ctx: Ctx) => StudioDocument> = {noir: hudNoirBand, paper: hudPaper, glass: hudGlass};

function setItem(style: StyleId): LibraryItem {
  return {
    id: `set-${style}`, category: "sets", style, kind: "screens",
    name: {zh: `完整介面組 · ${styleName[style].zh}`, en: `Complete set · ${styleName[style].en}`},
    description: {zh: `${styleBlurb[style].zh}。標題、對話框、存讀檔、設定、紀錄、相簿、製作人員與章節卡，並開啟常用的確認對話框。`,
      en: `${styleBlurb[style].en}. Title, HUD, save and load, settings, history, gallery, credits and a chapter card, with the usual confirmations on.`},
    tags: ["set", "theme", "all", "全部", "主題", style],
    preview: (context) => ({doc: setTitle[style](context.ctx, {credits: true})}),
    plan: (context) => {
      const ctx = context.ctx;
      return {
        ...empty(),
        screens: [
          {route: "title", stem: `Title${cap(style)}`, doc: setTitle[style](ctx, {credits: true})},
          hudWrite(setHud[style](ctx), style),
          ...(["save", "settings", "backlog", "gallery", "credits", "chapter"] as const).flatMap((which) => menuScreens(context, style, which)),
        ],
        assets: skins(style),
      };
    },
  };
}

// Splashes ---------------------------------------------------------------------------------

const logoNotice = `# PrismatiX logo

\`prismatix-mark.png\` and \`prismatix-wordmark.png\` are the PrismatiX brand mark
(the faceted prism) and wordmark (set in Geist, SIL Open Font License 1.1),
rendered from the vector mark shipped with PrismatiX Studio. They are here for
the "Made with PrismatiX" startup screen (Content/UI/Splash.tsx).

You may show them unmodified in a game made with PrismatiX, replace them with
your own logo, or remove the startup screen (Game flow, or Project settings >
Startup screens). Do not alter them or use them to suggest that PrismatiX
endorses your game.
`;

const splashItems: LibraryItem[] = [
  {
    id: "splash-prismatix", category: "splash", kind: "screens",
    name: {zh: "PrismatiX 啟動畫面", en: "PrismatiX splash"},
    description: {zh: "「Made with PrismatiX」：稜鏡標誌與字標淡入淡出，約 3 秒，可跳過。", en: "\"Made with PrismatiX\": the prism mark and wordmark fade in and out, about 3 s, skippable."},
    tags: ["splash", "logo", "startup", "啟動", "標誌", "prismatix"],
    preview: (context) => ({doc: prismatixSplash(context.ctx)}),
    plan: (context) => ({
      ...empty(),
      screens: [{route: "splash", stem: "Splash", doc: prismatixSplash(context.ctx), splash: {first: true}}],
      assets: [{key: "prismatix-mark.png", to: prismatixLogo.mark}, {key: "prismatix-wordmark.png", to: prismatixLogo.wordmark}],
      texts: [{path: prismatixLogo.notice, text: logoNotice}],
    }),
  },
  {
    id: "splash-studio", category: "splash", kind: "screens",
    name: {zh: "團隊名稱啟動畫面", en: "Studio name splash"},
    description: {zh: "黑底上的社團或團隊名稱與「presents」，淡入淡出。", en: "Your circle's or studio's name and \"presents\" on black, fading in and out."},
    tags: ["splash", "studio", "brand", "presents", "啟動", "社團"],
    preview: (context) => ({doc: studioSplash(context.ctx, context.manifest.name ?? "Studio")}),
    plan: (context) => ({...empty(), screens: [{route: "studio_splash", stem: "StudioSplash", doc: studioSplash(context.ctx, context.manifest.name ?? "Studio"), splash: {}}]}),
  },
  {
    id: "splash-notice", category: "splash", kind: "screens",
    name: {zh: "注意事項畫面", en: "Notice splash"},
    description: {zh: "標題前的聲明：純屬虛構、請在明亮處遊玩。", en: "A notice before the title: a work of fiction, play in a well-lit room."},
    tags: ["splash", "notice", "warning", "disclaimer", "注意", "聲明"],
    preview: (context) => ({doc: noticeSplash(context.ctx)}),
    plan: (context) => ({...empty(), screens: [{route: "notice", stem: "Notice", doc: noticeSplash(context.ctx), splash: {minimumDuration: 4}}]}),
  },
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
    plan: (context) => ({...empty(), piece: [build(context.ctx)], assets: []}),
  };
}

function pieces(style: StyleId): LibraryItem[] {
  const s = styles[style];
  return [
    pieceItem("piece-buttons", style, ["按鈕樣式", "Button styles"], {zh: "主要、次要與純文字三種按鈕。", en: "Primary, secondary and text-only buttons."},
      ["button", "按鈕"], (ctx) => buttonSheet(ctx, s)),
    pieceItem("piece-card", style, ["面板", "Panel"], {zh: "有標題、分隔線與返回按鈕的面板。", en: "A panel with a heading, a rule and a back button."},
      ["panel", "card", "面板"], (ctx) => card(ctx, s)),
    pieceItem("piece-nameplate", style, ["名字牌", "Name plate"], {zh: "顯示說話者的名字牌（Speaker），旁白時隱藏。", en: "The speaker's name plate (Speaker), hidden during narration."},
      ["name", "speaker", "nameplate", "名字"], (ctx) => namePlate(ctx, s, Math.round(ctx.w * 0.15), Math.round(ctx.h * 0.62))),
    pieceItem("piece-choices", style, ["選項按鈕", "Choice buttons"], {zh: "Story 的 [choice] 選項排列在畫面中央（ChoiceList）。", en: "Story [choice] options down the middle of the screen (ChoiceList)."},
      ["choice", "options", "選項"], (ctx) => choiceList(ctx, s), {}),
    pieceItem("piece-quickmenu", style, ["快捷選單", "Quick menu"], {zh: "自動、快進、紀錄、存讀檔、設定的文字按鈕列。", en: "Auto, skip, log, save, load and config as a row of text buttons."},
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
    description: {zh: "加入規則圖，並在 Story 游標處插入 [transition]：把之前以 transition=false 換好的背景與立繪，依這張圖由暗到亮一次揭開。",
      en: "Adds the rule image and, at the Story cursor, a [transition] that reveals everything staged with transition=false through it, dark areas first."},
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
      (context) => ({screens: [{route: "chapter", stem: "ChapterNoir", doc: chapterCard(context.ctx, "noir"), onlyIfMissing: true}]})),
    item("story-ending", {zh: "結局與製作名單", en: "Ending with a staff roll"},
      {zh: "隱藏 HUD、捲動製作名單，然後結束。", en: "Hides the HUD, rolls the credits, then ends."},
      ["ending", "credits", "staff roll", "結局", "名單"], (context) => endingRoll(context.ctx, context.manifest.name ?? "My Game")),
  ];
}

// The catalog ------------------------------------------------------------------------------

export const libraryItems: LibraryItem[] = [
  ...(["noir", "paper", "glass"] as const).map(setItem),
  ...titles.map((spec) => screenItem({id: spec.id, category: "title", style: spec.style, name: spec.name, description: spec.description,
    tags: ["title", "menu", "標題", spec.style], screens: (context) => [{route: "title", stem: `Title${cap(spec.style)}`, doc: spec.build(context.ctx)}]})),
  ...huds.map((spec) => screenItem({id: spec.id, category: "hud", style: spec.style, name: spec.name, description: spec.description,
    tags: ["hud", "message window", "dialogue", "對話框", "訊息框", spec.style], screens: (context) => [hudWrite(spec.build(context.ctx), spec.style)]})),
  ...(["save", "settings", "backlog", "gallery", "credits", "chapter"] as const).flatMap((which) => (["noir", "paper", "glass"] as const).map((style) => {
    const info = menuInfo[which];
    return screenItem({id: `${which}-${style}`, category: info.category, style, name: named(style, info.name[0], info.name[1]), description: info.description,
      tags: [...info.tags, style], screens: (context) => menuScreens(context, style, which), needsSkins: which === "settings"});
  })),
  ...splashItems,
  ...(["noir", "paper", "glass"] as const).flatMap(pieces),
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
