// The library's three visual styles, each a direction a commercial visual
// novel might take, with its own shapes, ornament and type rather than a
// change of colour:
//
//   washi     和箋  Japanese stationery: washi paper with deckled edges, sumi
//                    ink brushwork, a vermilion seal, seigaiha waves, serif
//                    type. For period drama, folklore, quiet romance.
//   pastel    放課後 Slice of life: white stitched cards, sakura pink and sky
//                    blue, polka dots, hearts and round icon buttons, rounded
//                    sans. For school life, comedy, romance.
//   nocturne  夜想  Dark and elegant: midnight navy, antique gold filigree,
//                    double rules with scrolled corners, diamonds, serif.
//                    For mystery, gothic, suspense.
//
// The art is drawn by assets/draw/*.mjs and copied into a project under
// Content/UI/Library/<skin>/; `Art` records each image's size and its
// nine-slice margins.

export type StyleId = "washi" | "pastel" | "nocturne";
export const styleIds: StyleId[] = ["washi", "pastel", "nocturne"];

/** An image of the style: its design size, how many image pixels per design pixel, its nine-slice margins in image pixels. */
export interface Art {
  file: string;
  w: number;
  h: number;
  /** Image pixels per design pixel (2: drawn at twice the 1920x1080 design). */
  scale: 1 | 2;
  /** [left, top, right, bottom] in image pixels. */
  slice?: [number, number, number, number];
  /** false: the middle of the slice stays empty (a frame). */
  center?: false;
}

const art = (file: string, w: number, h: number, scale: 1 | 2, slice?: Art["slice"], center?: false): Art => ({file, w, h, scale, slice, center});

/** Button skins: one Art per state (hover also shows while focused). */
export interface Skin {
  normal: Art;
  hover: Art;
  pressed?: Art;
}

const skin = (stem: string, w: number, h: number, slice?: Art["slice"], pressed?: string): Skin => ({
  normal: art(`${stem}-normal.png`, w, h, 2, slice),
  hover: art(`${stem}-hover.png`, w, h, 2, slice),
  ...(pressed ? {pressed: art(pressed, w, h, 2, slice)} : {}),
});

export interface Style {
  id: StyleId;
  /** Folder under Content/UI/Library/. */
  skin: string;
  /** Serif for display and reading, or the project's theme font. */
  font?: string;
  dark: boolean;
  /** Main text, secondary text, the accent, text on the accent. */
  ink: string;
  muted: string;
  accent: string;
  onAccent: string;
  /** Text on the name plate. */
  plateText: string;
  /** The name's outline (design px, colour), so it reads on the plate and in any character colour. */
  nameOutline: [number, string];
  /** Text colours of buttons drawn on the style's surfaces. */
  buttonText: string;
  buttonHover: string;
  /** Outline that keeps text readable over any scene. */
  halo: string;
  /** A field's look (the name prompt). */
  field: {backgroundColor: string; borderColor: string; textColor: string; focusColor: string};
  /** Dims the game under a dialog. */
  dim: string;
  art: {
    backdrop: Art;
    page: Art;
    window: Art;
    panel: Art;
    sheet: Art;
    plate: Art;
    choice: Skin;
    button: Skin;
    primary: Skin;
    menu: Skin;
    tab: Skin & {on: Art};
    slot: Skin;
    frame: Art;
    frameHover: Art;
    rail: Art;
    fill: Art;
    knob: Art;
    radioOff: Art;
    radioOn: Art;
    wait: Art;
    icon(name: string): Skin;
  };
}

export const serifFont = "Content/Fonts/NotoSerifTC-Bold.ttf";
/** The serif's licence, beside it (the starter's OFL-1.1.txt names only its own fonts). */
export const fontLicense = "Content/Fonts/NotoSerifTC-OFL.txt";

const icon = (name: string): Skin => skin(`icon-${name}`, 48, 48);

const washi: Style = {
  id: "washi",
  skin: "Washi",
  font: serifFont,
  dark: false,
  ink: "#27221EFF",
  muted: "#6A5D52FF",
  accent: "#BC3B26FF",
  onAccent: "#FBF4E6FF",
  plateText: "#F6EEDCFF",
  nameOutline: [2, "#14110DFF"],
  buttonText: "#27221EFF",
  buttonHover: "#F6EEDCFF",
  halo: "#F3ECDCE6",
  field: {backgroundColor: "#FFFDF7FF", borderColor: "#5C514780", textColor: "#27221EFF", focusColor: "#BC3B26FF"},
  dim: "#1A140E73",
  art: {
    backdrop: art("title.jpg", 1920, 1080, 1),
    page: art("paper.jpg", 1920, 1080, 1),
    window: art("window.png", 1640, 276, 1, [70, 56, 300, 56]),
    panel: art("panel.png", 760, 400, 1, [70, 60, 180, 120]),
    sheet: art("sheet.png", 1480, 960, 1, [70, 70, 320, 300]),
    plate: art("plate.png", 384, 84, 2, [140, 0, 160, 0]),
    choice: skin("choice", 1000, 88, [170, 0, 70, 0]),
    button: skin("button", 240, 68, [40, 40, 40, 40]),
    primary: skin("button-primary", 240, 68, [40, 40, 40, 40]),
    menu: {normal: art("blank.png", 2, 2, 1), hover: art("menu-hover.png", 384, 84, 2, [140, 0, 160, 0]), pressed: art("menu-pressed.png", 384, 84, 2, [140, 0, 160, 0])},
    tab: {...skin("tab", 64, 120), on: art("tab-on.png", 64, 120, 2)},
    slot: skin("slot", 820, 196, [50, 50, 50, 50]),
    frame: art("frame.png", 120, 120, 2, [24, 24, 24, 24], false),
    frameHover: art("frame-hover.png", 120, 120, 2, [24, 24, 24, 24], false),
    rail: art("slider-rail.png", 560, 28, 2),
    fill: art("slider-fill.png", 560, 28, 2),
    knob: art("slider-knob.png", 44, 44, 2),
    radioOff: art("radio-off.png", 40, 40, 2),
    radioOn: art("radio-on.png", 40, 40, 2),
    wait: art("wait.png", 32, 32, 2),
    icon,
  },
};

const pastel: Style = {
  id: "pastel",
  skin: "Pastel",
  dark: false,
  ink: "#4E3A52FF",
  muted: "#8C7891FF",
  accent: "#E0688AFF",
  onAccent: "#FFFFFFFF",
  plateText: "#FFFFFFFF",
  nameOutline: [2, "#93385AFF"],
  buttonText: "#4E3A52FF",
  buttonHover: "#E0688AFF",
  halo: "#FFFFFFE6",
  field: {backgroundColor: "#FFFFFFFF", borderColor: "#F38FAA99", textColor: "#4E3A52FF", focusColor: "#E0688AFF"},
  dim: "#5A3A5259",
  art: {
    backdrop: art("title.png", 1920, 1080, 1),
    page: art("paper.png", 1920, 1080, 1),
    window: art("window.png", 1560, 268, 2, [140, 110, 170, 140]),
    panel: art("panel.png", 720, 380, 2, [330, 110, 170, 170]),
    sheet: art("sheet.png", 1480, 940, 1, [90, 90, 110, 110]),
    plate: art("plate.png", 300, 68, 2, [110, 0, 70, 0]),
    choice: skin("choice", 960, 84, [160, 0, 90, 0]),
    button: skin("button", 220, 64, [66, 0, 66, 0]),
    primary: skin("button-primary", 220, 64, [66, 0, 66, 0]),
    menu: skin("menu", 420, 76, [150, 0, 80, 0]),
    tab: {...skin("tab", 60, 60), on: art("tab-on.png", 60, 60, 2)},
    slot: skin("slot", 820, 196, [76, 76, 76, 76]),
    frame: art("frame.png", 120, 120, 2, [36, 36, 36, 36], false),
    frameHover: art("frame-hover.png", 120, 120, 2, [36, 36, 36, 36], false),
    rail: art("slider-rail.png", 560, 28, 2),
    fill: art("slider-fill.png", 560, 28, 2),
    knob: art("slider-knob.png", 44, 44, 2),
    radioOff: art("radio-off.png", 40, 40, 2),
    radioOn: art("radio-on.png", 40, 40, 2),
    wait: art("wait.png", 32, 32, 2),
    icon,
  },
};

const nocturne: Style = {
  id: "nocturne",
  skin: "Nocturne",
  font: serifFont,
  dark: true,
  ink: "#EEE7D7FF",
  muted: "#A9A293FF",
  accent: "#C9A45CFF",
  onAccent: "#0B0F1CFF",
  plateText: "#EAD39EFF",
  nameOutline: [2, "#05070FFF"],
  buttonText: "#E6D7B4FF",
  buttonHover: "#FFF4D6FF",
  halo: "#05070FE6",
  field: {backgroundColor: "#0B0F1CF2", borderColor: "#7E6838FF", textColor: "#EEE7D7FF", focusColor: "#C9A45CFF"},
  dim: "#03050BA6",
  art: {
    backdrop: art("title.jpg", 1920, 1080, 1),
    page: art("paper.jpg", 1920, 1080, 1),
    window: art("window.png", 1560, 276, 2, [270, 250, 270, 250]),
    panel: art("panel.png", 760, 400, 2, [250, 240, 250, 240]),
    sheet: art("sheet.png", 1480, 940, 1, [180, 180, 180, 180]),
    plate: art("plate.png", 320, 64, 2, [96, 0, 96, 0]),
    choice: skin("choice", 1000, 80, [110, 0, 110, 0]),
    button: skin("button", 220, 64, [44, 44, 44, 44]),
    primary: skin("button-primary", 220, 64, [44, 44, 44, 44]),
    menu: {normal: art("blank.png", 2, 2, 1), hover: art("menu-hover.png", 440, 68, 2, [130, 0, 130, 0])},
    tab: {...skin("tab", 60, 60), on: art("tab-on.png", 60, 60, 2)},
    slot: skin("slot", 820, 196, [56, 56, 56, 56]),
    frame: art("frame.png", 120, 120, 2, [30, 30, 30, 30], false),
    frameHover: art("frame-hover.png", 120, 120, 2, [30, 30, 30, 30], false),
    rail: art("slider-rail.png", 560, 28, 2),
    fill: art("slider-fill.png", 560, 28, 2),
    knob: art("slider-knob.png", 40, 40, 2),
    radioOff: art("radio-off.png", 40, 40, 2),
    radioOn: art("radio-on.png", 40, 40, 2),
    wait: art("wait.png", 32, 32, 2),
    icon,
  },
};

export const styles: Record<StyleId, Style> = {washi, pastel, nocturne};

/** A text in each interface language (the shape of `Localized` in lib/i18n). */
interface Text4 {
  zh: string;
  en: string;
  ja: string;
  zhCN: string;
}

/** Names and blurbs, for the library and the new-project picker. A blurb has no closing full stop (the library's sets append to it). */
export const styleInfo: Record<StyleId, {name: Text4; blurb: Text4; swatch: string}> = {
  washi: {
    name: {zh: "和箋", en: "Washi", ja: "和箋", zhCN: "和笺"},
    blurb: {
      zh: "和紙、墨筆與朱印，明朝體；適合時代劇、和風奇譚與靜謐的戀愛故事",
      en: "Washi paper, ink brushwork and a vermilion seal in serif type; for period drama, folklore and quiet romance",
      ja: "和紙と墨筆、朱印に明朝体。時代劇、和風奇譚、静かな恋愛ものにおすすめ",
      zhCN: "和纸、墨笔与朱印，宋体；适合时代剧、和风奇谭与静谧的恋爱故事",
    },
    swatch: "linear-gradient(135deg,#F3ECDC 0 60%,#BC3B26 60%)",
  },
  pastel: {
    name: {zh: "放課後", en: "After School", ja: "放課後", zhCN: "放学后"},
    blurb: {
      zh: "白色縫線卡片、櫻粉與天藍、圓形圖示；適合校園日常、喜劇與戀愛",
      en: "White stitched cards, sakura pink and sky blue, round icons; for school life, comedy and romance",
      ja: "ステッチ入りの白いカード、桜色と空色、丸いアイコン。学園もの、コメディ、恋愛ものにおすすめ",
      zhCN: "白色缝线卡片、樱花粉与天蓝、圆形图标；适合校园日常、喜剧与恋爱",
    },
    swatch: "linear-gradient(135deg,#FDE4EB 0 50%,#8DCDF0 50%)",
  },
  nocturne: {
    name: {zh: "夜想", en: "Nocturne", ja: "夜想", zhCN: "夜想"},
    blurb: {
      zh: "午夜藍、古金色卷草紋與菱形，明朝體；適合懸疑、哥德與群像劇",
      en: "Midnight navy, antique gold filigree and diamonds in serif type; for mystery, gothic and suspense",
      ja: "ミッドナイトブルーに金の唐草模様とダイヤ柄、明朝体。ミステリー、ゴシック、群像劇におすすめ",
      zhCN: "午夜蓝、古金色卷草纹与菱形，宋体；适合悬疑、哥特与群像剧",
    },
    swatch: "linear-gradient(135deg,#18213F 0 60%,#C9A45C 60%)",
  },
};
