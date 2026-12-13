import {create} from "zustand";
import {fs} from "@/lib/host/bridge";
import {historyStep, writeWithHistory} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {noteStoryEdited} from "@/lib/story/format";
import {changedLines, lineMap, revertInto} from "./text-patch";

// What an AI assistant changed, until the author keeps or reverts it. Every
// change belongs to a batch: the calls one client makes in a row (one
// request of the author's, as near as the protocol lets us tell: a pause of
// more than `batchGapMs` or another client starts a new one). Each change
// holds the texts before and after it for every file it wrote, so it can be
// reverted on its own: a Story change by its own lines (lines the author
// edited since are left alone, and then the revert is refused), any other
// file only while it is still as the assistant left it. A revert is itself
// an undoable edit. The Story editor marks the lines a pending change wrote
// (Rows.tsx), following them as the text moves.
//
// Undo: each call's writes to a Story are one undo step of that scene, and
// the calls of one batch merge into it while nothing else comes between
// (history.ts lastingGroupPrefix); other files are one step of the
// workspace that edits them.

export const batchGapMs = 90_000;

export interface FileChange {
  path: string;
  /** null: the change created the file. */
  before: string | null;
  after: string;
}

export type ChangeStatus = "pending" | "kept" | "reverted";

export interface AiChange {
  id: string;
  batch: string;
  tool: string;
  client: string;
  at: number;
  /** One line the author reads: what changed, where. */
  summary: string;
  kind: "story" | "file";
  files: FileChange[];
  /** Screens: the nodes the change touched (marked in the layer list). */
  nodes?: {path: string; ids: string[]};
  /** The workspace history the change was recorded in (undo there), for file changes. */
  scope?: string;
  status: ChangeStatus;
}

export interface AiBatch {
  id: string;
  client: string;
  clientKey: string;
  startedAt: number;
  lastAt: number;
  changes: string[];
}

interface ChangesState {
  batches: AiBatch[];
  changes: Record<string, AiChange>;
  /** Grows with every change, for memo dependencies. */
  version: number;
}

export const useAiChanges = create<ChangesState>(() => ({batches: [], changes: {}, version: 0}));

let counter = 0;
const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(counter += 1).toString(36)}`;

/** The batch a call from `client` belongs to: the open one when it is that client's and recent, else a new one. */
export function batchFor(client: {key: string; name: string}, now = Date.now()): AiBatch {
  const state = useAiChanges.getState();
  const last = state.batches.at(-1);
  if (last && last.clientKey === client.key && now - last.lastAt < batchGapMs) {
    last.lastAt = now;
    return last;
  }
  const batch: AiBatch = {id: newId("b"), client: client.name, clientKey: client.key, startedAt: now, lastAt: now, changes: []};
  useAiChanges.setState({batches: [...state.batches.slice(-49), batch], version: state.version + 1});
  return batch;
}

/** The Story undo group of a batch: its writes to one scene merge into one step. */
export const storyGroup = (batch: AiBatch) => `ai:${batch.id}`;

export function recordChange(change: Omit<AiChange, "id" | "status" | "at">): AiChange {
  const full: AiChange = {...change, id: newId("c"), status: "pending", at: Date.now()};
  useAiChanges.setState((state) => {
    const batches = state.batches.map((batch) => (batch.id === full.batch ? {...batch, changes: [...batch.changes, full.id]} : batch));
    return {batches, changes: {...state.changes, [full.id]: full}, version: state.version + 1};
  });
  return full;
}

function setStatus(ids: readonly string[], status: ChangeStatus) {
  useAiChanges.setState((state) => {
    const changes = {...state.changes};
    for (const id of ids) if (changes[id]) changes[id] = {...changes[id]!, status};
    return {changes, version: state.version + 1};
  });
}

export function pendingChanges(state: ChangesState = useAiChanges.getState()): AiChange[] {
  return Object.values(state.changes).filter((change) => change.status === "pending").sort((a, b) => a.at - b.at);
}

export function keepChanges(ids: readonly string[]) {
  setStatus(ids.filter((id) => useAiChanges.getState().changes[id]?.status === "pending"), "kept");
}

export function keepBatch(batchId: string) {
  const batch = useAiChanges.getState().batches.find((item) => item.id === batchId);
  if (batch) keepChanges(batch.changes);
}

export function keepAll() {
  keepChanges(pendingChanges().map((change) => change.id));
}

export type RevertOutcome = {ok: true} | {ok: false; reason: "edited" | "gone" | "failed"; path?: string};

const textNow = (path: string) => useProject.getState().documents[path]?.text;

/**
 * Reverts one change: every file it wrote goes back, or none does. A Story
 * by the change's own lines; another file only while it is as the change
 * left it; a file the change created goes to the project trash.
 */
export async function revertChange(id: string): Promise<RevertOutcome> {
  const change = useAiChanges.getState().changes[id];
  if (!change || change.status !== "pending") return {ok: false, reason: "gone"};
  const store = useProject.getState();
  // Plan every file first: one that cannot be reverted stops the whole change.
  const plan: {path: string; text: string | null}[] = [];
  for (const file of change.files) {
    const current = textNow(file.path) ?? await store.loadText(file.path).catch(() => undefined);
    if (current === undefined) return {ok: false, reason: "edited", path: file.path};
    if (file.before === null) {
      if (current !== file.after) return {ok: false, reason: "edited", path: file.path};
      plan.push({path: file.path, text: null});
      continue;
    }
    const reverted = change.kind === "story" ? revertInto(file.before, file.after, current) : current === file.after ? file.before : null;
    if (reverted === null) return {ok: false, reason: "edited", path: file.path};
    plan.push({path: file.path, text: reverted});
  }
  try {
    if (change.kind === "story") {
      for (const item of plan) {
        if (item.text === null) continue;
        writeWithHistory(item.path, item.text, {group: `ai-revert:${change.id}`});
        noteStoryEdited(item.path);
      }
    } else {
      await historyStep(change.scope ?? "project", change.summary, async () => {
        for (const item of plan) if (item.text !== null) store.setText(item.path, item.text, {immediate: true});
      });
    }
    const root = store.root;
    const created = plan.filter((item) => item.text === null);
    for (const item of created) {
      store.forget(item.path);
      if (root) await fs.trash(item.path, root);
    }
    if (created.length > 0 || change.files.some((file) => file.path === store.manifestPath)) await store.reload();
  } catch {
    return {ok: false, reason: "failed"};
  }
  setStatus([change.id], "reverted");
  return {ok: true};
}

/** Reverts a batch's pending changes, newest first; stops at the first that cannot go. */
export async function revertBatch(batchId: string): Promise<RevertOutcome> {
  const state = useAiChanges.getState();
  const batch = state.batches.find((item) => item.id === batchId);
  if (!batch) return {ok: false, reason: "gone"};
  for (const id of [...batch.changes].reverse()) {
    if (state.changes[id]?.status !== "pending") continue;
    const outcome = await revertChange(id);
    if (!outcome.ok) return outcome;
  }
  return {ok: true};
}

export async function revertAll(): Promise<RevertOutcome> {
  for (const change of pendingChanges().reverse()) {
    const outcome = await revertChange(change.id);
    if (!outcome.ok) return outcome;
  }
  return {ok: true};
}

export function clearChanges() {
  useAiChanges.setState({batches: [], changes: {}, version: useAiChanges.getState().version + 1});
}

// Marks ----------------------------------------------------------------------------

export interface LineMark {
  /** 0-based line in the document's current text. */
  line: number;
  change: string;
}

const marksCache = new Map<string, {text: string; version: number; marks: Map<number, string>}>();

/**
 * The lines of `path`'s current text that a pending Story change wrote, each
 * with its change; a line edited since is no longer marked.
 */
export function storyMarks(path: string, text: string, state: ChangesState = useAiChanges.getState()): Map<number, string> {
  const cached = marksCache.get(path);
  if (cached && cached.text === text && cached.version === state.version) return cached.marks;
  const marks = new Map<number, string>();
  for (const change of pendingChanges(state)) {
    if (change.kind !== "story") continue;
    for (const file of change.files) {
      if (file.path !== path) continue;
      const wrote = changedLines(file.before ?? "", file.after);
      if (wrote.length === 0) continue;
      const map = text === file.after ? null : lineMap(file.after, text);
      for (const line of wrote) {
        const now = map ? map[line]! : line;
        if (now >= 0) marks.set(now, change.id);
      }
    }
  }
  marksCache.set(path, {text, version: state.version, marks});
  return marks;
}

/** The pending change that touched node `id` of a screen layout, if any. */
export function nodeMark(path: string, id: string, state: ChangesState = useAiChanges.getState()): string | null {
  for (const change of pendingChanges(state)) if (change.nodes?.path === path && change.nodes.ids.includes(id)) return change.id;
  return null;
}

const nodeMarksCache = new Map<string, {version: number; marks: Map<string, string>}>();

/**
 * The nodes of the screen layout at `path` (its .studio.json) that a pending
 * change touched, each with its change (the newest when several did). A
 * removed node is in no layout, so it has no mark: its change is reverted
 * from the strip or the AI assistant panel.
 */
export function screenMarks(path: string, state: ChangesState = useAiChanges.getState()): Map<string, string> {
  const cached = nodeMarksCache.get(path);
  if (cached && cached.version === state.version) return cached.marks;
  const marks = new Map<string, string>();
  for (const change of pendingChanges(state)) {
    if (change.nodes?.path !== path) continue;
    for (const id of change.nodes.ids) marks.set(id, change.id);
  }
  nodeMarksCache.set(path, {version: state.version, marks});
  return marks;
}
