import {toast} from "sonner";
import {create} from "zustand";
import {fs} from "@/lib/host/bridge";
import {isTauri} from "@/lib/host/native";
import {t} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {textHash} from "./save-queue";
import {basename, dirname, onDocumentSaved, useProject} from "./store";

// The recovery journal for unsaved text. Autosave writes edits after 0.7 s;
// when an edit has still not reached the disk a couple of seconds later (the
// save fails, the bridge is down) or the author closes with edits that could
// not be saved, the latest text is kept in a per-project folder under the
// Studio's own local data folder (src-tauri/src/recovery.rs), outside the
// bridge, which may be what is down. The next open of that project offers
// each such file back.
//
// Offering it back never puts old text over newer work: the entry keeps the
// hash of the file as it was when the edits began, and a file that changed
// since is marked so, left out of "Restore all", and restored through the
// compare step. A file that is gone is offered as a copy. An entry leaves the
// journal when its file saves (by any path), and when the author restores,
// copies or discards it; "Later" keeps it.

export interface RecoveryEntry {
  project: string;
  path: string;
  text: string;
  /** Hash of the text the file held when these edits began. */
  baseHash?: string | null;
  at: number;
}

/** How a kept text relates to its file now: unchanged since, changed since, or gone. */
export type RecoveryStatus = "ok" | "changed" | "missing";

export interface Recoverable extends RecoveryEntry {
  status: RecoveryStatus;
  /** The file's text now (absent when it is gone). */
  disk?: string;
}

export interface RecoveryBackend {
  write(project: string, path: string, text: string, baseHash: string | null): Promise<void>;
  remove(project: string, path: string): Promise<void>;
  list(project: string): Promise<RecoveryEntry[]>;
}

/** Unsaved this long, a document's text goes to the journal. */
export const journalAfterMs = 2000;
/** How often the journal looks at the documents. */
export const journalTickMs = 1000;

const tauriBackend: RecoveryBackend = {
  async write(project, path, text, baseHash) {
    const {invoke} = await import("@tauri-apps/api/core");
    await invoke("recovery_write", {project, path, text, baseHash});
  },
  async remove(project, path) {
    const {invoke} = await import("@tauri-apps/api/core");
    await invoke("recovery_remove", {project, path});
  },
  async list(project) {
    const {invoke} = await import("@tauri-apps/api/core");
    return invoke<RecoveryEntry[]>("recovery_list", {project});
  },
};

// A browser session (development) has no data folder of its own: no journal.
let backend: RecoveryBackend | null = isTauri() ? tauriBackend : null;

/** Replaces where the journal is kept (tests). */
export function setRecoveryBackend(next: RecoveryBackend | null) {
  backend = next;
}

/** When each open document first had edits that did not reach the disk. */
const dirtySince = new Map<string, number>();
/** The text last written to the journal, per document (this session). */
const journaled = new Map<string, string>();
/** Paths of the open project the journal holds an entry for (written now, or found at open). */
const kept = new Set<string>();
/** Paths whose text is too large to keep (said once). */
const tooLarge = new Set<string>();

type Documents = ReturnType<typeof useProject.getState>["documents"];

const unsaved = (doc: Documents[string]) => doc.text !== doc.saved || doc.conflict;

async function write(project: string, path: string, doc: Documents[string]) {
  if (!backend || journaled.get(path) === doc.text) return;
  journaled.set(path, doc.text);
  const base = doc.onDisk === false ? null : await textHash(doc.saved).catch(() => null);
  try {
    await backend.write(project, path, doc.text, base);
    kept.add(path);
    tooLarge.delete(path);
  } catch (error) {
    journaled.delete(path);
    // Text over the journal's limit is not kept: say so, once per file.
    if (String((error as Error)?.message ?? error).includes("too-large") && !tooLarge.has(path)) {
      tooLarge.add(path);
      toast.warning(t(appBasics, "recovery.tooLarge", {name: basename(path)}), {id: `recovery-large:${path}`, duration: 10_000});
    }
  }
}

async function forget(project: string, path: string) {
  journaled.delete(path);
  if (!kept.delete(path)) return;
  await backend?.remove(project, path).catch(() => undefined);
}

/** Looks at the open documents once: journals the ones unsaved too long. */
export async function journalTick(now = Date.now()): Promise<void> {
  const {root, documents} = useProject.getState();
  if (!root || !backend) return;
  const work: Promise<unknown>[] = [];
  for (const [path, doc] of Object.entries(documents)) {
    if (!unsaved(doc)) {
      dirtySince.delete(path);
      // Back at the saved text without a save (an undo): nothing is lost any more.
      if (journaled.has(path)) work.push(forget(root, path));
      continue;
    }
    const since = dirtySince.get(path) ?? now;
    dirtySince.set(path, since);
    if (now - since >= journalAfterMs) work.push(write(root, path, doc));
  }
  await Promise.all(work);
}

/** Journals every unsaved document now (closing with edits that could not be saved). */
export async function journalNow(): Promise<void> {
  const {root, documents} = useProject.getState();
  if (!root) return;
  await journalDocuments(root, documents);
}

async function journalDocuments(root: string, documents: Documents) {
  await Promise.all(Object.entries(documents).filter(([, doc]) => unsaved(doc)).map(([path, doc]) => write(root, path, doc)));
}

let running: (() => void) | null = null;

/** Runs the journal for the page's life (App mounts it once); returns how to stop. */
export function startRecoveryJournal(): () => void {
  if (running) return running;
  const timer = setInterval(() => void journalTick(), journalTickMs);
  // A save by any path (autosave, save all, the flush before a close or switch) ends the file's entry.
  const stopSaved = onDocumentSaved((path) => {
    const root = useProject.getState().root;
    if (root) void forget(root, path);
  });
  // A project closed (or replaced) with unsaved edits: they go to the journal before they are gone.
  const stop = useProject.subscribe((state, previous) => {
    if (state.root === previous.root || !previous.root) return;
    void journalDocuments(previous.root, previous.documents);
    dirtySince.clear();
    journaled.clear();
    kept.clear();
  });
  running = () => {
    clearInterval(timer);
    stopSaved();
    stop();
    running = null;
  };
  return running;
}

// Offering it back -------------------------------------------------------------------

export const useRecovery = create<{root: string | null; entries: Recoverable[]}>(() => ({root: null, entries: []}));

/**
 * The journal's texts for `root` that still differ from the disk, each with
 * how its file changed since (entries the disk already holds are removed).
 */
export async function findRecoverable(root: string): Promise<Recoverable[]> {
  if (!backend) return [];
  const entries = await backend.list(root).catch(() => [] as RecoveryEntry[]);
  const found: Recoverable[] = [];
  for (const entry of entries) {
    const disk = await fs.read(entry.path).catch(() => null);
    if (disk === entry.text) {
      await backend.remove(root, entry.path).catch(() => undefined);
      continue;
    }
    if (disk === null) {
      found.push({...entry, status: "missing"});
      continue;
    }
    found.push({...entry, status: (await sameAsBase(disk, entry.baseHash)) ? "ok" : "changed", disk});
  }
  for (const entry of found) kept.add(entry.path);
  return found;
}

/**
 * Whether `text` is what the file held when the kept edits began. Without a
 * recorded base (a file the edits created) or when the hash cannot be made,
 * it counts as changed: only a proven match restores without a comparison.
 */
async function sameAsBase(text: string, baseHash: string | null | undefined): Promise<boolean> {
  if (!baseHash) return false;
  try {
    return (await textHash(text)) === baseHash;
  } catch {
    return false;
  }
}

/** Looks for recoverable text after a project opened. */
export async function checkRecovery(root: string): Promise<void> {
  const entries = await findRecoverable(root);
  if (useProject.getState().root !== root) return;
  useRecovery.setState({root, entries});
}

function drop(path: string) {
  useRecovery.setState((state) => ({entries: state.entries.filter((entry) => entry.path !== path)}));
}

/**
 * Puts the kept text back in the editor. A file unchanged since the edits
 * began is simply saved with it; a file that changed since opens as a
 * conflict (the editor's text against the disk), so the author compares and
 * keeps one, and nothing newer is written over.
 */
export async function restoreEntry(entry: Recoverable): Promise<"restored" | "compare" | "skipped"> {
  const store = useProject.getState();
  if (store.root !== entry.project || entry.status === "missing") return "skipped";
  const loaded = await store.loadText(entry.path).catch(() => null);
  drop(entry.path);
  await backend?.remove(entry.project, entry.path).catch(() => undefined);
  kept.delete(entry.path);
  // What the editor holds now decides, not what was read when the dialog opened: the file may have changed since.
  const current = useProject.getState().documents[entry.path];
  const changed = entry.status === "changed" || loaded === null || !(await sameAsBase(current?.saved ?? loaded, entry.baseHash));
  if (changed) {
    useProject.setState((state) => {
      const doc = state.documents[entry.path];
      if (!doc) return state;
      return {documents: {...state.documents, [entry.path]: {...doc, text: entry.text, conflict: true, disk: doc.saved}}};
    });
    return "compare";
  }
  useProject.getState().setText(entry.path, entry.text, {immediate: true});
  return "restored";
}

/** The path a gone file's text is saved to: next to where it was, "name (recovered).ext", not taken. */
export function copyPath(path: string, taken: (path: string) => boolean): string {
  const folder = dirname(path);
  const name = basename(path);
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let index = 1; ; index += 1) {
    const candidate = `${folder}/${stem} (${index === 1 ? "recovered" : `recovered ${index}`})${ext}`;
    if (!taken(candidate)) return candidate;
  }
}

/** Saves the text of a file that is gone as a copy beside where it was (the old path is not recreated). */
export async function saveCopy(entry: Recoverable): Promise<string> {
  const files = new Set(useProject.getState().files.map((file) => file.path.toLowerCase()));
  const target = copyPath(entry.path, (candidate) => files.has(candidate.toLowerCase()));
  await fs.mkdir(dirname(target));
  await fs.write(target, entry.text);
  await discardEntry(entry);
  void useProject.getState().refreshFiles();
  return target;
}

/** Forgets the kept text of one file. */
export async function discardEntry(entry: RecoveryEntry): Promise<void> {
  drop(entry.path);
  kept.delete(entry.path);
  await backend?.remove(entry.project, entry.path).catch(() => undefined);
}

/** Clears what this module remembers (tests). */
export function resetRecoveryState() {
  dirtySince.clear();
  journaled.clear();
  kept.clear();
  tooLarge.clear();
  useRecovery.setState({root: null, entries: []});
}
