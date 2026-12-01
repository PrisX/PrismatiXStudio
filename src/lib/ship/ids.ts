import {create} from "zustand";
import type {CliRecord} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {execJson} from "./tasks";
import {requireEngine} from "@/lib/engine-missing";

// Save identities (`prismatix ids`): every executable Story line keeps a
// stable id in the `.pxids.json` sidecar beside its Story, so saves made at
// that line still load after edits. Adding or removing lines needs a
// reviewed `--sync --write`; removing lines that saves may point at needs
// `--accept-removals` on top.

export interface IdsCheckReport {
  path: string;
  total: number;
  anchored: number;
  fallback: number;
  valid: boolean;
}

export interface IdsAddedOperation {
  path: string;
  operation: number;
  line: number;
  kind: string;
  command?: string;
  sourceId: string;
  preview: string;
}

export interface IdsRemovedOperation {
  path: string;
  oldOperation: number;
  identity: string;
  kind: string;
  command?: string;
}

export interface IdsSyncReport {
  changed: number;
  preserved: number;
  added: number;
  addedOperations: IdsAddedOperation[];
  removedOperations: IdsRemovedOperation[];
  backup?: string;
}

export type IdsStatus = "unknown" | "checking" | "ok" | "changed" | "missing" | "problem";

interface IdsState {
  status: IdsStatus;
  checkedAt: number | null;
  reports: IdsCheckReport[];
  diagnostics: CliRecord[];
  sync: IdsSyncReport | null;
  syncDiagnostics: CliRecord[];
  busy: "check" | "sync" | "write" | "assign" | null;
  check(): Promise<void>;
  review(): Promise<void>;
  write(acceptRemovals: boolean): Promise<{ok: boolean; backup?: string; diagnostics: CliRecord[]}>;
  assign(): Promise<{ok: boolean; diagnostics: CliRecord[]}>;
}

const changeCodes = new Set(["PXSTORY1405", "PXSTORY1408", "PXSTORY1409", "PXSTORY1418"]);

export const useIds = create<IdsState>((set, get) => ({
  status: "unknown",
  checkedAt: null,
  reports: [],
  diagnostics: [],
  sync: null,
  syncDiagnostics: [],
  busy: null,

  async check() {
    const root = useProject.getState().root;
    if (!root || get().busy) return;
    await useProject.getState().saveAll();
    set({busy: "check", status: "checking"});
    try {
      const result = await execJson(["ids", root, "--check", "--json"], root);
      const value = result.value as {reports?: IdsCheckReport[]; diagnostics?: CliRecord[]} | null;
      const diagnostics = [...result.diagnostics, ...(value?.diagnostics ?? [])].filter((record, index, all) =>
        all.findIndex((other) => other.code === record.code && other.message === record.message && other.path === record.path) === index);
      const errors = diagnostics.filter((record) => record.severity === "error");
      const status: IdsStatus = errors.some((record) => record.code === "PXSTORY1411") ? "missing"
        : errors.some((record) => changeCodes.has(record.code ?? "")) ? "changed"
        : errors.length > 0 || (result.code !== 0 && !value) ? "problem" : "ok";
      set({status, reports: value?.reports ?? [], diagnostics, checkedAt: Date.now()});
    } catch (error) {
      // No engine to ask: the IDs are unknown, not wrong (the Check button says what is missing).
      if ((error as {code?: string}).code === "no-cli") set({status: "unknown", reports: [], diagnostics: []});
      else set({status: "problem", diagnostics: [{severity: "error", code: "PXSTUDIO", message: (error as Error).message}], checkedAt: Date.now()});
    } finally {
      set({busy: null});
    }
  },

  async review() {
    const root = useProject.getState().root;
    if (!root || get().busy || !await requireEngine()) return;
    await useProject.getState().saveAll();
    set({busy: "sync"});
    try {
      const result = await execJson(["ids", root, "--sync", "--json"], root);
      const value = result.value as (IdsSyncReport & {diagnostics?: CliRecord[]}) | null;
      set({
        sync: value ? {
          changed: value.changed ?? 0, preserved: value.preserved ?? 0, added: value.added ?? 0,
          addedOperations: value.addedOperations ?? [], removedOperations: value.removedOperations ?? [],
        } : null,
        syncDiagnostics: [...result.diagnostics, ...(value?.diagnostics ?? [])],
      });
    } catch (error) {
      set({sync: null, syncDiagnostics: [{severity: "error", code: "PXSTUDIO", message: (error as Error).message}]});
    } finally {
      set({busy: null});
    }
  },

  async write(acceptRemovals) {
    const root = useProject.getState().root;
    if (!root) return {ok: false, diagnostics: []};
    await useProject.getState().saveAll();
    set({busy: "write"});
    try {
      const result = await execJson(["ids", root, "--sync", "--write", ...(acceptRemovals ? ["--accept-removals"] : []), "--json"], root);
      const value = result.value as {backup?: string; diagnostics?: CliRecord[]} | null;
      const diagnostics = [...result.diagnostics, ...(value?.diagnostics ?? [])];
      const ok = result.code === 0;
      set({busy: null});
      if (ok) {
        set({sync: null, syncDiagnostics: []});
        await useProject.getState().refreshFiles();
        await get().check();
        void useProject.getState().validate();
      }
      return {ok, backup: value?.backup, diagnostics};
    } catch (error) {
      set({busy: null});
      return {ok: false, diagnostics: [{severity: "error", code: "PXSTUDIO", message: (error as Error).message}]};
    }
  },

  async assign() {
    const root = useProject.getState().root;
    if (!root) return {ok: false, diagnostics: []};
    await useProject.getState().saveAll();
    set({busy: "assign"});
    try {
      const result = await execJson(["ids", root, "--write", "--json"], root);
      set({busy: null});
      if (result.code === 0) {
        await useProject.getState().refreshFiles();
        await get().check();
      }
      return {ok: result.code === 0, diagnostics: result.diagnostics};
    } catch (error) {
      set({busy: null});
      return {ok: false, diagnostics: [{severity: "error", code: "PXSTUDIO", message: (error as Error).message}]};
    }
  },
}));
