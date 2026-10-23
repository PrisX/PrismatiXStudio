// File-name globs, resource filters and JSON pointers: the declarative parts
// of a manifest Studio evaluates itself, without running extension code.
//
// No React or app imports, so node can run it in tests.

/** A file-name glob (`*` and `?` only), matched case-insensitively against the name. */
export function globMatcher(pattern: string): (name: string) => boolean {
  const source = [...pattern].map((char) => (char === "*" ? "[^/]*" : char === "?" ? "[^/]" : char.replace(/[.+^${}()|[\]\\]/gu, "\\$&"))).join("");
  const expression = new RegExp(`^${source}$`, "iu");
  return (name) => expression.test(name);
}

export function baseName(path: string): string {
  return path.replaceAll("\\", "/").split("/").pop() ?? path;
}

function extensionOf(name: string): string {
  const match = /\.[^./]+$/u.exec(name);
  return match ? match[0].toLowerCase() : "";
}

// Media types by extension, for `image/*` and exact `type/subtype` filters.
const mediaTypes: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".bmp": "image/bmp",
  ".avif": "image/avif", ".svg": "image/svg+xml", ".ktx2": "image/ktx2",
  ".ogg": "audio/ogg", ".opus": "audio/opus", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".flac": "audio/flac", ".m4a": "audio/mp4",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mkv": "video/x-matroska", ".mov": "video/quicktime", ".wmv": "video/x-ms-wmv",
  ".avi": "video/x-msvideo", ".mpg": "video/mpeg", ".mpeg": "video/mpeg",
  ".ttf": "font/ttf", ".otf": "font/otf", ".woff": "font/woff", ".woff2": "font/woff2", ".ttc": "font/collection",
  ".txt": "text/plain", ".md": "text/markdown", ".csv": "text/csv", ".tsv": "text/tab-separated-values", ".xml": "text/xml",
  ".yaml": "text/yaml", ".yml": "text/yaml", ".ini": "text/plain", ".toml": "text/plain", ".pxstory": "text/plain",
  ".json": "application/json",
};

/** `image/png` for `a.png`; undefined when Studio does not know the type. */
export function mediaTypeOf(name: string): string | undefined {
  return mediaTypes[extensionOf(name)];
}

/** The built-in kind (image, audio, video, font, text) a file is, for inspectors that name one. */
export function builtinKindOf(name: string): "image" | "audio" | "video" | "font" | "text" | undefined {
  if (extensionOf(name) === ".json") return "text";
  const major = mediaTypeOf(name)?.split("/")[0];
  return major === "image" || major === "audio" || major === "video" || major === "font" || major === "text" ? major : undefined;
}

// Resource filters --------------------------------------------------------------------
// `resourceFilter` is a comma-separated list of media kinds (`image/*`, an
// exact `audio/ogg`) and file-name globs (`*.model3.json`). Older manifests
// wrote free text: extensions (`.png .webp`) and words (`audio`, `motion`)
// still work.

type FilterItem =
  | {kind: "type"; major: string; minor: string}
  | {kind: "glob"; match: (name: string) => boolean}
  | {kind: "extension"; extension: string};

const words: [RegExp, FilterItem][] = [
  [/^(?:image|images|picture|cg)$/u, {kind: "type", major: "image", minor: "*"}],
  [/^(?:audio|sound|bgm|se|voice|music)$/u, {kind: "type", major: "audio", minor: "*"}],
  [/^(?:video|movie)$/u, {kind: "type", major: "video", minor: "*"}],
  [/^(?:font|fonts)$/u, {kind: "type", major: "font", minor: "*"}],
  [/^text$/u, {kind: "type", major: "text", minor: "*"}],
  [/^(?:motion|animation)$/u, {kind: "extension", extension: ".pxmotion"}],
];

export function parseResourceFilter(filter: string | undefined): FilterItem[] {
  const items: FilterItem[] = [];
  for (const raw of (filter ?? "").split(/[,;\s]+/u)) {
    const item = raw.trim();
    if (!item) continue;
    const lowered = item.toLowerCase();
    const slash = lowered.indexOf("/");
    if (slash > 0) {
      items.push({kind: "type", major: lowered.slice(0, slash), minor: lowered.slice(slash + 1) || "*"});
    } else if (item.includes("*") || item.includes("?")) {
      items.push({kind: "glob", match: globMatcher(item)});
    } else if (item.startsWith(".")) {
      items.push({kind: "extension", extension: lowered});
    } else {
      const word = words.find(([pattern]) => pattern.test(lowered));
      // An exact file name is a glob without wildcards; unknown words filter nothing.
      if (word) items.push(word[1]);
      else if (lowered.includes(".")) items.push({kind: "glob", match: globMatcher(item)});
    }
  }
  return items;
}

/** Whether the filter names file-name globs (so a plain media picker is not enough). */
export function filterHasGlobs(filter: string | undefined): boolean {
  return parseResourceFilter(filter).some((item) => item.kind === "glob");
}

/** A test for project files: any item of the list may match; an empty filter matches everything. */
export function resourceMatcher(filter: string | undefined): (path: string) => boolean {
  const items = parseResourceFilter(filter);
  if (items.length === 0) return () => true;
  return (path) => {
    const name = baseName(path);
    const lowered = name.toLowerCase();
    return items.some((item) => {
      if (item.kind === "glob") return item.match(name);
      if (item.kind === "extension") return lowered.endsWith(item.extension);
      const type = mediaTypeOf(name);
      if (item.major === "text" && item.minor === "*") return builtinKindOf(name) === "text";
      if (!type) return false;
      const [major, minor] = type.split("/");
      return (item.major === "*" || item.major === major) && (item.minor === "*" || item.minor === minor);
    });
  };
}

// JSON pointers ------------------------------------------------------------------------

/** RFC 6901 evaluation; undefined when the pointer is malformed or names nothing. */
export function evaluatePointer(document: unknown, pointer: string): unknown {
  if (pointer === "") return document;
  if (!pointer.startsWith("/")) return undefined;
  let current: unknown = document;
  for (const raw of pointer.slice(1).split("/")) {
    if (/~(?![01])/u.test(raw)) return undefined;
    const token = raw.replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(current)) {
      if (!/^(?:0|[1-9][0-9]*)$/u.test(token)) return undefined;
      current = current[Number(token)];
    } else if (current !== null && typeof current === "object") {
      current = Object.prototype.hasOwnProperty.call(current, token) ? (current as Record<string, unknown>)[token] : undefined;
    } else return undefined;
    if (current === undefined) return undefined;
  }
  return current;
}

/** The options a pointer names: object keys, or array items / object values that are strings or numbers. */
export function optionsAt(document: unknown, pointer: string, take: "keys" | "values" = "keys"): string[] {
  const value = evaluatePointer(document, pointer);
  if (value === null || typeof value !== "object") return [];
  if (take === "keys") return Array.isArray(value) ? value.map((_, index) => String(index)) : Object.keys(value);
  const items = Array.isArray(value) ? value : Object.values(value);
  return items.filter((item) => typeof item === "string" || (typeof item === "number" && Number.isFinite(item))).map(String);
}
