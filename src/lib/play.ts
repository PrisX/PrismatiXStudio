import {create} from "zustand";
import {cli, on} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";

// The native Preview (`prismatix dev`), started from anywhere in the Studio.
// One Preview runs at a time; its terminal output is kept for the Play log.

export interface PlayLine {
  stream: "stdout" | "stderr" | "studio";
  text: string;
  at: number;
}

interface PlayState {
  processId: string | null;
  status: "idle" | "starting" | "running" | "exited";
  at: string | null;
  exitCode: number | null;
  log: PlayLine[];
  start(options?: {at?: string}): Promise<void>;
  stop(): Promise<void>;
  clear(): void;
}

const maxLines = 4000;

export const usePlay = create<PlayState>((set, get) => ({
  processId: null,
  status: "idle",
  at: null,
  exitCode: null,
  log: [],

  async start(options = {}) {
    const root = useProject.getState().root;
    if (!root) return;
    if (get().processId) await get().stop();
    await useProject.getState().saveAll();
    const args = ["dev", root, ...(options.at ? ["--at", options.at] : [])];
    set((state) => ({
      status: "starting",
      at: options.at ?? null,
      exitCode: null,
      log: [...state.log, {stream: "studio" as const, text: `$ prismatix ${args.join(" ")}\n`, at: Date.now()}].slice(-maxLines),
    }));
    try {
      const {id} = await cli.run(args, {projectRoot: root, label: "dev"});
      set({processId: id, status: "running"});
    } catch (error) {
      set((state) => ({
        status: "exited",
        log: [...state.log, {stream: "stderr", text: `${(error as Error).message}\n`, at: Date.now()}],
      }));
    }
  },

  async stop() {
    const id = get().processId;
    if (id) await cli.kill(id).catch(() => undefined);
  },

  clear: () => set({log: []}),
}));

on<{id: string; stream: "stdout" | "stderr"; chunk: string}>("proc.output", (event) => {
  if (event.id !== usePlay.getState().processId) return;
  usePlay.setState((state) => ({log: [...state.log, {stream: event.stream, text: event.chunk, at: Date.now()}].slice(-maxLines)}));
});

on<{id: string; code: number | null}>("proc.exit", (event) => {
  if (event.id !== usePlay.getState().processId) return;
  usePlay.setState((state) => ({
    processId: null,
    status: "exited",
    exitCode: event.code,
    log: [...state.log, {stream: "studio" as const, text: `Preview exited (${event.code ?? "signal"})\n`, at: Date.now()}],
  }));
});
