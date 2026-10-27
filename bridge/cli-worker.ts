import {getHeapStatistics} from "node:v8";
import {isMainThread, parentPort, workerData} from "node:worker_threads";

// The worker behind cli-workers.ts: it imports one CLI's `@prismatix/cli/api`
// once and runs that CLI's commands in this thread, so a command costs its own
// work and not a new Node process (about 350 ms of startup and module loading).
// Output, the working directory and stop requests belong to one command each
// (the API never uses process.chdir or process.exit), so commands may overlap.

/** The part of `@prismatix/cli/api` used here. */
interface CliApi {
  runCommand(args: readonly string[], options: {
    cwd?: string;
    capture?: boolean;
    signal?: AbortSignal;
    onOutput?: (stream: "stdout" | "stderr", text: string) => void;
  }): Promise<{exitCode: number}>;
}

/** What the bridge sends. */
export type ToWorker =
  | {kind: "run"; id: number; args: string[]; cwd: string}
  | {kind: "abort"; id: number};

/** What the worker answers; a command's output always precedes its `done`. */
export type FromWorker =
  | {kind: "ready"}
  | {kind: "load-failed"; message: string}
  | {kind: "output"; id: number; stream: "stdout" | "stderr"; text: string}
  | {kind: "done"; id: number; exitCode: number; heapUsed: number}
  /** The command threw instead of returning an exit code. */
  | {kind: "failed"; id: number; message: string; heapUsed: number};

export interface CliWorkerData {
  /** A file: URL of the CLI's api.js. */
  api: string;
}

if (!isMainThread && parentPort) {
  const port = parentPort;
  const data = workerData as CliWorkerData;
  const send = (message: FromWorker) => port.postMessage(message);
  const controllers = new Map<number, AbortController>();
  let loaded = false;
  const loading = import(data.api).then((module: CliApi) => {
    if (typeof module.runCommand !== "function") throw new Error("The CLI's api does not export runCommand");
    loaded = true;
    send({kind: "ready"});
    return module;
  });
  // A failed import is reported once, then every command waits on it in vain:
  // the bridge answers them by running the command in a process instead.
  loading.catch((error: unknown) => send({kind: "load-failed", message: error instanceof Error ? error.message : String(error)}));

  port.on("message", async (message: ToWorker) => {
    if (message.kind === "abort") {
      controllers.get(message.id)?.abort();
      return;
    }
    const controller = new AbortController();
    controllers.set(message.id, controller);
    try {
      const api = await loading;
      const result = await api.runCommand(message.args, {
        cwd: message.cwd,
        // The bridge keeps the text it needs (proc.output, cli.exec's stdout).
        capture: false,
        signal: controller.signal,
        onOutput: (stream, text) => send({kind: "output", id: message.id, stream, text}),
      });
      send({kind: "done", id: message.id, exitCode: result.exitCode, heapUsed: getHeapStatistics().used_heap_size});
    } catch (error) {
      // An import that failed was already reported.
      if (loaded)
        send({kind: "failed", id: message.id, message: error instanceof Error ? (error.stack ?? error.message) : String(error), heapUsed: getHeapStatistics().used_heap_size});
    } finally {
      controllers.delete(message.id);
    }
  });
}
