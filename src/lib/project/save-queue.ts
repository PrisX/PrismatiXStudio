// The rules behind saving open documents (store.ts), kept free of the store
// and the bridge so they can be tested on their own:
//
// - Saves of one document never overlap: a save asked for while one is
//   running waits and runs once after it, with the newest text, so an older
//   write can never land last.
// - A failed save is retried later, sooner at first.
// - A change on disk is taken in, ignored or reported as a conflict.
// - The file list follows single-file changes without listing the project.

/** One runner per key: `request` starts `run(key)` now, or once more after the run in progress. */
export interface SerialRunner<K> {
  request(key: K): Promise<void>;
  /** True while a run for `key` is in progress. */
  busy(key: K): boolean;
  /** Forgets a pending follow-up for `key` (its document closed). */
  cancel(key: K): void;
}

export function createSerialRunner<K>(run: (key: K) => Promise<void>): SerialRunner<K> {
  const running = new Map<K, Promise<void>>();
  // The one follow-up per key: every request made during a run shares it.
  const again = new Map<K, Promise<void>>();

  const start = (key: K): Promise<void> => {
    const current = (async () => {
      try {
        await run(key);
      } finally {
        running.delete(key);
      }
    })();
    running.set(key, current);
    return current;
  };

  return {
    request(key) {
      const current = running.get(key);
      if (!current) return start(key);
      let next = again.get(key);
      if (!next) {
        next = current.catch(() => undefined).then(() => {
          again.delete(key);
          return start(key);
        });
        again.set(key, next);
      }
      return next;
    },
    busy: (key) => running.has(key),
    cancel(key) {
      again.delete(key);
    },
  };
}

/** Milliseconds before automatic retry number `attempt` (1-based) of a failed save. */
export function retryDelay(attempt: number): number {
  const steps = [1000, 2000, 5000, 10_000, 30_000];
  return steps[Math.min(Math.max(attempt, 1), steps.length) - 1]!;
}

export type ExternalDecision =
  /** The disk has what we already know (our own write coming back). */
  | "ignore"
  /** The disk caught up with the editor: the text is now saved. */
  | "mark-saved"
  /** No unsaved edits: take the disk's text. */
  | "reload"
  /** Unsaved edits and a different text on disk: the author decides. */
  | "conflict";

/**
 * What to do when a document's file changed on disk. `writing` is the text
 * of a save in flight, whose change event can arrive before its reply.
 */
export function decideExternalChange(document: {text: string; saved: string}, disk: string, writing?: string): ExternalDecision {
  if (disk === document.saved || (writing !== undefined && disk === writing)) return "ignore";
  if (disk === document.text) return "mark-saved";
  if (document.text === document.saved) return "reload";
  return "conflict";
}

/** SHA-256 of text as UTF-8, hex; the bridge's fs.write compares it with the file (expectedHash). */
export async function textHash(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The temporary file of an atomic write (bridge/atomic.ts); never a project change. */
export function isTemporaryFile(path: string): boolean {
  const name = path.replaceAll("\\", "/").split("/").pop() ?? "";
  return name.endsWith(".pxtmp") || /\.\d+\.[0-9a-z]+\.tmp$/u.test(name);
}

export interface ListedFile {
  path: string;
  name: string;
  kind: "file" | "directory";
  size: number;
  mtime: number;
}

const ignoredNames = new Set(["node_modules", ".git", ".DS_Store", "Thumbs.db"]);
const skippedAtRoot = new Set(["dist", "out", "release"]);

/**
 * Whether the project listing (bridge fs.list, recursive) includes this
 * path below the root; the same rules, so a patched list matches a fresh one.
 */
export function listedPath(root: string, path: string): boolean {
  if (!path.startsWith(`${root}/`)) return false;
  const parts = path.slice(root.length + 1).split("/");
  if (parts.some((part) => part === "" || ignoredNames.has(part) || isTemporaryFile(part))) return false;
  if (parts.some((part) => part.startsWith(".") && part !== ".prismatix-studio")) return false;
  if (skippedAtRoot.has(parts[0]!) && parts.length > 1) return false;
  if (parts.length === 1 && skippedAtRoot.has(parts[0]!)) return false;
  const studio = parts.indexOf(".prismatix-studio");
  return !(studio >= 0 && parts[studio + 1] === "trash");
}

/** One changed path: its entry now (null when it is gone). */
export interface FileChange<F extends ListedFile = ListedFile> {
  path: string;
  entry: F | null;
}

/**
 * The file list with single-path changes applied, or null when it cannot be
 * patched safely (a new folder, or a file in a folder the list does not
 * have) and the project must be listed again. A removed folder takes its
 * contents with it. Without any difference the same array comes back.
 */
export function patchFileList<F extends ListedFile>(files: readonly F[], root: string, changes: readonly FileChange<F>[]): readonly F[] | null {
  let next: F[] | null = null;
  const list = () => (next ??= [...files]);
  for (const change of changes) {
    if (!listedPath(root, change.path)) continue;
    const current: readonly F[] = next ?? files;
    if (change.entry === null) {
      const prefix = `${change.path}/`;
      if (current.some((file) => file.path === change.path || file.path.startsWith(prefix)))
        next = current.filter((file) => file.path !== change.path && !file.path.startsWith(prefix));
      continue;
    }
    if (change.entry.kind === "directory" && !current.some((file) => file.path === change.path)) return null;
    const parent = change.path.slice(0, change.path.lastIndexOf("/"));
    if (parent !== root && !current.some((file) => file.path === parent && file.kind === "directory")) return null;
    const index = current.findIndex((file) => file.path === change.path);
    if (index < 0) {
      list().push(change.entry);
      continue;
    }
    const old = current[index]!;
    if (old.kind === change.entry.kind && old.size === change.entry.size && old.mtime === change.entry.mtime) continue;
    list()[index] = change.entry;
  }
  return next ?? files;
}
