// Shapes of the project files the Studio reads. They follow the engine's
// Contracts/*.schema.json; unknown fields are preserved on write.

export interface AssetEntry {
  id?: string;
  name?: string;
  kind?: string;
  source: string;
  [key: string]: unknown;
}

export interface ManifestCharacter {
  alias?: string;
  id?: string;
  displayName?: string;
  source: string;
}

export interface ProjectManifest {
  name?: string;
  id?: string;
  version?: string;
  defaultLocale?: string;
  supportedLocales?: string[];
  resolution?: {width: number; height: number};
  uiEntryPoints?: Record<string, string>;
  /** Controls the project adds to screens' places ("hud.corner"), each a screen of its own (engine UI slots). */
  /** The project's own place screens, and `{slot, extension, off: true}`: what an extension puts in a place, switched off (engine 140898e5). */
  uiSlots?: ({slot: string; screen: string} | {slot: string; extension: string; off: true})[];
  storyAssets?: Partial<Record<string, string[]>>;
  storyMacros?: string[];
  /** .pxperform files: the project's own performances (engine 3072e160). */
  storyPerformances?: string[];
  storyIndex?: string;
  resourceIncludes?: string[];
  assets?: AssetEntry[];
  characters?: ManifestCharacter[];
  extensions?: string[];
  uiComponents?: {id: string; name?: string; source: string}[];
  gameCatalog?: string;
  graphicsTier?: "basic" | "gpu-effects";
  effects?: {id: string; source: string}[];
  settings?: Record<string, unknown>;
  distribution?: Record<string, unknown>;
  /** Warning codes the CLI and SDK stay quiet about (author-only: never in the built game; errors always show). */
  ignoreWarnings?: string[];
  [key: string]: unknown;
}

export interface CharacterExpression {
  id?: string;
  name: string;
  aliases: string[];
  assetPath?: string;
  assetId?: string;
  facePath?: string;
  faceAssetId?: string;
  thumbnailAssetId?: string | null;
  [key: string]: unknown;
}

/** character.schema.json nameStyle: every field optional, each overrides the HUD label's own. */
export interface NameStyle {
  color?: string;
  gradient?: [string, string] | [string, string, "vertical" | "horizontal"];
  outlineColor?: string;
  outlineSize?: number;
  shadow?: {color: string; x?: number; y?: number; blur?: number};
  font?: string;
  bold?: boolean | number;
  italic?: boolean | number;
  plate?: string;
  [key: string]: unknown;
}

export interface CharacterDocument {
  format: "PrismatiXCharacter";
  schemaRevision: 1;
  revision?: number;
  id?: string;
  displayName: string;
  displayNames?: Record<string, string>;
  aliases: string[];
  /** The name's colour before nameStyle; nameStyle.color wins over it. */
  nameColor?: string;
  /** How the HUD draws this character's name, and its own name plate. */
  nameStyle?: NameStyle;
  /** On-stage size every [show] without scale= / y= uses (1 and 0 when absent). */
  stage?: {scale?: number; y?: number;
    /** The point across the picture (0–1, 0.5 when left out) that stands on the stage position. */
    anchor?: number};
  expressions: CharacterExpression[];
  [key: string]: unknown;
}

export interface CharacterInfo {
  /** The alias Story uses (first alias). */
  alias: string;
  displayName: string;
  /** Absolute path of the .pxcharacter file. */
  path: string;
  doc: CharacterDocument | null;
  error?: string;
}

export interface StoryIndexDocument {
  format: "PrismatiXStoryIndex";
  schemaRevision: 1;
  id: string;
  entryScene: string;
  chapters: {id: string; title: string; scenes: string[]}[];
  scenes: {id: string; title?: string; identityNamespace?: string; sources: Record<string, string>; requiredLabels?: string[]}[];
}

export interface SceneInfo {
  id: string;
  title: string;
  chapterId: string | null;
  /** Absolute path of the scene's Story in the default locale. */
  path: string;
  /** Locale -> absolute path. */
  sources: Record<string, string>;
}

export interface GameVariable {
  name: string;
  type: "boolean" | "integer" | "number" | "string";
  default: unknown;
  scope: "session" | "profile";
}
