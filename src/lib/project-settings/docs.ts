import {Marked, type Token, type Tokens} from "marked";
import DOMPurify from "dompurify";
import {call, fileUrl, fs} from "@/lib/host/bridge";
import {basename, dirname, join} from "@/lib/project/store";

// The in-app documentation reader: engine docs (README, docs/*.md, the
// runtime SDK README) and the project's own README/docs, rendered with marked
// and sanitised with DOMPurify. Headings get GitHub-style ids so the docs'
// own `file.md#section` links work inside the reader.

export interface DocEntry {
  /** Absolute path. */
  path: string;
  title: string;
  group: "engine" | "project";
  editable: boolean;
}

export interface TocEntry {
  id: string;
  text: string;
  depth: number;
  /** 0-based source line of the heading. */
  line: number;
}

function plainText(tokens: readonly Token[] | undefined, fallback: string): string {
  if (!tokens) return fallback;
  return tokens.map((token) => {
    if ("tokens" in token && Array.isArray(token.tokens) && token.type !== "codespan") return plainText(token.tokens, "text" in token ? String(token.text) : "");
    if ("text" in token) return String(token.text);
    return token.raw;
  }).join("");
}

export function slugify(text: string): string {
  return text.trim().toLowerCase().replace(/<[^>]+>/gu, "").replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/gu, "-");
}

function slugger() {
  const seen = new Map<string, number>();
  return (text: string) => {
    const base = slugify(text);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };
}

/** Headings (levels 1-3) with their ids and source lines. */
export function tableOfContents(source: string): TocEntry[] {
  const marked = new Marked();
  const tokens = marked.lexer(source);
  const slug = slugger();
  const entries: TocEntry[] = [];
  let offset = 0;
  for (const token of tokens) {
    if (token.type === "heading") {
      const heading = token as Tokens.Heading;
      const text = plainText(heading.tokens, heading.text);
      const id = slug(text);
      if (heading.depth <= 3) entries.push({id, text, depth: heading.depth, line: source.slice(0, offset).split("\n").length - 1});
    }
    offset += token.raw.length;
  }
  return entries;
}

const externalLink = /^[a-z][a-z0-9+.-]*:/iu;

/** Markdown to sanitised HTML; relative images inside the document's root (see docRoot) are served from disk. */
export function renderMarkdown(source: string, documentPath: string, roots: readonly (string | null | undefined)[] = []): string {
  const slug = slugger();
  const folder = dirname(documentPath);
  const root = docRoot(documentPath, roots);
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading(this: {parser: {parseInline(tokens: Token[]): string}}, token: Tokens.Heading) {
        const id = slug(plainText(token.tokens, token.text));
        return `<h${token.depth} id="${id}"><a class="px-anchor" href="#${id}" aria-hidden="true">#</a>${this.parser.parseInline(token.tokens)}</h${token.depth}>\n`;
      },
      code(token: Tokens.Code) {
        const lang = (token.lang ?? "").split(/\s/u)[0] ?? "";
        const escaped = token.text.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
        return `<pre data-lang="${lang.replace(/[^\w-]/gu, "")}"><code>${escaped}</code></pre>\n`;
      },
    },
    walkTokens(token) {
      if (token.type === "image") {
        const image = token as Tokens.Image;
        if (!externalLink.test(image.href) && !image.href.startsWith("data:")) {
          const file = resolveDocPath(folder, image.href.split("#")[0]!, root);
          image.href = file === null ? "" : fileUrl(file);
        }
      }
    },
  });
  const html = marked.parse(source, {async: false}) as string;
  return DOMPurify.sanitize(html, {ADD_ATTR: ["data-lang", "target"]});
}

function isWithin(path: string, root: string): boolean {
  const base = root.replace(/\/+$/u, "");
  // Drive-letter paths are Windows paths, where case does not matter.
  const fold = (value: string) => (/^[A-Za-z]:\//u.test(base) ? value.toLowerCase() : value);
  return fold(path) === fold(base) || fold(path).startsWith(`${fold(base)}/`);
}

/**
 * The folder a document's links must stay in: the longest of `roots` (the
 * project, the engine) holding it, else the document's own folder.
 */
export function docRoot(documentPath: string, roots: readonly (string | null | undefined)[]): string {
  const holding = roots.filter((root): root is string => !!root && isWithin(documentPath, root));
  return holding.sort((a, b) => b.length - a.length)[0] ?? dirname(documentPath);
}

/**
 * Resolves `../a/b.md` against a folder, POSIX style. Null for a path that
 * would leave `root`, is absolute (`/x`, `C:/x`, `\\server\x`) or names an
 * alternate data stream (`a.md:x`): a document must not reach other files.
 */
export function resolveDocPath(folder: string, relativePath: string, root: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(relativePath).replaceAll("\\", "/");
  } catch {
    return null;
  }
  if (decoded.startsWith("/") || /^[A-Za-z]:/u.test(decoded) || decoded.includes("\0")) return null;
  const parts = folder.split("/");
  for (const part of decoded.split("/")) {
    if (part === "" || part === ".") continue;
    if (part.includes(":")) return null;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  const resolved = parts.join("/");
  return isWithin(resolved, root) ? resolved : null;
}

/**
 * Whether a linked file is really inside `root` on disk: the textual check
 * above cannot see a symbolic link or junction inside the project that leads
 * elsewhere, so the bridge compares real paths (methods.ts fs.within). False
 * when it cannot tell.
 */
export async function reallyInside(path: string, root: string): Promise<boolean> {
  try {
    return (await call<{inside: boolean}>("fs.within", {path, root})).inside;
  } catch {
    return false;
  }
}

/**
 * Files a document may open with the system's own program: documents and
 * images, never anything that runs (an .exe, a script, a shortcut, an .html).
 */
const openableFile = /\.(?:md|markdown|txt|pdf|png|jpe?g|gif|webp|avif|bmp)$/iu;

export type LinkTarget =
  | {kind: "anchor"; id: string}
  | {kind: "doc"; path: string; id?: string}
  | {kind: "file"; path: string}
  | {kind: "external"; url: string}
  /** A link the reader does not follow: another scheme, a path outside the root, a file type that is not a document. */
  | {kind: "blocked"; href: string};

/** What a link in `documentPath` points at; `roots` are the folders documents live in (see docRoot). */
export function classifyLink(href: string, documentPath: string, roots: readonly (string | null | undefined)[] = []): LinkTarget {
  if (href.startsWith("#")) {
    try {
      return {kind: "anchor", id: decodeURIComponent(href.slice(1))};
    } catch {
      return {kind: "anchor", id: href.slice(1)};
    }
  }
  if (externalLink.test(href)) return /^https?:\/\//iu.test(href) ? {kind: "external", url: href} : {kind: "blocked", href};
  const [file = "", hash] = href.split("#");
  const path = resolveDocPath(dirname(documentPath), file, docRoot(documentPath, roots));
  if (path === null) return {kind: "blocked", href};
  if (/\.md$/iu.test(path)) {
    let id: string | undefined;
    try {
      id = hash ? decodeURIComponent(hash) : undefined;
    } catch {
      id = hash;
    }
    return {kind: "doc", path, id};
  }
  return openableFile.test(path) ? {kind: "file", path} : {kind: "blocked", href};
}

function titleOf(path: string, text: string | null): string {
  const heading = text ? /^#\s+(.+)$/mu.exec(text)?.[1]?.trim() : undefined;
  return heading ?? basename(path).replace(/\.md$/iu, "");
}

/** Engine documentation in reading order. */
export async function listEngineDocs(engineRoot: string): Promise<DocEntry[]> {
  const docsFolder = join(engineRoot, "docs");
  const order = ["getting-started.md", "authoring.md", "story-reference.md", "ui-reference.md", "shipping.md", "web-export.md"];
  const listed = await fs.list(docsFolder, {recursive: true, depth: 2}).catch(() => []);
  const markdown = listed
    .filter((entry) => entry.kind === "file" && entry.path.endsWith(".md") && !/engine-review/iu.test(entry.name))
    .map((entry) => entry.path)
    .sort((a, b) => {
      const rank = (path: string) => {
        const index = order.indexOf(path.slice(docsFolder.length + 1));
        return index < 0 ? order.length : index;
      };
      return rank(a) - rank(b) || a.localeCompare(b);
    });
  const paths = [join(engineRoot, "README.md"), ...markdown, join(engineRoot, "runtime-sdk", "README.md")];
  const texts = await fs.readMany(paths).catch(() => ({} as Record<string, string | null>));
  return paths
    .filter((path) => texts[path] != null)
    .map((path) => ({
      path,
      title: path.endsWith("runtime-sdk/README.md") ? "Runtime SDK" : titleOf(path, texts[path] ?? null),
      group: "engine" as const,
      editable: false,
    }));
}

/** The project's README and Markdown files under docs/ (or Docs/). */
export function projectDocs(root: string, files: readonly {path: string; kind: string}[]): DocEntry[] {
  const docs = files.filter((file) => {
    if (file.kind !== "file" || !/\.md$/iu.test(file.path)) return false;
    const relativePath = file.path.slice(root.length + 1);
    return !relativePath.includes("/") || /^(docs|Docs|documentation)\//u.test(relativePath);
  });
  return docs
    .sort((a, b) => (/readme\.md$/iu.test(a.path) ? -1 : /readme\.md$/iu.test(b.path) ? 1 : a.path.localeCompare(b.path)))
    .map((file) => ({path: file.path, title: file.path.slice(root.length + 1), group: "project" as const, editable: true}));
}

export interface SearchHit {
  path: string;
  line: number;
  snippet: string;
  /** Id of the heading above the hit, to scroll to. */
  heading?: string;
}

/** Case-insensitive search across documents; a few hits per document. */
export function searchDocs(documents: {path: string; text: string}[], query: string, perDocument = 6): SearchHit[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  const hits: SearchHit[] = [];
  for (const document of documents) {
    const toc = tableOfContents(document.text);
    const lines = document.text.split("\n");
    let count = 0;
    for (let index = 0; index < lines.length && count < perDocument; index += 1) {
      const line = lines[index]!;
      const at = line.toLowerCase().indexOf(needle);
      if (at < 0) continue;
      const start = Math.max(0, at - 40);
      const heading = [...toc].reverse().find((entry) => entry.line <= index);
      hits.push({
        path: document.path,
        line: index,
        snippet: `${start > 0 ? "…" : ""}${line.slice(start, at + needle.length + 60).replace(/[#*`>|]/gu, " ").trim()}`,
        heading: heading?.id,
      });
      count += 1;
    }
  }
  return hits;
}
