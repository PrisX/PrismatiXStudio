import {create} from "zustand";
import {fs} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {isExcludedRel, relativeTo} from "./library";
import {extractCodeLiterals, extractStoryRefs, parsePortrait, type PortraitInfo, type StoryRef} from "./references";

// The project-wide usage scan: every Story file's media references, every
// layered portrait's layers and every UI file's path literals. Results are
// cached per file (by its text when open in an editor, else by mtime and
// size), so a rescan after an edit reads and parses only what changed.

interface Cached<T> {
  key: string;
  value: T;
}

interface ScanState {
  root: string | null;
  status: "idle" | "scanning" | "ready";
  progress: {done: number; total: number};
  /** Bumped whenever results change. */
  version: number;
  stories: Map<string, Cached<StoryRef[]>>;
  portraits: Map<string, Cached<PortraitInfo | null>>;
  literals: Map<string, Cached<string[]>>;
  scan(): Promise<void>;
  reset(): void;
}

let worker: Worker | null = null;
let workerFailed = false;
let requestId = 0;
const pending = new Map<number, (results: {file: string; refs: StoryRef[]}[]) => void>();

function parseInWorker(items: {file: string; text: string}[]): Promise<{file: string; refs: StoryRef[]}[]> {
  if (!workerFailed && !worker) {
    try {
      worker = new Worker(new URL("./scan.worker.ts", import.meta.url), {type: "module"});
      worker.onmessage = (event: MessageEvent<{id: number; results: {file: string; refs: StoryRef[]}[]}>) => {
        pending.get(event.data.id)?.(event.data.results);
        pending.delete(event.data.id);
      };
      worker.onerror = () => {
        workerFailed = true;
        worker?.terminate();
        worker = null;
        // Finish whatever was waiting on the main thread.
        for (const [id, resolve] of pending) {
          resolve([]);
          pending.delete(id);
        }
      };
    } catch {
      workerFailed = true;
    }
  }
  if (!worker) return Promise.resolve(items.map((item) => ({file: item.file, refs: extractStoryRefs(item.file, item.text)})));
  const id = ++requestId;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    worker!.postMessage({id, items});
  });
}

const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

let running: Promise<void> | null = null;
let again = false;

export const useAssetScan = create<ScanState>((set, get) => ({
  root: null,
  status: "idle",
  progress: {done: 0, total: 0},
  version: 0,
  stories: new Map(),
  portraits: new Map(),
  literals: new Map(),

  reset() {
    set({root: null, status: "idle", progress: {done: 0, total: 0}, stories: new Map(), portraits: new Map(), literals: new Map(), version: get().version + 1});
  },

  async scan() {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await scanOnce(set, get);
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  },
}));

async function scanOnce(set: (partial: Partial<ScanState>) => void, get: () => ScanState) {
  const project = useProject.getState();
  const root = project.root;
  if (!root) return;
  if (get().root !== root) set({root, stories: new Map(), portraits: new Map(), literals: new Map()});
  const documents = project.documents;
  const files = project.files.filter((file) => file.kind === "file" && !isExcludedRel(relativeTo(root, file.path)));
  const keyOf = (path: string, size: number, mtime: number) => {
    const document = documents[path];
    return document ? `doc:${document.text.length}:${hashText(document.text)}` : `disk:${mtime}:${size}`;
  };

  const storyFiles = files.filter((file) => file.path.endsWith(".pxstory"));
  const portraitFiles = files.filter((file) => file.path.endsWith(".pxportrait"));
  const codeFiles = files.filter((file) => /\.(tsx|ts|jsx|js|pxui)$/u.test(file.path) && /^(Content|Extensions|UI)\//u.test(relativeTo(root, file.path)));

  const stories = new Map(get().stories);
  const portraits = new Map(get().portraits);
  const literals = new Map(get().literals);
  const staleStories = storyFiles.filter((file) => stories.get(file.path)?.key !== keyOf(file.path, file.size, file.mtime));
  const stalePortraits = portraitFiles.filter((file) => portraits.get(relativeTo(root, file.path))?.key !== keyOf(file.path, file.size, file.mtime));
  const staleCode = codeFiles.filter((file) => literals.get(file.path)?.key !== keyOf(file.path, file.size, file.mtime));

  // Forget files that no longer exist.
  const present = new Set(files.map((file) => file.path));
  let removed = false;
  for (const path of stories.keys()) if (!present.has(path)) removed = stories.delete(path) || removed;
  for (const path of literals.keys()) if (!present.has(path)) removed = literals.delete(path) || removed;
  for (const rel of portraits.keys()) if (!present.has(`${root}/${rel}`)) removed = portraits.delete(rel) || removed;

  const total = staleStories.length + stalePortraits.length + staleCode.length;
  if (total === 0) {
    if (removed || get().status !== "ready") set({stories, portraits, literals, status: "ready", version: get().version + 1});
    return;
  }
  set({status: "scanning", progress: {done: 0, total}});
  let done = 0;

  const readTexts = async (list: typeof files, chunk: number, onText: (path: string, text: string | null, key: string) => void | Promise<void>) => {
    for (let index = 0; index < list.length; index += chunk) {
      if (useProject.getState().root !== root) return;
      const slice = list.slice(index, index + chunk);
      const fromDisk = slice.filter((file) => documents[file.path] === undefined).map((file) => file.path);
      const texts = fromDisk.length > 0 ? await fs.readMany(fromDisk).catch(() => ({} as Record<string, string | null>)) : {};
      for (const file of slice) {
        const text = documents[file.path]?.text ?? texts[file.path] ?? null;
        await onText(file.path, text, keyOf(file.path, file.size, file.mtime));
      }
      done += slice.length;
      set({progress: {done, total}});
      await yieldToUi();
    }
  };

  // Stories go to the worker in batches (keeps memory flat for 20+ MB of Story).
  for (let index = 0; index < staleStories.length; index += 24) {
    if (useProject.getState().root !== root) return;
    const slice = staleStories.slice(index, index + 24);
    const fromDisk = slice.filter((file) => documents[file.path] === undefined).map((file) => file.path);
    const texts = fromDisk.length > 0 ? await fs.readMany(fromDisk).catch(() => ({} as Record<string, string | null>)) : {};
    const items = slice.flatMap((file) => {
      const text = documents[file.path]?.text ?? texts[file.path];
      return text == null ? [] : [{file: file.path, text}];
    });
    const results = await parseInWorker(items);
    for (const file of slice) {
      const result = results.find((item) => item.file === file.path);
      stories.set(file.path, {key: keyOf(file.path, file.size, file.mtime), value: result?.refs ?? []});
    }
    done += slice.length;
    set({progress: {done, total}});
  }

  await readTexts(stalePortraits, 400, (path, text, key) => {
    portraits.set(relativeTo(root, path), {key, value: text === null ? null : parsePortrait(text)});
  });
  await readTexts(staleCode, 40, (path, text, key) => {
    literals.set(path, {key, value: text === null ? [] : extractCodeLiterals(text)});
  });

  if (useProject.getState().root !== root) return;
  set({stories, portraits, literals, status: "ready", progress: {done: total, total}, version: get().version + 1});
}

function hashText(text: string): string {
  // FNV-1a over a sample: cheap identity for an open document's text.
  let hash = 0x811c9dc5;
  const step = Math.max(1, Math.floor(text.length / 4096));
  for (let index = 0; index < text.length; index += step) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** All Story references from the last scan. */
export function collectRefs(state: Pick<ScanState, "stories">): StoryRef[] {
  const all: StoryRef[] = [];
  for (const entry of state.stories.values()) for (const ref of entry.value) all.push(ref);
  return all;
}

export function collectPortraits(state: Pick<ScanState, "portraits">): Map<string, PortraitInfo> {
  const map = new Map<string, PortraitInfo>();
  for (const [rel, entry] of state.portraits) if (entry.value) map.set(rel, entry.value);
  return map;
}

export function collectLiterals(state: Pick<ScanState, "literals">): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const [file, entry] of state.literals) if (entry.value.length > 0) map.set(file, entry.value);
  return map;
}
