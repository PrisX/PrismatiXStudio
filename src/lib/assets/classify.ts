import type {AssetCategory} from "@/lib/story/catalog";

// The way authors think about their media: backgrounds, sprites, music,
// sound, voice... A file's library category comes from where Story looks for
// it (storyAssets roots), who uses it (a character's expressions), the
// folders and names it was given, and finally its file type. Importing uses
// the same rules plus what the file itself says (size, transparency, length).

export type LibraryCategory = "bg" | "sprite" | "bgm" | "se" | "voice" | "ambience" | "video" | "rule" | "ui" | "font" | "other";

export const libraryCategories: LibraryCategory[] = ["bg", "sprite", "bgm", "se", "voice", "ambience", "video", "rule", "ui", "font", "other"];

/** Library categories that Story names with short names. */
export const storyCategories: AssetCategory[] = ["bg", "rule", "sprite", "voice", "bgm", "se", "ambience", "video"];

export function isStoryCategory(value: string): value is AssetCategory {
  return (storyCategories as string[]).includes(value);
}

export type MediaKind = "image" | "audio" | "video" | "font" | "portrait" | "other";

const mediaByExtension: Record<string, MediaKind> = {
  ".png": "image", ".jpg": "image", ".jpeg": "image", ".webp": "image", ".gif": "image", ".bmp": "image", ".avif": "image", ".svg": "image",
  ".ogg": "audio", ".opus": "audio", ".wav": "audio", ".mp3": "audio", ".flac": "audio", ".m4a": "audio",
  ".mp4": "video", ".webm": "video", ".mkv": "video", ".mov": "video", ".wmv": "video", ".avi": "video", ".mpg": "video", ".mpeg": "video",
  ".ttf": "font", ".otf": "font", ".woff": "font", ".woff2": "font", ".ttc": "font",
  ".pxportrait": "portrait",
};

export function extensionOf(name: string): string {
  const match = /\.[^./]+$/u.exec(name);
  return match ? match[0].toLowerCase() : "";
}

export function mediaKind(name: string): MediaKind {
  return mediaByExtension[extensionOf(name)] ?? "other";
}

/** Which categories a media kind can belong to. */
export function categoriesForKind(kind: MediaKind): LibraryCategory[] {
  switch (kind) {
    case "image": return ["bg", "sprite", "rule", "ui", "other"];
    case "portrait": return ["sprite"];
    case "audio": return ["bgm", "se", "voice", "ambience", "other"];
    case "video": return ["video", "other"];
    case "font": return ["font", "other"];
    default: return ["other"];
  }
}

/** The default folder for each category in a new project. */
export const defaultFolders: Record<LibraryCategory, string> = {
  bg: "Assets/Backgrounds",
  sprite: "Assets/Sprites",
  bgm: "Assets/Music",
  se: "Assets/Sound",
  voice: "Assets/Voice",
  ambience: "Assets/Ambience",
  video: "Assets/Video",
  rule: "Assets/Rules",
  ui: "Assets/UI",
  font: "Assets/Fonts",
  other: "Assets/Other",
};

/**
 * The manifest catalog `kind` that matches a category. The SDK treats `kind`
 * as free text except for character expressions, which accept cataloged
 * images of kind `character`, `cg` or `uiImage`; UI images use `uiImage`.
 */
export const catalogKinds: Record<LibraryCategory, string> = {
  bg: "background", sprite: "sprite", bgm: "bgm", se: "se", voice: "voice", ambience: "ambience",
  video: "video", rule: "rule", ui: "uiImage", font: "font", other: "other",
};

const categoryByCatalogKind: Record<string, LibraryCategory> = {
  background: "bg", bg: "bg", cg: "bg", still: "bg", event: "bg",
  character: "sprite", sprite: "sprite", portrait: "sprite",
  ui: "ui", uiimage: "ui", "ui-image": "ui", gui: "ui",
  rule: "rule", mask: "rule",
  bgm: "bgm", music: "bgm",
  se: "se", sfx: "se", sound: "se", soundeffect: "se",
  voice: "voice", ambience: "ambience", video: "video", movie: "video", font: "font",
};

/** The category a catalog `kind` names, when it names one (`license` does not). */
export function categoryForCatalogKind(kind: unknown): LibraryCategory | undefined {
  return typeof kind === "string" ? categoryByCatalogKind[kind.toLowerCase()] : undefined;
}

// Folder and file-name words. Folder names are matched as whole names;
// file names by prefix. Both are lower-cased first.
const folderWords: [LibraryCategory, string[]][] = [
  ["bg", ["bg", "bgs", "back", "background", "backgrounds", "背景", "haikei", "cg", "cgs", "ev", "event", "events", "evcg", "still", "stills", "スチル", "イベント", "scene", "scenery"]],
  ["sprite", ["fg", "sprite", "sprites", "chara", "charas", "character", "characters", "char", "chars", "tachie", "立ち絵", "立绘", "立繪", "portrait", "portraits", "stand", "standing", "body", "face", "faces", "expression", "expressions", "表情", "角色", "キャラ"]],
  ["rule", ["rule", "rules", "ルール", "mask", "masks", "transition", "transitions", "トランジション", "轉場", "转场", "wipe", "wipes"]],
  ["ui", ["ui", "gui", "system", "button", "buttons", "menu", "menus", "icon", "icons", "window", "windows", "mw", "title", "conf", "config", "save", "load", "hud", "介面", "界面", "システム", "frame", "frames", "cursor"]],
  ["bgm", ["bgm", "bgms", "music", "musics", "ost", "song", "songs", "track", "tracks", "音樂", "音乐", "音楽", "曲"]],
  ["voice", ["voice", "voices", "vo", "vox", "cv", "語音", "语音", "ボイス", "音声", "台詞", "セリフ"]],
  ["ambience", ["amb", "ambience", "ambient", "ambiences", "env", "environment", "環境音", "环境音", "atmos", "atmosphere"]],
  ["se", ["se", "sfx", "sound", "sounds", "effect", "effects", "sysse", "効果音", "效果音", "音效", "soundeffects", "sound effects"]],
  ["video", ["movie", "movies", "video", "videos", "mov", "ムービー", "影片", "视频", "動画", "opening", "op", "ed"]],
  ["font", ["font", "fonts", "字型", "字体", "フォント"]],
  ["other", ["other", "others", "misc", "其他", "その他"]],
];

const namePrefixes: [LibraryCategory, RegExp][] = [
  ["bg", /^(bg|cg|ev|back|haikei)[-_\d]/u],
  ["sprite", /^(fg|ch|chara|st|sprite|tachie|face)[-_]/u],
  ["rule", /^(rule|mask|wipe|tr)[-_\d]/u],
  ["ui", /^(ui|btn|button|icon|menu|sys|mw|cursor|frame)[-_\d]/u],
  ["bgm", /^(bgm|music|ost|track)[-_\d]/u],
  ["voice", /^(v|vo|voice|vox|cv)[-_\d]/u],
  ["ambience", /^(amb|env|ambience)[-_\d]/u],
  ["se", /^(se|sfx|snd)[-_\d]/u],
];

const ambienceWords = /(rain|wind|crowd|forest|bird|cicada|wave|river|street|night-?ambience|雨|風|蝉|蟬|波|街)/u;

export interface Classification {
  category: LibraryCategory;
  /** Message key describing why, with values. */
  reason: ClassificationReason;
}

export type ClassificationReason =
  | {kind: "folder"; folder: string}
  | {kind: "name"; prefix: string}
  | {kind: "owner"; alias: string}
  | {kind: "voicePrefix"; prefix: string}
  | {kind: "wide"; width: number; height: number}
  | {kind: "tall"; width: number; height: number}
  | {kind: "small"; width: number; height: number}
  | {kind: "grayscale"}
  | {kind: "long"; seconds: number}
  | {kind: "short"; seconds: number}
  | {kind: "ambient"; word: string}
  | {kind: "numbered"}
  | {kind: "sibling"; count: number}
  | {kind: "type"};

export interface ClassifyInput {
  /** File name with extension. */
  name: string;
  /** Folder names from outermost to innermost (not including the file). */
  folders: string[];
  width?: number;
  height?: number;
  alpha?: boolean;
  /** Seconds. */
  duration?: number;
}

export interface ClassifyContext {
  /** Project resolution, for "fills the screen" checks. */
  resolution?: {width: number; height: number};
  /** Character aliases: `hikari_001.ogg` or a `hikari/` folder is voice. */
  aliases?: string[];
  /** player.voiceProfiles.fallbackByFilePrefix keys and profile ids. */
  voicePrefixes?: string[];
}

/** The innermost folder that names a category the file can belong to. */
export function folderCategory(folders: readonly string[], allowed: readonly LibraryCategory[]): {category: LibraryCategory; folder: string} | undefined {
  for (let index = folders.length - 1; index >= 0; index -= 1) {
    const folder = folders[index]!;
    const lowered = folder.toLowerCase();
    for (const [category, words] of folderWords) {
      if (!allowed.includes(category)) continue;
      if (words.includes(lowered)) return {category, folder};
    }
  }
  return undefined;
}

/** The index of the innermost folder that names a category, or -1. */
export function categoryFolderIndex(folders: readonly string[], kind: MediaKind): number {
  const allowed = categoriesForKind(kind);
  for (let index = folders.length - 1; index >= 0; index -= 1) {
    const lowered = folders[index]!.toLowerCase();
    if (folderWords.some(([category, words]) => allowed.includes(category) && words.includes(lowered))) return index;
  }
  return -1;
}

function stemOf(name: string) {
  return name.replace(/\.[^.]+$/u, "");
}

/** Decides a category for a file being imported (or found in the project). */
export function classify(input: ClassifyInput, context: ClassifyContext = {}): Classification {
  const kind = mediaKind(input.name);
  if (kind === "font" || kind === "video") {
    // Only an "Other" folder says more than the file type.
    const other = folderCategory(input.folders, ["other"]);
    if (other) return {category: "other", reason: {kind: "folder", folder: other.folder}};
    return {category: kind, reason: {kind: "type"}};
  }
  if (kind === "portrait") return {category: "sprite", reason: {kind: "type"}};
  if (kind === "other") return {category: "other", reason: {kind: "type"}};
  const allowed = categoriesForKind(kind);
  const byFolder = folderCategory(input.folders, allowed);
  if (byFolder) return {category: byFolder.category, reason: {kind: "folder", folder: byFolder.folder}};
  const stem = stemOf(input.name).toLowerCase();
  for (const [category, pattern] of namePrefixes) {
    if (!allowed.includes(category)) continue;
    const match = pattern.exec(stem);
    if (match) return {category, reason: {kind: "name", prefix: match[1]!}};
  }

  if (kind === "audio") {
    const aliases = (context.aliases ?? []).map((alias) => alias.toLowerCase());
    const folder = input.folders.at(-1)?.toLowerCase();
    if (folder && aliases.includes(folder)) return {category: "voice", reason: {kind: "owner", alias: folder}};
    for (const prefix of [...(context.voicePrefixes ?? []), ...aliases]) {
      const lowered = prefix.toLowerCase();
      if (lowered && (stem.startsWith(`${lowered}_`) || stem.startsWith(`${lowered}-`) || stem.startsWith(lowered) && /\d{3,}$/u.test(stem)))
        return {category: "voice", reason: {kind: "voicePrefix", prefix}};
    }
    // Line recordings are numbered in long runs: kei_000123, v0042_031.
    if (/[_-]\d{4,}$/u.test(stem) && (input.duration === undefined || input.duration < 30)) return {category: "voice", reason: {kind: "numbered"}};
    const ambient = ambienceWords.exec(stem);
    if (ambient && (input.duration === undefined || input.duration >= 8)) return {category: "ambience", reason: {kind: "ambient", word: ambient[1]!}};
    if (input.duration !== undefined) {
      if (input.duration >= 40) return {category: "bgm", reason: {kind: "long", seconds: input.duration}};
      return {category: "se", reason: {kind: "short", seconds: input.duration}};
    }
    return {category: "se", reason: {kind: "type"}};
  }

  // Images: decide by shape.
  const {width, height} = input;
  if (width && height) {
    const screen = context.resolution ?? {width: 1920, height: 1080};
    const aspect = width / height;
    const screenAspect = screen.width / screen.height;
    const large = width >= screen.width * 0.6 || height >= screen.height * 0.6;
    if (large && Math.abs(aspect - screenAspect) < 0.12 && !input.alpha) return {category: "bg", reason: {kind: "wide", width, height}};
    if (input.alpha && height > width * 1.15 && height >= screen.height * 0.35) return {category: "sprite", reason: {kind: "tall", width, height}};
    if (large && aspect >= 1 && !input.alpha) return {category: "bg", reason: {kind: "wide", width, height}};
    if (width <= 640 && height <= 640) return {category: "ui", reason: {kind: "small", width, height}};
    if (large) return {category: input.alpha ? "ui" : "bg", reason: {kind: input.alpha ? "small" : "wide", width, height}};
    return {category: "ui", reason: {kind: "small", width, height}};
  }
  return {category: "bg", reason: {kind: "type"}};
}

const weakReasons = new Set<ClassificationReason["kind"]>(["small", "short", "long", "wide", "type", "grayscale"]);

/**
 * Files in one folder usually belong together: when most files of a kind in
 * a folder were sorted by a strong clue (a folder name, a tall transparent
 * body, numbered voice lines), the weakly sorted rest follow them.
 */
export function harmonize<T extends {folders: string[]; name: string; auto: Classification}>(items: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = `${item.folders.join("/")} ${mediaKind(item.name)}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const changed = new Map<T, Classification>();
  for (const group of groups.values()) {
    const strong = group.filter((item) => !weakReasons.has(item.auto.reason.kind));
    if (strong.length === 0) continue;
    const votes = new Map<LibraryCategory, number>();
    for (const item of strong) votes.set(item.auto.category, (votes.get(item.auto.category) ?? 0) + 1);
    const [winner, count] = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]!;
    if (count < Math.max(1, strong.length * 0.6)) continue;
    for (const item of group) {
      if (weakReasons.has(item.auto.reason.kind) && item.auto.category !== winner && categoriesForKind(mediaKind(item.name)).includes(winner))
        changed.set(item, {category: winner, reason: {kind: "sibling", count}});
    }
  }
  return changed.size === 0 ? items : items.map((item) => (changed.has(item) ? {...item, auto: changed.get(item)!} : item));
}

/** File names as the project likes them: lower-case ASCII, `-` for spaces, CJK kept. */
export function normalizeFileName(name: string): string {
  const extension = extensionOf(name);
  let stem = name.slice(0, name.length - extension.length);
  stem = stem
    .normalize("NFC")
    .replace(/[A-Z]/gu, (letter) => letter.toLowerCase())
    .replace(/[\s　]+/gu, "-")
    .replace(/[<>:"/\\|?*#%&{}$!'`@+=,;[\]()]/gu, "-")
    .replace(/-{2,}/gu, "-")
    .replace(/^[-.]+|[-.]+$/gu, "");
  return `${stem || "file"}${extension}`;
}
