import {isMainThread, parentPort} from "node:worker_threads";
import {screenContract, type LocatedCli} from "./screen-contract.ts";

// The worker behind screen-workers.ts: the project's Authoring SDK is loaded
// here, off the bridge's thread, to read the screen contract; a load that
// hangs holds up only this worker, which the bridge then ends. It keeps the
// loaded SDKs between jobs.

export type ScreenJob = {id: number; kind: "contract"; params: {projectRoot: string}; located: LocatedCli};

export type ScreenReply =
  | {id: number; result: unknown}
  | {id: number; error: {message: string; code?: string}};

if (!isMainThread && parentPort) {
  const port = parentPort;
  port.on("message", async (job: ScreenJob) => {
    try {
      const result = await screenContract(job.params, job.located);
      // As the RPC answer would carry it: plain JSON (an SDK value may hold functions or Sets).
      port.postMessage({id: job.id, result: JSON.parse(JSON.stringify(result ?? null)) as unknown} satisfies ScreenReply);
    } catch (error) {
      const failure = error as NodeJS.ErrnoException;
      port.postMessage({id: job.id, error: {message: failure?.message ?? String(error), code: failure?.code}} satisfies ScreenReply);
    }
  });
}
