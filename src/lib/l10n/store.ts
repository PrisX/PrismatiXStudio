import {create} from "zustand";
import type {CliRecord} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {loadUnits, l10nStatus, saveUnits, type L10nStatus, type Unit} from "./engine";

// The Languages workspace's state: the engine's status of every language,
// the lines of the language being translated, and the lines being saved. One
// project at a time (a project switch starts over).

export type Load<T> =
  | {state: "idle" | "loading" | "paused" | "unsupported"}
  | {state: "ready"; value: T; problems: CliRecord[]}
  | {state: "failed"; message: string; problems: CliRecord[]};

/** A line being saved, or one the import refused (`problems`: what is wrong and what to do). */
export interface Edit {
  target: string;
  saving: boolean;
  problems: CliRecord[];
}

interface L10nState {
  root: string | null;
  status: Load<L10nStatus>;
  /** The language shown. */
  locale: string | null;
  /** `at`: when the lines were read (a filter keeps its rows until they are read again). */
  units: Load<Unit[]> & {locale?: string; at?: number};
  edits: Record<string, Edit>;
  refresh(): Promise<void>;
  select(locale: string): void;
  loadUnits(force?: boolean): Promise<void>;
  /** Queues a line for saving; lines are saved together, through the import's checks. */
  save(id: string, target: string): void;
  /** Forgets a refused edit (the field shows the stored translation again). */
  drop(id: string): void;
}

let flushTimer: ReturnType<typeof setTimeout> | null = null;
let statusTimer: ReturnType<typeof setTimeout> | null = null;

function sameRoot(root: string) {
  return useProject.getState().root === root && useL10n.getState().root === root;
}

export const useL10n = create<L10nState>((set, get) => ({
  root: null,
  status: {state: "idle"},
  locale: null,
  units: {state: "idle"},
  edits: {},

  async refresh() {
    const root = useProject.getState().root;
    if (!root) return;
    if (get().root !== root) set({root, status: {state: "idle"}, locale: null, units: {state: "idle"}, edits: {}});
    if (get().status.state === "idle") set({status: {state: "loading"}});
    await useProject.getState().saveAll();
    const loaded = await l10nStatus(root);
    if (!sameRoot(root)) return;
    if (loaded.status === "ok") {
      const locales = loaded.value.locales.map((entry) => entry.locale);
      const locale = get().locale && locales.includes(get().locale!) ? get().locale : locales[0] ?? null;
      set({status: {state: "ready", value: loaded.value, problems: loaded.problems}, locale});
    } else if (loaded.status === "failed") set({status: {state: "failed", message: loaded.message, problems: loaded.problems}});
    else set({status: {state: loaded.status}});
  },

  select(locale) {
    if (get().locale === locale) return;
    set({locale, units: {state: "idle"}, edits: {}});
  },

  async loadUnits(force = false) {
    const {root, locale, units} = get();
    if (!root || !locale) return;
    if (!force && units.locale === locale && (units.state === "ready" || units.state === "loading")) return;
    set({units: {state: "loading", locale}});
    await useProject.getState().saveAll();
    const loaded = await loadUnits(root, locale);
    if (!sameRoot(root) || get().locale !== locale) return;
    if (loaded.status === "ok") set({units: {state: "ready", value: loaded.value, problems: loaded.problems, locale, at: Date.now()}});
    else if (loaded.status === "failed") set({units: {state: "failed", message: loaded.message, problems: loaded.problems, locale}});
    else set({units: {state: loaded.status, locale}});
  },

  save(id, target) {
    set((state) => ({edits: {...state.edits, [id]: {target, saving: true, problems: []}}}));
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => void flush(), 500);
  },

  drop(id) {
    set((state) => {
      const edits = {...state.edits};
      delete edits[id];
      return {edits};
    });
  },
}));

/** The line ID an import problem names (`id: …`, `id (file:line): …`, `id is …`). */
const problemId = (record: CliRecord) => /^(\S+?)(?: \([^)]*\))?(?::| (?:is|has|was) )/u.exec(record.message ?? "")?.[1];

async function flush() {
  flushTimer = null;
  const {root, locale, units, edits} = useL10n.getState();
  if (!root || !locale || units.state !== "ready") return;
  const byId = new Map(units.value.map((unit) => [unit.id, unit]));
  const rows = Object.entries(edits).filter(([, edit]) => edit.saving).map(([id, edit]) => ({id, source: byId.get(id)?.source ?? "", target: edit.target}));
  if (rows.length === 0) return;
  const saved = await saveUnits(root, locale, rows);
  if (!sameRoot(root) || useL10n.getState().locale !== locale) return;
  const problems = saved.status === "ok" || saved.status === "failed" ? saved.problems : [];
  const refused = new Map<string, CliRecord[]>();
  for (const record of problems) {
    const id = problemId(record);
    if (id && record.severity === "error") refused.set(id, [...(refused.get(id) ?? []), record]);
  }
  const failedAll = saved.status !== "ok";
  // An engine before --clear-empty keeps an emptied line's translation: the field shows it again.
  const clears = saved.status === "ok" && typeof saved.value.cleared === "number";
  useL10n.setState((state) => {
    const edits = {...state.edits};
    const current = state.units.state === "ready" ? state.units.value : [];
    const stored = new Map<string, string>();
    for (const row of rows) {
      // A newer edit of the same line waits for the next save.
      if (edits[row.id]?.target !== row.target) continue;
      const own = refused.get(row.id);
      if (own || failedAll) edits[row.id] = {target: row.target, saving: false, problems: own ?? (saved.status === "failed" ? saved.problems : [])};
      else {
        delete edits[row.id];
        stored.set(row.id, row.target);
      }
    }
    // An emptied line has no translation any more (saved with --clear-empty): it shows the source language again.
    const value = current.map((unit) => (!stored.has(unit.id) ? unit : stored.get(unit.id)!.trim() === ""
      ? (clears ? {...unit, target: "", state: "missing" as const, previousSource: ""} : unit)
      : {...unit, target: stored.get(unit.id)!, state: "translated" as const, previousSource: ""}));
    return {edits, units: state.units.state === "ready" ? {...state.units, value} : state.units};
  });
  // The overview's bars follow, once the typing stops.
  if (statusTimer) clearTimeout(statusTimer);
  statusTimer = setTimeout(() => void useL10n.getState().refresh(), 1500);
  if (Object.values(useL10n.getState().edits).some((edit) => edit.saving)) void flush();
}
