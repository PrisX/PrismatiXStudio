import {create} from "zustand";
import type {CliRecord} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {loadVoiceLines, voiceCheck, type VoiceCheck, type VoiceLine} from "./engine";

// The Voice workspace's state: the voice set shown (the source language's,
// or a language's own), its lines and the check of its recordings. Read
// again after recordings are added or removed.

export type Load<T> =
  | {state: "idle" | "loading" | "paused" | "unsupported"}
  | {state: "ready"; value: T; problems: CliRecord[]}
  | {state: "failed"; message: string; problems: CliRecord[]};

interface VoiceState {
  root: string | null;
  /** The voice set: null for the source language's. */
  locale: string | null;
  lines: Load<VoiceLine[]>;
  check: Load<VoiceCheck>;
  refresh(): Promise<void>;
  setLocale(locale: string | null): void;
}

let generation = 0;

export const useVoice = create<VoiceState>((set, get) => ({
  root: null,
  locale: null,
  lines: {state: "idle"},
  check: {state: "idle"},

  async refresh() {
    const root = useProject.getState().root;
    if (!root) return;
    if (get().root !== root) set({root, locale: null, lines: {state: "idle"}, check: {state: "idle"}});
    const run = ++generation;
    const locale = get().locale ?? undefined;
    if (get().lines.state !== "ready") set({lines: {state: "loading"}, check: {state: "loading"}});
    await useProject.getState().saveAll();
    const lines = await loadVoiceLines(root, locale);
    if (run !== generation) return;
    const check = lines.status === "ok" ? await voiceCheck(root, locale) : lines;
    if (run !== generation || useProject.getState().root !== root) return;
    const toLoad = <T>(outcome: typeof lines | typeof check, value: (o: {value: unknown}) => T): Load<T> =>
      outcome.status === "ok" ? {state: "ready", value: value(outcome), problems: outcome.problems}
        : outcome.status === "failed" ? {state: "failed", message: outcome.message, problems: outcome.problems}
          : {state: outcome.status};
    set({lines: toLoad(lines, (o) => o.value as VoiceLine[]), check: toLoad(check, (o) => o.value as VoiceCheck)});
  },

  setLocale(locale) {
    if (get().locale === locale) return;
    set({locale, lines: {state: "idle"}, check: {state: "idle"}});
    void get().refresh();
  },
}));
