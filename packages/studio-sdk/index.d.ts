// @prisx/prismatix-studio-sdk: what PrismatiX Studio hands an extension's Studio side.
//
// The Studio side is the `studio.entry` module of a .pxextension manifest
// (schemaRevision 2). Studio runs it in a sandboxed iframe: no network, no
// DOM access outside its own frame, no files outside the project, and only
// the project access its manifest's `studio.permissions` declare.

/**
 * The Studio's interface language. More may be added; an extension with no
 * text for the one it is given shows its English text.
 */
export type StudioLocale = "zh-TW" | "zh-CN" | "ja" | "en";
export type StudioTheme = "light" | "dark";
export type StudioPermission = "project.read" | "project.write";

/** A file or folder in the project; `path` is project-relative with `/` separators. */
export interface ProjectEntry {
  name: string;
  path: string;
  kind: "file" | "directory";
  size: number;
}

/**
 * The open project. Paths are project-relative (`Assets/hero.model3.json`);
 * absolute paths, backslashes and `..` are rejected. A call the manifest has
 * no permission for rejects with an error that names the permission.
 */
export interface StudioProject {
  /** Needs `project.read`. */
  readFile(path: string): Promise<Uint8Array>;
  /** UTF-8 text. Needs `project.read`. */
  readText(path: string): Promise<string>;
  /** The entries of a folder (`""` is the project root). Needs `project.read`. */
  list(dir?: string): Promise<ProjectEntry[]>;
  /**
   * Creates or overwrites a file (and its folders). Needs `project.write`.
   * Refuses hidden files and folders, NativeUserFiles/, node_modules/,
   * package.json, executables and native libraries.
   */
  writeFile(path: string, data: string | Uint8Array | ArrayBuffer): Promise<void>;
}

export interface InspectorContext {
  /** The file being inspected. */
  readonly asset: {readonly path: string; readonly name: string};
  /** Needs `project.read`. */
  readFile(path: string): Promise<Uint8Array>;
  /** Needs `project.read`. */
  readText(path: string): Promise<string>;
  readonly locale: StudioLocale;
  /** Studio's current theme; the frame's `color-scheme` and `data-theme` follow it too. */
  readonly theme: StudioTheme;
  /** Called when Studio's theme changes; returns a function that stops listening. */
  onThemeChange(listener: (theme: StudioTheme) => void): () => void;
}

/** Draws one asset inside the Assets inspector, in a frame Studio sizes. */
export interface Inspector {
  mount(element: HTMLElement, ctx: InspectorContext): void | Promise<void>;
  unmount?(): void | Promise<void>;
}

export interface ParameterOption {
  value: string;
  label?: string;
}

export interface ParameterOptionsContext {
  /**
   * The other arguments of the command or Action being edited, by parameter
   * name: Story arguments as written (strings), button Action arguments as
   * values (a resource or token is its path or text).
   */
  readonly parameters: Readonly<Record<string, unknown>>;
  /** Needs `project.read`. */
  readFile(path: string): Promise<Uint8Array>;
  /** Needs `project.read`. */
  readText(path: string): Promise<string>;
  readonly locale: StudioLocale;
}

/** Options for a parameter whose manifest says `"optionsFrom": {"provider": "<extension id>:<id>"}`. */
export type ParameterOptionsProvider = (ctx: ParameterOptionsContext) =>
  readonly (ParameterOption | string)[] | Promise<readonly (ParameterOption | string)[]>;

/** What the user picked for an importer, readable while it plans. */
export interface ImportSource {
  /** The picked folder's name; "" when files were picked. */
  readonly name: string;
  /** Every file, with paths relative to the picked folder. */
  readonly files: readonly {readonly path: string; readonly size: number}[];
  /** Only the listed files; after the importer returns, reads reject. */
  readFile(path: string): Promise<Uint8Array>;
  readText(path: string): Promise<string>;
}

export interface ImportContext {
  readonly source: ImportSource;
  readonly locale: StudioLocale;
}

/** A line Studio shows with the plan; any `error` blocks the import. */
export interface ImportNote {
  level: "error" | "warning" | "info";
  message: string;
}

/**
 * Which picked files to copy where. Studio shows it, lets the user rename the
 * folder's last part, and copies the files itself once they confirm, so an
 * importer needs no project.write. The folder must not exist yet, and the
 * paths follow writeFile's rules (no NativeUserFiles/, executables, ...).
 */
export interface ImportPlan {
  /** Project-relative folder to create, such as `Assets/Live2D/Haru`. */
  folder: string;
  /** `from`: a picked file's path; `to`: its path inside `folder`. */
  files: readonly {from: string; to: string}[];
  /** A copied file (its `to`) Studio selects in Assets afterwards. */
  open?: string;
  /** How to use what was imported, shown with a Copy button; `{folder}` becomes the final folder. */
  snippet?: string;
  notes?: readonly ImportNote[];
}

/** Plans an import for a `contributes.importers` item. Throw to refuse with a message the user sees. */
export type Importer = (ctx: ImportContext) => ImportPlan | Promise<ImportPlan>;

export interface Disposable {
  dispose(): void;
}

export interface Studio {
  /** The running Studio's version. */
  readonly version: string;
  inspectors: {
    /** `assetType`: one of the manifest's `contributes.assetTypes[].id`, or `image`, `audio`, `video`, `font`, `text`. */
    register(assetType: string, inspector: Inspector): Disposable;
  };
  parameterOptions: {
    /** `id`: a `contributes.parameterOptions[].id` of the manifest (not qualified). */
    register(id: string, provider: ParameterOptionsProvider): Disposable;
  };
  importers: {
    /** `id`: a `contributes.importers[].id` of the manifest (not qualified). */
    register(id: string, importer: Importer): Disposable;
  };
  project: StudioProject;
}

/** What the entry module exports. Errors it throws are shown in Studio's Extensions workspace. */
export type Activate = (studio: Studio) => void | Promise<void>;

/** Types `activate` without a TypeScript annotation; returns it unchanged. */
export declare function defineStudioExtension(activate: Activate): Activate;

/** The permissions a manifest may declare. */
export declare const studioPermissions: readonly StudioPermission[];
