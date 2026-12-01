import {isMainThread, parentPort} from "node:worker_threads";
import {compileScreen, screenContract, type CompileParams, type LocatedCli} from "./screen-compile.ts";

// The worker behind screen-workers.ts: a screen's own code (and the type
// check) runs here, off the bridge's thread, so a screen that loops forever
// holds up only this worker, which the bridge then ends. It keeps the loaded
// toolchains (TypeScript, the SDK) between jobs.

export type ScreenJob =
  | {id: number; kind: "compile"; params: CompileParams; located: LocatedCli}
  | {id: number; kind: "contract"; params: {projectRoot: string}; located: LocatedCli};

export type ScreenReply =
  | {id: number; result: unknown}
  | {id: number; error: {message: string; code?: string}};

if (!isMainThread && parentPort) {
  const port = parentPort;
  port.on("message", async (job: ScreenJob) => {
    try {
      const result = job.kind === "compile" ? await compileScreen(job.params, job.located) : await screenContract(job.params, job.located);
      // As the RPC answer would carry it: plain JSON (an SDK value may hold functions or Sets).
      port.postMessage({id: job.id, result: JSON.parse(JSON.stringify(result ?? null)) as unknown} satisfies ScreenReply);
    } catch (error) {
      const failure = error as NodeJS.ErrnoException;
      port.postMessage({id: job.id, error: {message: failure?.message ?? String(error), code: failure?.code}} satisfies ScreenReply);
    }
  });
}
